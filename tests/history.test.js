import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import {
    applicableSnapshot, buildSnapshot, evaluateHistory, fingerprintHistory, hash53, lineageConsistent,
    prepareStamp, readHistoryMetadata, readMessageSnapshot, sameWorldState, validateHistoryPointer, validateSnapshot,
} from '../src/history.js';
import {
    currentChat, historyStatus, applicableHistory, persistCampaign, persistWorldState,
    establishHistoryBaseline, reconcileHistoryBaseline, deleteCampaign,
} from '../src/integration.js';
import { createCampaign, editCampaign } from '../src/campaign.js';
import { buildWorldState, createClock, advanceClock } from '../src/world.js';
import { createHost, fields } from './synthetic-host.js';

const originalHost = globalThis.SillyTavern;
afterEach(() => {
    if (originalHost === undefined) delete globalThis.SillyTavern;
    else globalThis.SillyTavern = originalHost;
});
function setup() {
    const host = createHost();
    globalThis.SillyTavern = host;
    return { host, options: { loadSaver: async () => host.saveChat } };
}
const message = (text, { is_user = false } = {}) => ({ mes: text, is_user, is_system: false, extra: {} });
function campaignFixture(name = 'Synthetic expedition') {
    return createCampaign({ enabled: true, name, description: '', playerCharacter: '', startingLocation: '', rules: '' });
}
function worldAt(campaign, minutes, variables = []) {
    return buildWorldState(null, campaign.campaignId, { clock: { elapsedMinutes: minutes }, variables });
}
const lastStamp = (host, id = 'A') => host.threads.get(id).at(-1)?.extra?.livingWorlds;

// --- Fingerprint and identity ---

test('history fingerprints are deterministic and sensitive to narrative content', () => {
    const messages = [message('Hello'), message('Hi there', { is_user: true })];
    assert.equal(fingerprintHistory(messages, 1), fingerprintHistory(structuredClone(messages), 1));
    assert.notEqual(fingerprintHistory(messages, 1), fingerprintHistory([...messages, message('More')], 2));
    const edited = structuredClone(messages);
    edited[0].mes = 'Changed';
    assert.notEqual(fingerprintHistory(messages, 1), fingerprintHistory(edited, 1));
    assert.equal(hash53('abc'), hash53('abc'));
    assert.notEqual(hash53('abc'), hash53('abd'));
});

test('identical swipe texts share one narrative fingerprint; alternatives are separated by their slots', () => {
    const a = message('Choose a path');
    a.swipes = ['Choose a path', 'Choose a path'];
    a.swipe_info = [{ extra: {} }, { extra: {} }];
    a.swipe_id = 0;
    const b = structuredClone(a);
    b.swipe_id = 1;
    // Unselected alternatives are not history: the fingerprint covers the selected narrative only.
    assert.equal(fingerprintHistory([a], 0), fingerprintHistory([b], 0));
    // Alternative identity is structural: each swipe slot holds its own record, so identical texts
    // still never cross-inherit revisions (covered behaviourally by the regression tests below).
});

test('fingerprints exclude volatile extras and cover the whole preceding history', () => {
    const plain = [message('One'), message('Two', { is_user: true })];
    const decorated = structuredClone(plain);
    decorated[1].extra = { token_count: 42, rendering: 'volatile', livingWorlds: 'ignored' };
    assert.equal(fingerprintHistory(plain, 1), fingerprintHistory(decorated, 1));
    const longer = [...plain, message('Three'), message('Four'), message('Five'), message('Six')];
    const changedStart = structuredClone(longer);
    changedStart[0].mes = 'Rewritten';
    assert.notEqual(fingerprintHistory(longer, 5), fingerprintHistory(changedStart, 5));
    assert.notEqual(fingerprintHistory(longer, 1), fingerprintHistory(changedStart, 1));
});

// --- Snapshot model ---

test('snapshot validation accepts built records and rejects malformed ones', () => {
    const world = { schemaVersion: 1, campaignId: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', clock: { elapsedMinutes: 5 }, variables: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const snapshot = buildSnapshot({
        campaignId: world.campaignId, messageId: 2, swipeId: null,
        historyFingerprint: fingerprintHistory([message('a')], 0), world,
    });
    assert.equal(validateSnapshot(snapshot).valid, true);
    assert.equal(snapshot.previousRevisionId, null);
    for (const patch of [{ schemaVersion: 1 }, { schemaVersion: 3 }, { revisionId: 'x' }, { previousRevisionId: 'x' }, { campaignId: 'x' },
        { messageId: -1 }, { messageId: 1.5 }, { swipeId: -1 }, { historyFingerprint: 'xyz' },
        { world: { ...world, clock: { elapsedMinutes: -1 } } }, { recordedAt: 'yesterday' }, { unknown: 1 }]) {
        assert.equal(validateSnapshot({ ...snapshot, ...patch }).valid, false, Object.keys(patch)[0]);
    }
    assert.equal(validateSnapshot({ ...snapshot, swipeId: 1 }).valid, true);
    assert.equal(validateSnapshot(null).valid, false);
    assert.equal(validateHistoryPointer({ ...snapshot }).valid, false);
});

test('snapshots hold independent copies that never change with current state', () => {
    const world = { schemaVersion: 1, campaignId: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', clock: { elapsedMinutes: 5 }, variables: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const snapshot = buildSnapshot({
        campaignId: world.campaignId, messageId: 0, swipeId: null,
        historyFingerprint: fingerprintHistory([], -1), world,
    });
    world.clock.elapsedMinutes = 999;
    assert.equal(snapshot.world.clock.elapsedMinutes, 5);
    const record = readMessageSnapshot({ extra: { livingWorlds: snapshot } });
    record.snapshot.world.clock.elapsedMinutes = 777;
    assert.equal(snapshot.world.clock.elapsedMinutes, 5);
});

test('message snapshot reading distinguishes absent, malformed and valid records', () => {
    assert.equal(readMessageSnapshot({}).kind, 'none');
    assert.equal(readMessageSnapshot({ extra: {} }).kind, 'none');
    assert.equal(readMessageSnapshot({ extra: { livingWorlds: { schemaVersion: 9 } } }).kind, 'invalid');
    const world = { schemaVersion: 1, campaignId: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', clock: { elapsedMinutes: 0 }, variables: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const snapshot = buildSnapshot({ campaignId: world.campaignId, messageId: 0, swipeId: null, historyFingerprint: fingerprintHistory([], -1), world });
    assert.equal(readMessageSnapshot({ extra: { livingWorlds: snapshot } }).kind, 'valid');
    assert.equal(readMessageSnapshot(null).kind, 'none');
});

test('history pointer reading distinguishes absent, valid, foreign and malformed records', () => {
    assert.equal(readHistoryMetadata({}, '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f').kind, 'none');
    const pointer = {
        schemaVersion: 1,
        campaignId: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f',
        baseline: { revisionId: '1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', messageId: 3, swipeId: null },
        updatedAt: '2026-01-01T00:00:00.000Z',
    };
    assert.equal(readHistoryMetadata({ livingWorlds: { history: pointer } }, pointer.campaignId).kind, 'configured');
    assert.equal(readHistoryMetadata({ livingWorlds: { history: pointer } }, '2e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f').kind, 'foreign');
    assert.equal(readHistoryMetadata({ livingWorlds: { history: { ...pointer, baseline: null } } }, pointer.campaignId).kind, 'invalid');
    assert.equal(readHistoryMetadata({ livingWorlds: null }, pointer.campaignId).kind, 'none');
});

test('world-state comparison is semantic, covering clock, values, names and bounds', () => {
    const world = { schemaVersion: 1, campaignId: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', clock: { elapsedMinutes: 5 }, variables: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const variables = [{ id: '1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', name: 'Gold', description: '', type: 'integer', value: 10, unit: '', min: null, max: null }];
    const withVariable = { ...world, variables };
    assert.equal(sameWorldState(world, structuredClone(world)), true);
    assert.equal(sameWorldState(world, withVariable), false);
    assert.equal(sameWorldState(withVariable, { ...withVariable, clock: { elapsedMinutes: 6 } }), false);
    assert.equal(sameWorldState(withVariable, { ...withVariable, variables: [{ ...variables[0], value: 11 }] }), false);
    assert.equal(sameWorldState(withVariable, { ...withVariable, variables: [{ ...variables[0], name: 'Wealth' }] }), false);
    assert.equal(sameWorldState(withVariable, { ...withVariable, updatedAt: '2026-02-01T00:00:00.000Z' }), true);
    assert.equal(sameWorldState(null, world), false);
});

// --- Status evaluation ---

test('history status reports inactive, untracked and foreign campaigns', () => {
    const view = { kind: 'empty', message: 'This chat has no campaign.', world: { kind: 'none' }, history: { kind: 'none' } };
    assert.equal(evaluateHistory([message('a')], view).kind, 'inactive');
    const configured = { kind: 'configured', campaign: { enabled: true, campaignId: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f' }, world: { kind: 'none' }, history: { kind: 'none' } };
    assert.equal(evaluateHistory([message('a')], configured).kind, 'inactive');
    const tracked = { ...configured, world: { kind: 'configured', world: worldAt({ campaignId: configured.campaign.campaignId }, 0) } };
    assert.equal(evaluateHistory([], tracked).kind, 'untracked');
    assert.equal(evaluateHistory([message('a')], { ...tracked, history: { kind: 'foreign', message: 'Stored history belongs to a different campaign.' } }).kind, 'foreign');
    assert.equal(evaluateHistory([message('a')], { ...tracked, history: { kind: 'invalid', message: 'bad' } }).kind, 'unresolved');
});

// --- Persistence ---

test('legacy alpha.3 campaigns save world state without snapshots', async () => {
    const { host, options } = setup();
    host.sendMessage('A', 'Intro', { is_user: true });
    const campaign = campaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    assert.equal(host.saved.get('A').livingWorlds.history, undefined);
    assert.equal(host.savedMessages.get('A')[0].extra.livingWorlds, undefined);
    assert.equal(historyStatus().kind, 'untracked');
});

test('baseline establishment requires eligible messages and valid world state', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Only', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await assert.rejects(establishHistoryBaseline(currentChat().target, options), /Valid world state/);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    host.threads.set('A', []);
    await assert.rejects(establishHistoryBaseline(currentChat().target, options), /no eligible messages/);
});

test('baseline establishment is explicit, anchored to the last message and preserves everything else', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    host.chats.get('A').livingWorlds.reserved = 'keep';
    host.threads.get('A')[1].extra.image = 'synthetic.png';
    const before = JSON.stringify(host.threads.get('A')[0]);
    await establishHistoryBaseline(currentChat().target, options);
    const pointer = host.saved.get('A').livingWorlds.history;
    assert.equal(pointer.campaignId, campaign.campaignId);
    assert.equal(pointer.baseline.messageId, 1);
    const stamp = host.threads.get('A')[1].extra.livingWorlds;
    assert.equal(stamp.messageId, 1);
    assert.equal(stamp.campaignId, campaign.campaignId);
    assert.equal(stamp.world.clock.elapsedMinutes, 60);
    assert.equal(host.threads.get('A')[1].extra.image, 'synthetic.png');
    assert.equal(JSON.stringify(host.threads.get('A')[0]), before);
    assert.equal(host.saved.get('A').livingWorlds.reserved, 'keep');
    assert.equal(host.saved.get('A').livingWorlds.campaign.name, 'Synthetic expedition');
    const status = historyStatus();
    assert.equal(status.kind, 'current');
    assert.equal(status.baseline.messageId, 1);
    assert.equal(applicableHistory().messageId, 1);
    await assert.rejects(establishHistoryBaseline(currentChat().target, options), /already established/);
});

test('tracked saves stamp the active swipe record and re-saves replace without competing revisions', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    host.sendMessage('A', 'The choice');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const baselineRevision = host.threads.get('A')[2].extra.livingWorlds.revisionId;
    host.sendMessage('A', 'Continued');
    host.addSwipe('A', 3, 'Regenerated continuation');
    let world = worldAt(campaign, 120);
    await persistWorldState(currentChat().target, world, options);
    const first = host.threads.get('A')[3].extra.livingWorlds;
    assert.equal(first.messageId, 3);
    assert.equal(first.swipeId, 1);
    assert.equal(first.previousRevisionId, baselineRevision);
    assert.equal(host.threads.get('A')[3].swipe_info[1].extra.livingWorlds.revisionId, first.revisionId);
    world = buildWorldState(world, campaign.campaignId, { clock: advanceClock(world.clock, 60), variables: [] });
    await persistWorldState(currentChat().target, world, options);
    const second = host.threads.get('A')[3].extra.livingWorlds;
    assert.notEqual(second.revisionId, first.revisionId);
    assert.equal(second.previousRevisionId, first.revisionId);
    assert.equal(historyStatus().kind, 'current');
    assert.equal(historyStatus().revision.revisionId, second.revisionId);
    // Unchanged saves create no duplicate revision (the save itself remains the caller's choice).
    await persistWorldState(currentChat().target, world, options);
    assert.equal(host.threads.get('A')[3].extra.livingWorlds.revisionId, second.revisionId);
    // Switching to the unrecorded original swipe falls back to the earlier revision.
    host.selectSwipe('A', 3, 0);
    const fallback = historyStatus();
    assert.equal(fallback.kind, 'outdated');
    assert.equal(fallback.revision.messageId, 2);
    host.selectSwipe('A', 3, 1);
    assert.equal(historyStatus().kind, 'current');
    assert.equal(host.threads.get('A')[3].extra.livingWorlds.revisionId, second.revisionId);
});

test('reconciliation restores the recorded revision without stamping a duplicate', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.threads.get('A')[1].mes = 'Rewritten reply';
    assert.equal(historyStatus().kind, 'unresolved');
    await assert.rejects(persistWorldState(currentChat().target, worldAt(campaign, 90), options), /Resolve the historical inconsistency/);
    host.threads.get('A')[1].mes = 'Reply';
    assert.equal(historyStatus().kind, 'current');
    host.sendMessage('A', 'More');
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    assert.equal(historyStatus().revision.messageId, 2);
    host.threads.get('A')[2].mes = 'Changed continuation';
    const outdated = historyStatus();
    assert.equal(outdated.kind, 'outdated');
    assert.equal(outdated.revision.messageId, 1);
    const recorded = applicableHistory();
    const staleStamp = JSON.stringify(host.threads.get('A')[2].extra.livingWorlds);
    await persistWorldState(currentChat().target, recorded.world, { ...options, stamp: false });
    assert.equal(historyStatus().kind, 'current');
    assert.equal(JSON.parse(JSON.stringify(host.saved.get('A').livingWorlds.world)).clock.elapsedMinutes, 60);
    // Restoration writes no new revision: the invalidated stamp stays untouched in the extras.
    assert.equal(JSON.stringify(host.threads.get('A')[2].extra.livingWorlds), staleStamp);
    assert.notEqual(JSON.parse(staleStamp).revisionId, applicableHistory().revisionId);
});

test('deleting the last message removes its revision and the earlier one applies', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.sendMessage('A', 'More');
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    assert.equal(historyStatus().revision.messageId, 2);
    host.deleteMessage('A', 2);
    const status = historyStatus();
    assert.equal(status.kind, 'outdated');
    assert.equal(status.revision.messageId, 1);
    await persistWorldState(currentChat().target, applicableHistory().world, { ...options, stamp: false });
    assert.equal(historyStatus().kind, 'current');
    assert.equal(JSON.parse(JSON.stringify(host.saved.get('A').livingWorlds.world)).clock.elapsedMinutes, 60);
});

test('deleting an earlier message invalidates shifted revisions until manual reconciliation', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Second');
    host.sendMessage('A', 'Third');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    assert.equal(historyStatus().baseline.messageId, 2);
    host.deleteMessage('A', 1);
    const status = historyStatus();
    assert.equal(status.kind, 'unresolved');
    assert.equal(status.baseline.messageId, 2);
    await reconcileHistoryBaseline(currentChat().target, options);
    const recovered = historyStatus();
    assert.equal(recovered.kind, 'current');
    assert.equal(recovered.baseline.messageId, 1);
    assert.equal(lastStamp(host).world.clock.elapsedMinutes, 120);
});

test('earlier player and assistant message edits invalidate dependent revisions', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Player line', { is_user: true });
    host.sendMessage('A', 'Assistant line');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.editMessage('A', 0, 'Player line rewritten');
    assert.equal(historyStatus().kind, 'unresolved');
    host.editMessage('A', 0, 'Player line');
    assert.equal(historyStatus().kind, 'current');
    host.editMessage('A', 1, 'Assistant line rewritten');
    assert.equal(historyStatus().kind, 'unresolved');
    await reconcileHistoryBaseline(currentChat().target, options);
    assert.equal(historyStatus().kind, 'current');
});

test('swipe-specific state follows the selected alternative and identical texts stay distinct', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    host.sendMessage('A', 'The choice');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const baselineRevision = host.threads.get('A')[2].extra.livingWorlds.revisionId;
    // Regenerating the recorded message hides its revision while the new alternative is selected;
    // the pre-swipe revision itself stays valid for the original alternative.
    host.addSwipe('A', 2, 'The choice');
    assert.equal(historyStatus().kind, 'unresolved');
    await reconcileHistoryBaseline(currentChat().target, options);
    assert.equal(historyStatus().kind, 'current');
    assert.equal(lastStamp(host).swipeId, 1);
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    const swipeSnapshot = lastStamp(host);
    assert.equal(swipeSnapshot.swipeId, 1);
    // Returning to the original alternative restores its own recorded revision.
    host.selectSwipe('A', 2, 0);
    const original = historyStatus();
    assert.equal(original.kind, 'outdated');
    assert.equal(original.revision.revisionId, baselineRevision);
    await persistWorldState(currentChat().target, applicableHistory().world, { ...options, stamp: false });
    assert.equal(historyStatus().kind, 'current');
    host.selectSwipe('A', 2, 1);
    const alternative = historyStatus();
    assert.equal(alternative.kind, 'outdated');
    assert.equal(alternative.revision.revisionId, swipeSnapshot.revisionId);
    assert.equal(historyStatus().revision.revisionId, swipeSnapshot.revisionId);
});

test('deleting the active swipe invalidates its revision by index change and falls back safely', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    host.sendMessage('A', 'Fork point');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.sendMessage('A', 'Continued');
    host.addSwipe('A', 3, 'First alternative');
    host.addSwipe('A', 3, 'Second alternative');
    assert.equal(historyStatus().kind, 'current');
    await persistWorldState(currentChat().target, worldAt(campaign, 180), options);
    assert.equal(historyStatus().kind, 'current');
    host.deleteSwipe('A', 3, 2);
    const status = historyStatus();
    assert.equal(status.kind, 'outdated');
    assert.equal(status.revision.messageId, 2);
    assert.equal(host.threads.get('A')[3].extra.livingWorlds, undefined);
});

test('regeneration leaves state untouched and creates no writes or duplicate revisions', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    host.sendMessage('A', 'Fork point');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const writes = host.writes.length;
    host.sendMessage('A', 'Continued');
    host.addSwipe('A', 3, 'Regenerated continuation');
    assert.equal(host.writes.length, writes);
    const status = historyStatus();
    assert.equal(status.kind, 'current');
    assert.equal(status.revision.messageId, 2);
    await persistWorldState(currentChat().target, worldAt(campaign, 90), options);
    assert.equal(lastStamp(host).swipeId, 1);
    assert.equal(historyStatus().kind, 'current');
});

test('branches from a recorded position exclude later state and progress independently', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    host.sendMessage('A', 'Fork point');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.sendMessage('A', 'Later');
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    host.setMessages('Branch', structuredClone(host.threads.get('A').slice(0, 3)));
    host.chats.set('Branch', { ...JSON.parse(JSON.stringify(host.saved.get('A'))), integrity: 'synthetic-branch', main_chat: 'A' });
    host.switchChat('Branch');
    const status = historyStatus();
    assert.equal(status.kind, 'outdated');
    assert.equal(status.revision.messageId, 2);
    await persistWorldState(currentChat().target, applicableHistory().world, { ...options, stamp: false });
    assert.equal(historyStatus().kind, 'current');
    assert.equal(historyStatus().revision.revisionId, host.threads.get('Branch')[2].extra.livingWorlds.revisionId);
    await persistWorldState(currentChat().target, worldAt(campaign, 200), options);
    assert.equal(lastStamp(host, 'Branch').messageId, 2);
    host.switchChat('A');
    assert.equal(historyStatus().kind, 'current');
    assert.equal(historyStatus().revision.messageId, 3);
    assert.equal(JSON.parse(JSON.stringify(host.saved.get('A').livingWorlds.world)).clock.elapsedMinutes, 120);
    assert.equal(JSON.parse(JSON.stringify(host.threads.get('A')[2].extra.livingWorlds.world)).clock.elapsedMinutes, 60);
});

test('branching before the baseline reports unresolved history and manual reconciliation re-anchors', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.setMessages('Early', structuredClone(host.threads.get('A').slice(0, 1)));
    host.chats.set('Early', { ...JSON.parse(JSON.stringify(host.saved.get('A'))), integrity: 'synthetic-early', main_chat: 'A' });
    host.switchChat('Early');
    const status = historyStatus();
    assert.equal(status.kind, 'unresolved');
    assert.match(status.reason, /message 1, which is not part of this conversation/);
    await assert.rejects(persistWorldState(currentChat().target, worldAt(campaign, 10), options), /Resolve the historical inconsistency/);
    await reconcileHistoryBaseline(currentChat().target, options);
    assert.equal(historyStatus().kind, 'current');
    assert.equal(historyStatus().baseline.messageId, 0);
    host.switchChat('A');
    assert.equal(historyStatus().kind, 'current');
    assert.equal(historyStatus().baseline.messageId, 1);
});

test('campaign deletion clears the pointer and replacement campaigns never inherit snapshots', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    await deleteCampaign(currentChat().target, options);
    assert.equal(host.saved.get('A').livingWorlds.history, undefined);
    const replacement = campaignFixture('Replacement');
    await persistCampaign(currentChat().target, replacement, options);
    await persistWorldState(currentChat().target, worldAt(replacement, 30), options);
    assert.equal(historyStatus().kind, 'untracked');
    assert.notEqual(host.threads.get('A')[0].extra.livingWorlds, undefined);
    await establishHistoryBaseline(currentChat().target, options);
    assert.equal(historyStatus().kind, 'current');
    assert.notEqual(applicableHistory().campaignId, campaign.campaignId);
});

test('stale chat switches and lifecycle cancellation reject tracked saves before mutation', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    let resolve;
    const saving = persistWorldState(currentChat().target, worldAt(campaign, 120), {
        loadSaver: () => new Promise(done => { resolve = done; }),
    });
    host.switchChat('B');
    resolve(host.saveChat);
    await assert.rejects(saving, /changed/);
    assert.equal(host.writes.length, 3);
    assert.equal(host.threads.get('A').at(-1).extra.livingWorlds.messageId, 0);
    await assert.rejects(persistWorldState(currentChat().target, worldAt(campaign, 120), { ...options, active: () => false }), /changed/);
});

test('history persistence shares the lock and failed saves leave prior revisions intact', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    let release;
    host.finishSave = () => new Promise(done => { release = done; });
    const saving = persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    await new Promise(resolve => setTimeout(resolve, 0));
    await assert.rejects(establishHistoryBaseline(currentChat().target, options), /pending/);
    host.switchChat('B');
    release();
    await saving;
    host.finishSave = () => new Promise((_, reject) => reject(new Error('Synthetic save failure')));
    host.switchChat('A');
    const failing = persistWorldState(currentChat().target, worldAt(campaign, 150), options);
    await assert.rejects(failing, /Synthetic save failure/);
    host.finishSave = async () => {};
    // A failed save leaves the in-memory revision applied (documented limitation): the stamp and
    // world key agree in memory while disk still holds the previous revision.
    assert.equal(lastStamp(host).world.clock.elapsedMinutes, 150);
    assert.equal(historyStatus().kind, 'current');
    host.reload();
    // The interrupted 120-save completed for chat A before the switch, so the saved revision wins.
    assert.equal(lastStamp(host).world.clock.elapsedMinutes, 120);
    assert.equal(historyStatus().kind, 'current');
});

test('repeated history events and idempotent evaluation change nothing', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const writes = host.writes.length;
    for (let index = 0; index < 3; index++) {
        host.editMessage('A', 0, 'Intro');
        assert.equal(historyStatus().kind, 'current');
    }
    assert.equal(host.writes.length, writes);
    host.editMessage('A', 0, 'Intro rewritten');
    host.editMessage('A', 0, 'Intro');
    assert.equal(historyStatus().kind, 'current');
    assert.equal(host.writes.length, writes);
});

test('alpha.3 campaign configuration saves never touch history or message extras', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const pointer = JSON.stringify(host.saved.get('A').livingWorlds.history);
    const extras = JSON.stringify(host.threads.get('A').map(entry => entry.extra));
    await persistCampaign(currentChat().target, editCampaign(campaign, { ...fields('Renamed'), enabled: true }), options);
    assert.equal(JSON.stringify(host.saved.get('A').livingWorlds.history), pointer);
    assert.equal(JSON.stringify(host.threads.get('A').map(entry => entry.extra)), extras);
});

// --- Historical identity regression tests (alpha.4 review) ---
test('investigation: an identical-text alternative switch leaves a later revision applicable despite divergent state lineage', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Continue');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    // Give the message an identical-text alternative and record a different state on it.
    host.addSwipe('A', 1, 'Continue');
    await reconcileHistoryBaseline(currentChat().target, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 90), options);
    const lineageRevision = host.threads.get('A')[1].swipe_info[1].extra.livingWorlds;
    assert.equal(lineageRevision.world.clock.elapsedMinutes, 90);
    // Continue the timeline on that alternative and record a later revision.
    host.sendMessage('A', 'Next scene');
    await persistWorldState(currentChat().target, worldAt(campaign, 150), options);
    const laterRevision = host.threads.get('A')[2].extra.livingWorlds;
    assert.equal(laterRevision.previousRevisionId, lineageRevision.revisionId);
    // Switch the earlier message to the original alternative: identical text, different recorded state.
    host.selectSwipe('A', 1, 0);
    const status = historyStatus();
    // Documented finding: the narrative fingerprint is unchanged, so the later revision remains
    // applicable even though the selected earlier alternative now records a different state.
    assert.equal(status.kind, 'current');
    assert.equal(status.revision.revisionId, laterRevision.revisionId);
    // The lineage check must recognise the divergence: the selected earlier alternative is not on
    // the later revision's recorded chain.
    assert.equal(lineageConsistent(host.threads.get('A'), laterRevision), false);
    host.selectSwipe('A', 1, 1);
    assert.equal(lineageConsistent(host.threads.get('A'), laterRevision), true);
});

test('regression: a recorded alternative keeps its revision across generating and selecting others', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Fork point');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const revisionA = host.threads.get('A')[1].extra.livingWorlds.revisionId;
    // Generating an unrelated alternative must not invalidate the recorded one.
    host.addSwipe('A', 1, 'Alternative response');
    host.selectSwipe('A', 1, 0);
    const returned = historyStatus();
    assert.equal(returned.kind, 'current');
    assert.equal(returned.revision.revisionId, revisionA);
    // Record a different revision for the new alternative, then return to the first again.
    host.selectSwipe('A', 1, 1);
    await reconcileHistoryBaseline(currentChat().target, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    const revisionB = host.threads.get('A')[1].swipe_info[1].extra.livingWorlds.revisionId;
    assert.notEqual(revisionB, revisionA);
    host.selectSwipe('A', 1, 0);
    const backToA = historyStatus();
    assert.equal(backToA.kind, 'outdated');
    assert.equal(backToA.revision.revisionId, revisionA);
    await persistWorldState(currentChat().target, applicableHistory().world, { ...options, stamp: false });
    assert.equal(historyStatus().kind, 'current');
    assert.equal(historyStatus().revision.revisionId, revisionA);
});

test('regression: deleting an unrelated alternative preserves surviving identities across index changes', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Fork point');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const baselineRevision = host.threads.get('A')[1].extra.livingWorlds.revisionId;
    host.sendMessage('A', 'Continued');
    host.addSwipe('A', 2, 'Second alternative');
    host.addSwipe('A', 2, 'Third alternative');
    assert.equal(historyStatus().kind, 'current');
    await persistWorldState(currentChat().target, worldAt(campaign, 180), options);
    const thirdRevision = host.threads.get('A')[2].extra.livingWorlds.revisionId;
    // Delete the unrelated, unrecorded middle alternative; the recorded one shifts index.
    host.deleteSwipe('A', 2, 1);
    const status = historyStatus();
    assert.equal(status.kind, 'current');
    assert.equal(status.revision.revisionId, thirdRevision);
    // The original alternative retains its own baseline identity after the index shift.
    host.selectSwipe('A', 2, 0);
    const fork = historyStatus();
    assert.equal(fork.kind, 'outdated');
    assert.equal(fork.revision.revisionId, baselineRevision);
});

test('regression: identical-text alternatives keep separate revisions without cross-inheritance', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'The same text');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const baselineRevision = host.threads.get('A')[1].extra.livingWorlds.revisionId;
    host.addSwipe('A', 1, 'The same text');
    host.selectSwipe('A', 1, 0);
    assert.equal(historyStatus().revision.revisionId, baselineRevision);
    host.selectSwipe('A', 1, 1);
    await reconcileHistoryBaseline(currentChat().target, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 120), options);
    const secondRevision = host.threads.get('A')[1].swipe_info[1].extra.livingWorlds.revisionId;
    assert.notEqual(secondRevision, baselineRevision);
    // Each alternative applies only its own revision, never the other's.
    host.selectSwipe('A', 1, 0);
    assert.equal(historyStatus().revision.revisionId, baselineRevision);
    host.selectSwipe('A', 1, 1);
    assert.equal(historyStatus().revision.revisionId, secondRevision);
});

test('regression: editing the selected response invalidates only its own revision', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Fork point');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldAt(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    const revisionA = host.threads.get('A')[1].extra.livingWorlds.revisionId;
    host.addSwipe('A', 1, 'Alternative response');
    await reconcileHistoryBaseline(currentChat().target, options);
    const revisionB = host.threads.get('A')[1].swipe_info[1].extra.livingWorlds.revisionId;
    // Editing the selected (B) response invalidates B's revision; A's stays intact.
    host.editMessage('A', 1, 'Alternative response rewritten');
    assert.equal(historyStatus().kind, 'unresolved');
    host.selectSwipe('A', 1, 0);
    const backToA = historyStatus();
    assert.equal(backToA.kind, 'current');
    assert.equal(backToA.revision.revisionId, revisionA);
    // Editing earlier conversation history invalidates every dependent revision.
    host.editMessage('A', 0, 'Intro rewritten');
    host.selectSwipe('A', 1, 1);
    assert.equal(historyStatus().kind, 'unresolved');
    host.selectSwipe('A', 1, 0);
    assert.equal(historyStatus().kind, 'unresolved');
});
