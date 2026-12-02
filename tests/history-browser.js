import { init, dispose } from '../index.js';
import { createHost } from './synthetic-host.js';

export async function runHistoryBrowserTests({ run, check }) {
    dispose();
    const host = createHost();
    host.manifest = await (await fetch('../manifest.json')).json();
    host.html = await (await fetch('../settings.html')).text();
    globalThis.SillyTavern = host;
    globalThis.livingWorldsSyntheticHost = host;
    const q = selector => document.querySelector(selector);
    const history = name => q(`#living-worlds-history-${name}`);
    const world = name => q(`#living-worlds-world-${name}`);
    const clockDisplay = () => q('#living-worlds-world-clock-display');
    const campaign = name => q(`#living-worlds-campaign-${name}`);
    const enter = (element, value) => {
        if (typeof value === 'boolean') element.checked = value;
        else element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const globalEnable = value => {
        const input = q('#living-worlds-enabled');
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
    async function saveWorld() {
        const before = host.writes.length;
        world('save').click();
        await until(() => host.writes.length > before && !world('refresh').disabled);
    }
    host.chats.set('C', { integrity: 'synthetic-C', unrelated: { value: 'C' } });
    await init();

    await run('a configured campaign without tracking offers the baseline and saves without stamps', async () => {
        host.switchChat('C');
        campaign('create').click();
        enter(campaign('name'), 'History campaign');
        enter(campaign('enabled'), true);
        campaign('save').click();
        await until(() => host.writes.length === 1 && !campaign('refresh').disabled);
        world('init').click();
        await saveWorld();
        host.sendMessage('C', 'Intro', { is_user: true });
        host.sendMessage('C', 'Reply');
        await until(() => history('status').textContent.includes('not established'));
        check(!history('establish').hidden && history('reconcile').hidden && history('manual').hidden, 'Baseline action wrong');
        check(host.threads.get('C').every(entry => entry.extra.livingWorlds === undefined), 'Untracked save stamped messages');
    });

    await run('establishing the baseline records the current state at the current message', async () => {
        host.threads.get('C')[1].extra.image = 'synthetic.png';
        history('establish').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(history('detail').textContent.includes('Baseline: message 1'), 'Baseline position wrong');
        check(history('detail').textContent.includes('Current position: message 1'), 'Position display wrong');
        history('inspect-toggle').click();
        check(history('inspect-detail').textContent.includes('Revision') && history('inspect-detail').textContent.includes('Day 1 — 00:00'), 'Inspect lacks revision details');
        check(host.threads.get('C')[1].extra.livingWorlds.messageId === 1, 'Baseline not stamped');
        check(host.threads.get('C')[1].extra.image === 'synthetic.png', 'Unrelated extras damaged');
    });

    await run('tracked saves advance the authoritative revision at the same position', async () => {
        q('#living-worlds-clock-1h').click();
        await saveWorld();
        check(history('status').textContent.includes('History is consistent'), 'Tracked save left history inconsistent');
        check(host.threads.get('C')[1].extra.livingWorlds.world.clock.elapsedMinutes === 60, 'Revision not updated');
        check(host.threads.get('C')[1].extra.livingWorlds.previousRevisionId !== null, 'Revision chain broken');
        check(history('inspect-detail').textContent.includes('Day 1 — 01:00'), 'Inspect not refreshed');
    });

    await run('editing the last message after a later save flags the older revision for reconciliation', async () => {
        host.sendMessage('C', 'Continued');
        q('#living-worlds-clock-1h').click();
        await saveWorld();
        check(history('detail').textContent.includes('Latest valid revision: message 2'), 'Second revision not recorded');
        host.editMessage('C', 2, 'Continued rewritten');
        await until(() => history('status').textContent.includes('differs from the recorded revision'));
        check(!history('reconcile').hidden && history('warning').textContent.includes('Reconcile'), 'Reconcile not offered');
        const staleStamp = JSON.stringify(host.threads.get('C')[2].extra.livingWorlds);
        q('#living-worlds-clock-1h').click();
        host.confirm = async () => 0;
        world('save').click();
        await until(() => world('message').textContent.includes('Save cancelled'));
        check(JSON.stringify(host.threads.get('C')[2].extra.livingWorlds) === staleStamp, 'Cancelled save changed revisions');
        host.confirm = async () => 1;
        history('reconcile').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(clockDisplay().textContent.startsWith('Day 1 — 01:00'), 'Reconciliation did not restore the recorded clock');
        check(JSON.stringify(host.threads.get('C')[2].extra.livingWorlds) === staleStamp, 'Restore stamped a duplicate');
    });

    await run('deleting the last message falls back to the surviving revision', async () => {
        host.sendMessage('C', 'More');
        q('#living-worlds-clock-1h').click();
        await saveWorld();
        host.deleteMessage('C', 3);
        await until(() => history('status').textContent.includes('differs from the recorded revision'));
        check(history('detail').textContent.includes('Latest valid revision: message 1'), 'Fallback revision wrong');
        history('reconcile').click();
        await until(() => history('status').textContent.includes('History is consistent'));
    });

    await run('alternative swipes carry their own revisions and regeneration changes nothing', async () => {
        host.sendMessage('C', 'The choice');
        const writes = host.writes.length;
        host.addSwipe('C', 3, 'The choice');
        await until(() => history('status').textContent.includes('History is consistent'));
        check(host.writes.length === writes, 'Regeneration triggered a write');
        enter(q('#living-worlds-clock-custom'), '300');
        q('#living-worlds-clock-advance').click();
        await saveWorld();
        const swipeRevision = host.threads.get('C')[3].extra.livingWorlds.revisionId;
        check(host.threads.get('C')[3].extra.livingWorlds.swipeId === 1, 'Swipe revision misattributed');
        host.selectSwipe('C', 3, 0);
        await until(() => history('status').textContent.includes('differs from the recorded revision'));
        history('reconcile').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(clockDisplay().textContent.includes('— 01:00'), 'Unrecorded alternative inherited the other swipe state');
        host.selectSwipe('C', 3, 1);
        await until(() => history('status').textContent.includes('differs from the recorded revision'));
        history('reconcile').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(clockDisplay().textContent.includes('— 06:00'), 'Recorded swipe state not restored');
        check(host.threads.get('C')[3].extra.livingWorlds.revisionId === swipeRevision, 'Swipe revision replaced');
    });

    await run('unresolved history blocks ordinary saves and manual reconciliation re-anchors', async () => {
        host.editMessage('C', 0, 'Intro rewritten');
        await until(() => history('status').textContent.includes('no valid revision applies'));
        check(!history('manual').hidden && history('reconcile').hidden, 'Unresolved actions wrong');
        const writes = host.writes.length;
        q('#living-worlds-clock-1h').click();
        world('save').click();
        await until(() => world('message').textContent.includes('unresolved'));
        check(host.writes.length === writes, 'Unresolved save wrote anyway');
        host.confirm = async () => 0;
        history('manual').click();
        await until(() => history('message').textContent.includes('Manual reconciliation cancelled'));
        host.confirm = async () => 1;
        history('manual').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(history('detail').textContent.includes('Baseline: message 3'), 'Re-anchor position wrong');
    });

    await run('branching from a recorded position flags later state until reconciled', async () => {
        host.sendMessage('C', 'After the re-anchor');
        q('#living-worlds-clock-1h').click();
        await saveWorld();
        host.setMessages('Branch', structuredClone(host.threads.get('C').slice(0, 4)));
        host.chats.set('Branch', { ...JSON.parse(JSON.stringify(host.saved.get('C'))), integrity: 'synthetic-branch', main_chat: 'C' });
        host.switchChat('Branch');
        await until(() => history('status').textContent.includes('differs from the recorded revision'));
        check(world('warning').textContent.includes('branch or checkpoint of'), 'Branch warning missing');
        history('reconcile').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(clockDisplay().textContent.includes('— 06:00'), 'Branch imported future state');
        q('#living-worlds-clock-1d').click();
        await saveWorld();
        host.switchChat('C');
        await until(() => history('status').textContent.includes('History is consistent'));
        check(clockDisplay().textContent.includes('— 08:00'), 'Branch progression leaked back');
    });

    await run('branching before the baseline reports unresolved history specifically', async () => {
        host.setMessages('Early', structuredClone(host.threads.get('C').slice(0, 2)));
        host.chats.set('Early', { ...JSON.parse(JSON.stringify(host.saved.get('C'))), integrity: 'synthetic-early', main_chat: 'C' });
        host.switchChat('Early');
        await until(() => history('status').textContent.includes('no valid revision applies'));
        check(history('warning').textContent.includes('not part of this conversation'), 'Baseline gap not explained');
        history('manual').click();
        await until(() => history('status').textContent.includes('History is consistent'));
        check(history('detail').textContent.includes('Baseline: message 1'), 'Manual re-anchor wrong');
    });

    await run('campaign deletion removes tracking and replacement campaigns start untracked', async () => {
        host.switchChat('C');
        host.confirm = async () => 1;
        const writes = host.writes.length;
        campaign('delete').click();
        await until(() => host.writes.length > writes && !campaign('refresh').disabled);
        campaign('create').click();
        enter(campaign('name'), 'Replacement campaign');
        enter(campaign('enabled'), true);
        campaign('save').click();
        await until(() => !campaign('refresh').disabled);
        world('init').click();
        await saveWorld();
        check(history('status').textContent.includes('not established'), 'Replacement inherited tracking');
        check(host.threads.get('C')[3].extra.livingWorlds.campaignId !== host.saved.get('C').livingWorlds.campaign.campaignId, 'Old snapshot restored for replacement');
    });

    await run('enablement changes re-evaluate history without discarding drafts', async () => {
        enter(campaign('enabled'), false);
        campaign('save').click();
        await until(() => !campaign('refresh').disabled);
        check(history('establish').disabled, 'History actions stayed enabled for a disabled campaign');
        globalEnable(false);
        check(history('establish').disabled, 'Global disable left history actions enabled');
        globalEnable(true);
        check(history('establish').disabled, 'Global re-enable ignored the disabled campaign');
        enter(campaign('enabled'), true);
        campaign('save').click();
        await until(() => !campaign('refresh').disabled);
        check(!history('establish').disabled, 'Campaign re-enable failed');
    });
}
