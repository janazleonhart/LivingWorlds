import {
    currentChat, isCurrentChat, historyStatus, applicableHistory, establishHistoryBaseline,
    reconcileHistoryBaseline, persistWorldState, confirmBaselineEstablishment,
    confirmManualReconciliation, getContext,
} from './integration.js';
import { formatClock } from './world.js';

/** Drawer-local historical-state section. Evaluation is synchronous; saves stay explicit. */
export function mountHistoryPanel(panel, hooks = {}) {
    const control = name => panel.querySelector(`#living-worlds-history-${name}`);
    const listeners = new AbortController();
    let status = null;
    let inspectRecord = null;
    let busy = false;
    let disposed = false;
    let revision = 0;
    let inspectOpen = false;
    const globallyEnabled = () => getContext().extensionSettings.livingWorlds?.enabled === true;
    const campaignEnabled = () => status?.campaignEnabled === true;
    const message = text => { control('message').textContent = text; };

    function readStatus() {
        try {
            const view = currentChat();
            return { ...historyStatus(), campaignEnabled: view.kind === 'configured' && view.campaign.enabled === true };
        } catch {
            return { kind: 'inactive', message: 'Campaign metadata or required chat APIs are unavailable. Stored data was not changed.', reason: null, lastMessage: -1, baseline: null, revision: null, campaignEnabled: false };
        }
    }

    function renderInspect() {
        control('inspect').hidden = !inspectOpen;
        if (!inspectOpen) return;
        if (!inspectRecord) {
            control('inspect-detail').textContent = 'No recorded revision applies to the current conversation position.';
            return;
        }
        const names = inspectRecord.world.variables.map(variable => variable.name).join(', ');
        const summary = names.length > 160 ? `${names.slice(0, 157)}…` : names;
        control('inspect-detail').textContent = [
            `Revision ${inspectRecord.revisionId.slice(0, 8)}`,
            `message ${inspectRecord.messageId}${inspectRecord.swipeId === null ? '' : `, swipe ${inspectRecord.swipeId}`}`,
            `recorded ${inspectRecord.recordedAt}`,
            formatClock(inspectRecord.world.clock),
            `${inspectRecord.world.variables.length} variables${inspectRecord.world.variables.length ? `: ${summary}` : ''}`,
        ].join(' — ');
    }

    function render() {
        if (disposed) return;
        control('status').textContent = status?.message ?? '';
        const detail = [];
        if (status?.baseline) detail.push(`Baseline: message ${status.baseline.messageId}`);
        if (status?.revision) detail.push(`Latest valid revision: message ${status.revision.messageId}, recorded ${status.revision.recordedAt}`);
        detail.push(`Current position: message ${status?.lastMessage ?? -1}`);
        control('detail').textContent = detail.join(' — ');
        control('warning').textContent = status?.reason ?? '';
        const allowed = !busy && !disposed && globallyEnabled() && campaignEnabled();
        control('establish').hidden = !(status?.kind === 'untracked' || status?.kind === 'foreign');
        control('establish').disabled = !allowed || (status?.lastMessage ?? -1) < 0;
        control('reconcile').hidden = status?.kind !== 'outdated';
        control('reconcile').disabled = !allowed;
        control('manual').hidden = status?.kind !== 'unresolved' || (status?.lastMessage ?? -1) < 0;
        control('manual').disabled = !allowed;
        control('inspect-toggle').hidden = !status?.revision;
        control('inspect-toggle').disabled = busy || disposed;
        control('inspect-toggle').textContent = inspectOpen ? 'Hide Snapshot' : 'Inspect Current Snapshot';
        renderInspect();
    }

    function refresh(text = '') {
        if (disposed) return;
        revision++;
        busy = false;
        status = readStatus();
        inspectRecord = null;
        if (status.revision) {
            try {
                inspectRecord = applicableHistory();
            } catch {
                inspectRecord = null;
            }
        }
        render();
        message(text);
    }

    async function perform(action) {
        if (busy || disposed || !globallyEnabled() || !campaignEnabled()) return;
        if (!isCurrentChat(currentChat().target)) {
            refresh('Chat or configuration changed. The section was refreshed; review this chat before continuing.');
            return;
        }
        const token = revision;
        const target = currentChat().target;
        const active = () => !disposed && token === revision && globallyEnabled();
        busy = true;
        render();
        message('Awaiting confirmation…');
        try {
            if (action === 'establish') {
                const confirmed = await confirmBaselineEstablishment();
                if (!active()) return;
                if (!confirmed) { message('Baseline establishment cancelled.'); return; }
                const result = await establishHistoryBaseline(target, { active });
                if (active()) {
                    refresh(result.current
                        ? 'Historical baseline recorded in memory; host save completed without a durability acknowledgement. Reload to verify persistence and check host save errors.'
                        : 'Chat or configuration changed during saving. Current chat reloaded; verify persistence before continuing.');
                }
            } else if (action === 'reconcile') {
                const snapshot = applicableHistory();
                if (!snapshot) { refresh('The recorded revision is no longer available. Refresh to re-evaluate history.'); return; }
                message('Restoring the recorded revision…');
                const result = await persistWorldState(target, snapshot.world, { stamp: false, active });
                if (active()) {
                    refresh(result.current
                        ? 'Recorded revision restored in memory; host save completed without a durability acknowledgement. Reload to verify persistence and check host save errors.'
                        : 'Chat or configuration changed during saving. Current chat reloaded; verify persistence before continuing.');
                }
            } else {
                const confirmed = await confirmManualReconciliation();
                if (!active()) return;
                if (!confirmed) { message('Manual reconciliation cancelled.'); return; }
                const result = await reconcileHistoryBaseline(target, { active });
                if (active()) {
                    refresh(result.current
                        ? 'Manual reconciliation recorded in memory; host save completed without a durability acknowledgement. Reload to verify persistence and check host save errors.'
                        : 'Chat or configuration changed during saving. Current chat reloaded; verify persistence before continuing.');
                }
            }
        } catch (error) {
            if (active()) message(`${error.message} Save not confirmed; in-memory data may differ from disk. Use the section status to re-evaluate history.`);
        } finally {
            busy = false;
            if (!disposed) render();
            hooks.onSettled?.();
        }
    }

    const listen = (element, event, handler) => element.addEventListener(event, handler, { signal: listeners.signal });
    listen(control('establish'), 'click', () => { void perform('establish'); });
    listen(control('reconcile'), 'click', () => { void perform('reconcile'); });
    listen(control('manual'), 'click', () => { void perform('manual'); });
    listen(control('inspect-toggle'), 'click', () => {
        inspectOpen = !inspectOpen;
        render();
    });
    refresh();
    return {
        refresh,
        evaluate: () => refresh(''),
        chatChanged: () => refresh(''),
        historyChanged: () => refresh(''),
        dispose() {
            disposed = true;
            revision++;
            listeners.abort();
        },
    };
}
