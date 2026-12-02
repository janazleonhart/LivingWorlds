import { readCampaignMetadata, validateCampaign, isRecord } from './campaign.js';
import { readWorldMetadata, validateWorldState } from './world.js';
import {
    evaluateHistory, applicableSnapshot, prepareStamp, readHistoryMetadata,
    buildSnapshot, fingerprintHistory, sameWorldState, HISTORY_POINTER_SCHEMA_VERSION,
} from './history.js';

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
        return { kind: 'unsupported', message: 'Group chats are not supported in this milestone.', world: { kind: 'none' }, history: { kind: 'none' }, branchOf: null };
    }
    if (!character?.avatar || typeof context.chatId !== 'string' || !context.chatId
        || !isRecord(context.chatMetadata) || typeof context.chatMetadata.integrity !== 'string' || !context.chatMetadata.integrity) {
        return { kind: 'unsupported', message: 'Open an individual character chat to configure a campaign.', world: { kind: 'none' }, history: { kind: 'none' }, branchOf: null };
    }
    const stored = readCampaignMetadata(context.chatMetadata);
    const campaignId = stored.kind === 'configured' ? stored.campaign.campaignId : undefined;
    return {
        ...stored,
        world: readWorldMetadata(context.chatMetadata, campaignId),
        history: readHistoryMetadata(context.chatMetadata, campaignId),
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
 * left undefined are preserved, and an optional stamp applies a historical snapshot to the target
 * message extra (mirrored into the active swipe record like the host's own swipe synchronization).
 * The host saver is invoked before yielding again.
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
        const context = getContext();
        const changes = buildChanges(current, context);
        const namespace = { ...context.chatMetadata.livingWorlds };
        for (const section of ['campaign', 'world', 'history']) {
            if (changes[section] === undefined) continue;
            if (changes[section] === null) delete namespace[section];
            else namespace[section] = changes[section];
        }
        context.updateChatMetadata({ livingWorlds: namespace }, false);
        if (changes.stamp) {
            const { message, snapshot } = changes.stamp;
            if (!isRecord(message) || (message.extra !== undefined && !isRecord(message.extra))) {
                throw new Error('The target message extras are malformed; the save was cancelled.');
            }
            if (!isRecord(message.extra)) message.extra = {};
            message.extra.livingWorlds = snapshot;
            const swipeId = snapshot.swipeId;
            // Mirror into the active swipe record the way syncMesToSwipe transports extras, so
            // switching swipes brings this revision back with it.
            if (swipeId !== null && Array.isArray(message.swipe_info) && isRecord(message.swipe_info[swipeId])) {
                const swipeExtra = message.swipe_info[swipeId];
                if (!isRecord(swipeExtra.extra)) swipeExtra.extra = {};
                swipeExtra.extra.livingWorlds = structuredClone(snapshot);
            }
        }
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

/**
 * Validates and saves world state for the currently configured, enabled campaign only. While
 * historical tracking is active, the save also records a full snapshot at the current message and
 * swipe position; unresolved history must be reconciled first, and reconciliation itself saves
 * without stamping (stamp: false).
 */
export async function persistWorldState(target, world, options = {}) {
    const validation = validateWorldState(world);
    if (!validation.valid) throw new Error(validation.errors.join(' '));
    const proposed = structuredClone(world);
    return persistSections(target, (current, context) => {
        if (current.kind !== 'configured') throw new Error('A configured campaign is required before saving world state.');
        if (proposed.campaignId !== current.campaign.campaignId) throw new Error('World state is associated with a different campaign identity. Refresh the form.');
        if (!current.campaign.enabled) throw new Error('The campaign is disabled. Enable it before changing world state.');
        if (current.world.kind === 'invalid' || current.world.kind === 'foreign') throw new Error(current.world.message);
        let stamp = null;
        if (options.stamp !== false) {
            const messages = Array.isArray(context.chat) ? context.chat : [];
            const status = evaluateHistory(messages, current);
            // Unresolved history may only be saved when no message exists to conceal it behind.
            if (status.kind === 'unresolved' && status.lastMessage >= 0) throw new Error('Resolve the historical inconsistency before saving world state.');
            // Unchanged state must not accumulate duplicate revisions.
            stamp = status.kind === 'current' && sameWorldState(proposed, current.world.world)
                ? null
                : prepareStamp({
                    messages,
                    campaignId: current.campaign.campaignId,
                    world: proposed,
                    pointer: current.history,
                });
        }
        return { world: proposed, stamp };
    }, options);
}

/**
 * Establishes historical tracking for an untracked (or foreign-tracked) campaign by recording the
 * current world state as the baseline at the current message position. Campaign configuration and
 * world values are preserved; only the history pointer and snapshot stamp are written.
 */
export async function establishHistoryBaseline(target, options = {}) {
    return persistSections(target, (current, context) => {
        if (current.kind !== 'configured') throw new Error('A configured campaign is required before establishing a historical baseline.');
        if (current.world.kind !== 'configured') throw new Error('Valid world state is required before establishing a historical baseline.');
        if (current.history.kind === 'configured') throw new Error('Historical tracking is already established for this campaign.');
        const messages = Array.isArray(context.chat) ? context.chat : [];
        if (messages.length === 0) throw new Error('There are no eligible messages to anchor a historical baseline.');
        const world = current.world.world;
        const snapshot = buildSnapshot({
            campaignId: current.campaign.campaignId,
            messageId: messages.length - 1,
            swipeId: Array.isArray(messages.at(-1)?.swipes) && messages.at(-1).swipes.length > 0 && Number.isSafeInteger(messages.at(-1).swipe_id) ? messages.at(-1).swipe_id : null,
            historyFingerprint: fingerprintHistory(messages, messages.length - 1),
            world,
            previousRevisionId: null,
        });
        return {
            history: {
                schemaVersion: HISTORY_POINTER_SCHEMA_VERSION,
                campaignId: current.campaign.campaignId,
                baseline: { revisionId: snapshot.revisionId, messageId: snapshot.messageId, swipeId: snapshot.swipeId },
                updatedAt: new Date().toISOString(),
            },
            stamp: { message: messages.at(-1), snapshot },
        };
    }, options);
}

/**
 * Explicit manual reconciliation for unresolved history: the user confirms that the current world
 * state is the intended state, and it becomes the new baseline at the current message position.
 * Campaign configuration and world values are preserved.
 */
export async function reconcileHistoryBaseline(target, options = {}) {
    return persistSections(target, (current, context) => {
        if (current.kind !== 'configured') throw new Error('A configured campaign is required before reconciling history.');
        if (current.world.kind !== 'configured') throw new Error('Valid world state is required before reconciling history.');
        const messages = Array.isArray(context.chat) ? context.chat : [];
        if (messages.length === 0) throw new Error('There are no eligible messages to anchor a historical reconciliation.');
        const world = current.world.world;
        const snapshot = buildSnapshot({
            campaignId: current.campaign.campaignId,
            messageId: messages.length - 1,
            swipeId: Array.isArray(messages.at(-1)?.swipes) && messages.at(-1).swipes.length > 0 && Number.isSafeInteger(messages.at(-1).swipe_id) ? messages.at(-1).swipe_id : null,
            historyFingerprint: fingerprintHistory(messages, messages.length - 1),
            world,
            previousRevisionId: current.history.kind === 'configured' ? current.history.history.baseline.revisionId : null,
        });
        return {
            history: {
                schemaVersion: HISTORY_POINTER_SCHEMA_VERSION,
                campaignId: current.campaign.campaignId,
                baseline: { revisionId: snapshot.revisionId, messageId: snapshot.messageId, swipeId: snapshot.swipeId },
                updatedAt: new Date().toISOString(),
            },
            stamp: { message: messages.at(-1), snapshot },
        };
    }, options);
}

/** Deletes the campaign, its associated world state and its history pointer; message snapshots of the deleted campaign become inert. */
export async function deleteCampaign(target, options = {}) {
    return persistSections(target, current => ({
        campaign: null,
        world: current.world?.kind === 'configured' ? null : undefined,
        history: current.history?.kind === 'configured' || current.history?.kind === 'invalid' ? null : undefined,
    }), options);
}

/** Historical tracking status for the current chat and campaign. */
export function historyStatus() {
    const context = getContext();
    const messages = Array.isArray(context.chat) ? context.chat : [];
    return evaluateHistory(messages, currentChat());
}

/** The full validated applicable snapshot for inspection or restoration, or null. */
export function applicableHistory() {
    const context = getContext();
    const view = currentChat();
    if (view.kind !== 'configured') return null;
    const messages = Array.isArray(context.chat) ? context.chat : [];
    return applicableSnapshot(messages, view.campaign.campaignId);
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

// Verified SillyTavern 1.19.1 prompt enums (script.js extension_prompt_types / extension_prompt_roles).
export const PROMPT_POSITION_IN_PROMPT = 0; // after the story string / character-scenario block
export const PROMPT_ROLE_SYSTEM = 0;
export const PROMPT_KEY = 'livingWorldsContext';

/** Read-only Dynamic Context preference; absent means disabled (default off on upgrade). */
export function getDynamicContext() {
    const context = getContext();
    return context.extensionSettings?.[SETTINGS_KEY]?.dynamicContext === true;
}

export function setDynamicContext(enabled) {
    const context = getContext();
    const settings = ensureSettings(context);
    if (settings.dynamicContext !== enabled) {
        settings.dynamicContext = enabled === true;
        context.saveSettingsDebounced();
    }
    return settings;
}

/** Verified generation lifecycle event: fires before slash processing, message removal and prompt assembly. */
export function onGenerationStarted(listener) {
    const { eventSource, eventTypes } = getContext();
    if (!eventSource?.on || !eventSource?.removeListener || !eventTypes?.GENERATION_STARTED) {
        throw new Error('Generation lifecycle APIs are unavailable.');
    }
    eventSource.on(eventTypes.GENERATION_STARTED, listener);
    return () => eventSource.removeListener(eventTypes.GENERATION_STARTED, listener);
}

/** Registers or clears (empty text) the extension-owned prompt block. Never lorebook-scanned. */
export function applyExtensionPrompt(text) {
    const context = getContext();
    if (typeof context.setExtensionPrompt !== 'function') {
        throw new Error('Extension prompt APIs are unavailable.');
    }
    context.setExtensionPrompt(PROMPT_KEY, String(text ?? ''), PROMPT_POSITION_IN_PROMPT, 0, false, PROMPT_ROLE_SYSTEM);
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

/** Verified message-history events that can change which recorded revision applies. */
export function onHistoryEvents(listener) {
    const { eventSource, eventTypes } = getContext();
    if (!eventSource?.on || !eventSource?.removeListener || !eventTypes?.MESSAGE_EDITED) {
        throw new Error('Message lifecycle APIs are unavailable.');
    }
    const events = [...new Set([
        eventTypes.MESSAGE_EDITED, eventTypes.MESSAGE_UPDATED, eventTypes.MESSAGE_DELETED,
        eventTypes.MESSAGE_SWIPED, eventTypes.MESSAGE_SWIPE_DELETED, eventTypes.MESSAGE_SENT, eventTypes.MESSAGE_RECEIVED,
    ].filter(name => typeof name === 'string'))];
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

export async function confirmBaselineEstablishment() {
    const context = getContext();
    const result = await context.callGenericPopup(
        'Establish a historical baseline? The current world state becomes the first recorded revision at the current message. Earlier messages will have no recorded history and cannot be restored.',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Establish Baseline', cancelButton: 'Cancel' },
    );
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}

export async function confirmOutdatedSave() {
    const context = getContext();
    const result = await context.callGenericPopup(
        'The current world state differs from the latest recorded revision for this conversation position. Saving records the current state as a new revision here and supersedes the recorded state. Continue?',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Save New Revision', cancelButton: 'Cancel' },
    );
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}

export async function confirmManualReconciliation() {
    const context = getContext();
    const result = await context.callGenericPopup(
        'Confirm manual reconciliation? The current world state is recorded as the new historical baseline at the current message. Reliable historical information before this point stays unavailable and will not be invented.',
        context.POPUP_TYPE.CONFIRM, '', { okButton: 'Confirm Reconciliation', cancelButton: 'Cancel' },
    );
    return result === getContext().POPUP_RESULT.AFFIRMATIVE;
}
