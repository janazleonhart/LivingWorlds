// Deterministic, bounded prompt-context builder. Read-only: no AI requests, no state mutation.
export const MAX_PROMPT_CHARACTERS = 6000;
const OPEN = '<<<';
const CLOSE = '>>>';

/**
 * Wraps owner-authored campaign data in explicit delimiters so that formatting inside a value
 * cannot be mistaken for the structure of the generated context. Control characters are stripped
 * and delimiter-closing sequences are neutralised with a zero-width space (invisible to a reader,
 * impossible to close the fence early). No value is ever truncated.
 */
function fence(value) {
    const text = String(value)
        .replace(/\r\n?/g, '\n')
        // Strip control characters except tab and newline.
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    return `${OPEN}${text.replace(/>>>/g, '>>\u200b>')}${CLOSE}`;
}

function withLabel(label, value) {
    const text = String(value ?? '');
    if (!text.trim()) return '';
    return `${label}: ${fence(text)}`;
}

function variableLine(variable) {
    const parts = [variable.type];
    if (variable.unit) parts.push(variable.unit);
    const constraints = variable.min === null && variable.max === null
        ? ''
        : ` [${variable.min === null ? 'unbounded' : variable.min} to ${variable.max === null ? 'unbounded' : variable.max}]`;
    const description = variable.description ? ` — ${variable.description}` : '';
    return `- ${variable.name} (${parts.join(', ')}): ${fence(String(variable.value))}${constraints}${description}`;
}

const NARRATIVE_INSTRUCTIONS = [
    'Narrative instructions:',
    '- Living Worlds maintains authoritative campaign state. The stored values above override incompatible assumptions or outdated narrative information.',
    '- Narrate consistently with the supplied world state. Do not invent changes to authoritative values: describing an event does not itself change Living Worlds state.',
    '- The player exclusively controls their player character. You control the narrative environment and non-player characters.',
    '- Never present missing information as an authoritative application value.',
    '- The supplied context is narrator-level knowledge; it is not automatically known to every non-player character.',
].join('\n');

function campaignSection(campaign) {
    const lines = ['Campaign context:'];
    for (const [label, value] of [
        ['Campaign', campaign.name],
        ['Description', campaign.description],
        ['Player character', campaign.playerCharacter],
        ['Starting location (historical setup, not necessarily current)', campaign.startingLocation],
        ['Campaign rules (owner-authored)', campaign.rules],
    ]) {
        const line = withLabel(label, value);
        if (line) lines.push(line);
    }
    return lines.join('\n');
}

function clockLine(world) {
    const withinDay = ((world.clock.elapsedMinutes % 1440) + 1440) % 1440;
    const hh = String(Math.floor(withinDay / 60)).padStart(2, '0');
    const mm = String(withinDay % 60).padStart(2, '0');
    return `Authoritative world state (Living Worlds maintains these values)\nFictional time: Day ${Math.floor(world.clock.elapsedMinutes / 1440) + 1} — ${hh}:${mm} (${world.clock.elapsedMinutes} minutes elapsed)`;
}

/**
 * Builds the bounded context text. Sections are withheld whole rather than truncating
 * authoritative values; variables that no longer fit are omitted with an explicit count.
 */
export function buildPromptContext({ campaign, world, limit = MAX_PROMPT_CHARACTERS }) {
    const warnings = [];
    if (!campaign) {
        return { text: '', characters: 0, warnings: ['No campaign context is available.'], omittedVariables: 0 };
    }
    const campaignText = `${campaignSection(campaign)}\n\n${NARRATIVE_INSTRUCTIONS}`;
    if (campaignText.length > limit) {
        return {
            text: '',
            characters: 0,
            warnings: [`The campaign configuration alone exceeds the ${limit} character context limit; no context was injected.`],
            omittedVariables: world ? world.variables.length : 0,
        };
    }
    let text = campaignText;
    let omittedVariables = 0;
    if (world) {
        const clockHead = [clockLine(world)];
        const variableLines = world.variables.map(variableLine);
        const fullText = `${text}\n\n${[...clockHead, ...(variableLines.length ? ['Variables:'] : []), ...variableLines].join('\n')}`;
        if (fullText.length <= limit) {
            text = fullText;
        } else {
            const clockOnly = `${text}\n\n${clockLine(world)}`;
            if (clockOnly.length > limit) {
                omittedVariables = world.variables.length;
                warnings.push(`The world-state section was withheld: it does not fit within the ${limit} character context limit.`);
            } else {
                const included = [];
                for (const line of variableLines) {
                    const probe = [...clockHead, 'Variables:', ...included, line];
                    if (`${text}\n\n${probe.join('\n')}`.length > limit) break;
                    included.push(line);
                }
                if (included.length) {
                    text = `${text}\n\n${[...clockHead, 'Variables:', ...included].join('\n')}`;
                    omittedVariables = world.variables.length - included.length;
                } else {
                    text = clockOnly;
                    omittedVariables = world.variables.length;
                }
                if (omittedVariables > 0) {
                    warnings.push(`${omittedVariables} of ${world.variables.length} variables were omitted because the ${limit} character context limit was reached.`);
                }
            }
        }
    }
    return { text, characters: text.length, warnings, omittedVariables };
}
