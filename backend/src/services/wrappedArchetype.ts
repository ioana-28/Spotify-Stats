import type { WrappedAxes } from './wrappedTypes.js';

export interface ArchetypeResult {
    code: string;
    name: string;
    blurb: string;
}

interface ArchetypeEntry {
    name: string;
    blurb: string;
}

/**
 * Four binary traits → sixteen named archetypes.
 * Code order: Novelty (E/L) + Era (C/N) + Breadth (O/S) + Focus (F/D).
 */
const ARCHETYPES: Record<string, ArchetypeEntry> = {
    ECOF: {
        name: 'Trend Surfer',
        blurb: 'You ride what is new, wide-ranging and with a few artists leading the wave.',
    },
    ECOD: {
        name: 'Tastemaker',
        blurb: 'You chase fresh sounds broadly and rarely let one artist own your rotation.',
    },
    ECSF: {
        name: 'Hype Scout',
        blurb: 'You find what is new, stay inside a lane, and go all-in on the ones you love.',
    },
    ECSD: {
        name: 'Singles Sprinter',
        blurb: 'You move fast through new releases without staying anywhere too long.',
    },
    ENOF: {
        name: 'Deep-Dive Revivalist',
        blurb: 'You dig into older sounds broadly and then focus hard on the finds.',
    },
    ENOD: {
        name: 'Crate Digger',
        blurb: 'You are always unearthing something older and your taste roams widely.',
    },
    ENSF: {
        name: 'Scene Scholar',
        blurb: 'You explore old corners of one sound and know its artists deeply.',
    },
    ENSD: {
        name: 'Archive Wanderer',
        blurb: 'You drift through older records without settling on a single scene.',
    },
    LCOF: {
        name: 'Main Character',
        blurb: 'You know what you like right now, and you let a few favourites carry the soundtrack.',
    },
    LCOD: {
        name: 'Easy Listener',
        blurb: 'You stay current and open, with no single artist hogging the aux.',
    },
    LCSF: {
        name: 'Loyal Fan',
        blurb: 'You found your people and you keep showing up for them.',
    },
    LCSD: {
        name: 'Comfort Rotator',
        blurb: 'You cycle the same trusted artists without needing a spotlight on one.',
    },
    LNOF: {
        name: 'Time Traveler',
        blurb: 'You live in older favourites, know them deeply, and keep them close.',
    },
    LNOD: {
        name: 'Living-Room DJ',
        blurb: 'Your classics are broad, steady and always on in the background.',
    },
    LNSF: {
        name: 'Lifer',
        blurb: 'A few artists and a few eras have earned your long-term loyalty.',
    },
    LNSD: {
        name: 'Slow Burner',
        blurb: 'You take your time, keep your circle small, and let taste settle.',
    },
};

const FALLBACK: ArchetypeEntry = {
    name: 'Original Listener',
    blurb: 'Your taste does not fit a neat box — which is its own kind of profile.',
};

export function resolveArchetype(axes: WrappedAxes): ArchetypeResult {
    const code =
        (axes.novelty >= 50 ? 'E' : 'L') +
        (axes.era >= 50 ? 'C' : 'N') +
        (axes.breadth >= 50 ? 'O' : 'S') +
        (axes.focus >= 50 ? 'F' : 'D');

    const entry = ARCHETYPES[code] ?? FALLBACK;
    return { code, name: entry.name, blurb: entry.blurb };
}
