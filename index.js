import { EXTENSION_NAME, ensureSettings, getContext, setEnabled, onChatChanged, onHistoryEvents } from './src/integration.js';
import { mountCampaignPanel } from './src/campaign-ui.js';
import { mountWorldPanel } from './src/world-ui.js';
import { mountHistoryPanel } from './src/history-ui.js';
import { mountPromptInjection } from './src/injection.js';
import { mountContextPanel } from './src/context-ui.js';

const PANEL_ID = 'living-worlds-settings';
let panel = null;
let controller = null;
let pending = null;
let epoch = 0;
let campaignPanel = null;
let worldPanel = null;
let historyPanel = null;
let injection = null;
let contextPanel = null;
let unsubscribeChat = null;
let unsubscribeHistory = null;

function removePanel() {
    unsubscribeChat?.();
    unsubscribeChat = null;
    unsubscribeHistory?.();
    unsubscribeHistory = null;
    contextPanel?.dispose();
    contextPanel = null;
    injection?.dispose();
    injection = null;
    historyPanel?.dispose();
    historyPanel = null;
    worldPanel?.dispose();
    worldPanel = null;
    campaignPanel?.dispose();
    campaignPanel = null;
    controller?.abort();
    controller = null;
    panel?.remove();
    panel = null;
}

function displaySettings(settings) {
    panel.querySelector('#living-worlds-enabled').checked = settings.enabled;
    panel.querySelector('#living-worlds-status').textContent = settings.enabled
        ? 'Enabled — manual campaign, world-state, history and prompt-context configuration only.'
        : 'Disabled — stored campaigns, world state, history and preferences are preserved.';
}

function showFailure() {
    removePanel();
    const container = document.querySelector('#extensions_settings');
    if (!container) return;
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.setAttribute('role', 'status');
    panel.textContent = 'Living Worlds could not initialize. Requires SillyTavern 1.19.1 extension APIs. Reload to retry.';
    container.append(panel);
}

async function mount(token) {
    const context = getContext();
    if (panel?.isConnected && controller) {
        displaySettings(ensureSettings(context));
        return true;
    }

    const html = await context.renderExtensionTemplateAsync(EXTENSION_NAME, 'settings');
    // A disable/delete hook can run while the template request is pending.
    if (token !== epoch) return false;
    const freshContext = getContext();
    const container = document.querySelector('#extensions_settings');
    const manifest = freshContext.getExtensionManifest(EXTENSION_NAME);
    if (!container || typeof html !== 'string' || !manifest?.version) {
        throw new Error('Living Worlds settings resources are unavailable.');
    }
    const template = document.createElement('template');
    // SillyTavern's template renderer sanitizes the extension's static HTML.
    template.innerHTML = html;
    const nextPanel = template.content.querySelector(`#${PANEL_ID}`);
    const required = ['enabled', 'version', 'status', 'compatibility', 'campaign-status', 'world-status', 'history-status', 'context-status'];
    if (!nextPanel || required.some(id => !nextPanel.querySelector(`#living-worlds-${id}`))) {
        throw new Error('Living Worlds settings template is incomplete.');
    }

    removePanel();
    document.getElementById(PANEL_ID)?.remove();
    panel = nextPanel;
    controller = new AbortController();
    panel.querySelector('#living-worlds-version').textContent = `v${manifest.version}`;
    panel.querySelector('#living-worlds-compatibility').textContent = 'Required APIs available. Development target: SillyTavern 1.19.1.';
    displaySettings(ensureSettings(freshContext));
    panel.querySelector('#living-worlds-enabled').addEventListener('change', event => {
        try {
            // Do not retain the initialization context in an interaction handler.
            displaySettings(setEnabled(event.currentTarget.checked));
            campaignPanel?.sync();
            worldPanel?.sync();
            historyPanel?.refresh('Enablement changed; history status re-evaluated.');
            injection?.refresh();
            contextPanel?.refresh();
        } catch {
            showFailure();
            console.warn('[Living Worlds] Settings update failed. Reload to retry.');
        }
    }, { signal: controller.signal });
    container.append(panel);
    // Each section re-reads stored data after the other attempts persistence; drafts survive
    // when their own stored data is unchanged.
    campaignPanel = mountCampaignPanel(panel, { onSettled: () => { worldPanel?.sync(); historyPanel?.evaluate(); injection?.refresh(); contextPanel?.refresh(); } });
    worldPanel = mountWorldPanel(panel, { onSettled: () => { campaignPanel?.sync(); historyPanel?.evaluate(); injection?.refresh(); contextPanel?.refresh(); } });
    historyPanel = mountHistoryPanel(panel, { onSettled: () => { worldPanel?.sync(); injection?.refresh(); contextPanel?.refresh(); } });
    contextPanel = mountContextPanel(panel, { onPreferenceChanged: () => injection?.refresh() });
    injection = mountPromptInjection({ onResolved: status => contextPanel?.setStatus(status) });
    // One shared chat subscription: each section refreshes itself and reports discarded drafts.
    unsubscribeChat = onChatChanged(() => {
        campaignPanel?.chatChanged();
        worldPanel?.chatChanged();
        historyPanel?.chatChanged();
        injection?.chatChanged();
        contextPanel?.chatChanged();
    });
    // Message-history events only re-evaluate history status; stored world metadata is untouched.
    unsubscribeHistory = onHistoryEvents(() => { historyPanel?.historyChanged(); contextPanel?.refresh(); });
    return true;
}

/** SillyTavern manifest activation hook. Concurrent/repeated calls are safe. */
export function init() {
    if (pending) return pending;
    const token = epoch;
    const work = mount(token).catch(() => {
        if (token === epoch) {
            showFailure();
            console.warn('[Living Worlds] Initialization failed. Check extension compatibility and reload.');
        }
        return false;
    });
    pending = work;
    void work.finally(() => {
        if (pending === work) pending = null;
    });
    return work;
}

/** Unload UI/listeners without erasing the user's account-level preference or stored data. */
export function dispose() {
    epoch += 1;
    pending = null;
    removePanel();
}
