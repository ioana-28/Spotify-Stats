import axios from 'axios';
import type { PrismaClient } from '@prisma/client';
import {
    getCachedArtistGenres,
    resolveArtistGenres,
} from '../genre/genreService.js';
import type { ResolvedGenres } from '../genre/genreService.js';
import { scheduleGenreWarmup } from '../genre/genreWarmupService.js';

export const COMPARISON_RANGE = 'comparison';
export const MAX_PROFILE_ITEMS = 50;

export const COMPARISON_RANGES = [
    'short_term',
    'medium_term',
    'long_term',
] as const;

export type ComparisonTimeRange = (typeof COMPARISON_RANGES)[number];

const RANGE_POINT_MULTIPLIERS: Record<ComparisonTimeRange, number> = {
    short_term: 15,
    medium_term: 12,
    long_term: 10,
};

export interface SpotifyArtistLike {
    id: string;
    name: string;
    genres?: string[];
    images?: { url?: string }[];
}

export interface SpotifyTrackLike {
    id: string;
    name: string;
    artists?: { name: string }[];
    album?: { name?: string; images?: { url?: string }[] };
}

export interface MergedArtist {
    spotifyId: string;
    name: string;
    genres: string[];
    imageUrl: string | null;
    rank: number;
    points: number;
    bestPoints: number;
    rangeHits: ComparisonTimeRange[];
}

export interface MergedTrack {
    spotifyId: string;
    name: string;
    artist: string;
    album: string;
    imageUrl: string | null;
    rank: number;
    points: number;
    bestPoints: number;
    rangeHits: ComparisonTimeRange[];
}

interface RankableAggregate {
    name: string;
    points: number;
    bestPoints: number;
    rangeHits: Set<ComparisonTimeRange>;
}

interface ArtistAggregate extends RankableAggregate {
    spotifyId: string;
    genres: string[];
    imageUrl: string | null;
}

interface TrackAggregate extends RankableAggregate {
    spotifyId: string;
    artist: string;
    album: string;
    imageUrl: string | null;
}

function addPoints(
    aggregate: RankableAggregate,
    points: number,
    range: ComparisonTimeRange,
): void {
    aggregate.points += points;
    aggregate.bestPoints = Math.max(aggregate.bestPoints, points);
    aggregate.rangeHits.add(range);
}

function rankAggregates<T extends RankableAggregate>(items: T[]): T[] {
    return items
        .sort(
            (a, b) =>
                b.points - a.points ||
                b.bestPoints - a.bestPoints ||
                b.rangeHits.size - a.rangeHits.size ||
                a.name.localeCompare(b.name),
        )
        .slice(0, MAX_PROFILE_ITEMS);
}

export function mergeArtists(
    byRange: Record<ComparisonTimeRange, SpotifyArtistLike[]>,
): MergedArtist[] {
    const aggregates = new Map<string, ArtistAggregate>();

    for (const range of COMPARISON_RANGES) {
        const items = byRange[range] ?? [];
        const listLength = items.length;

        items.forEach((item, index) => {
            if (!item?.id) return;

            const points =
                (listLength - index) * RANGE_POINT_MULTIPLIERS[range];
            const imageUrl = item.images?.[0]?.url ?? null;
            const genres = Array.isArray(item.genres) ? item.genres : [];
            const existing = aggregates.get(item.id);

            if (!existing) {
                aggregates.set(item.id, {
                    spotifyId: item.id,
                    name: item.name,
                    genres: [...genres],
                    imageUrl,
                    points,
                    bestPoints: points,
                    rangeHits: new Set([range]),
                });
                return;
            }

            addPoints(existing, points, range);

            if (!existing.imageUrl && imageUrl) {
                existing.imageUrl = imageUrl;
            }

            if (existing.genres.length === 0 && genres.length > 0) {
                existing.genres = [...genres];
            }
        });
    }

    return rankAggregates([...aggregates.values()]).map(
        (aggregate, index) => ({
            spotifyId: aggregate.spotifyId,
            name: aggregate.name,
            genres: aggregate.genres,
            imageUrl: aggregate.imageUrl,
            rank: index + 1,
            points: aggregate.points,
            bestPoints: aggregate.bestPoints,
            rangeHits: [...aggregate.rangeHits],
        }),
    );
}

export function mergeTracks(
    byRange: Record<ComparisonTimeRange, SpotifyTrackLike[]>,
): MergedTrack[] {
    const aggregates = new Map<string, TrackAggregate>();

    for (const range of COMPARISON_RANGES) {
        const items = byRange[range] ?? [];
        const listLength = items.length;

        items.forEach((item, index) => {
            if (!item?.id) return;

            const points =
                (listLength - index) * RANGE_POINT_MULTIPLIERS[range];
            const artist =
                item.artists
                    ?.map((entry) => entry.name)
                    .filter(Boolean)
                    .join(', ') || 'Unknown Artist';
            const album = item.album?.name ?? '';
            const imageUrl = item.album?.images?.[0]?.url ?? null;
            const existing = aggregates.get(item.id);

            if (!existing) {
                aggregates.set(item.id, {
                    spotifyId: item.id,
                    name: item.name,
                    artist,
                    album,
                    imageUrl,
                    points,
                    bestPoints: points,
                    rangeHits: new Set([range]),
                });
                return;
            }

            addPoints(existing, points, range);

            if (!existing.imageUrl && imageUrl) {
                existing.imageUrl = imageUrl;
            }
        });
    }

    return rankAggregates([...aggregates.values()]).map(
        (aggregate, index) => ({
            spotifyId: aggregate.spotifyId,
            name: aggregate.name,
            artist: aggregate.artist,
            album: aggregate.album,
            imageUrl: aggregate.imageUrl,
            rank: index + 1,
            points: aggregate.points,
            bestPoints: aggregate.bestPoints,
            rangeHits: [...aggregate.rangeHits],
        }),
    );
}

async function fetchTop<T>(
    accessToken: string,
    type: 'artists' | 'tracks',
    timeRange: ComparisonTimeRange,
): Promise<T[]> {
    const response = await axios.get(
        `https://api.spotify.com/v1/me/top/${type}?limit=${MAX_PROFILE_ITEMS}&time_range=${timeRange}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    return Array.isArray(response.data?.items) ? (response.data.items as T[]) : [];
}

export async function fetchComparisonItems(accessToken: string): Promise<{
    artistsByRange: Record<ComparisonTimeRange, SpotifyArtistLike[]>;
    tracksByRange: Record<ComparisonTimeRange, SpotifyTrackLike[]>;
}> {
    const [
        shortArtists,
        mediumArtists,
        longArtists,
        shortTracks,
        mediumTracks,
        longTracks,
    ] = await Promise.all([
        fetchTop<SpotifyArtistLike>(accessToken, 'artists', 'short_term'),
        fetchTop<SpotifyArtistLike>(accessToken, 'artists', 'medium_term'),
        fetchTop<SpotifyArtistLike>(accessToken, 'artists', 'long_term'),
        fetchTop<SpotifyTrackLike>(accessToken, 'tracks', 'short_term'),
        fetchTop<SpotifyTrackLike>(accessToken, 'tracks', 'medium_term'),
        fetchTop<SpotifyTrackLike>(accessToken, 'tracks', 'long_term'),
    ]);

    return {
        artistsByRange: {
            short_term: shortArtists,
            medium_term: mediumArtists,
            long_term: longArtists,
        },
        tracksByRange: {
            short_term: shortTracks,
            medium_term: mediumTracks,
            long_term: longTracks,
        },
    };
}

async function enrichArtistGenres(
    prisma: PrismaClient,
    artists: MergedArtist[],
): Promise<void> {
    const missing = artists.filter((artist) => artist.genres.length === 0);
    if (missing.length === 0) return;

    const names = missing.map((artist) => artist.name);
    const syncBudget = Number(process.env.GENRE_SYNC_BUDGET) || 10;
    const syncNames = names.slice(0, syncBudget);
    const remainingNames = names.slice(syncBudget);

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

    artists.forEach((artist) => {
        if (artist.genres.length > 0) return;
        const entry = resolved.get(artist.name);
        if (entry) {
            artist.genres = entry.genres;
        }
    });
}

export interface ComparisonProfileSummary {
    exists: boolean;
    updatedAt: Date | null;
    artistCount: number;
    trackCount: number;
}

export async function saveComparisonProfile(
    prisma: PrismaClient,
    userId: string,
    artists: MergedArtist[],
    tracks: MergedTrack[],
): Promise<ComparisonProfileSummary> {
    const snapshot = await prisma.$transaction(
        async (tx) => {
            await tx.snapshot.deleteMany({
                where: { userId, timeRange: COMPARISON_RANGE },
            });

            return tx.snapshot.create({
                data: {
                    userId,
                    timeRange: COMPARISON_RANGE,
                    artists: {
                        create: artists.map((artist) => ({
                            spotifyId: artist.spotifyId,
                            name: artist.name,
                            genres: artist.genres,
                            imageUrl: artist.imageUrl,
                            rank: artist.rank,
                        })),
                    },
                    tracks: {
                        create: tracks.map((track) => ({
                            spotifyId: track.spotifyId,
                            name: track.name,
                            artist: track.artist,
                            album: track.album,
                            imageUrl: track.imageUrl,
                            rank: track.rank,
                        })),
                    },
                },
                select: {
                    createdAt: true,
                    _count: { select: { artists: true, tracks: true } },
                },
            });
        },
        { timeout: 20_000 },
    );

    return {
        exists: true,
        updatedAt: snapshot.createdAt,
        artistCount: snapshot._count.artists,
        trackCount: snapshot._count.tracks,
    };
}

export async function getComparisonProfileStatus(
    prisma: PrismaClient,
    userId: string,
): Promise<ComparisonProfileSummary> {
    const snapshot = await prisma.snapshot.findFirst({
        where: { userId, timeRange: COMPARISON_RANGE },
        orderBy: { createdAt: 'desc' },
        select: {
            createdAt: true,
            _count: { select: { artists: true, tracks: true } },
        },
    });

    if (!snapshot) {
        return {
            exists: false,
            updatedAt: null,
            artistCount: 0,
            trackCount: 0,
        };
    }

    return {
        exists: true,
        updatedAt: snapshot.createdAt,
        artistCount: snapshot._count.artists,
        trackCount: snapshot._count.tracks,
    };
}

export async function buildAndSaveComparisonProfile(
    prisma: PrismaClient,
    userId: string,
    accessToken: string,
): Promise<ComparisonProfileSummary> {
    const { artistsByRange, tracksByRange } =
        await fetchComparisonItems(accessToken);

    const artists = mergeArtists(artistsByRange);
    const tracks = mergeTracks(tracksByRange);

    await enrichArtistGenres(prisma, artists);

    return saveComparisonProfile(prisma, userId, artists, tracks);
}
