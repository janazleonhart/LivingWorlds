import { createCampaign, editCampaign, EDITABLE_FIELDS, FIELD_LIMITS } from './campaign.js';
import { currentChat, isCurrentChat, persistCampaign, deleteCampaign, confirmCampaignDeletion, getContext } from './integration.js';

/** One drawer-local form. Drafts and async callbacks never follow a chat switch. */
export function mountCampaignPanel(panel, hooks = {}) {
    const control = name => panel.querySelector(`#living-worlds-campaign-${name}`);
    const listeners = new AbortController();
    let view;
    let draft = false;
    let dirty = false;
    let busy = false;
    let disposed = false;
    let revision = 0;
    let draftBase = null;
    const globallyEnabled = () => getContext().extensionSettings.livingWorlds?.enabled === true;
    const message = text => { control('message').textContent = text; };
    const enableHint = () => (globallyEnabled() ? '' : 'Enable Living Worlds to create or edit campaign configuration.');
    const storedFingerprint = candidate => (candidate?.kind === 'configured' ? JSON.stringify(candidate.campaign) : null);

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

    function readStored() {
        try {
            return currentChat();
        } catch {
            return { kind: 'invalid', message: 'Campaign metadata or required chat APIs are unavailable. Stored data was not changed.', world: { kind: 'none' }, branchOf: null };
        }
    }

    function refresh(text = '') {
        if (disposed) return;
        revision++;
        draft = false;
        dirty = false;
        view = readStored();
        draftBase = storedFingerprint(view);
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

    /** Draft-preserving re-read: unchanged stored data keeps the draft, changed data discards it. */
    function sync(text = '') {
        if (disposed) return;
        const next = readStored();
        if (storedFingerprint(next) !== draftBase) {
            refresh(draft && dirty ? 'Stored campaign changed; unsaved form changes were discarded.' : text);
            return;
        }
        view = next;
        updateControls();
        if (text) message(text);
        else if (!globallyEnabled()) message(enableHint());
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
            let campaign;
            if (action === 'delete') {
                const confirmed = await confirmCampaignDeletion();
                if (!active()) return;
                if (!confirmed) { message('Deletion cancelled.'); return; }
                campaign = null;
            } else {
                const fields = Object.fromEntries(EDITABLE_FIELDS.map(key => [key,
                    key === 'enabled' ? control(key).checked : control(key).value,
                ]));
                try {
                    campaign = view.kind === 'configured' ? editCampaign(view.campaign, fields) : createCampaign(fields);
                } catch (error) {
                    // Rejected before any mutation or save attempt: plain validation feedback only.
                    message(`${error.message} No changes were saved.`);
                    return;
                }
            }
            const result = await (campaign === null ? deleteCampaign(target, { active }) : persistCampaign(target, campaign, { active }));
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
            // The other section re-checks stored data after any attempted persistence.
            hooks.onSettled?.();
        }
    }

    const listen = (element, event, handler) => element.addEventListener(event, handler, { signal: listeners.signal });
    listen(control('create'), 'click', () => {
        if (busy || !globallyEnabled() || view.kind !== 'empty') return;
        if (!isCurrentChat(view.target)) { refresh('Chat changed. Review the current chat.'); return; }
        draft = true;
        dirty = true;
        draftBase = null;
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
    refresh();
    return {
        refresh,
        sync,
        chatChanged() {
            refresh(dirty ? 'Chat changed; previous unsaved form changes were discarded.' : '');
        },
        dispose() {
            disposed = true;
            revision++;
            listeners.abort();
        },
    };
}
