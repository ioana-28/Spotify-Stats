import 'dotenv/config';
import assert from 'node:assert/strict';
import {
    generateWrappedAi,
    parseContent,
    validateWrappedAiCopy,
} from '../src/services/wrapped/ai.js';
import type { WrappedAiInput } from '../src/services/wrapped/ai.js';

const SLIDE_KEYS = [
    'intro',
    'topArtist',
    'topTracks',
    'genres',
    'eras',
    'discoveries',
    'quirky',
    'personality',
    'summary',
] as const;

interface RawReply {
    slides: Record<string, unknown>;
    genreDescription?: string;
}

function fullReply(): RawReply {
    const slides: Record<string, unknown> = {};
    for (const key of SLIDE_KEYS) {
        slides[key] = {
            headline: `Headline for ${key}`,
            body: `Body for ${key}.`,
        };
    }
    return { slides, genreDescription: 'A warm, pop-led sound.' };
}

const cases: Array<{ name: string; run: () => void }> = [];

function test(name: string, run: () => void): void {
    cases.push({ name, run });
}

test('full reply is valid', () => {
    const result = validateWrappedAiCopy(fullReply());
    assert.ok(result.copy);
    assert.equal(result.partial, false);
    assert.deepEqual(result.missing, []);
    assert.deepEqual(result.errors, []);
    assert.equal(Object.keys(result.copy.slides).length, 9);
    assert.equal(result.copy.genreDescription, 'A warm, pop-led sound.');
});

test('fenced JSON is parsed', () => {
    const text = `\`\`\`json\n${JSON.stringify(fullReply())}\n\`\`\``;
    const parsed = parseContent(text);
    assert.notEqual(parsed, null);

    const result = validateWrappedAiCopy(parsed);
    assert.ok(result.copy);
    assert.equal(result.partial, false);
    assert.equal(result.missing.length, 0);
});

test('missing slides are reported as partial', () => {
    const reply = fullReply();
    delete reply.slides.summary;
    delete reply.slides.quirky;
    delete reply.genreDescription;

    const result = validateWrappedAiCopy(reply);
    assert.ok(result.copy);
    assert.equal(result.partial, true);
    assert.ok(result.missing.includes('summary.headline'));
    assert.ok(result.missing.includes('summary.body'));
    assert.ok(result.missing.includes('quirky.headline'));
    assert.ok(result.missing.includes('genreDescription'));
    assert.equal(result.copy.slides.summary, undefined);
});

test('wrong field type is rejected for that field', () => {
    const reply = fullReply();
    reply.slides.intro = { headline: 42, body: 'Body for intro.' };

    const result = validateWrappedAiCopy(reply);
    assert.ok(result.copy);
    assert.equal(result.partial, true);
    assert.ok(result.missing.includes('intro.headline'));
    assert.ok(result.errors.some((error) => error.includes('intro.headline')));
    assert.equal(result.copy.slides.intro?.body, 'Body for intro.');
    assert.equal(result.copy.slides.intro?.headline, undefined);
});

test('empty fields are rejected', () => {
    const reply = fullReply();
    reply.slides.genres = { headline: '   ', body: '' };

    const result = validateWrappedAiCopy(reply);
    assert.ok(result.copy);
    assert.equal(result.partial, true);
    assert.ok(result.missing.includes('genres.headline'));
    assert.ok(result.missing.includes('genres.body'));
});

test('slides as an array is invalid', () => {
    const result = validateWrappedAiCopy({ slides: [] });
    assert.equal(result.copy, null);
    assert.equal(result.partial, false);
    assert.ok(result.errors.some((error) => error.includes('slides')));
});

test('non-object root is invalid', () => {
    const result = validateWrappedAiCopy('not an object');
    assert.equal(result.copy, null);
    assert.ok(result.errors.some((error) => error.includes('root')));
});

test('plain text is not parsed as JSON', () => {
    assert.equal(parseContent('hello there, not json'), null);
});

test('unknown slide keys are ignored', () => {
    const reply = fullReply();
    reply.slides.extra = { headline: 'ignored', body: 'ignored' };

    const result = validateWrappedAiCopy(reply);
    assert.ok(result.copy);
    assert.equal(result.partial, false);
    assert.equal(result.missing.length, 0);
    assert.equal(
        (result.copy.slides as Record<string, unknown>).extra,
        undefined,
    );
});

test('nothing usable is invalid', () => {
    const result = validateWrappedAiCopy({
        slides: {},
        genreDescription: '',
    });
    assert.equal(result.copy, null);
    assert.equal(result.partial, false);
    assert.ok(result.errors.length > 0);
});

const sampleInput: WrappedAiInput = {
    rangeLabel: 'All Time',
    archetype: 'Crate Digger',
    axes: { novelty: 72, era: 35, breadth: 81, focus: 44 },
    topGenres: [
        { genre: 'Pop', percentage: 31 },
        { genre: 'Rock', percentage: 22 },
    ],
    topArtistNames: ['Artist One', 'Artist Two'],
    newArtistNames: ['Artist Three'],
    stats: {
        stability: 38,
        discoveryCount: 6,
        discoveryRate: 24,
        averageYear: 2013,
        averageLengthSeconds: 214,
        explicitPct: 12,
        concentration: 44,
        variety: 61,
        genreDiversity: 81,
    },
};

async function runLive(): Promise<void> {
    if (!process.env.DEEPSEEK_API_KEY) {
        console.log('SKIP live check: DEEPSEEK_API_KEY is not set.');
        return;
    }

    const result = await generateWrappedAi(sampleInput);
    console.log('LIVE status:', result.status);
    console.log('LIVE missing:', result.missing);
    console.log('LIVE errors:', result.errors);
    console.log('LIVE raw:', result.raw);

    if (result.copy) {
        console.log(
            'LIVE usable slides:',
            Object.keys(result.copy.slides),
        );
    }
}

(async () => {
    let failures = 0;

    for (const entry of cases) {
        try {
            entry.run();
            console.log(`PASS ${entry.name}`);
        } catch (error) {
            failures += 1;
            console.error(`FAIL ${entry.name}`);
            console.error(error);
        }
    }

    if (process.argv.includes('--live')) {
        await runLive();
    }

    if (failures > 0) {
        console.error(`${failures} offline check(s) failed.`);
        process.exitCode = 1;
        return;
    }

    console.log('All offline checks passed.');
})();
