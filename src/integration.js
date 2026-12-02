import { readCampaignMetadata, validateCampaign, isRecord } from './campaign.js';
import { readWorldMetadata, validateWorldState } from './world.js';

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
    if (context.groupId != null && context.groupId !== '') {
        return { kind: 'unsupported', message: 'Group chats are not supported in this milestone.', world: { kind: 'none' }, branchOf: null };
    }
    if (!character?.avatar || typeof context.chatId !== 'string' || !context.chatId
        || !isRecord(context.chatMetadata) || typeof context.chatMetadata.integrity !== 'string' || !context.chatMetadata.integrity) {
        return { kind: 'unsupported', message: 'Open an individual character chat to configure a campaign.', world: { kind: 'none' }, branchOf: null };
    }
    const stored = readCampaignMetadata(context.chatMetadata);
    const campaignId = stored.kind === 'configured' ? stored.campaign.campaignId : undefined;
    return {
        ...stored,
        world: readWorldMetadata(context.chatMetadata, campaignId),
        // Verified SillyTavern 1.19.1 marker: branch/checkpoint creation sets main_chat (bookmarks.js).
        branchOf: typeof context.chatMetadata.main_chat === 'string' && context.chatMetadata.main_chat ? context.chatMetadata.main_chat : null,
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

/**
 * Shared capture-check-write sequence for the Living Worlds metadata namespace. The caller's
 * buildChanges runs synchronously after every guard and returns the sections to write; sections
 * left undefined are preserved. The host saver is invoked before yielding again.
 */
async function persistSections(target, buildChanges, { active = () => true, loadSaver = loadSaveChat } = {}) {
    if (saving) throw new Error('Another save is still pending. Try again when it finishes.');
    saving = true;
    try {
        // Unlike context.saveMetadata/saveChatConditional, saveChat serializes the target
        // before its first await. Load it before the final context check and mutation.
        const saveChat = await loadSaver();
        if (!active() || !isCurrentChat(target)) throw new Error('Chat or configuration changed. Refresh the form before saving.');
        const current = currentChat();
        if (current.kind === 'invalid') throw new Error('Invalid stored campaign data was preserved. Editing is unavailable.');
        const changes = buildChanges(current);
        const context = getContext();
        const namespace = { ...context.chatMetadata.livingWorlds };
        for (const section of ['campaign', 'world']) {
            if (changes[section] === undefined) continue;
            if (changes[section] === null) delete namespace[section];
            else namespace[section] = changes[section];
        }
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

/** Campaign-only save or deletion (campaign: null). World state is never touched here. */
export async function persistCampaign(target, campaign, options = {}) {
    if (campaign !== null) {
        const validation = validateCampaign(campaign);
        if (!validation.valid) throw new Error(validation.errors.join(' '));
    }
    const proposed = campaign === null ? null : structuredClone(campaign);
    return persistSections(target, current => {
        if (current.kind === 'configured' && proposed && proposed.campaignId !== current.campaign.campaignId) {
            throw new Error('Campaign identity cannot change during an edit.');
        }
        return { campaign: proposed };
    }, options);
}

/** Validates and saves world state for the currently configured, enabled campaign only. */
export async function persistWorldState(target, world, options = {}) {
    const validation = validateWorldState(world);
    if (!validation.valid) throw new Error(validation.errors.join(' '));
    const proposed = structuredClone(world);
    return persistSections(target, current => {
        if (current.kind !== 'configured') throw new Error('A configured campaign is required before saving world state.');
        if (proposed.campaignId !== current.campaign.campaignId) throw new Error('World state is associated with a different campaign identity. Refresh the form.');
        if (!current.campaign.enabled) throw new Error('The campaign is disabled. Enable it before changing world state.');
        if (current.world.kind === 'invalid' || current.world.kind === 'foreign') throw new Error(current.world.message);
        return { world: proposed };
    }, options);
}

/** Deletes the campaign and its associated world state; foreign or malformed world state is preserved. */
export async function deleteCampaign(target, options = {}) {
    return persistSections(target, current => ({
        campaign: null,
        world: current.world?.kind === 'configured' ? null : undefined,
    }), options);
}

/** Explicit escape hatch for world state that cannot be attributed to the current campaign. */
export async function discardWorldState(target, options = {}) {
    return persistSections(target, current => {
        if (!current.world || (current.world.kind !== 'invalid' && current.world.kind !== 'foreign')) {
            throw new Error('There is no unattributed stored world state to discard.');
        }
        return { world: null };
    }, options);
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
        'Delete this chat’s Living Worlds campaign configuration? Other chats and branch configurations will not be deleted. Associated world state is deleted with it.',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Delete Campaign', cancelButton: 'Cancel' },
    );
    // Popup result is a numeric enum; CANCELLED must not be treated as truthy approval.
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}

export async function confirmClockRewind() {
    const context = getContext();
    const result = await context.callGenericPopup(
        'Set the campaign clock backwards? Fictional time will move to the earlier point when the world state is saved.',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Set Earlier Time', cancelButton: 'Cancel' },
    );
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}

export async function confirmVariableDeletion(name) {
    const context = getContext();
    const result = await context.callGenericPopup(
        `Delete the world variable “${name}”? This removes it from the unsaved draft when you save.`,
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Delete Variable', cancelButton: 'Cancel' },
    );
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}

export async function confirmWorldDiscard() {
    const context = getContext();
    const result = await context.callGenericPopup(
        'Discard the stored world state? Only this chat’s Living Worlds world-state record is removed; campaign configuration and unrelated metadata are preserved.',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Discard World State', cancelButton: 'Cancel' },
    );
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}
