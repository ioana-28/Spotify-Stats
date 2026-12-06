import { toBroadGenre } from './genreCategoryMapper.js';

// Keeps a number inside [min, max] (default 0-100).
export function clamp(value: number, min = 0, max = 100): number {
    return Math.min(max, Math.max(min, value));
}

// Points for a position in a ranked list: rank 1 in a list of N gets N,
// the last rank gets 1. Higher-ranked items carry more weight.
export function rankPoints(rank: number, listLength: number): number {
    return Math.max(0, listLength - rank + 1);
}

// Similarity (0-100) between two ranked lists; shared items count by the
// smaller of their two rank weights. 100 = identical, 0 = no overlap.
export function weightedOverlap(
    mine: ReadonlyArray<{ spotifyId: string; rank: number }>,
    theirs: ReadonlyArray<{ spotifyId: string; rank: number }>,
): number {
    if (mine.length === 0 || theirs.length === 0) return 0;

    const mineById = new Map(
        mine.map((item) => [item.spotifyId, item] as const),
    );
    const theirsById = new Map(
        theirs.map((item) => [item.spotifyId, item] as const),
    );

    const mineTotal = mine.reduce(
        (sum, item) => sum + rankPoints(item.rank, mine.length),
        0,
    );
    const theirsTotal = theirs.reduce(
        (sum, item) => sum + rankPoints(item.rank, theirs.length),
        0,
    );

    if (mineTotal === 0 || theirsTotal === 0) return 0;

    let sharedPoints = 0;
    for (const [spotifyId, item] of mineById) {
        const other = theirsById.get(spotifyId);
        if (!other) continue;
        sharedPoints += Math.min(
            rankPoints(item.rank, mine.length),
            rankPoints(other.rank, theirs.length),
        );
    }

    return clamp(Math.round((100 * 2 * sharedPoints) / (mineTotal + theirsTotal)));
}


// Rank-weighted share of each broad genre, normalised to sum to 1.
// De-duplicates genres per artist and drops "Other".
export function genreShares(
    artists: ReadonlyArray<{ genres: string[]; rank: number }>,
): Map<string, number> {
    const vector = new Map<string, number>();
    const listLength = artists.length;

    for (const artist of artists) {
        const weight = rankPoints(artist.rank, listLength);
        if (weight === 0) continue;

        const seen = new Set<string>();
        for (const raw of artist.genres) {
            const broad = toBroadGenre(raw);
            if (broad === 'Other' || seen.has(broad)) continue;
            seen.add(broad);
            vector.set(broad, (vector.get(broad) ?? 0) + weight);
        }
    }

    const total = [...vector.values()].reduce((sum, value) => sum + value, 0);
    if (total === 0) return new Map();

    const shares = new Map<string, number>();
    for (const [genre, value] of vector) {
        shares.set(genre, value / total);
    }
    return shares;
}

// How evenly spread the genre shares are (0-100): 0 = one genre
// (specialist), 100 = an even mix (omnivore).
export function normalizedEntropy(shares: Map<string, number>): number {
    const values = [...shares.values()].filter((value) => value > 0);
    if (values.length <= 1) return 0;

    let entropy = 0;
    for (const value of values) {
        entropy -= value * Math.log(value);
    }

    return clamp(Math.round((entropy / Math.log(values.length)) * 100));
}

// Share (0-100) of all rank points held by the top 5 artists.
// High = a few artists dominate; low = listening is spread out.
export function topArtistConcentration(
    artists: ReadonlyArray<{ rank: number }>,
): number {
    if (artists.length === 0) return 0;

    const total = artists.reduce(
        (sum, artist) => sum + rankPoints(artist.rank, artists.length),
        0,
    );
    if (total === 0) return 0;

    const top = artists
        .slice(0, 5)
        .reduce(
            (sum, artist) => sum + rankPoints(artist.rank, artists.length),
            0,
        );

    return clamp(Math.round((top / total) * 100));
}

// Unique artists across all ranges divided by total slots (0-100).
// High = lots of different artists; low = the same names repeat.
export function varietyRatio(
    lists: ReadonlyArray<
        ReadonlyArray<{ spotifyId: string }>
    >,
): number {
    const total = lists.reduce((sum, list) => sum + list.length, 0);
    if (total === 0) return 0;

    const unique = new Set<string>();
    for (const list of lists) {
        for (const item of list) {
            unique.add(item.spotifyId);
        }
    }

    return clamp(Math.round((unique.size / total) * 100));
}
