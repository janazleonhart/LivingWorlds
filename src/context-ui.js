// Drawer-local Prompt Context section. The preview uses the same resolver and formatter as
// actual injection; previewing never mutates state, creates snapshots or makes AI requests.
import {
    currentChat, getDynamicContext, setDynamicContext, getContext, historyStatus,
} from './integration.js';
import { resolvePromptContext } from './resolver.js';
import { buildPromptContext } from './prompt.js';

export function mountContextPanel(panel, hooks = {}) {
    const control = name => panel.querySelector(`#living-worlds-context-${name}`);
    const listeners = new AbortController();
    let disposed = false;
    let injectionStatus = null;
    const globallyEnabled = () => getContext().extensionSettings?.livingWorlds?.enabled === true;
    const message = text => { control('message').textContent = text; };

    control('enabled').checked = getDynamicContext();

    function readView() {
        try {
            return { view: currentChat(), error: null };
        } catch {
            return { view: { kind: 'invalid', message: 'Campaign metadata or required chat APIs are unavailable.', campaign: null, world: { kind: 'none' }, history: { kind: 'none' } }, error: true };
        }
    }

    function buildPreview() {
        const { view } = readView();
        const context = getContext();
        const messages = Array.isArray(context.chat) ? context.chat : [];
        const resolved = resolvePromptContext({
            view,
            messages,
            extensionEnabled: globallyEnabled(),
            dynamicContext: getDynamicContext(),
            boundary: null,
        });
        const built = resolved.decision === 'none'
            ? { text: '', warnings: [], characters: 0, omittedVariables: 0 }
            : buildPromptContext({ campaign: resolved.campaign, world: resolved.world });
        return { resolved, built };
    }

    function render() {
        if (disposed) return;
        const status = injectionStatus;
        const availability = [];
        const { view } = readView();
        availability.push(view.kind === 'configured' ? `Campaign: ${view.campaign.enabled ? 'enabled' : 'disabled'}` : 'Campaign: unavailable');
        availability.push(view.kind === 'configured' && view.world.kind === 'configured' ? 'World state: available' : 'World state: unavailable');
        availability.push(view.kind === 'configured' && view.history.kind === 'configured' ? 'Historical tracking: active' : 'Historical tracking: not established');
        control('availability').textContent = availability.join(' — ');
        let consistency = 'Historical consistency: not evaluated';
        try {
            const evaluated = historyStatus();
            consistency = `Historical consistency: ${evaluated.kind === 'current' ? 'consistent' : evaluated.kind === 'outdated' ? 'differs from the recorded revision' : evaluated.kind}`;
        } catch { /* reported through the preview warnings */ }
        control('consistency').textContent = consistency;
        if (status) {
            control('status').textContent = status.injected
                ? `Injecting (${status.decision}) — ${status.characters} characters at the last generation attempt.`
                : status.reason ?? 'Not injecting.';
            if (status.warnings.length) {
                control('size').textContent = status.warnings.join(' ');
            } else {
                control('size').textContent = status.characters ? `${status.characters} characters generated.` : '';
            }
        } else {
            control('status').textContent = getDynamicContext()
                ? 'Dynamic Context is enabled; the prompt is assembled at each generation start.'
                : 'Dynamic Context is disabled; no prompt is injected.';
            control('size').textContent = '';
        }
    }

    function renderPreview() {
        const { resolved, built } = buildPreview();
        const preview = control('preview');
        preview.hidden = !built.text.length;
        preview.textContent = built.text;
        const size = built.text.length
            ? `${built.characters} characters (approximate; the host does not provide a reliable token estimator through existing APIs).`
            : '';
        control('size').textContent = [size, ...resolved.warnings, ...built.warnings].filter(Boolean).join(' ');
        message(resolved.decision === 'none'
            ? `Nothing would be injected: ${resolved.reason}`
            : resolved.decision === 'campaign-only'
                ? 'Campaign context only; world state was withheld (see warnings).'
                : 'Campaign and world-state context would be injected at the generation boundary.');
    }

    function refreshPreview() {
        if (disposed) return;
        render();
        renderPreview();
    }

    const listen = (element, event, handler) => element.addEventListener(event, handler, { signal: listeners.signal });
    listen(control('enabled'), 'change', event => {
        try {
            setDynamicContext(event.currentTarget.checked);
            hooks.onPreferenceChanged?.();
            render();
            message(event.currentTarget.checked
                ? 'Dynamic Context enabled; the prompt is assembled at each generation start from committed state.'
                : 'Dynamic Context disabled; the registered prompt was cleared. Campaign management and historical tracking are unaffected.');
        } catch (error) {
            message(`${error.message} Reload to retry.`);
        }
    });
    listen(control('refresh'), 'click', () => refreshPreview());
    listen(control('copy'), 'click', () => {
        const text = control('preview').textContent;
        if (!text) { message('There is no prompt preview to copy. Refresh the preview first.'); return; }
        if (!navigator.clipboard?.writeText) {
            message('The clipboard is unavailable; select and copy the preview text manually.');
            return;
        }
        void navigator.clipboard.writeText(text).then(
            () => message('Prompt preview copied to the clipboard.'),
            () => message('The clipboard is unavailable; select and copy the preview text manually.'),
        );
    });
    render();
    renderPreview();
    return {
        refresh: refreshPreview,
        setStatus(status) {
            injectionStatus = status;
            render();
        },
        chatChanged() {
            // The injection already reported its cleared status through onResolved.
            render();
            renderPreview();
        },
        dispose() {
            disposed = true;
            listeners.abort();
        },
    };
}
