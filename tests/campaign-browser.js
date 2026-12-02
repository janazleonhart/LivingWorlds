import { init, dispose } from '../index.js';
import { createHost } from './synthetic-host.js';

export async function runCampaignBrowserTests({ run, check, manifest, html }) {
    dispose();
    const host = createHost();
    host.manifest = manifest;
    host.html = html;
    globalThis.SillyTavern = host;
    globalThis.livingWorldsSyntheticHost = host;
    const el = name => document.querySelector(`#living-worlds-campaign-${name}`);
    const enter = (name, value) => {
        if (typeof value === 'boolean') el(name).checked = value;
        else el(name).value = value;
        el(name).dispatchEvent(new Event('input', { bubbles: true }));
    };
    const globalEnable = value => {
        const input = document.querySelector('#living-worlds-enabled');
        input.checked = value;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    async function until(condition) {
        for (let i = 0; i < 100; i++) {
            if (condition()) return;
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        throw new Error('Timed out waiting for synthetic operation');
    }
    async function save() {
        const before = host.writes.length;
        el('save').click();
        await until(() => host.writes.length > before && !el('refresh').disabled);
    }
    await init();

    await run('campaign creation is explicit, drafts are marked, and validation prevents empty names', async () => {
        check(el('status').textContent.includes('no campaign') && host.writes.length === 0, 'Automatic campaign created');
        el('create').click();
        check(!el('fields').hidden && el('message').textContent.includes('Unsaved'), 'Draft not shown');
        el('save').click();
        await until(() => !el('refresh').disabled);
        check(el('message').textContent.includes('name is required') && el('message').textContent.includes('No changes were saved'), 'Invalid name saved');
        check(!el('message').textContent.includes('durability'), 'Validation rejection claims persistence uncertainty');
        enter('name', 'Synthetic A');
        enter('description', 'Test-only description');
        check(host.writes.length === 0, 'Keystroke was saved');
        await save();
        check(host.saved.get('A').livingWorlds.campaign.name === 'Synthetic A', 'Campaign not persisted');
        check(el('message').textContent.includes('without a durability acknowledgement'), 'Misleading save status');
    });
    await run('saved configuration restores after synthetic reload and edits retain UUID', async () => {
        const id = host.saved.get('A').livingWorlds.campaign.campaignId;
        host.reload();
        check(el('name').value === 'Synthetic A', 'Reload lost configuration');
        enter('name', 'Synthetic A edited');
        enter('enabled', true);
        await save();
        check(host.saved.get('A').livingWorlds.campaign.campaignId === id, 'Edit replaced identity');
        check(host.saved.get('A').livingWorlds.campaign.enabled, 'Campaign enabled flag not saved');
        enter('enabled', false);
        await save();
        check(!host.saved.get('A').livingWorlds.campaign.enabled, 'Campaign disable failed');
    });
    await run('chat switching discards unsaved form values and keeps campaigns isolated', async () => {
        enter('description', 'Unsaved A draft');
        host.switchChat('B');
        check(el('fields').hidden && el('description').value === '', 'A draft leaked into B');
        check(el('message').textContent.includes('discarded'), 'Draft discard not communicated');
        el('create').click();
        enter('name', 'Synthetic B');
        await save();
        host.switchChat('A');
        check(el('name').value === 'Synthetic A edited' && el('description').value === 'Test-only description', 'Wrong campaign loaded');
        check(host.saved.get('B').livingWorlds.campaign.name === 'Synthetic B', 'B overwritten');
    });
    await run('silent target replacement cannot apply a stale form', async () => {
        enter('name', 'Must not reach B');
        const savedSwitch = host.eventSource;
        // Suppress notification to test the write-time target guard independently.
        const callbacks = host.listeners.get('chat_id_changed');
        host.listeners.set('chat_id_changed', new Set());
        host.switchChat('B');
        host.listeners.set('chat_id_changed', callbacks);
        el('save').click();
        check(el('name').value === 'Synthetic B', 'Stale form not refreshed');
        check(host.saved.get('B').livingWorlds.campaign.name === 'Synthetic B', 'Stale draft saved');
        check(host.eventSource === savedSwitch, 'Host changed');
    });
    await run('global disable preserves campaigns and disables configuration controls', async () => {
        const original = JSON.stringify(host.chats.get('B'));
        globalEnable(false);
        check(el('fields').disabled && el('delete').disabled, 'Controls remain active');
        check(JSON.stringify(host.chats.get('B')) === original, 'Disabling destroyed configuration');
        globalEnable(true);
        check(!el('fields').disabled, 'Re-enable failed');
    });
    await run('campaign content is displayed as literal text, never HTML', async () => {
        const content = '<img src=x onerror="document.body.dataset.compromised=1"><script>bad()</script>';
        enter('description', content);
        await save();
        host.reload();
        check(el('description').value === content, 'Literal text not preserved');
        check(!document.querySelector('#living-worlds-settings img, #living-worlds-settings script'), 'User content became HTML');
        check(!document.body.dataset.compromised, 'User content executed');
    });
    await run('deletion cancellation preserves data and affirmative confirmation deletes only this campaign', async () => {
        let confirmations = 0;
        host.confirm = async () => { confirmations++; return 0; };
        el('delete').click();
        await until(() => !el('refresh').disabled);
        check(confirmations === 1 && host.chats.get('B').livingWorlds.campaign, 'Deletion without confirmation');
        host.confirm = async () => { confirmations++; return 1; };
        el('delete').click();
        await until(() => !el('refresh').disabled);
        check(confirmations === 2 && !host.saved.get('B').livingWorlds.campaign, 'Confirmed deletion failed');
        check(host.saved.get('B').unrelated.value === 'B' && host.saved.get('A').livingWorlds.campaign, 'Deletion leaked');
    });
    await run('confirmation resolved after a chat switch cannot delete the new campaign', async () => {
        host.switchChat('A');
        let resolve;
        host.confirm = () => new Promise(done => { resolve = done; });
        el('delete').click();
        host.switchChat('B');
        resolve(1);
        await until(() => !el('refresh').disabled);
        check(host.chats.get('A').livingWorlds.campaign && !host.chats.get('B').livingWorlds.campaign, 'Stale confirmation deleted data');
    });
    await run('unsupported and malformed metadata remains untouched with actions disabled', async () => {
        for (const value of [null, { campaign: { schemaVersion: 99 } }]) {
            host.chats.get('B').livingWorlds = value;
            host.switchChat('B');
            const original = JSON.stringify(host.chats.get('B'));
            check(el('fields').hidden && el('create').hidden && el('delete').hidden, 'Invalid data editable');
            el('refresh').click();
            check(JSON.stringify(host.chats.get('B')) === original, 'Malformed data overwritten');
        }
    });
    await run('group and absent chats cannot create or edit campaigns', async () => {
        host.switchChat('A', 'synthetic-group');
        check(el('status').textContent.includes('Group chats') && el('create').hidden && el('fields').hidden, 'Group editable');
        host.switchChat(undefined);
        check(el('status').textContent.includes('individual') && el('create').hidden, 'Absent chat editable');
    });
    await run('chat listeners stay singular across init and are removed on dispose', async () => {
        host.switchChat('A');
        await Promise.all([init(), init(), init()]);
        check(host.listeners.get('chat_id_changed').size === 1, 'Duplicate chat listener');
        check(host.listeners.get('chat_renamed').size === 1, 'Duplicate rename listener');
        dispose();
        check(host.listeners.get('chat_id_changed').size === 0 && host.listeners.get('chat_renamed').size === 0, 'Listener cleanup failed');
        await init();
    });
    await run('save completion after a switch cannot overwrite the new chat or its UI', async () => {
        let resolve;
        host.finishSave = () => new Promise(done => { resolve = done; });
        enter('name', 'Synthetic A delayed');
        el('save').click();
        await until(() => !!resolve);
        host.switchChat('B');
        const before = el('status').textContent;
        resolve();
        await until(() => !el('refresh').disabled);
        check(el('status').textContent === before, 'Old completion changed new status');
        check(host.chats.get('B').livingWorlds.campaign.schemaVersion === 99, 'Old completion overwrote B');
        host.finishSave = async () => {};
        host.switchChat('A');
    });
    await run('manager disable during confirmation cancels the pending delete', async () => {
        let resolve;
        host.confirm = () => new Promise(done => { resolve = done; });
        el('delete').click();
        dispose();
        resolve(1);
        await new Promise(done => setTimeout(done, 0));
        check(host.chats.get('A').livingWorlds.campaign, 'Disposed operation deleted campaign');
        await init();
    });
    await run('toggling the account preference preserves an unsaved draft', async () => {
        host.switchChat('A');
        enter('name', 'A unsaved draft title');
        globalEnable(false);
        check(el('fields').disabled && el('name').value === 'A unsaved draft title'
            && el('message').textContent.includes('Enable Living Worlds'), 'Toggle discarded the draft or controls stayed active');
        globalEnable(true);
        check(el('name').value === 'A unsaved draft title' && !el('save').disabled, 'Draft lost after re-enable');
        await save();
        check(host.saved.get('A').livingWorlds.campaign.name === 'A unsaved draft title', 'Draft not saved after re-enable');
    });
}
