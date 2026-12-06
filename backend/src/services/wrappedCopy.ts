/**
   The list of the 9 slide names that are used by the Wrapped AI copy generator and the 
   template copy generator.
 */

import type {
    WrappedArtist,
    WrappedAxes,
    WrappedEra,
    WrappedGenre,
    WrappedStats,
    WrappedTrack,
} from './wrappedTypes.js';

export interface SlideCopy {
    headline: string;
    body: string;
}

export interface WrappedCopyContext {
    displayName: string | null;
    rangeLabel: string;
    artists: WrappedArtist[];
    tracks: WrappedTrack[];
    genres: WrappedGenre[];
    eras: WrappedEra[];
    dominantDecade: string | null;
    averageYear: number | null;
    newArtists: WrappedArtist[];
    obsession: WrappedTrack | null;
    stats: WrappedStats;
    axes: WrappedAxes;
    archetype: string;
    archetypeBlurb: string;
}

export const WRAPPED_SLIDE_KEYS = [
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

export type WrappedSlideKey = (typeof WRAPPED_SLIDE_KEYS)[number];

function formatDuration(ms: number | null): string {
    if (ms === null || !Number.isFinite(ms) || ms <= 0) return '0:00';
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function formatGenre(genre: string): string {
    return genre.replace(/\b\w/g, (char) => char.toUpperCase());
}

function axisSentence(axes: WrappedAxes): string {
    const novelty = axes.novelty >= 50 ? 'exploratory' : 'loyal';
    const era = axes.era >= 50 ? 'current' : 'nostalgic';
    const breadth = axes.breadth >= 50 ? 'wide-ranging' : 'focused';
    const focus = axes.focus >= 50 ? 'artist-led' : 'spread out';
    return `You lean ${novelty} on novelty, ${era} on era, ${breadth} on genre, and ${focus} overall.`;
}

export function templateGenreDescription(ctx: WrappedCopyContext): string {
    const first = ctx.genres[0];
    const second = ctx.genres[1];
    if (!first) return 'Not enough genre data yet.';
    if (!second) return `A ${formatGenre(first.genre)}-led sound.`;
    return `A ${formatGenre(first.genre)}-led mix with ${formatGenre(second.genre)} close behind.`;
}

export function templateCopy(
    ctx: WrappedCopyContext,
): Record<WrappedSlideKey, SlideCopy> {
    const topArtist = ctx.artists[0];
    const topTrack = ctx.tracks[0];
    const topGenre = ctx.genres[0];
    const dominantEra = ctx.eras.find(
        (era) => era.decade === ctx.dominantDecade,
    );
    const topArtistGenre = topArtist?.genres[0];
    const change = 100 - ctx.stats.stability;

    const quirkyParts = [
        `Average track length: ${formatDuration(ctx.stats.averageLengthMs)}.`,
        `Your top 5 artists hold ${ctx.stats.concentration}% of your listening weight.`,
    ];
    if (ctx.stats.explicitPct !== null) {
        quirkyParts.push(
            `${ctx.stats.explicitPct}% of your top tracks are marked explicit.`,
        );
    }

    return {
        intro: {
            headline: `Your ${ctx.rangeLabel} Wrapped`,
            body: ctx.displayName
                ? `Hey ${ctx.displayName}, here is the shape of your ${ctx.rangeLabel.toLowerCase()} listening.`
                : `Here is the shape of your ${ctx.rangeLabel.toLowerCase()} listening.`,
        },
        topArtist: {
            headline: topArtist
                ? `${topArtist.name} took the top spot`
                : 'Your top artist',
            body: topArtist
                ? `${topArtist.name} led your top ${ctx.artists.length} artists${
                      topArtistGenre
                          ? `, mostly ${formatGenre(topArtistGenre)}`
                          : ''
                  }.`
                : 'Not enough artist data yet.',
        },
        topTracks: {
            headline: topTrack
                ? `${topTrack.name} led the pack`
                : 'Your top tracks',
            body: topTrack
                ? `${topTrack.artist} kept "${topTrack.name}" at the front${
                      ctx.obsession
                          ? `, while "${ctx.obsession.name}" is climbing fast`
                          : ''
                  }.`
                : 'Not enough track data yet.',
        },
        genres: {
            headline: topGenre ? `${topGenre.genre} led the way` : 'Your genre mix',
            body: topGenre
                ? `${topGenre.percentage}% of your top-artist weight landed in ${topGenre.genre}.`
                : 'Not enough genre data yet.',
        },
        eras: {
            headline: ctx.dominantDecade
                ? `Your music lives in the ${ctx.dominantDecade}`
                : 'Your era mix',
            body: dominantEra
                ? `${dominantEra.percentage}% of your top tracks come from this decade${
                      ctx.averageYear ? `, averaging ${ctx.averageYear}` : ''
                  }.`
                : 'Not enough release-date data yet.',
        },
        discoveries: {
            headline: `${ctx.stats.discoveryCount} new artists in the mix`,
            body: `Your recent rotation is ${change}% different from your all-time favourites.`,
        },
        quirky: {
            headline: 'The small stuff',
            body: quirkyParts.join(' '),
        },
        personality: {
            headline: `You're a ${ctx.archetype}`,
            body: `${ctx.archetypeBlurb} ${axisSentence(ctx.axes)}`,
        },
        summary: {
            headline: `That's your ${ctx.rangeLabel} in a nutshell`,
            body:
                topArtist && topGenre
                    ? `A ${ctx.archetype} with ${topGenre.genre} on repeat and ${topArtist.name} at the top.`
                    : `A ${ctx.archetype} with your listening on repeat.`,
        },
    };
}
