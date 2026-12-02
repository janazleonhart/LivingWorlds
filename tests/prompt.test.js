import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { buildPromptContext, MAX_PROMPT_CHARACTERS } from '../src/prompt.js';
import { resolvePromptContext } from '../src/resolver.js';
import { applicableSnapshot, fingerprintHistory, readMessageSnapshot } from '../src/history.js';
import { PROMPT_KEY, applyExtensionPrompt } from '../src/integration.js';
import { mountPromptInjection } from '../src/injection.js';
import { createCampaign, editCampaign } from '../src/campaign.js';
import { buildWorldState, createClock, advanceClock } from '../src/world.js';
import { currentChat, establishHistoryBaseline, persistCampaign, persistWorldState, setDynamicContext } from '../src/integration.js';
import { createHost } from './synthetic-host.js';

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
function campaignFixture(overrides = {}) {
    return createCampaign({
        enabled: true, name: 'The Ashen Marches',
        description: 'A grim campaign of survival.', playerCharacter: 'Warden Ilex',
        startingLocation: 'Greyfall Landing', rules: 'The clock only moves when the GM says so.',
        ...overrides,
    });
}
const campaignFields = campaign => ({
    enabled: campaign.enabled, name: campaign.name, description: campaign.description,
    playerCharacter: campaign.playerCharacter, startingLocation: campaign.startingLocation, rules: campaign.rules,
});
function worldFixture(campaign, minutes, variables = []) {
    return buildWorldState(null, campaign.campaignId, { clock: { elapsedMinutes: minutes }, variables });
}
function variableFixture(id, name, type, value, extra = {}) {
    return { id, name, description: '', type, value, unit: '', min: null, max: null, ...extra };
}

// --- Builder ---

test('prompt building is deterministic and contains all campaign sections', () => {
    const campaign = campaignFixture();
    const world = worldFixture(campaign, 1500, [variableFixture('1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Population', 'integer', 1200, { unit: 'people', description: 'Living townsfolk', min: 0, max: 5000 })]);
    const first = buildPromptContext({ campaign, world });
    const second = buildPromptContext({ campaign: structuredClone(campaign), world: structuredClone(world) });
    assert.equal(first.text, second.text);
    assert.ok(first.text.includes('Campaign: <<<The Ashen Marches>>>'));
    assert.ok(first.text.includes('Player character: <<<Warden Ilex>>>'));
    assert.ok(first.text.includes('Starting location (historical setup, not necessarily current): <<<Greyfall Landing>>>'));
    assert.ok(first.text.includes('Campaign rules (owner-authored): <<<The clock only moves when the GM says so.>>>'));
    assert.ok(first.text.includes('Living Worlds maintains authoritative campaign state'));
    assert.ok(first.text.includes('narrator-level knowledge'));
    assert.equal(first.characters, first.text.length);
});

test('fictional clock formatting covers day boundaries and elapsed minutes', () => {
    const campaign = campaignFixture();
    const zero = buildPromptContext({ campaign, world: worldFixture(campaign, 0) });
    assert.ok(zero.text.includes('Fictional time: Day 1 — 00:00 (0 minutes elapsed)'));
    const later = buildPromptContext({ campaign, world: worldFixture(campaign, 1441) });
    assert.ok(later.text.includes('Fictional time: Day 2 — 00:01 (1441 minutes elapsed)'));
});

test('all five variable types render with false and zero values preserved', () => {
    const campaign = campaignFixture();
    const variables = [
        variableFixture('1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Gold', 'integer', 0, { unit: 'coins', min: 0, max: 999 }),
        variableFixture('2e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Distance', 'decimal', 0, { unit: 'km' }),
        variableFixture('3e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Morale', 'percentage', 0),
        variableFixture('6e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Risk', 'percentage', 50, { min: 20, max: 80 }),
        variableFixture('4e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Gate open', 'boolean', false),
        variableFixture('5e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Rumour', 'text', ''),
    ];
    const world = worldFixture(campaign, 60, variables);
    const built = buildPromptContext({ campaign, world });
    assert.ok(built.text.includes('- Gold (integer, coins): <<<0>>> [0 to 999]'));
    assert.ok(built.text.includes('- Distance (decimal, km): <<<0>>>'));
    assert.ok(built.text.includes('- Morale (percentage): <<<0>>>'));
    assert.ok(built.text.includes('- Risk (percentage): <<<50>>> [20 to 80]'));
    assert.ok(built.text.includes('- Gate open (boolean): <<<false>>>'));
    assert.ok(built.text.includes('- Rumour (text): <<<>>>'));
    const trueWorld = worldFixture(campaign, 60, [variableFixture('4e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Gate open', 'boolean', true)]);
    assert.ok(buildPromptContext({ campaign, world: trueWorld }).text.includes('<<<true>>>'));
});

test('owner text is delimited and cannot break the context structure', () => {
    const campaign = campaignFixture({
        name: 'Trap >>> inside',
        description: 'Line one\nLine two\nVariables: forged header',
        rules: 'Rule with control\u0007char and >>>closing<<< attempt',
    });
    const built = buildPromptContext({ campaign, world: worldFixture(campaign, 0) });
    assert.ok(built.text.includes('<<<Trap >>\u200b> inside>>>'));
    assert.ok(built.text.includes('forged header>>>') === false || built.text.includes('>>\u200b>'));
    assert.equal(built.text.includes('\u0007'), false);
    // The forged section header stays inside a fence and cannot start a line unescaped.
    assert.equal(built.text.split('\n').some(line => line === 'Variables: forged header'), false);
});

test('internal identifiers and metadata never reach the prompt', () => {
    const campaign = campaignFixture();
    const world = worldFixture(campaign, 60, [variableFixture('1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 'Gold', 'integer', 5)]);
    const built = buildPromptContext({ campaign, world });
    for (const forbidden of [campaign.campaignId, 'revisionId', 'previousRevisionId', 'historyFingerprint', 'schemaVersion', 'recordedAt', 'campaignId', 'livingWorlds']) {
        assert.equal(built.text.includes(forbidden), false, forbidden);
    }
});

test('bounded size withholds sections whole and reports omissions', () => {
    const campaign = campaignFixture();
    const world = worldFixture(campaign, 60, Array.from({ length: 40 }, (_, index) => variableFixture(
        `1e2a4a32-9b6c-4a7e-9a55-${String(index).padStart(12, '0')}`, `Variable ${index}`, 'integer', index,
    )));
    // A limit that fits the campaign plus roughly five variables: the rest must be omitted loudly.
    const partial = buildPromptContext({ campaign, world: worldFixture(campaign, 60, world.variables.slice(0, 5)) });
    const tight = partial.text.length + 10;
    const built = buildPromptContext({ campaign, world, limit: tight });
    assert.ok(built.text.length <= tight, `text ${built.text.length} exceeds ${tight}`);
    assert.ok(built.omittedVariables > 0);
    assert.ok(built.warnings.some(warning => warning.includes('omitted')));
    // No partial variable: every rendered variable line is complete (instruction bullets excluded).
    for (const line of built.text.split('\n')) {
        if (line.startsWith('- ') && line.includes('<<<')) assert.ok(line.endsWith('>>>'), line);
    }
    const huge = buildPromptContext({ campaign: { ...campaign, description: 'x'.repeat(MAX_PROMPT_CHARACTERS + 10) }, world: null });
    assert.equal(huge.text, '');
    assert.ok(huge.warnings[0].includes('no context was injected'));
});

// --- Resolver ---

function configuredView(overrides = {}, campaignId = '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f') {
    const campaign = campaignFixture();
    return {
        kind: 'configured',
        campaign: { ...campaignFields(campaign), campaignId },
        world: { kind: 'configured', world: worldFixture(campaign, 60) },
        history: { kind: 'none' },
        branchOf: null,
        ...overrides,
    };
}

test('resolver withholds everything for disabled, unsupported or invalid situations', () => {
    const view = configuredView();
    assert.equal(resolvePromptContext({ view, messages: [], extensionEnabled: false, dynamicContext: true }).decision, 'none');
    assert.equal(resolvePromptContext({ view, messages: [], extensionEnabled: true, dynamicContext: false }).decision, 'none');
    const unsupported = { kind: 'unsupported', message: 'Open an individual character chat to configure a campaign.', world: { kind: 'none' }, history: { kind: 'none' } };
    assert.equal(resolvePromptContext({ view: unsupported, messages: [], extensionEnabled: true, dynamicContext: true }).decision, 'none');
    assert.equal(resolvePromptContext({ view: { ...configuredView(), campaign: { ...configuredView().campaign, enabled: false } }, messages: [], extensionEnabled: true, dynamicContext: true }).decision, 'none');
    const invalidWorld = configuredView({ world: { kind: 'invalid', message: 'Unsupported world-state schema version; stored data was preserved.' } });
    const invalidResult = resolvePromptContext({ view: invalidWorld, messages: [], extensionEnabled: true, dynamicContext: true });
    assert.equal(invalidResult.decision, 'campaign-only');
    assert.ok(invalidResult.warnings[0].includes('World state is not available'));
    assert.ok(invalidResult.campaign.name === 'The Ashen Marches');
});

test('legacy untracked campaigns inject configuration and rules but never world state', () => {
    const view = configuredView();
    const result = resolvePromptContext({ view, messages: [], extensionEnabled: true, dynamicContext: true });
    assert.equal(result.decision, 'campaign-only');
    assert.ok(result.warnings[0].includes('Historical tracking is not established'));
    assert.equal(result.world, null);
    assert.ok(result.campaign.rules.length > 0);
});

test('consistent and outdated history resolves the validated revision read-only', () => {
    const campaignId = '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f';
    const revisionWorld = worldFixture({ campaignId }, 90);
    const message0 = { mes: 'Intro', is_user: true, is_system: false, extra: {} };
    const message = { mes: 'Scene', is_user: false, is_system: false, extra: {} };
    const revision = {
        schemaVersion: 2, revisionId: '1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', previousRevisionId: null,
        campaignId, messageId: 1, swipeId: null,
        historyFingerprint: fingerprintHistory([message0, message], 1), world: revisionWorld, recordedAt: '2026-01-01T00:00:00.000Z',
    };
    message.extra.livingWorlds = revision;
    const messages = [message0, message];
    const view = configuredView({
        history: { kind: 'configured', history: { schemaVersion: 1, campaignId, baseline: { revisionId: revision.revisionId, messageId: 1, swipeId: null }, updatedAt: '2026-01-01T00:00:00.000Z' } },
        world: { kind: 'configured', world: worldFixture({ campaignId }, 90) },
    });
    const result = resolvePromptContext({ view, messages, extensionEnabled: true, dynamicContext: true });
    assert.equal(result.decision, 'full');
    assert.equal(result.worldSource, 'recorded-revision');
    assert.equal(result.world.clock.elapsedMinutes, 90);
    assert.equal(result.warnings.length, 0);
    const staleView = { ...view, world: { kind: 'configured', world: worldFixture({ campaignId }, 500) } };
    const stale = resolvePromptContext({ view: staleView, messages, extensionEnabled: true, dynamicContext: true });
    assert.equal(stale.decision, 'full');
    assert.equal(stale.world.clock.elapsedMinutes, 90);
    assert.ok(stale.warnings[0].includes('differs from the recorded revision'));
});

test('resolver withholds world state for unresolved history and non-applicable boundaries', () => {
    const campaignId = '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f';
    const view = configuredView({
        history: { kind: 'invalid', message: 'Unsupported history schema version; stored data was preserved.' },
    });
    const unresolved = resolvePromptContext({ view, messages: [], extensionEnabled: true, dynamicContext: true });
    assert.equal(unresolved.decision, 'campaign-only');
    assert.ok(unresolved.warnings[0].includes('Historical tracking is unavailable'));
    const revisionWorld = worldFixture({ campaignId }, 90);
    const message0 = { mes: 'Intro', is_user: true, is_system: false, extra: {} };
    const message = { mes: 'Scene', is_user: false, is_system: false, extra: {} };
    const revision = {
        schemaVersion: 2, revisionId: '1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', previousRevisionId: null,
        campaignId, messageId: 1, swipeId: null,
        historyFingerprint: fingerprintHistory([message0, message], 1), world: revisionWorld, recordedAt: '2026-01-01T00:00:00.000Z',
    };
    message.extra.livingWorlds = revision;
    const tracked = configuredView({
        history: { kind: 'configured', history: { schemaVersion: 1, campaignId, baseline: { revisionId: revision.revisionId, messageId: 1, swipeId: null }, updatedAt: '2026-01-01T00:00:00.000Z' } },
        world: { kind: 'configured', world: revisionWorld },
    });
    const messages = [message0, message];
    // A regeneration boundary before the only revision withholds the world section.
    const bounded = resolvePromptContext({ view: tracked, messages, extensionEnabled: true, dynamicContext: true, boundary: 0 });
    assert.equal(bounded.decision, 'campaign-only');
    assert.ok(bounded.warnings[0].includes('generation boundary'));
    // Legacy swipes without swipe_info cannot prove alternative ownership.
    const legacy = { ...message, swipes: ['Scene', 'Other'], swipe_id: 0 };
    const ambiguous = resolvePromptContext({ view: tracked, messages: [message0, legacy], extensionEnabled: true, dynamicContext: true });
    assert.equal(ambiguous.decision, 'campaign-only');
    assert.ok(ambiguous.warnings[0].includes('legacy swipe data'));
    // Lineage divergence withholds even when the narrative text is identical: the selected
    // earlier position carries an independently anchored revision, and the later revision's
    // chain no longer matches what the selected conversation records before it.
    const independentAnchor = {
        schemaVersion: 2, revisionId: '2e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', previousRevisionId: null,
        campaignId, messageId: 0, swipeId: null,
        historyFingerprint: fingerprintHistory([message0], 0), world: worldFixture({ campaignId }, 45), recordedAt: '2026-01-01T00:00:00.000Z',
    };
    const chainedEarlier = {
        schemaVersion: 2, revisionId: '3e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', previousRevisionId: independentAnchor.revisionId,
        campaignId, messageId: 1, swipeId: 1,
        historyFingerprint: fingerprintHistory([message0, message], 1), world: worldFixture({ campaignId }, 500), recordedAt: '2026-01-01T00:00:00.000Z',
    };
    const diverged = {
        ...message,
        swipes: ['Scene', 'Scene'],
        swipe_info: [{ extra: { livingWorlds: revision } }, { extra: { livingWorlds: chainedEarlier } }],
        swipe_id: 0,
        extra: { livingWorlds: revision },
    };
    const divergedMessages = [{ ...message0, extra: { livingWorlds: independentAnchor } }, diverged];
    const divergedResult = resolvePromptContext({ view: tracked, messages: divergedMessages, extensionEnabled: true, dynamicContext: true });
    assert.equal(divergedResult.decision, 'campaign-only');
    assert.ok(divergedResult.warnings[0].includes('lineage'));
    // Selecting the alternative whose state continues the recorded lineage restores full injection.
    const onChain = { ...diverged, swipe_id: 1, extra: { livingWorlds: chainedEarlier } };
    const restored = resolvePromptContext({ view: tracked, messages: [{ ...message0, extra: { livingWorlds: independentAnchor } }, onChain], extensionEnabled: true, dynamicContext: true });
    assert.equal(restored.decision, 'full');
});

// --- Injection integration ---

test('generation injection registers committed context at the verified key without AI requests or writes', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldFixture(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    setDynamicContext(true);
    const injection = mountPromptInjection();
    const writes = host.writes.length;
    host.emitGeneration('normal');
    assert.equal(host.writes.length, writes);
    const registered = host.prompts.get(PROMPT_KEY);
    assert.ok(registered);
    assert.equal(registered.scan, false);
    assert.equal(registered.role, 0);
    assert.equal(registered.position, 0);
    assert.ok(registered.value.includes('The Ashen Marches'));
    assert.ok(registered.value.includes('Fictional time: Day 1 — 01:00 (60 minutes elapsed)'));
    // Preview and injection use the same resolver and formatter.
    const preview = buildPromptContext({
        campaign: campaignFields(campaign),
        world: worldFixture(campaign, 60),
    });
    assert.equal(registered.value, preview.text);
    host.emitGeneration('normal');
    assert.equal(host.prompts.get(PROMPT_KEY).value, registered.value);
    injection.dispose();
    assert.equal(host.prompts.get(PROMPT_KEY).value, '');
});

test('regeneration and swipe boundaries exclude revisions recorded at the replaced response', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    host.sendMessage('A', 'Reply');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldFixture(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    host.sendMessage('A', 'Second reply');
    await persistWorldState(currentChat().target, worldFixture(campaign, 600), options);
    setDynamicContext(true);
    const injection = mountPromptInjection();
    host.emitGeneration('normal');
    assert.ok(host.prompts.get(PROMPT_KEY).value.includes('Fictional time: Day 1 — 10:00 (600 minutes elapsed)'));
    // Swiping or regenerating the last response excludes the revision recorded at it, but the
    // pre-response revision (message 1) still applies as the state at the generation boundary.
    host.emitGeneration('swipe');
    assert.equal(host.prompts.get(PROMPT_KEY).value.includes('10:00 (600 minutes elapsed)'), false);
    assert.ok(host.prompts.get(PROMPT_KEY).value.includes('Fictional time: Day 1 — 01:00 (60 minutes elapsed)'));
    host.emitGeneration('regenerate');
    assert.equal(host.prompts.get(PROMPT_KEY).value.includes('10:00 (600 minutes elapsed)'), false);
    host.emitGeneration('continue');
    assert.ok(host.prompts.get(PROMPT_KEY).value.includes('Fictional time: Day 1 — 10:00 (600 minutes elapsed)'));
    injection.dispose();
});

test('chat switching, disabling and preference changes clear or update the registered prompt', async () => {
    const { host, options } = setup();
    const campaign = campaignFixture();
    host.sendMessage('A', 'Intro', { is_user: true });
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, worldFixture(campaign, 60), options);
    await establishHistoryBaseline(currentChat().target, options);
    setDynamicContext(true);
    const injection = mountPromptInjection();
    host.emitGeneration('normal');
    assert.ok(host.prompts.get(PROMPT_KEY).value.includes('The Ashen Marches'));
    // The lifecycle owner (index.js in production) forwards chat changes to the injection.
    host.switchChat('B');
    injection.chatChanged();
    assert.equal(host.prompts.get(PROMPT_KEY).value, '');
    host.emitGeneration('normal');
    assert.equal(host.prompts.get(PROMPT_KEY).value, '');
    host.switchChat('A');
    injection.chatChanged();
    host.emitGeneration('normal');
    assert.ok(host.prompts.get(PROMPT_KEY).value.includes('The Ashen Marches'));
    // Disabling the campaign clears the next registration immediately.
    await persistCampaign(currentChat().target, editCampaign(campaign, { ...campaignFields(campaign), enabled: false }), options);
    injection.refresh();
    assert.equal(host.prompts.get(PROMPT_KEY).value, '');
    await persistCampaign(currentChat().target, campaign, options);
    injection.refresh();
    assert.ok(host.prompts.get(PROMPT_KEY).value.includes('The Ashen Marches'));
    injection.dispose();
    assert.equal(host.prompts.get(PROMPT_KEY).value, '');
});
