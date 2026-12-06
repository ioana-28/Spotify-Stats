import axios from 'axios';
import { WRAPPED_SLIDE_KEYS } from './wrappedCopy.js';
import type { WrappedSlideKey } from './wrappedCopy.js';
import type { WrappedAiStatus, WrappedAxes } from './wrappedTypes.js';

export type { WrappedAiStatus } from './wrappedTypes.js';

export interface WrappedAiInput {
    rangeLabel: string;
    archetype: string;
    axes: WrappedAxes;
    topGenres: Array<{ genre: string; percentage: number }>;
    topArtistNames: string[];
    newArtistNames: string[];
    stats: {
        stability: number;
        discoveryCount: number;
        discoveryRate: number;
        averageYear: number | null;
        averageLengthSeconds: number | null;
        explicitPct: number | null;
        concentration: number;
        variety: number;
        genreDiversity: number;
    };
}

export interface WrappedAiSlideCopy {
    headline?: string;
    body?: string;
}

export interface WrappedAiCopy {
    slides: Partial<Record<WrappedSlideKey, WrappedAiSlideCopy>>;
    genreDescription?: string;
}

export interface WrappedAiValidation {
    copy: WrappedAiCopy | null;
    errors: string[];
    missing: string[];
    partial: boolean;
}

export interface WrappedAiResult {
    copy: WrappedAiCopy | null;
    status: WrappedAiStatus;
    model: string | null;
    errors: string[];
    missing: string[];
    raw: string | null;
}

interface ChatCompletionResponse {
    choices?: Array<{ message?: { content?: string } }>;
}

const MAX_HEADLINE = 80;
const MAX_BODY = 240;
const MAX_RAW = 2000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return (
        typeof value === 'object' && value !== null && !Array.isArray(value)
    );
}

function truncate(value: string, maxLength: number): string {
    return value.length > maxLength
        ? `${value.slice(0, maxLength - 1)}…`
        : value;
}

function readField(
    entry: Record<string, unknown>,
    field: 'headline' | 'body',
    path: string,
    errors: string[],
    missing: string[],
): string | undefined {
    const value = entry[field];
    if (value === undefined) {
        missing.push(path);
        return undefined;
    }

    if (typeof value !== 'string') {
        errors.push(`${path}: expected a string`);
        missing.push(path);
        return undefined;
    }

    const trimmed = value.trim();
    if (!trimmed) {
        errors.push(`${path}: empty`);
        missing.push(path);
        return undefined;
    }

    return truncate(trimmed, field === 'headline' ? MAX_HEADLINE : MAX_BODY);
}

export function parseContent(content: string): unknown {
    const trimmed = content.trim();
    const withoutFence = trimmed.startsWith('```')
        ? trimmed.replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
        : trimmed;

    try {
        return JSON.parse(withoutFence);
    } catch {
        return null;
    }
}

/** 
    Validates the AI reply against the expected wrapper shape.
    A reply is valid when it has a `slides` object containing the nine slide keys and an 
optional `genreDescription` string. Individual fields are cleaned and missing or malformed 
fields are recorded so the caller can fall back to template copy per field.
**/
export function validateWrappedAiCopy(value: unknown): WrappedAiValidation {
    const errors: string[] = [];
    const missing: string[] = [];

    if (!isPlainObject(value)) {
        errors.push('root: expected a JSON object');
        return { copy: null, errors, missing, partial: false };
    }

    const rawSlides = value.slides;
    if (!isPlainObject(rawSlides)) {
        errors.push('slides: expected a JSON object');
        return { copy: null, errors, missing, partial: false };
    }

    const slides: WrappedAiCopy['slides'] = {};

    for (const key of WRAPPED_SLIDE_KEYS) {
        const rawEntry = rawSlides[key];

        if (rawEntry === undefined) {
            errors.push(`${key}: slide missing`);
            missing.push(`${key}.headline`, `${key}.body`);
            continue;
        }

        if (!isPlainObject(rawEntry)) {
            errors.push(`${key}: expected an object`);
            missing.push(`${key}.headline`, `${key}.body`);
            continue;
        }

        const headline = readField(
            rawEntry,
            'headline',
            `${key}.headline`,
            errors,
            missing,
        );
        const body = readField(
            rawEntry,
            'body',
            `${key}.body`,
            errors,
            missing,
        );

        const copy: WrappedAiSlideCopy = {};
        if (headline !== undefined) copy.headline = headline;
        if (body !== undefined) copy.body = body;

        if (copy.headline !== undefined || copy.body !== undefined) {
            slides[key] = copy;
        }
    }

    let genreDescription: string | undefined;
    const rawGenreDescription = value.genreDescription;

    if (rawGenreDescription === undefined) {
        missing.push('genreDescription');
    } else if (typeof rawGenreDescription !== 'string') {
        errors.push('genreDescription: expected a string');
        missing.push('genreDescription');
    } else {
        const trimmed = rawGenreDescription.trim();
        if (!trimmed) {
            errors.push('genreDescription: empty');
            missing.push('genreDescription');
        } else {
            genreDescription = truncate(trimmed, MAX_BODY);
        }
    }

    const hasAnyCopy =
        Object.keys(slides).length > 0 || genreDescription !== undefined;

    if (!hasAnyCopy) {
        if (errors.length === 0) {
            errors.push('response: no usable slide copy');
        }
        return { copy: null, errors, missing, partial: false };
    }

    const copy: WrappedAiCopy = { slides };
    if (genreDescription !== undefined) {
        copy.genreDescription = genreDescription;
    }

    return {
        copy,
        errors,
        missing,
        partial: missing.length > 0,
    };
}

const SYSTEM_PROMPT = [
    'You write short, warm, playful copy for a personal music-stats app.',
    'You receive aggregate statistics only — never personal data.',
    'Rules:',
    '- Use ONLY the numbers and names provided. Do not invent artists, genres, facts, or details about the listener.',
    '- Never claim play counts. The app has ranks and percentages, not listens.',
    '- Address the listener as "you". If you need their name, write {{name}} exactly.',
    '- Keep headlines under 80 characters and bodies under 240 characters.',
    '- Return one entry for every slide key: intro, topArtist, topTracks, genres, eras, discoveries, quirky, personality, summary.',
    '- Every slide entry must include both "headline" and "body" strings.',
    '- Return valid JSON only. No markdown, no code fences, no commentary.',
].join('\n');

function logValidationFailure(
    status: WrappedAiStatus,
    validation: WrappedAiValidation,
    raw: string,
): void {
    if (status !== 'partial' && status !== 'invalid') return;

    console.warn(`[wrapped-ai] ${status}`, {
        errors: validation.errors,
        missing: validation.missing,
    });

    if (
        process.env.NODE_ENV !== 'production' ||
        process.env.WRAPPED_AI_DEBUG === '1'
    ) {
        console.warn('[wrapped-ai] raw response:', truncate(raw, MAX_RAW));
    }
}

export async function generateWrappedAi(
    input: WrappedAiInput,
): Promise<WrappedAiResult> {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
    const baseUrl = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';

    if (!apiKey) {
        return {
            copy: null,
            status: 'disabled',
            model: null,
            errors: [],
            missing: [],
            raw: null,
        };
    }

    // The actual json schema sent to the AI 
    const schema = {
        slides: Object.fromEntries(
            WRAPPED_SLIDE_KEYS.map((key) => [
                key,
                { headline: 'string', body: 'string' },
            ]),
        ),
        genreDescription: 'string',
    };

    const userPrompt = [
        `Time range: ${input.rangeLabel}`,
        `Archetype: ${input.archetype}`,
        `Axes (0-100): ${JSON.stringify(input.axes)}`,
        `Top genres: ${JSON.stringify(input.topGenres)}`,
        `Top artist names: ${JSON.stringify(input.topArtistNames)}`,
        `New artist names: ${JSON.stringify(input.newArtistNames)}`,
        `Stats: ${JSON.stringify(input.stats)}`,
        '',
        'Write one entry for every slide key. Every entry needs a headline and a body.',
        'Use the exact JSON shape below:',
        JSON.stringify(schema),
    ].join('\n');

    try {
        const response = await axios.post<ChatCompletionResponse>(
            `${baseUrl.replace(/\/$/, '')}/chat/completions`,
            {
                model,
                messages: [
                    { role: 'system', content: SYSTEM_PROMPT },
                    { role: 'user', content: userPrompt },
                ],
                response_format: { type: 'json_object' },
                temperature: 0.8,
                max_tokens: 1400,
            },
            {
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                timeout: 15_000,
            },
        );

        const content = response.data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
            return {
                copy: null,
                status: 'failed',
                model,
                errors: ['response: empty content'],
                missing: [],
                raw: null,
            };
        }

        const parsed = parseContent(content);
        if (parsed === null) {
            console.warn('[wrapped-ai] failed: response was not valid JSON');
            if (
                process.env.NODE_ENV !== 'production' ||
                process.env.WRAPPED_AI_DEBUG === '1'
            ) {
                console.warn(
                    '[wrapped-ai] raw response:',
                    truncate(content, MAX_RAW),
                );
            }
            return {
                copy: null,
                status: 'failed',
                model,
                errors: ['response: not valid JSON'],
                missing: [],
                raw: truncate(content, MAX_RAW),
            };
        }

        const validation = validateWrappedAiCopy(parsed);
        const status: WrappedAiStatus =
            validation.copy === null
                ? 'invalid'
                : validation.partial
                  ? 'partial'
                  : 'generated';

        logValidationFailure(status, validation, content);

        return {
            copy: validation.copy,
            status,
            model,
            errors: validation.errors,
            missing: validation.missing,
            raw: truncate(content, MAX_RAW),
        };
    } catch (error) {
        console.error('DeepSeek wrapped copy failed:', error);
        const message =
            error instanceof Error ? error.message : 'Unknown request error';
        return {
            copy: null,
            status: 'failed',
            model,
            errors: [`request: ${message}`],
            missing: [],
            raw: null,
        };
    }
}
