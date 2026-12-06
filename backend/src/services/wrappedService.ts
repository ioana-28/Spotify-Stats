import axios from 'axios';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
    getCachedArtistGenres,
    resolveArtistGenres,
} from './genreService.js';
import type { ResolvedGenres } from './genreService.js';
import { scheduleGenreWarmup } from './genreWarmupService.js';
import { analyzeEras, extractYear } from './eraService.js';
import { toBroadGenre } from './genreCategoryMapper.js';
import {
    clamp,
    genreShares,
    normalizedEntropy,
    topArtistConcentration,
    varietyRatio,
    weightedOverlap,
} from './wrappedMetrics.js';
import { resolveArchetype } from './wrappedArchetype.js';
import {
    templateCopy,
    templateGenreDescription,
    WRAPPED_SLIDE_KEYS,
} from './wrappedCopy.js';
import type { WrappedCopyContext, WrappedSlideKey } from './wrappedCopy.js';
import { generateWrappedAi } from './wrappedAi.js';
import type {
    WrappedAiCopy,
    WrappedAiStatus,
} from './wrappedAi.js';
import {
    computeRefreshState,
    cooldownMsFromEnv,
    WrappedRefreshCooldownError,
} from './wrappedRefresh.js';
import type {
    WrappedArtist,
    WrappedAxes,
    WrappedEra,
    WrappedGenre,
    WrappedInsight,
    WrappedPayload,
    WrappedResult,
    WrappedSlide,
    WrappedStats,
    WrappedTimeRange,
    WrappedTrack,
} from './wrappedTypes.js';
import { RANGE_LABELS } from './wrappedTypes.js';

interface RawArtist {
    id?: string;
    name?: string;
    genres?: string[];
    images?: Array<{ url?: string }>;
}

interface RawTrack {
    id?: string;
    name?: string;
    artists?: Array<{ name?: string }>;
    album?: {
        name?: string;
        images?: Array<{ url?: string }>;
        release_date?: string;
    };
    duration_ms?: number;
    explicit?: boolean;
}

interface RankedId {
    spotifyId: string;
    rank: number;
}

async function fetchTop<T>(
    accessToken: string,
    type: 'artists' | 'tracks',
    timeRange: WrappedTimeRange,
): Promise<T[]> {
    const response = await axios.get(
        `https://api.spotify.com/v1/me/top/${type}?limit=50&time_range=${timeRange}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    return Array.isArray(response.data?.items)
        ? (response.data.items as T[])
        : [];
}

function rankedIds(items: RawArtist[]): RankedId[] {
    return items.map((item, index) => ({
        spotifyId: item.id ?? `${item.name ?? 'unknown'}-${index}`,
        rank: index + 1,
    }));
}

function toArtist(
    raw: RawArtist,
    rank: number,
    genres: string[],
): WrappedArtist {
    return {
        spotifyId: raw.id ?? `${raw.name ?? 'artist'}-${rank}`,
        name: raw.name ?? 'Unknown Artist',
        imageUrl: raw.images?.[0]?.url ?? null,
        rank,
        genres,
    };
}

function toTrack(raw: RawTrack, rank: number): WrappedTrack {
    return {
        spotifyId: raw.id ?? `${raw.name ?? 'track'}-${rank}`,
        name: raw.name ?? 'Unknown Track',
        artist:
            raw.artists
                ?.map((artist) => artist.name)
                .filter((name): name is string => Boolean(name))
                .join(', ') || 'Unknown Artist',
        album: raw.album?.name ?? '',
        imageUrl: raw.album?.images?.[0]?.url ?? null,
        rank,
    };
}

async function resolveGenresForArtists(
    prisma: PrismaClient,
    artists: RawArtist[],
): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    const names = artists
        .map((artist) => artist.name)
        .filter((name): name is string => Boolean(name));
    if (names.length === 0) return result;

    const budget = Number(process.env.GENRE_SYNC_BUDGET) || 10;
    const syncNames = names.slice(0, budget);
    const remainingNames = names.slice(budget);

    const [syncResolved, cachedRemaining] = await Promise.all([
        resolveArtistGenres(prisma, syncNames, { maxItunesCalls: 2 }),
        getCachedArtistGenres(prisma, remainingNames),
    ]);

    const resolved = new Map<string, ResolvedGenres>([
        ...cachedRemaining,
        ...syncResolved,
    ]);

    const unresolved = names.filter((name) => !resolved.has(name));
    if (unresolved.length > 0) {
        scheduleGenreWarmup(prisma, unresolved);
    }

    for (const name of names) {
        result.set(name, resolved.get(name)?.genres ?? []);
    }
    return result;
}

function buildGenres(artists: WrappedArtist[]): WrappedGenre[] {
    const scoreByGenre = new Map<string, number>();
    const totalArtists = artists.length;

    for (const artist of artists) {
        const weight = Math.max(0, totalArtists - artist.rank + 1);
        const seen = new Set<string>();

        for (const raw of artist.genres) {
            const broad = toBroadGenre(raw);
            if (broad === 'Other' || seen.has(broad)) continue;
            seen.add(broad);
            scoreByGenre.set(broad, (scoreByGenre.get(broad) ?? 0) + weight);
        }
    }

    const totalScore = [...scoreByGenre.values()].reduce(
        (sum, value) => sum + value,
        0,
    );

    return [...scoreByGenre.entries()]
        .map(([genre, score]) => ({
            genre,
            score,
            percentage:
                totalScore > 0 ? Math.round((score / totalScore) * 100) : 0,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
}

function averageReleaseYear(tracks: RawTrack[]): number | null {
    const years = tracks
        .map((track) => extractYear(track.album?.release_date))
        .filter((year): year is number => year !== null);
    if (years.length === 0) return null;
    return Math.round(
        years.reduce((sum, year) => sum + year, 0) / years.length,
    );
}

function averageLengthMs(tracks: RawTrack[]): number | null {
    const durations = tracks
        .map((track) => track.duration_ms)
        .filter(
            (duration): duration is number =>
                typeof duration === 'number' && duration > 0,
        );
    if (durations.length === 0) return null;
    return Math.round(
        durations.reduce((sum, duration) => sum + duration, 0) /
            durations.length,
    );
}

function explicitRatio(tracks: RawTrack[]): number | null {
    const known = tracks.filter(
        (track) => typeof track.explicit === 'boolean',
    );
    if (known.length === 0) return null;
    const explicit = known.filter((track) => track.explicit === true).length;
    return Math.round((explicit / known.length) * 100);
}

async function findObsession(
    prisma: PrismaClient,
    userId: string,
    timeRange: WrappedTimeRange,
    currentTracks: WrappedTrack[],
    shortTracks: RawTrack[],
    longTracks: RawTrack[],
): Promise<WrappedTrack | null> {
    const previous = await prisma.snapshot.findFirst({
        where: { userId, timeRange, tracks: { some: {} } },
        orderBy: { createdAt: 'desc' },
        include: { tracks: true },
    });

    if (previous) {
        const previousRanks = new Map(
            previous.tracks.map(
                (track) => [track.spotifyId, track.rank] as const,
            ),
        );

        let best: { track: WrappedTrack; improvement: number } | null = null;
        for (const track of currentTracks) {
            const previousRank = previousRanks.get(track.spotifyId);
            if (previousRank === undefined) continue;

            const improvement = previousRank - track.rank;
            if (improvement >= 3 && (!best || improvement > best.improvement)) {
                best = { track, improvement };
            }
        }

        if (best) return best.track;
    }

    const longIds = new Set(
        longTracks
            .map((track) => track.id)
            .filter((id): id is string => Boolean(id)),
    );

    for (const raw of shortTracks) {
        if (!raw.id || longIds.has(raw.id)) continue;
        const match = currentTracks.find(
            (track) => track.spotifyId === raw.id,
        );
        if (match) return match;
    }

    return null;
}

function replaceName(text: string, displayName: string | null): string {
    const name = displayName ?? 'you';
    return text.replace(/\{\{name\}\}/gi, name);
}

function mergeAiCopy(
    copy: Record<WrappedSlideKey, { headline: string; body: string }>,
    aiCopy: WrappedAiCopy | null,
    displayName: string | null,
): { personalityFromAi: boolean; genreDescription: string | null } {
    if (!aiCopy) {
        return { personalityFromAi: false, genreDescription: null };
    }

    let personalityFromAi = false;
    for (const key of WRAPPED_SLIDE_KEYS) {
        const override = aiCopy.slides[key];
        if (!override) continue;

        const target = copy[key];
        if (override.headline) {
            target.headline = replaceName(override.headline, displayName);
        }
        if (override.body) {
            target.body = replaceName(override.body, displayName);
        }
        if (key === 'personality' && (override.headline || override.body)) {
            personalityFromAi = true;
        }
    }

    return {
        personalityFromAi,
        genreDescription: aiCopy.genreDescription
            ? replaceName(aiCopy.genreDescription, displayName)
            : null,
    };
}

export async function buildWrapped(
    prisma: PrismaClient,
    userId: string,
    displayName: string | null,
    timeRange: WrappedTimeRange,
    accessToken: string,
): Promise<WrappedResult> {
    const [
        shortArtists,
        mediumArtists,
        longArtists,
        shortTracks,
        mediumTracks,
        longTracks,
    ] = await Promise.all([
        fetchTop<RawArtist>(accessToken, 'artists', 'short_term'),
        fetchTop<RawArtist>(accessToken, 'artists', 'medium_term'),
        fetchTop<RawArtist>(accessToken, 'artists', 'long_term'),
        fetchTop<RawTrack>(accessToken, 'tracks', 'short_term'),
        fetchTop<RawTrack>(accessToken, 'tracks', 'medium_term'),
        fetchTop<RawTrack>(accessToken, 'tracks', 'long_term'),
    ]);

    const artistsByRange: Record<WrappedTimeRange, RawArtist[]> = {
        short_term: shortArtists,
        medium_term: mediumArtists,
        long_term: longArtists,
    };
    const tracksByRange: Record<WrappedTimeRange, RawTrack[]> = {
        short_term: shortTracks,
        medium_term: mediumTracks,
        long_term: longTracks,
    };

    const selectedArtistsRaw = artistsByRange[timeRange];
    const selectedTracksRaw = tracksByRange[timeRange];

    const genreMap = await resolveGenresForArtists(
        prisma,
        selectedArtistsRaw,
    );
    const selectedArtists = selectedArtistsRaw.map((raw, index) =>
        toArtist(raw, index + 1, genreMap.get(raw.name ?? '') ?? []),
    );
    const selectedTracks = selectedTracksRaw.map((raw, index) =>
        toTrack(raw, index + 1),
    );

    const genres = buildGenres(selectedArtists);
    const eraAnalysis = analyzeEras([
        {
            items: selectedTracksRaw.map((track, index) => {
                const album: { release_date?: string } = {};
                if (track.album?.release_date !== undefined) {
                    album.release_date = track.album.release_date;
                }
                return { id: track.id ?? `track-${index}`, album };
            }),
        },
    ]);
    const eras: WrappedEra[] = eraAnalysis.eras.map((era) => ({
        decade: era.decade,
        count: era.count,
        score: era.score,
        percentage: era.percentage,
    }));
    const averageYear = averageReleaseYear(selectedTracksRaw);

    const shortRanked = rankedIds(shortArtists);
    const longRanked = rankedIds(longArtists);
    const stability = weightedOverlap(shortRanked, longRanked);

    const longIds = new Set(longRanked.map((item) => item.spotifyId));
    const discovered = shortArtists
        .map((raw, index) =>
            toArtist(
                raw,
                index + 1,
                genreMap.get(raw.name ?? '') ?? raw.genres ?? [],
            ),
        )
        .filter((artist) => !longIds.has(artist.spotifyId));
    const newArtists = discovered.slice(0, 10);
    const discoveryCount = discovered.length;
    const discoveryRate =
        shortArtists.length > 0
            ? Math.round((discoveryCount / shortArtists.length) * 100)
            : 0;

    const variety = varietyRatio([
        shortRanked,
        rankedIds(mediumArtists),
        longRanked,
    ]);
    const concentration = topArtistConcentration(selectedArtists);
    const genreDiversity = normalizedEntropy(genreShares(selectedArtists));

    const currentYear = new Date().getFullYear();
    const eraAxis =
        averageYear === null
            ? 50
            : clamp(
                  Math.round(
                      ((averageYear - (currentYear - 35)) / 35) * 100,
                  ),
              );

    const axes: WrappedAxes = {
        novelty: clamp(
            Math.round(
                0.45 * (100 - stability) +
                    0.35 * discoveryRate +
                    0.2 * variety,
            ),
        ),
        era: eraAxis,
        breadth: genreDiversity,
        focus: concentration,
    };

    const stats: WrappedStats = {
        stability,
        discoveryCount,
        discoveryRate,
        averageYear,
        averageLengthMs: averageLengthMs(selectedTracksRaw),
        explicitPct: explicitRatio(selectedTracksRaw),
        concentration,
        variety,
        genreDiversity,
    };

    const archetype = resolveArchetype(axes);
    const obsession = await findObsession(
        prisma,
        userId,
        timeRange,
        selectedTracks,
        shortTracks,
        longTracks,
    );

    const ctx: WrappedCopyContext = {
        displayName,
        rangeLabel: RANGE_LABELS[timeRange],
        artists: selectedArtists,
        tracks: selectedTracks,
        genres,
        eras,
        dominantDecade: eraAnalysis.dominantDecade,
        averageYear,
        newArtists,
        obsession,
        stats,
        axes,
        archetype: archetype.name,
        archetypeBlurb: archetype.blurb,
    };

    const copy = templateCopy(ctx);
    let genreDescription = templateGenreDescription(ctx);

    const aiResult = await generateWrappedAi({
        rangeLabel: ctx.rangeLabel,
        archetype: archetype.name,
        axes,
        topGenres: genres.slice(0, 5).map((genre) => ({
            genre: genre.genre,
            percentage: genre.percentage,
        })),
        topArtistNames: selectedArtists.slice(0, 5).map((artist) => artist.name),
        newArtistNames: newArtists.slice(0, 5).map((artist) => artist.name),
        stats: {
            stability: stats.stability,
            discoveryCount: stats.discoveryCount,
            discoveryRate: stats.discoveryRate,
            averageYear: stats.averageYear,
            averageLengthSeconds:
                stats.averageLengthMs === null
                    ? null
                    : Math.round(stats.averageLengthMs / 1000),
            explicitPct: stats.explicitPct,
            concentration: stats.concentration,
            variety: stats.variety,
            genreDiversity: stats.genreDiversity,
        },
    });

    const merged = mergeAiCopy(copy, aiResult.copy, displayName);
    if (merged.genreDescription) {
        genreDescription = merged.genreDescription;
    }

    const insight: WrappedInsight = {
        headline: copy.personality.headline,
        body: copy.personality.body,
        source: merged.personalityFromAi ? 'ai' : 'template',
    };

    const base = (key: WrappedSlideKey, eyebrow: string) => ({
        id: key,
        eyebrow,
        headline: copy[key].headline,
        body: copy[key].body,
    });

    const slides: WrappedSlide[] = [
        {
            ...base('intro', 'Welcome'),
            kind: 'intro',
            displayName,
            rangeLabel: ctx.rangeLabel,
        },
        {
            ...base('topArtist', 'Top artist'),
            kind: 'heroArtist',
            artist: selectedArtists[0] ?? null,
            topArtists: selectedArtists.slice(0, 5),
        },
        {
            ...base('topTracks', 'Top tracks'),
            kind: 'topTracks',
            tracks: selectedTracks.slice(0, 5),
            obsession,
        },
        {
            ...base('genres', 'Genres'),
            kind: 'genres',
            genres,
            description: genreDescription,
        },
        {
            ...base('eras', 'Eras'),
            kind: 'eras',
            eras,
            averageYear,
            dominantDecade: eraAnalysis.dominantDecade,
        },
        {
            ...base('discoveries', 'Discoveries'),
            kind: 'discoveries',
            newArtists,
            stability,
            change: 100 - stability,
        },
        {
            ...base('quirky', 'Quirky stats'),
            kind: 'quirky',
            explicitPct: stats.explicitPct,
            averageLengthMs: stats.averageLengthMs,
            concentration: stats.concentration,
        },
        {
            ...base('personality', 'Personality'),
            kind: 'personality',
            archetype: archetype.name,
            axes,
            insight,
        },
        {
            ...base('summary', 'Summary'),
            kind: 'summary',
            archetype: archetype.name,
            topArtist: selectedArtists[0] ?? null,
            topGenre: genres[0] ?? null,
        },
    ];

    const payload: WrappedPayload = {
        timeRange,
        rangeLabel: ctx.rangeLabel,
        generatedAt: new Date().toISOString(),
        archetype: archetype.name,
        archetypeBlurb: archetype.blurb,
        axes,
        insight,
        stats,
        slides,
    };

    const cooldownMs = cooldownMsFromEnv();
    const generatedAt = new Date(payload.generatedAt);
    const refresh = computeRefreshState(generatedAt, cooldownMs, generatedAt);

    return {
        payload,
        aiStatus: aiResult.status,
        aiModel: aiResult.model,
        generatedAt: payload.generatedAt,
        cached: false,
        refreshAvailableAt: refresh.refreshAvailableAt.toISOString(),
        cooldownMs,
        canRefresh: refresh.canRefresh,
    };
}

export async function getOrBuildWrapped(
    prisma: PrismaClient,
    userId: string,
    displayName: string | null,
    timeRange: WrappedTimeRange,
    accessToken: string,
    force: boolean,
): Promise<WrappedResult> {
    const cooldownMs = cooldownMsFromEnv();
    const existing = await prisma.wrappedSnapshot.findUnique({
        where: { userId_timeRange: { userId, timeRange } },
    });

    if (existing) {
        const state = computeRefreshState(existing.generatedAt, cooldownMs);

        if (!force) {
            return {
                payload: existing.payload as unknown as WrappedPayload,
                aiStatus: existing.aiStatus as WrappedAiStatus,
                aiModel: existing.aiModel,
                generatedAt: existing.generatedAt.toISOString(),
                cached: true,
                refreshAvailableAt: state.refreshAvailableAt.toISOString(),
                cooldownMs,
                canRefresh: state.canRefresh,
            };
        }

        if (!state.canRefresh) {
            throw new WrappedRefreshCooldownError(state.refreshAvailableAt);
        }
    }

    const built = await buildWrapped(
        prisma,
        userId,
        displayName,
        timeRange,
        accessToken,
    );

    const saved = await prisma.wrappedSnapshot.upsert({
        where: { userId_timeRange: { userId, timeRange } },
        update: {
            archetype: built.payload.archetype,
            aiStatus: built.aiStatus,
            aiModel: built.aiModel,
            payload: built.payload as unknown as Prisma.InputJsonValue,
            generatedAt: new Date(built.payload.generatedAt),
        },
        create: {
            userId,
            timeRange,
            archetype: built.payload.archetype,
            aiStatus: built.aiStatus,
            aiModel: built.aiModel,
            payload: built.payload as unknown as Prisma.InputJsonValue,
            generatedAt: new Date(built.payload.generatedAt),
        },
    });

    const state = computeRefreshState(
        saved.generatedAt,
        cooldownMs,
        saved.generatedAt,
    );

    return {
        ...built,
        generatedAt: saved.generatedAt.toISOString(),
        cached: false,
        refreshAvailableAt: state.refreshAvailableAt.toISOString(),
        cooldownMs,
        canRefresh: state.canRefresh,
    };
}

export async function getCachedInsight(
    prisma: PrismaClient,
    userId: string,
    timeRange: WrappedTimeRange,
): Promise<{
    insight: WrappedInsight;
    archetype: string;
    updatedAt: string;
    timeRange: WrappedTimeRange;
} | null> {
    const row = await prisma.wrappedSnapshot.findUnique({
        where: { userId_timeRange: { userId, timeRange } },
    });
    if (!row) return null;

    const payload = row.payload as unknown as WrappedPayload;
    return {
        insight: payload.insight,
        archetype: payload.archetype,
        updatedAt: row.generatedAt.toISOString(),
        timeRange: row.timeRange as WrappedTimeRange,
    };
}
