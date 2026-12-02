// Optional, dependency-free synthetic browser harness. Never serves runtime data or .git.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const base = '/scripts/extensions/third-party/LivingWorlds/';
const files = new Map([
    ['tests/browser.html', 'text/html'],
    ['tests/browser.js', 'text/javascript'],
    ['index.js', 'text/javascript'],
    ['src/integration.js', 'text/javascript'],
    ['src/campaign.js', 'text/javascript'],
    ['src/campaign-ui.js', 'text/javascript'],
    ['src/world.js', 'text/javascript'],
    ['src/world-ui.js', 'text/javascript'],
    ['src/history.js', 'text/javascript'],
    ['src/history-ui.js', 'text/javascript'],
    ['src/prompt.js', 'text/javascript'],
    ['src/resolver.js', 'text/javascript'],
    ['src/injection.js', 'text/javascript'],
    ['src/context-ui.js', 'text/javascript'],
    ['tests/campaign-browser.js', 'text/javascript'],
    ['tests/world-browser.js', 'text/javascript'],
    ['tests/history-browser.js', 'text/javascript'],
    ['tests/context-browser.js', 'text/javascript'],
    ['tests/synthetic-host.js', 'text/javascript'],
    ['tests/host-save.js', 'text/javascript'],
    ['manifest.json', 'application/json'],
    ['settings.html', 'text/html'],
    ['style.css', 'text/css'],
]);
const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    const file = pathname === '/script.js' ? 'tests/host-save.js' : pathname.startsWith(base) ? pathname.slice(base.length) : '';
    if (request.method !== 'GET' || !files.has(file)) {
        response.writeHead(404).end();
        return;
    }
    try {
        const content = await readFile(new URL(file, root));
        response.writeHead(200, { 'Content-Type': `${files.get(file)}; charset=utf-8`, 'Cache-Control': 'no-store' });
        response.end(content);
    } catch {
        response.writeHead(500).end();
    }
});
server.listen(0, '127.0.0.1', () => {
    console.log(`Synthetic harness: http://127.0.0.1:${server.address().port}${base}tests/browser.html`);
    console.log('Press Ctrl+C to stop. No SillyTavern runtime data is served.');
});
