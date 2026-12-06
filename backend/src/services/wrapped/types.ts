export type WrappedTimeRange = 'short_term' | 'medium_term' | 'long_term';

export const WRAPPED_TIME_RANGES = [
    'short_term',
    'medium_term',
    'long_term',
] as const;

export function isWrappedTimeRange(value: unknown): value is WrappedTimeRange {
    return (
        typeof value === 'string' &&
        (WRAPPED_TIME_RANGES as readonly string[]).includes(value)
    );
}

export const RANGE_LABELS: Record<WrappedTimeRange, string> = {
    short_term: 'Past Month',
    medium_term: 'Past 6 Months',
    long_term: 'All Time',
};

export interface WrappedArtist {
    spotifyId: string;
    name: string;
    imageUrl: string | null;
    rank: number;
    genres: string[];
}

export interface WrappedTrack {
    spotifyId: string;
    name: string;
    artist: string;
    album: string;
    imageUrl: string | null;
    rank: number;
}

export interface WrappedGenre {
    genre: string;
    percentage: number;
    score: number;
}

export interface WrappedEra {
    decade: string;
    count: number;
    score: number;
    percentage: number;
}

export interface WrappedAxes {
    // 0 = Loyalist, 100 = Explorer
    novelty: number;
    // 0 = Nostalgic, 100 = Current
    era: number;
    // 0 = Specialist, 100 = Omnivore
    breadth: number;
    // 0 = Spread out, 100 = Fan-focused
    focus: number;
}

export interface WrappedInsight {
    headline: string;
    body: string;
    source: 'ai' | 'template';
}

export interface WrappedStats {
    stability: number;
    discoveryCount: number;
    discoveryRate: number;
    averageYear: number | null;
    averageLengthMs: number | null;
    explicitPct: number | null;
    concentration: number;
    variety: number;
    genreDiversity: number;
}

export interface WrappedSlideBase {
    id: string;
    eyebrow: string;
    headline: string;
    body: string;
}

export type WrappedSlide =
    | (WrappedSlideBase & {
          kind: 'intro';
          displayName: string | null;
          rangeLabel: string;
      })
    | (WrappedSlideBase & {
          kind: 'heroArtist';
          artist: WrappedArtist | null;
          topArtists: WrappedArtist[];
      })
    | (WrappedSlideBase & {
          kind: 'topTracks';
          tracks: WrappedTrack[];
          obsession: WrappedTrack | null;
      })
    | (WrappedSlideBase & {
          kind: 'genres';
          genres: WrappedGenre[];
          description: string;
      })
    | (WrappedSlideBase & {
          kind: 'eras';
          eras: WrappedEra[];
          averageYear: number | null;
          dominantDecade: string | null;
      })
    | (WrappedSlideBase & {
          kind: 'discoveries';
          newArtists: WrappedArtist[];
          stability: number;
          change: number;
      })
    | (WrappedSlideBase & {
          kind: 'quirky';
          explicitPct: number | null;
          averageLengthMs: number | null;
          concentration: number;
      })
    | (WrappedSlideBase & {
          kind: 'personality';
          archetype: string;
          axes: WrappedAxes;
          insight: WrappedInsight;
      })
    | (WrappedSlideBase & {
          kind: 'summary';
          archetype: string;
          topArtist: WrappedArtist | null;
          topGenre: WrappedGenre | null;
      });

export interface WrappedPayload {
    timeRange: WrappedTimeRange;
    rangeLabel: string;
    generatedAt: string;
    archetype: string;
    archetypeBlurb: string;
    axes: WrappedAxes;
    insight: WrappedInsight;
    stats: WrappedStats;
    slides: WrappedSlide[];
}

export type WrappedAiStatus =
    | 'disabled'
    | 'generated'
    | 'partial'
    | 'invalid'
    | 'failed';

export interface WrappedResult {
    payload: WrappedPayload;
    aiStatus: WrappedAiStatus;
    aiModel: string | null;
    generatedAt: string;
    cached: boolean;
    refreshAvailableAt: string;
    cooldownMs: number;
    canRefresh: boolean;
}
