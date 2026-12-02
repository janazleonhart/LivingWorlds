import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { createCampaign, editCampaign, validateCampaign, readCampaignMetadata, FIELD_LIMITS } from '../src/campaign.js';
import { currentChat, persistCampaign, confirmCampaignDeletion, onChatChanged } from '../src/integration.js';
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

test('valid creation has schema 1, application timestamps, unique UUIDs and no invented narrative', () => {
    const a = createCampaign(fields());
    const b = createCampaign(fields());
    assert.equal(a.schemaVersion, 1);
    assert.notEqual(a.campaignId, b.campaignId);
    assert.equal(validateCampaign(a).valid, true);
    assert.equal(a.description, '');
    assert.equal(a.playerCharacter, '');
    assert.equal(a.startingLocation, '');
    assert.equal(a.rules, '');
    assert.equal(a.createdAt, a.updatedAt);
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test('configuration edits retain identity and createdAt, update timestamp, and can disable', () => {
    const a = createCampaign({ ...fields(), enabled: true });
    const b = editCampaign(a, { ...fields('Second title'), enabled: false });
    assert.equal(b.campaignId, a.campaignId);
    assert.equal(b.createdAt, a.createdAt);
    assert.ok(b.updatedAt > a.updatedAt);
    assert.equal(b.name, 'Second title');
    assert.equal(b.enabled, false);
    assert.equal(a.enabled, true);
});

test('every stored field is required and invalid types are rejected', () => {
    const valid = createCampaign(fields());
    for (const key of Object.keys(valid)) {
        const missing = { ...valid }; delete missing[key];
        assert.equal(validateCampaign(missing).valid, false, key);
        assert.equal(validateCampaign({ ...valid, [key]: [] }).valid, false, key);
    }
    assert.throws(() => createCampaign({ ...fields(), enabled: 'true' }), /boolean/);
    assert.throws(() => createCampaign({ ...fields(), name: '  ' }), /required/);
    assert.throws(() => createCampaign({ ...fields(), campaignId: 'override' }), /Unexpected/);
});

test('all documented length boundaries are enforced', () => {
    for (const [key, max] of Object.entries(FIELD_LIMITS)) {
        assert.equal(validateCampaign(createCampaign({ ...fields(), [key]: 'x'.repeat(max) })).valid, true);
        assert.throws(() => createCampaign({ ...fields(), [key]: 'x'.repeat(max + 1) }), /exceed/);
    }
});

test('unsupported versions, unknown fields, invalid UUIDs and timestamps are rejected', () => {
    const valid = createCampaign(fields());
    for (const patch of [{ schemaVersion: 2 }, { future: {} }, { campaignId: 'name' }, { createdAt: 'yesterday' },
        { updatedAt: '2000-01-01T00:00:00.000Z' }]) {
        assert.equal(validateCampaign({ ...valid, ...patch }).valid, false);
    }
});

test('malformed metadata is preserved without automatic repair or creation', () => {
    for (const value of [null, [], { livingWorlds: null }, { livingWorlds: [] }, { livingWorlds: { campaign: null } },
        { livingWorlds: { campaign: { schemaVersion: 2 } } }]) {
        const original = JSON.stringify(value);
        assert.equal(readCampaignMetadata(value).kind, 'invalid');
        assert.equal(JSON.stringify(value), original);
    }
    assert.equal(readCampaignMetadata({ unrelated: 'synthetic' }).kind, 'empty');
});

test('reading a valid campaign returns a detached copy', () => {
    const metadata = { livingWorlds: { campaign: createCampaign(fields()) } };
    readCampaignMetadata(metadata).campaign.name = 'Changed draft';
    assert.equal(metadata.livingWorlds.campaign.name, 'Synthetic expedition');
});

test('create, edit, disable and delete preserve unrelated metadata and namespace siblings', async () => {
    const { host, options } = setup();
    host.chats.get('A').livingWorlds = { reservedSynthetic: 'keep' };
    const a = createCampaign(fields());
    await persistCampaign(currentChat().target, a, options);
    await persistCampaign(currentChat().target, editCampaign(a, { ...fields('Updated'), enabled: true }), options);
    assert.equal(host.saved.get('A').livingWorlds.campaign.enabled, true);
    const enabled = currentChat().campaign;
    await persistCampaign(currentChat().target, editCampaign(enabled, fields('Updated')), options);
    assert.equal(host.saved.get('A').livingWorlds.campaign.enabled, false);
    await persistCampaign(currentChat().target, null, options);
    assert.deepEqual(host.saved.get('A'), { integrity: 'synthetic-A', unrelated: { value: 'A' }, livingWorlds: { reservedSynthetic: 'keep' } });
});

test('two chats and a copied branch persist isolated configuration with inherited branch identity', async () => {
    const { host, options } = setup();
    const a = createCampaign(fields('A title'));
    await persistCampaign(currentChat().target, a, options);
    host.switchChat('B');
    assert.equal(currentChat().kind, 'empty');
    await persistCampaign(currentChat().target, createCampaign(fields('B title')), options);
    host.reload();
    assert.equal(currentChat().campaign.name, 'B title');
    host.chats.set('Branch', { ...structuredClone(host.saved.get('A')), integrity: 'synthetic-branch' });
    host.switchChat('Branch');
    assert.equal(currentChat().campaign.campaignId, a.campaignId);
    await persistCampaign(currentChat().target, editCampaign(a, fields('Branch title')), options);
    assert.equal(host.saved.get('A').livingWorlds.campaign.name, 'A title');
    assert.equal(host.saved.get('B').livingWorlds.campaign.name, 'B title');
    assert.equal(host.saved.get('Branch').livingWorlds.campaign.name, 'Branch title');
});

test('switching while the saver loads rejects stale work before any mutation', async () => {
    const { host } = setup();
    let resolve;
    const saving = persistCampaign(currentChat().target, createCampaign(fields()), {
        loadSaver: () => new Promise(done => { resolve = done; }),
    });
    host.switchChat('B');
    resolve(host.saveChat);
    await assert.rejects(saving, /changed/);
    assert.equal(host.writes.length, 0);
    assert.equal(host.chats.get('A').livingWorlds, undefined);
    assert.equal(host.chats.get('B').livingWorlds, undefined);
});

test('lifecycle cancellation and replaced campaign revision reject pending writes', async () => {
    const { host, options } = setup();
    await assert.rejects(persistCampaign(currentChat().target, createCampaign(fields()), { ...options, active: () => false }), /changed/);
    const target = currentChat().target;
    host.chats.get('A').livingWorlds = { campaign: createCampaign(fields('External edit')) };
    await assert.rejects(persistCampaign(target, createCampaign(fields()), options), /changed/);
    assert.equal(host.writes.length, 0);
});

test('switching during host save never applies metadata to the new chat', async () => {
    const { host, options } = setup();
    let release;
    host.finishSave = () => new Promise(done => { release = done; });
    const saving = persistCampaign(currentChat().target, createCampaign(fields('A')), options);
    await new Promise(resolve => setTimeout(resolve, 0));
    host.switchChat('B');
    release();
    assert.equal((await saving).current, false);
    assert.equal(host.saved.get('A').livingWorlds.campaign.name, 'A');
    assert.equal(host.chats.get('B').livingWorlds, undefined);
});

test('parallel saves are rejected and failures do not roll back into a different chat', async () => {
    const { host, options } = setup();
    let rejectSave;
    host.finishSave = () => new Promise((_, reject) => { rejectSave = reject; });
    const saving = persistCampaign(currentChat().target, createCampaign(fields()), options);
    await new Promise(resolve => setTimeout(resolve, 0));
    await assert.rejects(persistCampaign(currentChat().target, createCampaign(fields()), options), /pending/);
    host.switchChat('B');
    rejectSave(new Error('Synthetic save failure'));
    await assert.rejects(saving, /Synthetic/);
    assert.equal(host.chats.get('B').livingWorlds, undefined);
});

test('invalid existing metadata, unsupported chats and identity replacement are protected', async () => {
    const { host, options } = setup();
    host.chats.get('A').livingWorlds = { campaign: { schemaVersion: 99 } };
    await assert.rejects(persistCampaign(currentChat().target, createCampaign(fields()), options));
    assert.equal(host.chats.get('A').livingWorlds.campaign.schemaVersion, 99);
    host.switchChat('B', 'synthetic-group');
    assert.equal(currentChat().kind, 'unsupported');
    await assert.rejects(persistCampaign(undefined, createCampaign(fields()), options));
    host.switchChat('B');
    await persistCampaign(currentChat().target, createCampaign(fields()), options);
    await assert.rejects(persistCampaign(currentChat().target, createCampaign(fields()), options), /identity/);
    host.switchChat(undefined);
    assert.equal(currentChat().kind, 'unsupported');
});

test('deletion requires affirmative popup result; lifecycle unsubscribe removes listeners', async () => {
    const { host } = setup();
    for (const value of [0, null, false, 2]) {
        host.confirm = async () => value;
        assert.equal(await confirmCampaignDeletion(), false);
    }
    host.confirm = async () => 1;
    assert.equal(await confirmCampaignDeletion(), true);
    let events = 0;
    const remove = onChatChanged(() => events++);
    host.switchChat('B');
    remove();
    host.switchChat('A');
    assert.equal(events, 1);
});
