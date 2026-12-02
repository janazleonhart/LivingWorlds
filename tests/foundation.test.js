import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import test, { afterEach } from 'node:test';
import { ensureSettings, getContext, setEnabled, EXTENSION_NAME } from '../src/integration.js';

const root = new URL('../', import.meta.url);
const originalHost = globalThis.SillyTavern;
afterEach(() => {
    if (originalHost === undefined) delete globalThis.SillyTavern;
    else globalThis.SillyTavern = originalHost;
});

function host(settings = {}) {
    let saved;
    let saves = 0;
    const context = {
        extensionSettings: settings,
        saveSettingsDebounced() { saves++; saved = JSON.parse(JSON.stringify(settings)); },
        renderExtensionTemplateAsync() {},
        getExtensionManifest() {},
    };
    return { context, get saves() { return saves; }, get saved() { return saved; } };
}

test('root manifest declares existing assets and exported lifecycle hooks', async () => {
    const manifest = JSON.parse(await readFile(new URL('manifest.json', root)));
    const pkg = JSON.parse(await readFile(new URL('package.json', root)));
    assert.equal(manifest.version, '0.0.1-alpha.5');
    assert.equal(pkg.version, manifest.version);
    assert.equal(manifest.minimum_client_version, '1.19.1');
    assert.equal(manifest.auto_update, false);
    assert.deepEqual(manifest.requires, []);
    assert.equal(manifest.generate_interceptor, undefined);
    assert.equal(manifest.license, undefined);
    assert.equal(pkg.license, undefined);
    for (const asset of [manifest.js, manifest.css, 'settings.html']) await access(new URL(asset, root));
    // Importing the entry module must not require a browser or initialize itself.
    const entry = await import('../index.js');
    assert.equal(typeof entry[manifest.hooks.activate], 'function');
    assert.equal(typeof entry[manifest.hooks.disable], 'function');
    assert.equal(typeof entry[manifest.hooks.delete], 'function');
    assert.equal(EXTENSION_NAME, 'third-party/LivingWorlds');
});

test('first initialization defaults to disabled and preserves unrelated settings', () => {
    const h = host({ anotherExtension: { enabled: true } });
    assert.deepEqual(ensureSettings(h.context), { enabled: false });
    assert.deepEqual(h.saved, { anotherExtension: { enabled: true }, livingWorlds: { enabled: false } });
    ensureSettings(h.context);
    assert.equal(h.saves, 1);
});

test('malformed saved preferences fail closed while retaining other namespace fields', () => {
    for (const value of [null, [], 'true', 1, { enabled: 'true', futureField: 'synthetic' }]) {
        const h = host({ livingWorlds: value });
        assert.equal(ensureSettings(h.context).enabled, false);
        assert.equal(h.saves, 1);
        if (value?.futureField) assert.equal(h.saved.livingWorlds.futureField, 'synthetic');
    }
});

test('valid persisted preference survives serialization and initialization', () => {
    const h = host();
    globalThis.SillyTavern = { getContext: () => h.context };
    ensureSettings(h.context);
    setEnabled(true);
    const reloaded = host(JSON.parse(JSON.stringify(h.saved)));
    assert.equal(ensureSettings(reloaded.context).enabled, true);
    assert.equal(reloaded.saves, 0);
    setEnabled(false);
    assert.equal(h.saved.livingWorlds.enabled, false);
});

test('unchanged preference does not schedule a redundant save', () => {
    const h = host({ livingWorlds: { enabled: false } });
    globalThis.SillyTavern = { getContext: () => h.context };
    setEnabled(false);
    assert.equal(h.saves, 0);
    setEnabled(true);
    setEnabled(true);
    assert.equal(h.saves, 1);
});

test('each interaction uses the current context rather than a previous account object', () => {
    const first = host({ livingWorlds: { enabled: false } });
    const second = host({ livingWorlds: { enabled: false } });
    let active = first.context;
    globalThis.SillyTavern = { getContext: () => active };
    getContext();
    active = second.context;
    setEnabled(true);
    assert.equal(first.context.extensionSettings.livingWorlds.enabled, false);
    assert.equal(first.saves, 0);
    assert.equal(second.saved.livingWorlds.enabled, true);
});

test('missing host APIs fail without touching settings', () => {
    assert.throws(() => getContext(), /unavailable/);
    const h = host();
    delete h.context.renderExtensionTemplateAsync;
    globalThis.SillyTavern = { getContext: () => h.context };
    assert.throws(() => getContext(), /unavailable/);
    assert.equal(h.saves, 0);
});
