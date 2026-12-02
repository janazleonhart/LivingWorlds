import { readCampaignMetadata, validateCampaign, isRecord } from './campaign.js';

// All SillyTavern access, including the one internal import, belongs here.
export const SETTINGS_KEY = 'livingWorlds';
export const EXTENSION_NAME = `third-party/${decodeURIComponent(new URL('../', import.meta.url).pathname.split('/').filter(Boolean).at(-1))}`;

export function getContext() {
    const context = globalThis.SillyTavern?.getContext?.();
    const required = ['saveSettingsDebounced', 'renderExtensionTemplateAsync', 'getExtensionManifest'];
    if (!context || !context.extensionSettings || typeof context.extensionSettings !== 'object'
        || Array.isArray(context.extensionSettings) || required.some(key => typeof context[key] !== 'function')) {
        throw new Error('Required SillyTavern extension APIs are unavailable.');
    }
    return context;
}

export function ensureSettings(context) {
    const current = context.extensionSettings[SETTINGS_KEY];
    if (current && typeof current === 'object' && !Array.isArray(current) && typeof current.enabled === 'boolean') {
        return current;
    }
    const existing = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    const settings = { ...existing, enabled: false };
    context.extensionSettings[SETTINGS_KEY] = settings;
    context.saveSettingsDebounced();
    return settings;
}

export function setEnabled(enabled) {
    const context = getContext();
    const settings = ensureSettings(context);
    if (settings.enabled !== enabled) {
        settings.enabled = enabled === true;
        context.saveSettingsDebounced();
    }
    return settings;
}

export function currentChat() {
    const context = getContext();
    const character = context.characters?.[context.characterId];
    if (context.groupId != null && context.groupId !== '') return { kind: 'unsupported', message: 'Group chats are not supported in this milestone.' };
    if (!character?.avatar || typeof context.chatId !== 'string' || !context.chatId
        || !isRecord(context.chatMetadata) || typeof context.chatMetadata.integrity !== 'string' || !context.chatMetadata.integrity) {
        return { kind: 'unsupported', message: 'Open an individual character chat to configure a campaign.' };
    }
    const stored = readCampaignMetadata(context.chatMetadata);
    return {
        ...stored,
        target: {
            key: JSON.stringify([character.avatar, context.chatId, context.chatMetadata.integrity]),
            metadata: context.chatMetadata,
            // Comparing the namespace catches edits from another form/extension before writing.
            fingerprint: JSON.stringify(context.chatMetadata.livingWorlds),
        },
    };
}

export function isCurrentChat(target) {
    const current = currentChat().target;
    return !!current && !!target && current.key === target.key && current.metadata === target.metadata
        && current.fingerprint === target.fingerprint;
}

let saving = false;
const loadSaveChat = async () => (await import('../../../../../script.js')).saveChat;

/** Capture-check before mutation; invoke the host saver before yielding again. */
export async function persistCampaign(target, campaign, { active = () => true, loadSaver = loadSaveChat } = {}) {
    if (saving) throw new Error('Another campaign save is still pending. Try again when it finishes.');
    if (campaign !== null) {
        const validation = validateCampaign(campaign);
        if (!validation.valid) throw new Error(validation.errors.join(' '));
    }
    const proposed = campaign === null ? null : structuredClone(campaign);
    saving = true;
    try {
        // Unlike context.saveMetadata/saveChatConditional, saveChat serializes the target
        // before its first await. Load it before the final context check and mutation.
        const saveChat = await loadSaver();
        if (!active() || !isCurrentChat(target)) throw new Error('Chat or configuration changed. Refresh the form before saving.');
        const current = currentChat();
        if (current.kind === 'invalid') throw new Error('Invalid stored campaign data was preserved. Editing is unavailable.');
        if (current.kind === 'configured' && proposed && proposed.campaignId !== current.campaign.campaignId) {
            throw new Error('Campaign identity cannot change during an edit.');
        }
        const context = getContext();
        const namespace = { ...context.chatMetadata.livingWorlds };
        if (proposed === null) delete namespace.campaign;
        else namespace.campaign = proposed;
        context.updateChatMetadata({ livingWorlds: namespace }, false);
        const committed = currentChat().target;
        // Pass the originating name explicitly. No automatic retries or forced saves.
        await saveChat({ chatName: context.chatId });
        // No metadata mutations after an await, including on failure or a chat switch.
        return { current: active() && isCurrentChat(committed) };
    } finally {
        saving = false;
    }
}

export function onChatChanged(listener) {
    const { eventSource, eventTypes } = getContext();
    if (!eventSource?.on || !eventSource?.removeListener || !eventTypes?.CHAT_CHANGED) {
        throw new Error('Chat lifecycle APIs are unavailable.');
    }
    const events = [...new Set([eventTypes.CHAT_CHANGED, eventTypes.CHAT_RENAMED].filter(Boolean))];
    for (const event of events) eventSource.on(event, listener);
    return () => { for (const event of events) eventSource.removeListener(event, listener); };
}

export async function confirmCampaignDeletion() {
    const context = getContext();
    const result = await context.callGenericPopup(
        'Delete this chat’s Living Worlds campaign configuration? Other chats and branch configurations will not be deleted.',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Delete Campaign', cancelButton: 'Cancel' },
    );
    // Popup result is a numeric enum; CANCELLED must not be treated as truthy approval.
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}
