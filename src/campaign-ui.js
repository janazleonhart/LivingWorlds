import { createCampaign, editCampaign, EDITABLE_FIELDS, FIELD_LIMITS } from './campaign.js';
import { currentChat, isCurrentChat, persistCampaign, onChatChanged, confirmCampaignDeletion, getContext } from './integration.js';

/** One drawer-local form. Drafts and async callbacks never follow a chat switch. */
export function mountCampaignPanel(panel) {
    const control = name => panel.querySelector(`#living-worlds-campaign-${name}`);
    const listeners = new AbortController();
    let view;
    let draft = false;
    let dirty = false;
    let busy = false;
    let disposed = false;
    let revision = 0;
    const globallyEnabled = () => getContext().extensionSettings.livingWorlds?.enabled === true;
    const message = text => { control('message').textContent = text; };
    const enableHint = () => (globallyEnabled() ? '' : 'Enable Living Worlds to create or edit campaign configuration.');

    for (const [key, limit] of Object.entries(FIELD_LIMITS)) control(key).maxLength = limit;

    function updateControls() {
        const editable = view?.kind === 'configured' || (view?.kind === 'empty' && draft);
        const allowed = globallyEnabled() && !busy && !disposed;
        control('fields').hidden = !editable;
        control('fields').disabled = !allowed;
        control('create').hidden = view?.kind !== 'empty' || draft;
        control('create').disabled = !allowed;
        control('save').hidden = !editable;
        control('save').disabled = !allowed || !dirty;
        control('delete').hidden = view?.kind !== 'configured';
        control('delete').disabled = !allowed;
        control('refresh').disabled = busy || disposed;
    }

    function refresh(text = '') {
        if (disposed) return;
        revision++;
        draft = false;
        dirty = false;
        try {
            view = currentChat();
        } catch {
            view = { kind: 'invalid', message: 'Campaign metadata or required chat APIs are unavailable. Stored data was not changed.' };
        }
        for (const key of EDITABLE_FIELDS) {
            if (key === 'enabled') control(key).checked = view.campaign?.enabled ?? false;
            else control(key).value = view.campaign?.[key] ?? '';
        }
        control('status').textContent = view.kind === 'configured'
            ? `Campaign configured — ${view.campaign.enabled ? 'enabled' : 'disabled'}.`
            : view.kind === 'empty' ? 'This chat has no campaign.' : view.message;
        message(text || enableHint());
        updateControls();
    }

    async function perform(action) {
        if (busy || disposed || !globallyEnabled()) return;
        if (!isCurrentChat(view.target)) {
            refresh('Chat or configuration changed. Previous form values were discarded; review this chat before saving.');
            return;
        }
        const token = revision;
        const target = view.target;
        const active = () => !disposed && token === revision && globallyEnabled();
        busy = true;
        updateControls();
        message(action === 'delete' ? 'Awaiting deletion confirmation…' : 'Requesting campaign save…');
        try {
            let campaign = null;
            if (action === 'delete') {
                const confirmed = await confirmCampaignDeletion();
                if (!active()) return;
                if (!confirmed) { message('Deletion cancelled.'); return; }
            } else {
                const fields = Object.fromEntries(EDITABLE_FIELDS.map(key => [key,
                    key === 'enabled' ? control(key).checked : control(key).value,
                ]));
                campaign = view.kind === 'configured' ? editCampaign(view.campaign, fields) : createCampaign(fields);
            }
            const result = await persistCampaign(target, campaign, { active });
            if (active()) {
                refresh(result.current
                    ? 'Configuration updated in memory; host save completed without a durability acknowledgement. Reload to verify persistence and check host save errors.'
                    : 'Chat or configuration changed during saving. Current chat reloaded; verify persistence before continuing.');
            }
        } catch (error) {
            if (active()) message(`${error.message} Save not confirmed; in-memory data may differ from disk. Use Refresh / Discard to inspect current metadata.`);
        } finally {
            busy = false;
            if (!disposed) updateControls();
        }
    }

    const listen = (element, event, handler) => element.addEventListener(event, handler, { signal: listeners.signal });
    listen(control('create'), 'click', () => {
        if (busy || !globallyEnabled() || view.kind !== 'empty') return;
        if (!isCurrentChat(view.target)) { refresh('Chat changed. Review the current chat.'); return; }
        draft = true;
        dirty = true;
        control('status').textContent = 'New campaign — not saved.';
        message('Unsaved changes. Enter a campaign name and choose Save Campaign.');
        updateControls();
        control('name').focus();
    });
    listen(control('fields'), 'input', () => {
        dirty = true;
        message('Unsaved changes. Choose Save Campaign. Switching chats or refreshing discards this draft.');
        updateControls();
    });
    listen(control('save'), 'click', () => { void perform('save'); });
    listen(control('delete'), 'click', () => { void perform('delete'); });
    listen(control('refresh'), 'click', () => refresh(dirty ? 'Unsaved form changes discarded.' : 'Campaign configuration refreshed.'));
    const unsubscribe = onChatChanged(() => refresh(dirty ? 'Chat changed; previous unsaved form changes were discarded.' : ''));
    refresh();
    return {
        refresh,
        /** Availability/hint update only: the account preference never changes stored data or drafts. */
        enabledChanged() {
            if (disposed) return;
            message(enableHint());
            updateControls();
        },
        dispose() {
            disposed = true;
            revision++;
            listeners.abort();
            unsubscribe();
        },
    };
}
