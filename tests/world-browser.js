import { init, dispose } from '../index.js';
import { createHost } from './synthetic-host.js';

export async function runWorldBrowserTests({ run, check }) {
    dispose();
    const host = createHost();
    host.manifest = await (await fetch('../manifest.json')).json();
    host.html = await (await fetch('../settings.html')).text();
    globalThis.SillyTavern = host;
    // The cached /script.js saver stub dispatches through this global.
    globalThis.livingWorldsSyntheticHost = host;
    const q = selector => document.querySelector(selector);
    const world = name => q(`#living-worlds-world-${name}`);
    const clock = name => q(`#living-worlds-${name}`);
    const campaign = name => q(`#living-worlds-campaign-${name}`);
    const variable = name => q(`#living-worlds-variable-${name}`);
    const rows = () => [...document.querySelectorAll('.living-worlds-variable-row')];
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

    await run('world controls stay hidden until a campaign exists and opening chats writes nothing', async () => {
        host.switchChat('C');
        check(world('status').textContent.includes('Create and save a campaign'), 'World controls offered without a campaign');
        check(world('init').hidden && world('save').hidden && !world('refresh').hidden, 'World actions wrong for campaign-less chat');
        check(host.writes.length === 0, 'Opening a chat wrote world state');
        host.switchChat(undefined);
        check(world('status').textContent.includes('individual'), 'Unsupported chat not explained');
        check(world('refresh').hidden, 'Refresh offered for unsupported chat');
        host.switchChat('C');
    });

    await run('initialisation is explicit and manual clock controls preview before saving', async () => {
        campaign('create').click();
        enter(campaign('name'), 'World test campaign');
        enter(campaign('enabled'), true);
        campaign('save').click();
        await until(() => host.writes.length === 1 && !campaign('refresh').disabled);
        check(world('status').textContent.includes('not configured'), 'World state auto-initialised');
        check(host.writes.length === 1 && host.saved.get('C').livingWorlds.world === undefined, 'Initialisation persisted without the explicit save');
        world('init').click();
        check(world('status').textContent.includes('New world state') && world('clock-display').textContent === 'Day 1 — 00:00 (unsaved)', 'Initialisation draft wrong');
        clock('clock-1h').click();
        check(world('clock-display').textContent.startsWith('Day 1 — 01:00'), 'Hour advance failed');
        clock('clock-6h').click();
        clock('clock-1d').click();
        check(world('clock-display').textContent.startsWith('Day 2 — 07:00'), 'Day advance failed');
        enter(clock('clock-custom'), '90');
        clock('clock-advance').click();
        check(world('clock-display').textContent.startsWith('Day 2 — 08:30'), 'Custom advance failed');
        await saveWorld();
        check(host.saved.get('C').livingWorlds.world.clock.elapsedMinutes === 1950, 'Clock not persisted');
        check(host.saved.get('C').livingWorlds.campaign.name === 'World test campaign', 'World save damaged campaign');
        check(world('message').textContent.includes('without a durability acknowledgement'), 'Save status unclear');
        check(world('clock-display').textContent === 'Day 2 — 08:30', 'Saved clock display wrong');
    });

    await run('setting time confirms backwards moves and rejects invalid input', async () => {
        enter(clock('set-day'), '1');
        enter(clock('set-hour'), '0');
        enter(clock('set-minute'), '0');
        host.confirm = async () => 0;
        clock('clock-set').click();
        await until(() => world('message').textContent.includes('Time change cancelled'));
        check(world('clock-display').textContent.startsWith('Day 2 — 08:30'), 'Cancelled set changed the clock');
        host.confirm = async () => 1;
        clock('clock-set').click();
        await until(() => world('clock-display').textContent.startsWith('Day 1 — 00:00 (unsaved)'));
        enter(clock('set-hour'), '24');
        clock('clock-set').click();
        check(world('message').textContent.includes('Hour must be') && world('clock-display').textContent.startsWith('Day 1 — 00:00'), 'Invalid hour accepted');
        for (const bad of ['-5', '1.5', 'abc']) {
            enter(clock('clock-custom'), bad);
            clock('clock-advance').click();
            check(world('message').textContent.includes('whole number'), `Invalid advancement accepted: ${bad}`);
        }
        enter(clock('clock-custom'), '1440');
        clock('clock-advance').click();
        check(world('clock-display').textContent.startsWith('Day 2 — 00:00'), 'Midnight rollover failed');
        await saveWorld();
    });

    await run('typed variables can be created, listed, edited, and deleted with confirmation', async () => {
        variable('create').click();
        check(!variable('editor').hidden, 'Editor not shown');
        enter(variable('name'), 'Population');
        enter(variable('value'), '1000');
        enter(variable('unit'), 'people');
        variable('apply').click();
        check(variable('editor').hidden && q('#living-worlds-variables-count').textContent === '1 / 100', 'Integer variable not created');
        check(rows()[0].textContent.includes('integer — 1000 people'), 'Variable row wrong');
        variable('create').click();
        enter(variable('name'), ' population ');
        enter(variable('value'), '2');
        variable('apply').click();
        check(world('message').textContent.includes('already exists'), 'Duplicate name accepted');
        variable('cancel').click();
        variable('create').click();
        enter(variable('name'), 'Mood');
        enter(variable('type'), 'percentage');
        enter(variable('value'), '150');
        variable('apply').click();
        check(world('message').textContent.includes('between 0 and 100'), 'Out-of-range percentage accepted');
        check(world('message').textContent.includes('variable was not changed'), 'Rejection not explicit');
        enter(variable('value'), '50');
        enter(variable('min'), '20');
        enter(variable('max'), '80');
        variable('apply').click();
        check(q('#living-worlds-variables-count').textContent === '2 / 100', 'Percentage variable not created');
        check(q('#living-worlds-variables-list').textContent.includes('min 20 · max 80'), 'Bounds not displayed');
        await saveWorld();
        const id = rows()[0].dataset.id;
        check(host.saved.get('C').livingWorlds.world.variables.length === 2, 'Variables not saved');
        const writesBeforeEdit = host.writes.length;
        rows()[0].querySelector('button[data-action="edit"]').click();
        enter(variable('name'), 'Populace');
        variable('apply').click();
        check(rows()[0].dataset.id === id, 'Edit replaced identity');
        check(host.writes.length === writesBeforeEdit, 'Edit saved without the explicit save');
        host.confirm = async () => 0;
        rows()[0].querySelector('button[data-action="delete"]').click();
        await until(() => world('message').textContent.includes('Deletion cancelled'));
        check(rows().length === 2, 'Cancelled deletion removed the variable');
        host.confirm = async () => 1;
        rows()[0].querySelector('button[data-action="delete"]').click();
        await until(() => world('message').textContent.includes('removed from the draft'));
        await saveWorld();
        check(host.saved.get('C').livingWorlds.world.variables.length === 1, 'Confirmed deletion failed');
    });

    await run('user content renders as literal text and boolean/text types round-trip', async () => {
        const hostile = '<img src=x onerror="document.body.dataset.compromised=1"><script>bad()</script>';
        variable('create').click();
        enter(variable('name'), 'Rumour');
        enter(variable('type'), 'text');
        enter(variable('value'), hostile);
        variable('apply').click();
        check(q('#living-worlds-variables-list').textContent.includes(hostile), 'Text value not shown literally');
        check(!q('#living-worlds-settings img') && !document.body.dataset.compromised, 'User content executed');
        variable('create').click();
        enter(variable('name'), 'Flag');
        enter(variable('type'), 'boolean');
        check(!variable('value-bool').hidden && variable('value').hidden, 'Boolean widget wrong');
        enter(variable('value-bool'), true);
        variable('apply').click();
        check(q('#living-worlds-variables-list').textContent.includes('boolean — true'), 'Boolean value wrong');
        await saveWorld();
        host.reload();
        check(q('#living-worlds-variables-list').textContent.includes(hostile), 'Reload lost text variable');
        check(!q('#living-worlds-settings img, #living-worlds-settings script'), 'Reload rendered user content as HTML');
        check(host.saved.get('C').livingWorlds.world.variables.length === 3, 'Reload lost variables');
    });

    await run('explicit type changes require compatible values and keep stored data on rejection', async () => {
        const before = JSON.stringify(host.chats.get('C').livingWorlds.world.variables);
        variable('create').click();
        enter(variable('name'), 'Gold');
        enter(variable('type'), 'integer');
        enter(variable('value'), '5000');
        variable('apply').click();
        const goldRow = () => rows().find(row => row.textContent.includes('Gold'));
        goldRow().querySelector('button[data-action="edit"]').click();
        enter(variable('type'), 'percentage');
        check(variable('hint').textContent.includes('compatible'), 'Type-change warning missing');
        variable('apply').click();
        check(world('message').textContent.includes('not changed') && JSON.stringify(host.chats.get('C').livingWorlds.world.variables) === before, 'Incompatible conversion applied');
        enter(variable('value'), '75');
        variable('apply').click();
        check(goldRow().textContent.includes('percentage — 75'), 'Explicit conversion failed');
        variable('cancel').click();
    });

    await run('campaign and world-state saves never overwrite each other; drafts survive unrelated settles', async () => {
        const writes = host.writes.length;
        clock('clock-1h').click();
        const campaignBefore = JSON.stringify(host.saved.get('C').livingWorlds.campaign);
        await saveWorld();
        const worldBefore = JSON.stringify(host.saved.get('C').livingWorlds.world);
        check(JSON.stringify(host.saved.get('C').livingWorlds.campaign) === campaignBefore, 'World save changed campaign');
        enter(campaign('description'), 'Updated campaign note');
        campaign('save').click();
        await until(() => host.writes.length > writes + 1 && !campaign('refresh').disabled);
        check(world('clock-display').textContent.includes('— 01:00'), 'Campaign save disturbed the world draft');
        check(JSON.stringify(host.saved.get('C').livingWorlds.world) === worldBefore, 'Campaign save changed world state');
    });

    await run('global enable toggling preserves the world draft while disabling controls', async () => {
        clock('clock-1h').click();
        globalEnable(false);
        check(world('fields').disabled && world('clock-display').textContent.includes('(unsaved)'), 'Toggle destroyed the draft');
        globalEnable(true);
        check(!world('fields').disabled && world('clock-display').textContent.includes('(unsaved)'), 'Draft lost after re-enable');
        await saveWorld();
    });

    await run('chat isolation keeps world state separate and disabled campaigns stay readable', async () => {
        host.switchChat('A');
        check(world('status').textContent.includes('Create and save a campaign') && world('init').hidden, 'A inherited C world state');
        host.switchChat('C');
        check(world('clock-display').textContent.startsWith('Day 2 — 02:00'), 'C lost its clock');
        enter(campaign('enabled'), false);
        campaign('save').click();
        await until(() => !campaign('refresh').disabled);
        check(world('fields').disabled && world('clock-display').textContent.startsWith('Day 2 — 02:00'), 'Disabled campaign hid or changed world state');
        check(JSON.stringify(host.saved.get('C').livingWorlds.world) === JSON.stringify(host.writes.at(-1).metadata.livingWorlds.world), 'Disable changed world state');
        enter(campaign('enabled'), true);
        campaign('save').click();
        await until(() => !campaign('refresh').disabled);
    });

    await run('the rollback warning describes implemented behaviour and branches are named specifically', async () => {
        check(world('warning').textContent.includes('State from before the recorded baseline cannot be restored'), 'General warning missing');
        host.chats.get('C').main_chat = 'A';
        host.switchChat('C');
        check(world('warning').textContent.includes('branch or checkpoint of “A”'), 'Branch-specific warning missing');
        delete host.chats.get('C').main_chat;
        host.switchChat('C');
        check(!world('warning').textContent.includes('branch or checkpoint of'), 'Branch warning leaked to a main chat');
    });

    await run('campaign deletion removes associated world state after confirmation', async () => {
        const writes = host.writes.length;
        host.confirm = async () => 0;
        campaign('delete').click();
        await until(() => campaign('message').textContent.includes('Deletion cancelled'));
        check(host.saved.get('C').livingWorlds.world, 'Cancelled deletion removed world state');
        host.confirm = async () => 1;
        campaign('delete').click();
        await until(() => host.writes.length > writes && !campaign('refresh').disabled);
        check(host.saved.get('C').livingWorlds.world === undefined, 'Confirmed deletion kept world state');
        check(host.saved.get('C').livingWorlds.campaign === undefined, 'Campaign survived deletion');
        check(world('status').textContent.includes('Create and save a campaign'), 'World section not reset after deletion');
    });

    await run('malformed world state is preserved, read-only, and discardable by explicit confirmation', async () => {
        campaign('create').click();
        enter(campaign('name'), 'Replacement campaign');
        enter(campaign('enabled'), true);
        campaign('save').click();
        await until(() => !campaign('refresh').disabled);
        host.reload();
        host.chats.get('C').livingWorlds.world = { schemaVersion: 9 };
        host.switchChat('C');
        check(world('status').textContent.includes('Unsupported world-state schema version'), 'Malformed state not reported');
        check(world('init').hidden && world('fields').hidden && !world('discard').hidden, 'Malformed state editable');
        const original = JSON.stringify(host.chats.get('C').livingWorlds);
        const writes = host.writes.length;
        host.confirm = async () => 0;
        world('discard').click();
        await until(() => world('message').textContent.includes('Discard cancelled'));
        check(JSON.stringify(host.chats.get('C').livingWorlds) === original && host.writes.length === writes, 'Cancelled discard changed data');
        host.confirm = async () => 1;
        world('discard').click();
        await until(() => host.writes.length > writes && !world('refresh').disabled);
        check(host.saved.get('C').livingWorlds.world === undefined, 'Confirmed discard failed');
        check(host.saved.get('C').livingWorlds.campaign.name === 'Replacement campaign', 'Discard damaged campaign');
        check(host.saved.get('C').unrelated.value === 'C', 'Discard leaked beyond the namespace');
    });

    await run('action rows use the responsive no-wrap layout', async () => {
        const actions = q('#living-worlds-settings .living-worlds-actions');
        check(getComputedStyle(actions).display === 'flex', 'Action row is not flex');
        check(getComputedStyle(actions.querySelector('.menu_button')).whiteSpace === 'nowrap', 'Button labels can wrap');
    });
}
