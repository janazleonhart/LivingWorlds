import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import {
    advanceClock, buildWorldState, createClock, createVariable, createWorldState, deleteVariable,
    editVariable, formatClock, MAX_VARIABLES, parsePositiveMinutes, readWorldMetadata,
    setClockToTime, VARIABLE_LIMITS, VARIABLE_TYPES, validateClock, validateVariable, validateWorldState,
} from '../src/world.js';
import { currentChat, persistCampaign, persistWorldState, deleteCampaign, discardWorldState } from '../src/integration.js';
import { createCampaign, editCampaign } from '../src/campaign.js';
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
const MAX_MINUTES = Number.MAX_SAFE_INTEGER;
const MAX_DAY = Math.floor((MAX_MINUTES - 1439) / 1440) + 1;
const variableFields = (type, value, extra = {}) => ({
    id: '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f',
    name: 'Population', description: '', type, value, unit: '', min: null, max: null, ...extra,
});

// --- Clock model ---

test('the clock starts at Day 1 — 00:00 and advances by hours, days and custom minutes', () => {
    assert.equal(formatClock(createClock()), 'Day 1 — 00:00');
    assert.equal(formatClock(advanceClock(createClock(), 60)), 'Day 1 — 01:00');
    assert.equal(formatClock(advanceClock(createClock(), 90)), 'Day 1 — 01:30');
    assert.equal(formatClock(advanceClock(createClock(), 1440)), 'Day 2 — 00:00');
    assert.equal(parsePositiveMinutes(' 90 '), 90);
});

test('midnight rollover lands on the next day at 00:00', () => {
    assert.equal(formatClock(advanceClock({ elapsedMinutes: 1439 }, 1)), 'Day 2 — 00:00');
    assert.equal(formatClock(advanceClock({ elapsedMinutes: 1440 }, 1440)), 'Day 3 — 00:00');
});

test('manual time setting converts day/hour/minute and may move time backwards at model level', () => {
    assert.equal(setClockToTime(createClock(), 1, 0, 0).elapsedMinutes, 0);
    assert.equal(setClockToTime(createClock(), 1, 23, 59).elapsedMinutes, 1439);
    assert.equal(setClockToTime(createClock(), 2, 0, 0).elapsedMinutes, 1440);
    assert.equal(setClockToTime({ elapsedMinutes: 3630 }, 3, 12, 30).elapsedMinutes, 3630);
    assert.equal(setClockToTime({ elapsedMinutes: 3630 }, 1, 0, 0).elapsedMinutes, 0);
});

test('invalid clock inputs are rejected without partial changes', () => {
    for (const value of [-1, 1.5, NaN, Infinity, '10', null]) {
        assert.throws(() => advanceClock(createClock(), value), /positive whole/, String(value));
        assert.equal(validateClock({ elapsedMinutes: value }).valid, false, String(value));
    }
    assert.throws(() => advanceClock({ elapsedMinutes: -1 }, 5), /non-negative/);
    assert.equal(validateClock({ elapsedMinutes: 0, extra: 1 }).valid, false);
    for (const [day, hour, minute] of [[0, 0, 0], [1.5, 0, 0], [1, 24, 0], [1, -1, 0], [1, 0, 60], [1, 0, -1], [1, 0, 0.5]]) {
        assert.throws(() => setClockToTime(createClock(), day, hour, minute), /(Day|Hour|Minute)/);
    }
});

test('arithmetic overflow is detected for advancement and manual setting', () => {
    assert.throws(() => advanceClock({ elapsedMinutes: MAX_MINUTES }, 1), /clock range/);
    assert.throws(() => advanceClock({ elapsedMinutes: MAX_MINUTES - 1 }, 2), /clock range/);
    assert.throws(() => setClockToTime(createClock(), MAX_DAY + 1, 0, 0), /clock range/);
    assert.equal(setClockToTime(createClock(), MAX_DAY, 23, 59).elapsedMinutes <= MAX_MINUTES, true);
    assert.throws(() => parsePositiveMinutes('9007199254740992'), /whole number/);
    for (const input of ['-5', '1.5', '', 'abc', '0', '  ']) assert.throws(() => parsePositiveMinutes(input), /whole number/, input);
});

// --- Variables ---

test('every supported variable type can be created with unique identity', () => {
    const values = { integer: 5, decimal: 2.5, percentage: 50, boolean: false, text: 'hello' };
    const ids = new Set();
    let variables = [];
    for (const type of VARIABLE_TYPES) {
        variables = createVariable(variables, variableFields(type, values[type], { name: `Var ${type}` }));
        ids.add(variables.at(-1).id);
        assert.equal(validateVariable(variables.at(-1)).valid, true, type);
        assert.deepEqual(variables.at(-1).min, null);
        assert.deepEqual(variables.at(-1).max, null);
    }
    assert.equal(ids.size, VARIABLE_TYPES.length);
});

test('renames and edits keep the variable identity; deletion removes by identity', () => {
    let variables = createVariable([], variableFields('integer', 5));
    const id = variables[0].id;
    variables = editVariable(variables, id, variableFields('integer', 7, { name: 'Renamed' }));
    assert.equal(variables[0].id, id);
    assert.equal(variables[0].name, 'Renamed');
    assert.equal(variables[0].value, 7);
    variables = deleteVariable(variables, id);
    assert.equal(variables.length, 0);
    assert.throws(() => deleteVariable(variables, id), /no longer exists/);
    assert.throws(() => editVariable(variables, id, variableFields('integer', 1)), /no longer exists/);
});

test('duplicate variable names are rejected with trimmed case-insensitive comparison', () => {
    let variables = createVariable([], variableFields('integer', 1, { name: 'Gold' }));
    assert.throws(() => createVariable(variables, variableFields('integer', 2, { name: ' gold ' })), /already exists/);
    assert.throws(() => createVariable(variables, variableFields('text', 'x', { name: 'GOLD' })), /already exists/);
    variables = editVariable(variables, variables[0].id, variableFields('integer', 1, { name: 'Wealth' }));
    assert.doesNotThrow(() => createVariable(variables, variableFields('integer', 2, { name: 'gold' })));
});

test('integer and decimal values are validated strictly', () => {
    assert.throws(() => createVariable([], variableFields('integer', 2 ** 53)), /safe integer/);
    assert.throws(() => createVariable([], variableFields('integer', 1.5)), /safe integer/);
    assert.throws(() => createVariable([], variableFields('integer', '1.5')), /whole number/);
    // Form input may be numeric text and is parsed explicitly; persisted strings are invalid.
    assert.equal(createVariable([], variableFields('integer', '5'))[0].value, 5);
    assert.equal(validateVariable(variableFields('integer', '5')).valid, false);
    assert.throws(() => createVariable([], variableFields('decimal', 'abc')), /finite number/);
    assert.throws(() => createVariable([], variableFields('decimal', '')), /number/);
    assert.equal(validateVariable(variableFields('decimal', 2.5)).valid, true);
});

test('percentage values and bounds stay within 0 to 100 inclusive', () => {
    assert.equal(validateVariable(variableFields('percentage', 0)).valid, true);
    assert.equal(validateVariable(variableFields('percentage', 100)).valid, true);
    assert.throws(() => createVariable([], variableFields('percentage', -1)), /between 0 and 100/);
    assert.throws(() => createVariable([], variableFields('percentage', 100.5)), /between 0 and 100/);
    assert.equal(validateVariable(variableFields('percentage', 50, { min: 20, max: 80 })).valid, true);
    assert.throws(() => createVariable([], variableFields('percentage', 50, { min: -5 })), /between 0 and 100/);
    assert.throws(() => createVariable([], variableFields('percentage', 10, { min: 20 })), /below the minimum/);
    assert.throws(() => createVariable([], variableFields('percentage', 90, { max: 80 })), /exceed the maximum/);
});

test('boolean and text values accept only their own types', () => {
    assert.throws(() => createVariable([], variableFields('boolean', 'true')), /true or false/);
    assert.equal(validateVariable(variableFields('boolean', true)).valid, true);
    assert.throws(() => createVariable([], variableFields('text', 5)), /Enter the text value/);
    assert.equal(validateVariable(variableFields('text', 5)).valid, false);
    assert.throws(() => createVariable([], variableFields('text', 'x'.repeat(VARIABLE_LIMITS.textValue + 1))), /2000/);
    assert.equal(validateVariable(variableFields('text', '')).valid, true);
});

test('numeric constraints are rejected on unsupported types and inverted bounds are rejected', () => {
    assert.throws(() => createVariable([], variableFields('boolean', true, { min: 0 })), /support minimum and maximum/);
    assert.throws(() => createVariable([], variableFields('text', 'x', { max: 5 })), /support minimum and maximum/);
    assert.throws(() => createVariable([], variableFields('integer', 5, { min: 1.5 })), /safe integer/);
    assert.throws(() => createVariable([], variableFields('integer', 5, { min: 10, max: 5 })), /minimum must not exceed/);
    assert.equal(validateVariable(variableFields('integer', 5, { min: -10, max: 10 })).valid, true);
    assert.equal(validateVariable(variableFields('decimal', 5, { max: 10.5 })).valid, true);
});

test('explicit type changes require a compatible value and keep identity', () => {
    let variables = createVariable([], variableFields('integer', 5));
    const id = variables[0].id;
    variables = editVariable(variables, id, variableFields('text', 'five'));
    assert.equal(variables[0].id, id);
    assert.equal(variables[0].type, 'text');
    assert.equal(variables[0].value, 'five');
    variables = editVariable(variables, id, variableFields('boolean', true));
    assert.equal(variables[0].type, 'boolean');
    assert.throws(() => editVariable(variables, id, variableFields('percentage', 150)), /(0 and 100|variable was not changed)/);
    assert.equal(variables[0].type, 'boolean');
});

test('variable count and field length limits are enforced', () => {
    let variables = [];
    for (let index = 0; index < MAX_VARIABLES; index++) {
        variables = createVariable(variables, variableFields('integer', index, { name: `Var ${index}` }));
    }
    assert.throws(() => createVariable(variables, variableFields('integer', 0, { name: 'Extra' })), /At most 100/);
    assert.throws(() => createVariable([], variableFields('integer', 1, { name: 'x'.repeat(VARIABLE_LIMITS.name + 1) })), /120/);
    assert.throws(() => createVariable([], variableFields('integer', 1, { name: '  ' })), /required/);
    assert.throws(() => createVariable([], variableFields('integer', 1, { description: 'x'.repeat(VARIABLE_LIMITS.description + 1) })), /4000/);
    assert.throws(() => createVariable([], variableFields('integer', 1, { unit: 'x'.repeat(VARIABLE_LIMITS.unit + 1) })), /60/);
    assert.throws(() => createVariable([], { ...variableFields('integer', 1), type: '_rating' }), /supported variable types/);
});

// --- World state model ---

test('world state creation, editing and validation', () => {
    const campaign = createWorldState('0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f');
    assert.equal(campaign.schemaVersion, 1);
    assert.equal(campaign.clock.elapsedMinutes, 0);
    assert.deepEqual(campaign.variables, []);
    assert.equal(campaign.createdAt, campaign.updatedAt);
    assert.equal(validateWorldState(campaign).valid, true);
    assert.deepEqual(JSON.parse(JSON.stringify(campaign)), campaign);
    const edited = buildWorldState(campaign, campaign.campaignId, { clock: { elapsedMinutes: 1440 }, variables: [] });
    assert.equal(edited.campaignId, campaign.campaignId);
    assert.equal(edited.createdAt, campaign.createdAt);
    assert.ok(edited.updatedAt > campaign.updatedAt);
    assert.equal(edited.clock.elapsedMinutes, 1440);
    assert.throws(() => createWorldState('not-a-uuid'), /campaign identity/);
    assert.throws(() => buildWorldState(campaign, '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f'.replace('0', '1'), { clock: createClock(), variables: [] }), /different campaign identity/);
    assert.throws(() => buildWorldState({ ...campaign, schemaVersion: 2 }, campaign.campaignId, { clock: createClock(), variables: [] }), /invalid/);
});

test('world-state validation rejects unknown fields, bad identity and malformed collections', () => {
    const base = createWorldState('0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f');
    for (const patch of [{ schemaVersion: 2 }, { future: true }, { campaignId: 'name' }, { clock: { elapsedMinutes: -1 } },
        { variables: 'no' }, { createdAt: 'yesterday' }, { updatedAt: '2000-01-01T00:00:00.000Z' }]) {
        assert.equal(validateWorldState({ ...base, ...patch }).valid, false);
    }
    assert.equal(validateWorldState(null).valid, false);
    assert.equal(validateClock(null).valid, false);
});

test('persisted variable lists reject duplicates, overflows and malformed entries', () => {
    const base = createWorldState('0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f');
    const good = createVariable([], variableFields('integer', 1, { name: 'Gold' }));
    assert.equal(validateWorldState({ ...base, variables: [good, createVariable([], variableFields('integer', 2, { name: ' GOLD ' }))] }).valid, false);
    const many = [];
    for (let index = 0; index < MAX_VARIABLES; index++) many.push(createVariable(many, variableFields('integer', index, { name: `V${index}` })).at(-1));
    assert.equal(validateWorldState({ ...base, variables: many }).valid, true);
    const overflow = [...many, { ...variableFields('integer', 1, { name: 'Extra' }) }];
    assert.equal(validateWorldState({ ...base, variables: overflow }).valid, false);
    assert.equal(validateWorldState({ ...base, variables: [{ id: 'bad' }] }).valid, false);
});

test('world metadata reading distinguishes absent, valid, foreign and malformed state', () => {
    const campaignId = '0e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f';
    assert.equal(readWorldMetadata({}, campaignId).kind, 'none');
    assert.equal(readWorldMetadata({ livingWorlds: {} }, campaignId).kind, 'none');
    const metadata = { livingWorlds: { world: createWorldState(campaignId) } };
    const read = readWorldMetadata(metadata, campaignId);
    assert.equal(read.kind, 'configured');
    read.world.clock.elapsedMinutes = 5;
    assert.equal(metadata.livingWorlds.world.clock.elapsedMinutes, 0);
    assert.equal(readWorldMetadata(metadata, '1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f').kind, 'foreign');
    assert.equal(readWorldMetadata({ livingWorlds: { world: { schemaVersion: 9 } } }, campaignId).kind, 'invalid');
    assert.equal(readWorldMetadata({ livingWorlds: null }, campaignId).kind, 'none');
});

// --- Persistence and isolation ---

test('world state is initialised only by explicit persistence and preserves campaign configuration', async () => {
    const { host, options } = setup();
    host.chats.get('A').livingWorlds = { reservedSynthetic: 'keep' };
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    assert.equal(currentChat().world.kind, 'none');
    assert.equal(host.saved.size, 1);
    assert.equal(host.saved.get('A').livingWorlds.world, undefined);
    const world = buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] });
    await persistWorldState(currentChat().target, world, options);
    assert.equal(host.saved.get('A').livingWorlds.world.campaignId, campaign.campaignId);
    assert.equal(host.saved.get('A').livingWorlds.campaign.name, 'Synthetic expedition');
    assert.equal(host.saved.get('A').livingWorlds.reservedSynthetic, 'keep');
    // Campaign configuration saves must not disturb world state.
    await persistCampaign(currentChat().target, editCampaign(campaign, { ...fields('Updated'), enabled: true }), options);
    assert.equal(host.saved.get('A').livingWorlds.world.clock.elapsedMinutes, 0);
    // World-state saves must not disturb campaign configuration.
    await persistWorldState(currentChat().target, buildWorldState(world, campaign.campaignId, { clock: advanceClock(createClock(), 60), variables: [] }), options);
    assert.equal(host.saved.get('A').livingWorlds.campaign.name, 'Updated');
});

function createCampaignFixture(name = 'Synthetic expedition') {
    // Imported lazily to keep the campaign module imports at the top minimal.
    return createCampaign({ enabled: true, name, description: '', playerCharacter: '', startingLocation: '', rules: '' });
}

test('separate chats and edited branches keep independent world state', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture('A campaign');
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: advanceClock(createClock(), 120), variables: [] }), options);
    host.switchChat('B');
    assert.equal(currentChat().world.kind, 'none');
    const campaignB = createCampaignFixture('B campaign');
    await persistCampaign(currentChat().target, campaignB, options);
    await persistWorldState(currentChat().target, buildWorldState(null, campaignB.campaignId, { clock: createClock(), variables: [] }), options);
    // A branch copied from A inherits campaign and world state with a verified main_chat marker.
    host.chats.set('Branch', { ...structuredClone(host.saved.get('A')), integrity: 'synthetic-branch', main_chat: 'A' });
    host.switchChat('Branch');
    const branch = currentChat();
    assert.equal(branch.branchOf, 'A');
    assert.equal(branch.world.kind, 'configured');
    assert.equal(branch.world.world.clock.elapsedMinutes, 120);
    const branchDraft = { clock: advanceClock(branch.world.world.clock, 30), variables: [] };
    await persistWorldState(branch.target, buildWorldState(branch.world.world, campaign.campaignId, branchDraft), options);
    assert.equal(host.saved.get('Branch').livingWorlds.world.clock.elapsedMinutes, 150);
    assert.equal(host.saved.get('A').livingWorlds.world.clock.elapsedMinutes, 120);
    host.switchChat('A');
    assert.equal(currentChat().branchOf, null);
    assert.equal(currentChat().world.world.clock.elapsedMinutes, 120);
});

test('switching chats while the world saver loads rejects stale work before mutation', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    let resolve;
    const saving = persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] }), {
        loadSaver: () => new Promise(done => { resolve = done; }),
    });
    host.switchChat('B');
    resolve(host.saveChat);
    await assert.rejects(saving, /changed/);
    assert.equal(host.writes.length, 1);
    assert.equal(host.chats.get('A').livingWorlds.world, undefined);
});

test('overlapping campaign and world-state saves are serialized, not interleaved', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    let release;
    host.finishSave = () => new Promise(done => { release = done; });
    const saving = persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] }), options);
    await new Promise(resolve => setTimeout(resolve, 0));
    await assert.rejects(persistCampaign(currentChat().target, editCampaign(campaign, fields('Later')), options), /pending/);
    await assert.rejects(discardWorldState(currentChat().target, options), /pending/);
    release();
    await saving;
    assert.equal(host.saved.get('A').livingWorlds.world.campaignId, campaign.campaignId);
    host.finishSave = async () => {};
});

test('world-state writes enforce campaign presence, identity, enablement and stored validity', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await assert.rejects(persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] }), options), /configured campaign is required/);
    await persistCampaign(currentChat().target, campaign, options);
    await persistCampaign(currentChat().target, editCampaign(campaign, { ...fields('Disabled campaign'), enabled: false }), options);
    await assert.rejects(persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] }), options), /disabled/);
    const other = createWorldState('1e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f');
    await persistCampaign(currentChat().target, campaign, options);
    await assert.rejects(persistWorldState(currentChat().target, other, options), /different campaign identity/);
    host.chats.get('A').livingWorlds.world = { schemaVersion: 99 };
    await assert.rejects(persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] }), options));
    assert.equal(host.chats.get('A').livingWorlds.world.schemaVersion, 99);
    await assert.rejects(persistWorldState(currentChat().target, { schemaVersion: 1 }, options), /World state/);
});

test('lifecycle cancellation and active guards reject pending world writes', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    const world = buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] });
    await assert.rejects(persistWorldState(currentChat().target, world, { ...options, active: () => false }), /changed/);
    const target = currentChat().target;
    host.chats.get('A').livingWorlds.world = otherWorld(campaign.campaignId, 10);
    await assert.rejects(persistWorldState(target, world, options), /changed/);
    assert.equal(host.writes.length, 1);
});

function otherWorld(campaignId, minutes) {
    return { ...createWorldState(campaignId), clock: { elapsedMinutes: minutes } };
}

test('saveChat failure never rolls world state into a different chat', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    let rejectSave;
    host.finishSave = () => new Promise((_, reject) => { rejectSave = reject; });
    const saving = persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] }), options);
    await new Promise(resolve => setTimeout(resolve, 0));
    host.switchChat('B');
    rejectSave(new Error('Synthetic save failure'));
    await assert.rejects(saving, /Synthetic/);
    assert.equal(host.chats.get('B').livingWorlds?.world, undefined);
    host.finishSave = async () => {};
});

test('campaign deletion removes associated world state and replacement campaigns start clean', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    await persistWorldState(currentChat().target, buildWorldState(null, campaign.campaignId, { clock: advanceClock(createClock(), 90), variables: [] }), options);
    host.chats.get('A').livingWorlds.reservedSynthetic = 'keep';
    await deleteCampaign(currentChat().target, options);
    const cleaned = host.saved.get('A');
    assert.equal(cleaned.livingWorlds.campaign, undefined);
    assert.equal(cleaned.livingWorlds.world, undefined);
    assert.equal(cleaned.livingWorlds.reservedSynthetic, 'keep');
    const replacement = createCampaignFixture('Replacement');
    await persistCampaign(currentChat().target, replacement, options);
    assert.equal(currentChat().world.kind, 'none');
    assert.notEqual(replacement.campaignId, campaign.campaignId);
    // Foreign world state survives deletion, is rejected for the new campaign, and can be discarded explicitly.
    host.chats.get('B').livingWorlds = { world: otherWorld('2e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 5), unrelated: { value: 'B' } };
    host.switchChat('B');
    await persistCampaign(currentChat().target, createCampaignFixture('B campaign'), options);
    assert.equal(currentChat().world.kind, 'foreign');
    await assert.rejects(persistWorldState(currentChat().target, buildWorldState(null, currentChat().campaign.campaignId, { clock: createClock(), variables: [] }), options), /different campaign identity/);
    await discardWorldState(currentChat().target, options);
    assert.equal(host.saved.get('B').livingWorlds.world, undefined);
    assert.equal(host.saved.get('B').livingWorlds.campaign.name, 'B campaign');
    assert.equal(host.saved.get('B').unrelated.value, 'B');
    await assert.rejects(discardWorldState(currentChat().target, options), /no unattributed/);
});

test('alpha.2 campaign-only deletion keeps world state untouched', async () => {
    const { host, options } = setup();
    const campaign = createCampaignFixture();
    await persistCampaign(currentChat().target, campaign, options);
    const world = buildWorldState(null, campaign.campaignId, { clock: createClock(), variables: [] });
    await persistWorldState(currentChat().target, world, options);
    await persistCampaign(currentChat().target, null, options);
    assert.equal(host.saved.get('A').livingWorlds.world.campaignId, campaign.campaignId);
    assert.equal(host.saved.get('A').livingWorlds.campaign, undefined);
});

test('malformed campaign metadata protects world state and unsupported chats reject world actions', async () => {
    const { host, options } = setup();
    const malformedWorld = otherWorld('3e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', 5);
    host.chats.get('A').livingWorlds = { campaign: { schemaVersion: 99 }, world: malformedWorld };
    const view = currentChat();
    assert.equal(view.kind, 'invalid');
    await assert.rejects(persistWorldState(view.target, buildWorldState(null, view.campaign?.campaignId ?? '3e2a4a32-9b6c-4a7e-9a55-1a2b3c4d5e6f', { clock: createClock(), variables: [] }), options));
    assert.equal(JSON.stringify(host.chats.get('A').livingWorlds), JSON.stringify({ campaign: { schemaVersion: 99 }, world: malformedWorld }));
    host.switchChat('B', 'synthetic-group');
    assert.equal(currentChat().kind, 'unsupported');
    host.switchChat(undefined);
    assert.equal(currentChat().kind, 'unsupported');
});
