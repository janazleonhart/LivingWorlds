// Historical world-state snapshots. Full compact snapshots anchored to message history;
// application timestamps are not fictional time.
import { isRecord } from './campaign.js';
import { validateWorldState } from './world.js';

export const SNAPSHOT_SCHEMA_VERSION = 2;
export const HISTORY_POINTER_SCHEMA_VERSION = 1;
const HISTORY_KEYS = Object.freeze(['schemaVersion', 'campaignId', 'baseline', 'updatedAt']);
const BASELINE_KEYS = Object.freeze(['revisionId', 'messageId', 'swipeId']);
const SNAPSHOT_KEYS = Object.freeze(['schemaVersion', 'revisionId', 'previousRevisionId', 'campaignId', 'messageId', 'swipeId', 'historyFingerprint', 'world', 'recordedAt']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FINGERPRINT = /^[0-9a-f]{16}$/;

function isTimestamp(value) {
    return typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value))
        && new Date(value).toISOString() === value;
}

function newUuid() {
    if (typeof globalThis.crypto?.randomUUID !== 'function') throw new Error('Secure UUID creation is unavailable. Use localhost or HTTPS.');
    return globalThis.crypto.randomUUID();
}

/**
 * Non-cryptographic 53-bit fingerprint (cyrb53-style dual-lane roll) for change detection only.
 * It is NOT collision-proof: two different histories can produce the same value. A match is
 * therefore never sufficient on its own — identity is confirmed jointly with campaign identity,
 * message index, selected-alternative slot agreement and full snapshot validation. A collision
 * could only cause a false "consistent" verdict for an edited history, never data loss.
 */
export function hash53(text) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let index = 0; index < text.length; index++) {
        const ch = text.charCodeAt(index);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const high = (h2 >>> 0).toString(16).padStart(8, '0');
    const low = (h1 >>> 0).toString(16).padStart(8, '0');
    return high + low;
}

/**
 * Identity of one message for history purposes: narrative role and the SELECTED narrative text
 * only. Unselected alternatives are abandoned drafts, not history: adding, removing or reordering
 * them must not invalidate revisions recorded for the alternatives that remain. Which alternative
 * a revision belongs to is decided structurally by the swipe slot that holds it, not by this
 * fingerprint. Message extras are excluded entirely — they hold volatile rendering metadata,
 * other extensions' state and Living Worlds' own snapshots.
 */
function messageKey(message) {
    if (!isRecord(message)) return 'x';
    const role = message.is_user === true ? 'u' : message.is_system === true ? 's' : 'a';
    return [role, typeof message.mes === 'string' ? message.mes : ''].join('\u0001');
}

/**
 * Chained fingerprint of the message history up to and including `upTo`. Chain values are stable
 * for identical prefixes, so recorded revisions stay comparable across sessions.
 */
export function fingerprintHistory(messages, upTo) {
    let chain = '';
    const end = Math.min(Number.isSafeInteger(upTo) ? upTo : -1, Array.isArray(messages) ? messages.length - 1 : -1);
    for (let index = 0; index <= end; index++) {
        chain = hash53(`${chain}\u0002${messageKey(messages[index])}`);
    }
    return chain || hash53('');
}

/** Semantic comparison of two validated world-state records (or null). */
export function sameWorldState(left, right) {
    if (left === right) return true;
    if (!isRecord(left) || !isRecord(right)) return false;
    const leftValid = validateWorldState(left);
    const rightValid = validateWorldState(right);
    if (!leftValid.valid || !rightValid.valid) return false;
    if (left.clock.elapsedMinutes !== right.clock.elapsedMinutes) return false;
    const project = variables => JSON.stringify(variables.map(variable => [variable.id, variable.name, variable.description, variable.type, variable.value, variable.unit, variable.min, variable.max]));
    return project(left.variables) === project(right.variables);
}

export function validateSnapshot(value) {
    if (!isRecord(value)) return { valid: false, errors: ['A historical snapshot must be an object.'] };
    const errors = [];
    if (Object.keys(value).some(key => !SNAPSHOT_KEYS.includes(key))) errors.push('Unknown snapshot fields; stored data was preserved.');
    if (value.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) errors.push('Unsupported snapshot schema version; stored data was preserved.');
    if (typeof value.revisionId !== 'string' || !UUID.test(value.revisionId)) errors.push('Snapshot revision must be a version 4 UUID.');
    if (value.previousRevisionId !== null && (typeof value.previousRevisionId !== 'string' || !UUID.test(value.previousRevisionId))) {
        errors.push('The previous revision reference must be a version 4 UUID or null.');
    }
    if (typeof value.campaignId !== 'string' || !UUID.test(value.campaignId)) errors.push('A snapshot must reference a version 4 UUID campaign.');
    if (!Number.isSafeInteger(value.messageId) || value.messageId < 0) errors.push('Snapshot message position must be a non-negative safe integer.');
    if (value.swipeId !== null && (!Number.isSafeInteger(value.swipeId) || value.swipeId < 0)) errors.push('Snapshot swipe position must be a non-negative safe integer or null.');
    if (typeof value.historyFingerprint !== 'string' || !FINGERPRINT.test(value.historyFingerprint)) errors.push('Snapshot history fingerprint is malformed.');
    const world = validateWorldState(value.world);
    if (!world.valid) errors.push(...world.errors);
    if (!isTimestamp(value.recordedAt)) errors.push('Snapshot application timestamps must be UTC ISO timestamps.');
    return { valid: errors.length === 0, errors };
}

/** Builds an immutable full snapshot from the given world state. */
export function buildSnapshot({ campaignId, messageId, swipeId, historyFingerprint, world, previousRevisionId = null }) {
    const snapshot = {
        schemaVersion: SNAPSHOT_SCHEMA_VERSION,
        revisionId: newUuid(),
        previousRevisionId,
        campaignId,
        messageId,
        swipeId,
        historyFingerprint,
        world: structuredClone(world),
        recordedAt: new Date().toISOString(),
    };
    const check = validateSnapshot(snapshot);
    if (!check.valid) throw new Error(check.errors.join(' '));
    return snapshot;
}

/**
 * Reads the snapshot of a message's active extra without changing anything. For messages with
 * alternatives, the active record must also be the record of the currently selected swipe slot —
 * this is what keeps identical-text alternatives separate and makes a revision recorded on one
 * alternative unapplicable to another, regardless of numerical swipe indices.
 */
export function readMessageSnapshot(message) {
    const extra = isRecord(message) ? message.extra : null;
    if (!isRecord(extra) || !Object.hasOwn(extra, 'livingWorlds')) return { kind: 'none' };
    const check = validateSnapshot(extra.livingWorlds);
    if (!check.valid) return { kind: 'invalid', message: check.errors.join(' ') };
    const snapshot = structuredClone(extra.livingWorlds);
    if (Array.isArray(message.swipes) && message.swipes.length > 0 && Array.isArray(message.swipe_info)) {
        const slot = message.swipe_info[message.swipe_id];
        const slotRecord = isRecord(slot) && isRecord(slot.extra) ? slot.extra.livingWorlds : undefined;
        if (slotRecord === undefined || !validateSnapshot(slotRecord).valid
            || slotRecord.revisionId !== snapshot.revisionId) {
            return { kind: 'invalid', message: 'The active snapshot does not match the record of the selected alternative.' };
        }
    }
    return { kind: 'valid', snapshot };
}

export function validateHistoryPointer(value) {
    if (!isRecord(value)) return { valid: false, errors: ['Stored history must be an object.'] };
    const errors = [];
    if (Object.keys(value).some(key => !HISTORY_KEYS.includes(key))) errors.push('Unknown history fields; stored data was preserved.');
    if (value.schemaVersion !== HISTORY_POINTER_SCHEMA_VERSION) errors.push('Unsupported history schema version; stored data was preserved.');
    if (typeof value.campaignId !== 'string' || !UUID.test(value.campaignId)) errors.push('History must reference a version 4 UUID campaign.');
    if (!isRecord(value.baseline)) {
        errors.push('History baseline must be an object.');
    } else {
        if (Object.keys(value.baseline).some(key => !BASELINE_KEYS.includes(key))) errors.push('Unknown baseline fields; stored data was preserved.');
        if (typeof value.baseline.revisionId !== 'string' || !UUID.test(value.baseline.revisionId)) errors.push('Baseline revision must be a version 4 UUID.');
        if (!Number.isSafeInteger(value.baseline.messageId) || value.baseline.messageId < 0) errors.push('Baseline message position must be a non-negative safe integer.');
        if (value.baseline.swipeId !== null && (!Number.isSafeInteger(value.baseline.swipeId) || value.baseline.swipeId < 0)) errors.push('Baseline swipe position must be a non-negative safe integer or null.');
    }
    if (!isTimestamp(value.updatedAt)) errors.push('Application timestamps must be UTC ISO timestamps.');
    return { valid: errors.length === 0, errors };
}

/** Reads the history pointer of chat metadata without changing anything. */
export function readHistoryMetadata(metadata, campaignId) {
    if (!isRecord(metadata)) return { kind: 'none' };
    if (!Object.hasOwn(metadata, 'livingWorlds')) return { kind: 'none' };
    const namespace = metadata.livingWorlds;
    if (!isRecord(namespace) || !Object.hasOwn(namespace, 'history')) return { kind: 'none' };
    const check = validateHistoryPointer(namespace.history);
    if (!check.valid) return { kind: 'invalid', message: check.errors.join(' ') };
    if (namespace.history.campaignId !== campaignId) {
        return { kind: 'foreign', message: 'Stored history belongs to a different campaign.' };
    }
    return { kind: 'configured', history: structuredClone(namespace.history) };
}

/**
 * Single pass over the history chain; returns the latest snapshot that still validates. Which
 * alternative a revision belongs to is decided by the slot agreement inside readMessageSnapshot,
 * never by the numerical swipe index recorded at stamp time.
 */
function scanHistory(messages, campaignId, lastMessage) {
    let applicable = null;
    let chain = '';
    const list = Array.isArray(messages) ? messages : [];
    const end = Math.min(Number.isSafeInteger(lastMessage) ? lastMessage : -1, list.length - 1);
    for (let index = 0; index <= end; index++) {
        chain = hash53(`${chain}\u0002${messageKey(list[index])}`);
        const record = readMessageSnapshot(list[index]);
        if (record.kind !== 'valid') continue;
        const snapshot = record.snapshot;
        if (snapshot.campaignId !== campaignId) continue;
        if (snapshot.messageId !== index) continue;
        if (snapshot.historyFingerprint !== chain) continue;
        applicable = snapshot;
    }
    return applicable;
}

/**
 * Evaluates historical tracking for the current chat. `view` is the currentChat() result; its
 * campaign, world and history sections drive the outcome. Metadata caches are never trusted over
 * validated message records.
 */
export function evaluateHistory(messages, view) {
    const list = Array.isArray(messages) ? messages : [];
    const lastMessage = list.length - 1;
    if (view.kind !== 'configured') {
        return { kind: 'inactive', message: view.message, reason: null, lastMessage, baseline: null, revision: null };
    }
    if (view.world.kind !== 'configured') {
        return { kind: 'inactive', message: 'World state must be valid before history can be evaluated.', reason: null, lastMessage, baseline: null, revision: null };
    }
    const pointer = view.history;
    if (pointer.kind === 'none') {
        return { kind: 'untracked', message: 'Historical tracking is not established for this campaign.', reason: null, lastMessage, baseline: null, revision: null };
    }
    if (pointer.kind === 'foreign') {
        return { kind: 'foreign', message: pointer.message, reason: 'Establishing a baseline replaces stored history belonging to another campaign.', lastMessage, baseline: null, revision: null };
    }
    if (pointer.kind === 'invalid') {
        return {
            kind: 'unresolved',
            message: `Stored history is malformed: ${pointer.message}`,
            reason: 'Confirm manual reconciliation to record the current state as the start of reliable tracking.',
            lastMessage,
            baseline: null,
            revision: null,
        };
    }
    const applicable = scanHistory(list, view.campaign.campaignId, lastMessage);
    if (applicable === null) {
        const baselineMessage = pointer.history.baseline.messageId;
        const reason = lastMessage < 0 || baselineMessage > lastMessage
            ? `Historical tracking began at message ${baselineMessage}, which is not part of this conversation.`
            : 'No valid recorded revision survives at or before the current position.';
        return {
            kind: 'unresolved',
            message: 'Historical tracking is active but no valid revision applies to the current conversation position.',
            reason,
            lastMessage,
            baseline: pointer.history.baseline,
            revision: null,
        };
    }
    const consistent = sameWorldState(view.world.world, applicable.world);
    return {
        kind: consistent ? 'current' : 'outdated',
        message: consistent
            ? `History is consistent. The authoritative revision was recorded at message ${applicable.messageId}.`
            : `Current world state differs from the recorded revision at message ${applicable.messageId}.`,
        reason: consistent ? null : 'History changed after this state was recorded. Reconcile to restore the recorded state, or save to record the current state at this position.',
        lastMessage,
        baseline: pointer.history.baseline,
        revision: {
            revisionId: applicable.revisionId,
            previousRevisionId: applicable.previousRevisionId,
            messageId: applicable.messageId,
            swipeId: applicable.swipeId,
            recordedAt: applicable.recordedAt,
        },
    };
}

/** Finds a revision by id across active records and every swipe slot up to a message position. */
function findRevision(messages, revisionId, limit) {
    const list = Array.isArray(messages) ? messages : [];
    const end = Math.min(Number.isSafeInteger(limit) ? limit : list.length - 1, list.length - 1);
    for (let index = 0; index <= end; index++) {
        const message = list[index];
        const extra = isRecord(message) ? message.extra : null;
        const active = isRecord(extra) ? extra.livingWorlds : undefined;
        if (isRecord(active) && active.revisionId === revisionId) return { revision: active, messageId: index };
        if (Array.isArray(message?.swipe_info)) {
            for (let slot = 0; slot < message.swipe_info.length; slot++) {
                const slotExtra = isRecord(message.swipe_info[slot]) ? message.swipe_info[slot].extra : null;
                const record = isRecord(slotExtra) ? slotExtra.livingWorlds : undefined;
                if (isRecord(record) && record.revisionId === revisionId) return { revision: record, messageId: index };
            }
        }
    }
    return null;
}

/**
 * Verifies that the currently selected conversation still passes through the state lineage the
 * revision was recorded on. Narrative fingerprints cannot detect an identical-text alternative
 * switch at an earlier position whose slot carries a different recorded state; the recorded
 * previousRevisionId chain can. Overwritten same-position ancestors (ordinary re-saves) simply end
 * the walk, while every valid active record before the revision must still belong to the chain.
 */
export function lineageConsistent(messages, revision) {
    if (!validateSnapshot(revision).valid) return false;
    const ancestorIds = new Set();
    const walked = new Set([revision.revisionId]);
    let current = revision;
    while (current.previousRevisionId !== null && current.previousRevisionId !== undefined) {
        const ancestorId = current.previousRevisionId;
        if (walked.has(ancestorId)) return false;
        walked.add(ancestorId);
        ancestorIds.add(ancestorId);
        const found = findRevision(messages, ancestorId, current.messageId);
        if (!found) break;
        if (found.messageId > current.messageId) return false;
        if (!validateSnapshot(found.revision).valid) return false;
        current = found.revision;
    }
    const list = Array.isArray(messages) ? messages : [];
    const lastChecked = Number.isSafeInteger(revision.messageId) ? revision.messageId : 0;
    for (let index = 0; index < lastChecked && index < list.length; index++) {
        const record = readMessageSnapshot(list[index]);
        if (record.kind !== 'valid') continue;
        if (!ancestorIds.has(record.snapshot.revisionId)) return false;
    }
    return true;
}

/** The full applicable snapshot for inspection, restoration or a bounded generation boundary. */
export function applicableSnapshot(messages, campaignId, upTo = null) {
    if (typeof campaignId !== 'string') return null;
    const list = Array.isArray(messages) ? messages : [];
    const last = upTo === null || !Number.isSafeInteger(upTo) ? list.length - 1 : upTo;
    return scanHistory(list, campaignId, last);
}

/** Prepares the snapshot stamp for an accepted world-state save at the current position. */
export function prepareStamp({ messages, campaignId, world, pointer, previousRevisionId = null }) {
    const list = Array.isArray(messages) ? messages : [];
    if (pointer.kind === 'none' || pointer.kind === 'foreign') return null;
    if (pointer.kind !== 'configured') throw new Error('Stored history is malformed; resolve the historical inconsistency before saving.');
    const lastMessage = list.length - 1;
    if (lastMessage < 0) return null;
    const message = list[lastMessage];
    if (!isRecord(message)) throw new Error('The last conversation message is malformed; the save was cancelled.');
    const swipeId = Array.isArray(message.swipes) && message.swipes.length > 0 && Number.isSafeInteger(message.swipe_id) ? message.swipe_id : null;
    const applicable = scanHistory(list, campaignId, lastMessage);
    if (applicable === null) throw new Error('No valid recorded revision applies to this conversation position. Resolve the historical inconsistency before saving.');
    const snapshot = buildSnapshot({
        campaignId,
        messageId: lastMessage,
        swipeId,
        historyFingerprint: fingerprintHistory(list, lastMessage),
        world,
        previousRevisionId: previousRevisionId ?? applicable.revisionId,
    });
    return { message, snapshot, swipeId };
}
