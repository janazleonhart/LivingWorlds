// Served only by the synthetic harness at /script.js to exercise the integration import.
export function saveChat(options) {
    return globalThis.livingWorldsSyntheticHost.saveChat(options);
}
