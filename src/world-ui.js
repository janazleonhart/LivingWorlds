import {
    advanceClock, buildWorldState, createVariable, deleteVariable, editVariable, formatClock,
    MAX_VARIABLES, parseIntegerText, parsePositiveMinutes, setClockToTime, VARIABLE_LIMITS, VARIABLE_TYPES,
} from './world.js';
import {
    currentChat, isCurrentChat, persistWorldState, discardWorldState, historyStatus,
    confirmClockRewind, confirmVariableDeletion, confirmWorldDiscard, confirmOutdatedSave, getContext,
} from './integration.js';

const CLOCK_STEPS = Object.freeze({ 'clock-1h': 60, 'clock-6h': 360, 'clock-1d': 1440 });
const ROLLBACK_WARNING = 'Recorded history follows this chat’s messages and selected swipes. A branch or checkpoint inherits the revisions recorded up to its branch point; world state from later in the original chat is flagged as inconsistent until you reconcile or save. State from before the recorded baseline cannot be restored.';
const UNSAVED = 'Unsaved world-state changes. Choose Save World State. Switching chats or refreshing discards them.';

/** Drawer-local world-state section. One draft covers the clock and all variables. */
export function mountWorldPanel(panel, hooks = {}) {
    const q = selector => panel.querySelector(selector);
    const control = name => panel.querySelector(`#living-worlds-world-${name}`);
    const listeners = new AbortController();
    let view;
    let draft = null;
    let draftBase = null;
    let dirty = false;
    let busy = false;
    let disposed = false;
    let revision = 0;
    let editor = null;
    const globallyEnabled = () => getContext().extensionSettings.livingWorlds?.enabled === true;
    const campaignEnabled = () => view?.kind === 'configured' && view.campaign.enabled === true;
    const message = text => { control('message').textContent = text; };
    const enableHint = () => (globallyEnabled() ? '' : 'Enable Living Worlds to change world state.');
    const storedFingerprint = candidate => (candidate?.kind === 'configured' ? JSON.stringify(candidate.world) : null);

    q('#living-worlds-variable-name').maxLength = VARIABLE_LIMITS.name;
    q('#living-worlds-variable-description').maxLength = VARIABLE_LIMITS.description;
    q('#living-worlds-variable-unit').maxLength = VARIABLE_LIMITS.unit;

    function updateControls() {
        const usable = !disposed && !busy && globallyEnabled() && campaignEnabled();
        const initialised = view?.kind === 'configured' && (view.world.kind === 'configured' || draft);
        control('fields').hidden = !initialised;
        // A disabled fieldset disables every clock and variable control inside it.
        control('fields').disabled = !usable;
        control('init').hidden = view?.kind !== 'configured' || view.world.kind !== 'none' || !!draft;
        control('init').disabled = !usable;
        control('discard').hidden = !(view?.kind === 'configured' || view?.kind === 'empty')
            || !view.world || (view.world.kind !== 'invalid' && view.world.kind !== 'foreign');
        control('discard').disabled = !globallyEnabled() || busy || disposed;
        control('save').hidden = !initialised;
        control('save').disabled = !usable || !dirty;
        control('refresh').hidden = view?.kind === 'unsupported' || view?.kind === 'invalid';
        control('refresh').disabled = busy || disposed;
        q('#living-worlds-variable-create').disabled = !usable || !draft || !!editor;
    }

    function readStored() {
        try {
            return currentChat();
        } catch {
            return { kind: 'invalid', message: 'Campaign metadata or required chat APIs are unavailable. Stored data was not changed.', world: { kind: 'none' }, branchOf: null };
        }
    }

    function renderVariables() {
        const list = q('#living-worlds-variables-list');
        list.replaceChildren();
        if (!draft) return;
        for (const variable of draft.variables) {
            const row = document.createElement('div');
            row.className = 'living-worlds-variable-row';
            row.dataset.id = variable.id;
            const name = document.createElement('b');
            name.textContent = variable.name;
            row.append(name);
            const line = document.createElement('div');
            line.textContent = `${variable.type} — ${String(variable.value)}${variable.unit ? ` ${variable.unit}` : ''}`;
            row.append(line);
            const constraints = [
                variable.min !== null ? `min ${variable.min}` : '',
                variable.max !== null ? `max ${variable.max}` : '',
                variable.description,
            ].filter(Boolean).join(' · ');
            if (constraints) {
                const extra = document.createElement('small');
                extra.textContent = constraints;
                row.append(extra);
            }
            const actions = document.createElement('div');
            actions.className = 'living-worlds-actions';
            for (const action of ['edit', 'delete']) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'menu_button';
                button.dataset.action = action;
                button.textContent = action === 'edit' ? 'Edit' : 'Delete';
                actions.append(button);
            }
            row.append(actions);
            list.append(row);
        }
        q('#living-worlds-variables-count').textContent = `${draft.variables.length} / ${MAX_VARIABLES}`;
    }

    /** Populates the editor inputs from the edited variable (or blank defaults). */
    function openEditor() {
        const variable = editor.mode === 'edit' ? draft.variables.find(entry => entry.id === editor.id) : null;
        q('#living-worlds-variable-name').value = variable?.name ?? '';
        q('#living-worlds-variable-description').value = variable?.description ?? '';
        q('#living-worlds-variable-type').value = variable?.type ?? 'integer';
        q('#living-worlds-variable-unit').value = variable?.unit ?? '';
        q('#living-worlds-variable-min').value = variable?.min == null ? '' : String(variable.min);
        q('#living-worlds-variable-max').value = variable?.max == null ? '' : String(variable.max);
        const type = q('#living-worlds-variable-type').value;
        const booleanValue = q('#living-worlds-variable-value-bool');
        const textValue = q('#living-worlds-variable-value');
        if (type === 'boolean') booleanValue.checked = variable?.value === true;
        else textValue.value = typeof variable?.value === 'string' ? variable.value : variable?.value == null ? '' : String(variable.value);
        renderEditor();
    }

    /** Updates editor visibility for the currently selected type without touching entered values. */
    function renderEditor() {
        const editorElement = q('#living-worlds-variable-editor');
        editorElement.hidden = !editor;
        if (!editor) return;
        const type = q('#living-worlds-variable-type').value;
        const booleanValue = q('#living-worlds-variable-value-bool');
        const textValue = q('#living-worlds-variable-value');
        booleanValue.hidden = type !== 'boolean';
        q('#living-worlds-variable-value-bool-label').hidden = type !== 'boolean';
        textValue.hidden = type === 'boolean';
        q('#living-worlds-variable-value-label').hidden = type === 'boolean';
        const numeric = type === 'integer' || type === 'decimal' || type === 'percentage';
        for (const field of ['min', 'max']) {
            q(`#living-worlds-variable-${field}`).hidden = !numeric;
            const label = q(`#living-worlds-variable-${field}-label`);
            if (label) label.hidden = !numeric;
        }
        const variable = editor.mode === 'edit' ? draft.variables.find(entry => entry.id === editor.id) : null;
        q('#living-worlds-variable-hint').textContent = variable && variable.type !== type
            ? 'Changing the type requires a value compatible with the new type; stored values are not converted automatically.'
            : '';
    }

    function render() {
        if (disposed) return;
        const stored = view?.world;
        const shown = draft ?? (stored?.kind === 'configured' ? stored.world : null);
        control('status').textContent = view.kind === 'unsupported' || view.kind === 'invalid'
            ? view.message
            : view.kind === 'empty'
                ? 'Create and save a campaign before configuring world state.'
                : stored.kind === 'configured' ? `World state configured — updated ${stored.world.updatedAt}.`
                    : stored.kind === 'none' && draft ? 'New world state — not saved.'
                        : stored.kind === 'none' ? 'World state is not configured for this campaign.'
                            : stored.message;
        const warning = q('#living-worlds-world-warning');
        warning.textContent = view.kind === 'configured'
            ? (view.branchOf ? `This chat is a branch or checkpoint of “${view.branchOf}”. ${ROLLBACK_WARNING}` : ROLLBACK_WARNING)
            : '';
        control('clock-display').textContent = shown ? `${formatClock(shown.clock)}${dirty ? ' (unsaved)' : ''}` : '';
        renderVariables();
        renderEditor();
        updateControls();
    }

    function refresh(text = '') {
        if (disposed) return;
        revision++;
        editor = null;
        dirty = false;
        view = readStored();
        const stored = view.world;
        if (stored.kind === 'configured') {
            draft = { clock: structuredClone(stored.world.clock), variables: structuredClone(stored.world.variables) };
            draftBase = JSON.stringify(stored.world);
        } else {
            draft = null;
            draftBase = null;
        }
        render();
        message(text || enableHint());
    }

    /** Draft-preserving re-read: unchanged stored world state keeps the draft, changed data discards it. */
    function sync(text = '') {
        if (disposed) return;
        const next = readStored();
        if (storedFingerprint(next.world) !== draftBase) {
            refresh(dirty ? 'Stored world state changed; unsaved changes were discarded.' : text);
            return;
        }
        view = next;
        render();
        if (text) message(text);
        else if (!globallyEnabled()) message(enableHint());
    }

    function markDirty(text = '') {
        dirty = true;
        render();
        message(text || UNSAVED);
    }

    function editClock(change) {
        if (!draft) return;
        try {
            draft.clock = change();
        } catch (error) {
            message(`${error.message} The clock was not changed.`);
            return;
        }
        markDirty();
    }

    async function perform(action) {
        if (busy || disposed || !globallyEnabled()) return;
        if (!isCurrentChat(view.target)) {
            refresh('Chat or configuration changed. The form was refreshed; review this chat before saving.');
            return;
        }
        const token = revision;
        const target = view.target;
        const active = () => !disposed && token === revision && globallyEnabled();
        busy = true;
        updateControls();
        try {
            if (action === 'save') {
                message('Requesting world-state save…');
                if (!campaignEnabled()) {
                    message('The campaign is disabled. Enable it before changing world state. No changes were saved.');
                    return;
                }
                if (!draft) { message('There are no world-state changes to save.'); return; }
                const history = historyStatus();
                if (history.kind === 'outdated') {
                    // An ordinary save must never silently supersede the recorded revision.
                    const confirmed = await confirmOutdatedSave();
                    if (!active()) return;
                    if (!confirmed) { message('Save cancelled. Reconcile history to restore the recorded revision, or save again to confirm the new revision.'); return; }
                } else if (history.kind === 'unresolved' && history.lastMessage >= 0) {
                    message('Historical tracking is unresolved for this conversation position. Confirm manual reconciliation in the History section before saving world state. No changes were saved.');
                    return;
                }
                let record;
                try {
                    record = buildWorldState(view.world.kind === 'configured' ? view.world.world : null, view.campaign.campaignId, draft);
                } catch (error) {
                    // Rejected before any mutation or save attempt: plain validation feedback only.
                    message(`${error.message} No changes were saved.`);
                    return;
                }
                const result = await persistWorldState(target, record, { active });
                if (active()) {
                    refresh(result.current
                        ? 'World state updated in memory; host save completed without a durability acknowledgement. Reload to verify persistence and check host save errors.'
                        : 'Chat or configuration changed during saving. Current chat reloaded; verify persistence before continuing.');
                }
            } else {
                message('Awaiting confirmation…');
                const confirmed = await confirmWorldDiscard();
                if (!active()) return;
                if (!confirmed) { message('Discard cancelled.'); return; }
                const result = await discardWorldState(target, { active });
                if (active()) {
                    refresh(result.current
                        ? 'Stored world state discarded in memory; host save completed without a durability acknowledgement. Reload to verify persistence.'
                        : 'Chat or configuration changed during saving. Current chat reloaded; verify persistence before continuing.');
                }
            }
        } catch (error) {
            if (active()) message(`${error.message} Save not confirmed; in-memory data may differ from disk. Use Refresh / Discard to inspect current metadata.`);
        } finally {
            busy = false;
            if (!disposed) updateControls();
            // The campaign section re-checks stored data after any attempted persistence.
            hooks.onSettled?.();
        }
    }

    const listen = (element, event, handler) => element.addEventListener(event, handler, { signal: listeners.signal });
    listen(control('init'), 'click', () => {
        if (busy || disposed || !globallyEnabled() || !campaignEnabled() || view.world.kind !== 'none' || draft) return;
        if (!isCurrentChat(view.target)) { refresh('Chat changed. Review the current chat.'); return; }
        // Explicit initialisation only: the draft stays local until Save World State.
        draft = { clock: { elapsedMinutes: 0 }, variables: [] };
        draftBase = null;
        markDirty('World state initialised as a draft at Day 1 — 00:00 with no variables. Choose Save World State to persist it.');
    });
    for (const [id, minutes] of Object.entries(CLOCK_STEPS)) {
        listen(q(`#living-worlds-${id}`), 'click', () => editClock(() => advanceClock(draft.clock, minutes)));
    }
    listen(q('#living-worlds-clock-advance'), 'click', () => {
        if (!draft) return;
        let minutes;
        try {
            minutes = parsePositiveMinutes(q('#living-worlds-clock-custom').value);
        } catch (error) {
            message(`${error.message} The clock was not changed.`);
            return;
        }
        editClock(() => advanceClock(draft.clock, minutes));
    });
    listen(q('#living-worlds-clock-set'), 'click', async () => {
        if (!draft) return;
        const tokenAtClick = revision;
        let proposed;
        try {
            proposed = setClockToTime(draft.clock,
                parseIntegerText(q('#living-worlds-set-day').value),
                parseIntegerText(q('#living-worlds-set-hour').value),
                parseIntegerText(q('#living-worlds-set-minute').value));
        } catch (error) {
            message(`${error.message} The clock was not changed.`);
            return;
        }
        if (proposed.elapsedMinutes < draft.clock.elapsedMinutes) {
            const confirmed = await confirmClockRewind();
            // A chat switch or refresh while the popup was open invalidates this draft edit.
            if (disposed || revision !== tokenAtClick) return;
            if (!confirmed) { message('Time change cancelled.'); return; }
        }
        draft.clock = proposed;
        markDirty();
    });
    const editorGuard = () => {
        if (!draft || editor) {
            if (editor) message('Finish or cancel the open variable editor first.');
            return true;
        }
        return false;
    };
    listen(q('#living-worlds-variable-create'), 'click', () => {
        if (busy || disposed || !globallyEnabled() || !campaignEnabled() || editorGuard()) return;
        editor = { mode: 'new' };
        openEditor();
        render();
        q('#living-worlds-variable-name').focus();
    });
    listen(q('#living-worlds-variables-list'), 'click', event => {
        const button = event.target?.closest?.('button[data-action]');
        const row = button?.closest?.('.living-worlds-variable-row');
        if (!button || !row || busy || disposed || !globallyEnabled() || !campaignEnabled()) return;
        if (editor) { message('Finish or cancel the open variable editor first.'); return; }
        const id = row.dataset.id;
        const variable = draft.variables.find(entry => entry.id === id);
        if (!variable) return;
        if (button.dataset.action === 'edit') {
            editor = { mode: 'edit', id };
            openEditor();
            render();
            return;
        }
        void (async () => {
            const confirmed = await confirmVariableDeletion(variable.name);
            if (disposed || !draft) return;
            if (!confirmed) { message('Deletion cancelled.'); return; }
            try {
                draft.variables = deleteVariable(draft.variables, id);
            } catch (error) {
                message(error.message);
                return;
            }
            markDirty('Variable removed from the draft. ' + UNSAVED);
        })();
    });
    listen(q('#living-worlds-variable-type'), 'input', () => renderEditor());
    listen(q('#living-worlds-variable-apply'), 'click', () => {
        if (!draft || !editor) return;
        const type = q('#living-worlds-variable-type').value;
        if (!VARIABLE_TYPES.includes(type)) { message('Choose one of the supported variable types.'); return; }
        const fields = {
            name: q('#living-worlds-variable-name').value,
            description: q('#living-worlds-variable-description').value,
            type,
            value: type === 'boolean' ? q('#living-worlds-variable-value-bool').checked : q('#living-worlds-variable-value').value,
            unit: q('#living-worlds-variable-unit').value,
            min: q('#living-worlds-variable-min').value,
            max: q('#living-worlds-variable-max').value,
        };
        try {
            draft.variables = editor.mode === 'new'
                ? createVariable(draft.variables, fields)
                : editVariable(draft.variables, editor.id, fields);
        } catch (error) {
            message(error.message);
            return;
        }
        editor = null;
        markDirty();
    });
    listen(q('#living-worlds-variable-cancel'), 'click', () => {
        editor = null;
        render();
    });
    listen(control('save'), 'click', () => { void perform('save'); });
    listen(control('discard'), 'click', () => { void perform('discard'); });
    listen(control('refresh'), 'click', () => refresh(dirty ? 'Unsaved world-state changes discarded.' : 'World state refreshed.'));
    refresh();
    return {
        refresh,
        sync,
        chatChanged() {
            refresh(dirty ? 'Chat changed; unsaved world-state changes were discarded.' : '');
        },
        dispose() {
            disposed = true;
            revision++;
            listeners.abort();
        },
    };
}
