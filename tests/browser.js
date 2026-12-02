import { init, dispose } from '../index.js';
import { runCampaignBrowserTests } from './campaign-browser.js';
import { runWorldBrowserTests } from './world-browser.js';
import { runHistoryBrowserTests } from './history-browser.js';
import { runContextBrowserTests } from './context-browser.js';

const manifest = await (await fetch('../manifest.json')).json();
const html = await (await fetch('../settings.html')).text();
const results = document.querySelector('#test-results');
let saves = 0;
let renders = 0;
let persisted;
let render = async () => html;
const makeContext = (settings = {}) => new Proxy({
    extensionSettings: settings,
    saveSettingsDebounced() { saves++; persisted = structuredClone(settings); },
    renderExtensionTemplateAsync: () => { renders++; return render(); },
    getExtensionManifest: () => structuredClone(manifest),
    characters: [], characterId: undefined, groupId: null, chatId: undefined, chatMetadata: {}, chat: [],
    eventSource: { on() {}, removeListener() {} },
    setExtensionPrompt() {},
    eventTypes: {
        CHAT_CHANGED: 'chat_id_changed',
        MESSAGE_EDITED: 'message_edited', MESSAGE_UPDATED: 'message_updated',
        MESSAGE_DELETED: 'message_deleted', MESSAGE_SWIPED: 'message_swiped',
        MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
        MESSAGE_SENT: 'message_sent', MESSAGE_RECEIVED: 'message_received',
        GENERATION_STARTED: 'generation_started',
    },
}, {
    get(target, key) {
        if (!(key in target)) throw new Error(`Unexpected host API access: ${String(key)}`);
        return target[key];
    },
});
let context = makeContext();
globalThis.SillyTavern = { getContext: () => context };
const checkbox = () => document.querySelector('#living-worlds-enabled');
const toggle = value => {
    checkbox().checked = value;
    checkbox().dispatchEvent(new Event('change', { bubbles: true }));
};
function check(condition, message) {
    if (!condition) throw new Error(message);
}
let passed = 0;
async function run(name, action) {
    await action();
    passed++;
    results.textContent += `PASS ${name}\n`;
}

try {
    await run('concurrent activation mounts one panel and defaults to disabled', async () => {
        await Promise.all([init(), init(), init()]);
        check(document.querySelectorAll('#living-worlds-settings').length === 1, 'Duplicate panel');
        check(renders === 1 && saves === 1 && !checkbox().checked, 'Repeated/default initialization failed');
        check(document.querySelector('#living-worlds-version').textContent === `v${manifest.version}`, 'Version mismatch');
        check(document.querySelector('#living-worlds-compatibility').textContent.includes('Required APIs available'), 'Missing compatibility status');
    });
    await run('repeated activation does not duplicate change listeners', async () => {
        await init();
        const before = saves;
        toggle(true);
        check(saves === before + 1 && persisted.livingWorlds.enabled, 'Duplicate handler or failed save');
        check(document.querySelector('#living-worlds-status').textContent.startsWith('Enabled'), 'Status not updated');
    });
    await run('serialized preferences survive a simulated host reload', async () => {
        dispose();
        context = makeContext(structuredClone(persisted));
        const before = saves;
        await init();
        check(checkbox().checked && saves === before, 'Preference not restored');
        toggle(false);
        check(!persisted.livingWorlds.enabled, 'Disable preference not saved');
    });
    await run('dispose removes the panel and detached control listeners', async () => {
        const detached = checkbox();
        const before = saves;
        dispose();
        dispose();
        detached.checked = true;
        detached.dispatchEvent(new Event('change'));
        check(!document.getElementById('living-worlds-settings') && saves === before, 'Cleanup failed');
    });
    await run('disable during template loading prevents late mounting and settings writes', async () => {
        let resolve;
        render = () => new Promise(done => { resolve = done; });
        const before = saves;
        const loading = init();
        dispose();
        resolve(html);
        check(await loading === false, 'Canceled init reported success');
        check(!document.getElementById('living-worlds-settings') && saves === before, 'Late side effects');
    });
    await run('old activation cannot remove a newer panel', async () => {
        let resolve;
        render = () => new Promise(done => { resolve = done; });
        const old = init();
        dispose();
        render = async () => html;
        await init();
        resolve(html);
        await old;
        check(document.querySelectorAll('#living-worlds-settings').length === 1, 'New activation lost');
    });
    await run('context is reacquired after asynchronous template loading', async () => {
        dispose();
        const previous = context;
        let resolve;
        render = () => new Promise(done => { resolve = done; });
        const loading = init();
        context = makeContext({ livingWorlds: { enabled: true } });
        resolve(html);
        await loading;
        check(checkbox().checked && !previous.extensionSettings.livingWorlds.enabled, 'Stale context used');
    });
    await run('missing template produces visible failure and can retry', async () => {
        dispose();
        render = async () => undefined;
        check(await init() === false, 'Missing template accepted');
        check(document.getElementById('living-worlds-settings').textContent.includes('could not initialize'), 'Failure hidden');
        render = async () => html;
        check(await init() === true && checkbox(), 'Retry failed');
    });
    await run('missing API produces a visible compatibility failure', async () => {
        dispose();
        const savedHost = globalThis.SillyTavern;
        delete globalThis.SillyTavern;
        check(await init() === false, 'Missing host accepted');
        check(document.getElementById('living-worlds-settings').textContent.includes('Requires SillyTavern'), 'No compatibility failure');
        globalThis.SillyTavern = savedHost;
        await init();
        toggle(false);
    });
    await runCampaignBrowserTests({ run, check, manifest, html });
    await runWorldBrowserTests({ run, check });
    await runHistoryBrowserTests({ run, check });
    await runContextBrowserTests({ run, check });
    document.querySelector('#test-status').textContent = `${passed}/${passed} tests passed. Synthetic DOM/API checks only; live SillyTavern persistence remains a manual check.`;
} catch (error) {
    document.querySelector('#test-status').textContent = `FAILED after ${passed} tests: ${error.message}`;
    results.textContent += error.stack;
}
