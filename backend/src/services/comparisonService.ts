import { toBroadGenre } from './genreCategoryMapper.js';

export interface ComparisonArtist {
    spotifyId: string;
    name: string;
    imageUrl: string | null;
    rank: number;
    genres: string[];
}

export interface ComparisonTrack {
    spotifyId: string;
    name: string;
    artist: string;
    album: string;
    imageUrl: string | null;
    rank: number;
}

export interface ComparisonProfile {
    artists: ComparisonArtist[];
    tracks: ComparisonTrack[];
}

export interface SharedArtist {
    spotifyId: string;
    name: string;
    imageUrl: string | null;
    myRank: number;
    theirRank: number;
}

export interface SharedTrack {
    spotifyId: string;
    name: string;
    artist: string;
    album: string;
    imageUrl: string | null;
    myRank: number;
    theirRank: number;
}

export interface SharedGenre {
    genre: string;
    myPct: number;
    theirPct: number;
}

export interface CompatibilityBreakdown {
    artists: number | null;
    tracks: number | null;
    genres: number | null;
}

export interface CompatibilityResult {
    compatibility: number | null;
    breakdown: CompatibilityBreakdown;
    sharedArtists: SharedArtist[];
    sharedTracks: SharedTrack[];
    sharedGenres: SharedGenre[];
}

const ARTIST_WEIGHT = 0.45;
const TRACK_WEIGHT = 0.35;
const GENRE_WEIGHT = 0.2;

function rankWeight(rank: number, listLength: number): number {
    return Math.max(0, listLength - rank + 1);
}

function weightedOverlap<T extends { spotifyId: string; rank: number }>(
    mine: T[],
    theirs: T[],
): number | null {
    if (mine.length === 0 || theirs.length === 0) return null;

    const mineById = new Map(
        mine.map((item) => [item.spotifyId, item] as const),
    );
    const theirsById = new Map(
        theirs.map((item) => [item.spotifyId, item] as const),
    );

    const mineTotal = mine.reduce(
        (sum, item) => sum + rankWeight(item.rank, mine.length),
        0,
    );
    const theirsTotal = theirs.reduce(
        (sum, item) => sum + rankWeight(item.rank, theirs.length),
        0,
    );

    if (mineTotal === 0 || theirsTotal === 0) return null;

    let sharedPoints = 0;
    for (const [spotifyId, item] of mineById) {
        const other = theirsById.get(spotifyId);
        if (!other) continue;
        sharedPoints += Math.min(
            rankWeight(item.rank, mine.length),
            rankWeight(other.rank, theirs.length),
        );
    }

    return Math.round(
        (100 * 2 * sharedPoints) / (mineTotal + theirsTotal),
    );
}

function genreVector(artists: ComparisonArtist[]): Map<string, number> {
    const vector = new Map<string, number>();
    const listLength = artists.length;

    for (const artist of artists) {
        const weight = rankWeight(artist.rank, listLength);
        if (weight === 0) continue;

        const seen = new Set<string>();
        for (const raw of artist.genres) {
            const broad = toBroadGenre(raw);
            if (broad === 'Other' || seen.has(broad)) continue;
            seen.add(broad);
            vector.set(broad, (vector.get(broad) ?? 0) + weight);
        }
    }

    return vector;
}

function normalize(
    vector: Map<string, number>,
): Map<string, number> {
    const total = [...vector.values()].reduce((sum, value) => sum + value, 0);
    if (total === 0) return new Map();

    const normalized = new Map<string, number>();
    for (const [genre, value] of vector) {
        normalized.set(genre, value / total);
    }
    return normalized;
}

function cosineSimilarity(
    mine: Map<string, number>,
    theirs: Map<string, number>,
): number | null {
    if (mine.size === 0 || theirs.size === 0) return null;

    let dot = 0;
    let mineNormSquared = 0;
    let theirsNormSquared = 0;

    for (const [genre, value] of mine) {
        mineNormSquared += value * value;
        const other = theirs.get(genre);
        if (other !== undefined) {
            dot += value * other;
        }
    }

    for (const value of theirs.values()) {
        theirsNormSquared += value * value;
    }

    if (mineNormSquared === 0 || theirsNormSquared === 0) return null;

    return Math.round(
        (dot / (Math.sqrt(mineNormSquared) * Math.sqrt(theirsNormSquared))) *
            100,
    );
}

function sharedArtistList(
    mine: ComparisonArtist[],
    theirs: ComparisonArtist[],
): SharedArtist[] {
    const theirsById = new Map(
        theirs.map((artist) => [artist.spotifyId, artist] as const),
    );

    return mine
        .filter((artist) => theirsById.has(artist.spotifyId))
        .map((artist) => {
            const other = theirsById.get(artist.spotifyId) as ComparisonArtist;
            return {
                spotifyId: artist.spotifyId,
                name: artist.name,
                imageUrl: artist.imageUrl ?? other.imageUrl ?? null,
                myRank: artist.rank,
                theirRank: other.rank,
            };
        })
        .sort(
            (a, b) =>
                a.myRank + a.theirRank - (b.myRank + b.theirRank),
        );
}

function sharedTrackList(
    mine: ComparisonTrack[],
    theirs: ComparisonTrack[],
): SharedTrack[] {
    const theirsById = new Map(
        theirs.map((track) => [track.spotifyId, track] as const),
    );

    return mine
        .filter((track) => theirsById.has(track.spotifyId))
        .map((track) => {
            const other = theirsById.get(track.spotifyId) as ComparisonTrack;
            return {
                spotifyId: track.spotifyId,
                name: track.name,
                artist: track.artist,
                album: track.album,
                imageUrl: track.imageUrl ?? other.imageUrl ?? null,
                myRank: track.rank,
                theirRank: other.rank,
            };
        })
        .sort(
            (a, b) =>
                a.myRank + a.theirRank - (b.myRank + b.theirRank),
        );
}

function sharedGenreList(
    mine: Map<string, number>,
    theirs: Map<string, number>,
): SharedGenre[] {
    const shared: SharedGenre[] = [];

    for (const [genre, myShare] of mine) {
        const theirShare = theirs.get(genre);
        if (theirShare === undefined) continue;
        shared.push({
            genre,
            myPct: Math.round(myShare * 100),
            theirPct: Math.round(theirShare * 100),
        });
    }

    return shared.sort(
        (a, b) =>
            b.myPct + b.theirPct - (a.myPct + a.theirPct) ||
            a.genre.localeCompare(b.genre),
    );
}

function combine(breakdown: CompatibilityBreakdown): number | null {
    const parts: { score: number; weight: number }[] = [];

    if (breakdown.artists !== null) {
        parts.push({ score: breakdown.artists, weight: ARTIST_WEIGHT });
    }
    if (breakdown.tracks !== null) {
        parts.push({ score: breakdown.tracks, weight: TRACK_WEIGHT });
    }
    if (breakdown.genres !== null) {
        parts.push({ score: breakdown.genres, weight: GENRE_WEIGHT });
    }

    if (parts.length === 0) return null;

    const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0);
    const weighted = parts.reduce(
        (sum, part) => sum + part.score * part.weight,
        0,
    );

    return Math.round(weighted / totalWeight);
}

export function computeCompatibility(
    mine: ComparisonProfile,
    theirs: ComparisonProfile,
): CompatibilityResult {
    const mineGenres = normalize(genreVector(mine.artists));
    const theirsGenres = normalize(genreVector(theirs.artists));

    const breakdown: CompatibilityBreakdown = {
        artists: weightedOverlap(mine.artists, theirs.artists),
        tracks: weightedOverlap(mine.tracks, theirs.tracks),
        genres: cosineSimilarity(mineGenres, theirsGenres),
    };

    return {
        compatibility: combine(breakdown),
        breakdown,
        sharedArtists: sharedArtistList(mine.artists, theirs.artists),
        sharedTracks: sharedTrackList(mine.tracks, theirs.tracks),
        sharedGenres: sharedGenreList(mineGenres, theirsGenres),
    };
}
