export type WrappedTimeRange = 'short_term' | 'medium_term' | 'long_term';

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
    novelty: number;
    era: number;
    breadth: number;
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

interface SlideBase {
    id: string;
    eyebrow: string;
    headline: string;
    body: string;
}

export type WrappedSlide =
    | (SlideBase & {
          kind: 'intro';
          displayName: string | null;
          rangeLabel: string;
      })
    | (SlideBase & {
          kind: 'heroArtist';
          artist: WrappedArtist | null;
          topArtists: WrappedArtist[];
      })
    | (SlideBase & {
          kind: 'topTracks';
          tracks: WrappedTrack[];
          obsession: WrappedTrack | null;
      })
    | (SlideBase & {
          kind: 'genres';
          genres: WrappedGenre[];
          description: string;
      })
    | (SlideBase & {
          kind: 'eras';
          eras: WrappedEra[];
          averageYear: number | null;
          dominantDecade: string | null;
      })
    | (SlideBase & {
          kind: 'discoveries';
          newArtists: WrappedArtist[];
          stability: number;
          change: number;
      })
    | (SlideBase & {
          kind: 'quirky';
          explicitPct: number | null;
          averageLengthMs: number | null;
          concentration: number;
      })
    | (SlideBase & {
          kind: 'personality';
          archetype: string;
          axes: WrappedAxes;
          insight: WrappedInsight;
      })
    | (SlideBase & {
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

export interface WrappedResponse {
    payload: WrappedPayload;
    aiStatus: 'disabled' | 'generated' | 'partial' | 'invalid' | 'failed';
    aiModel: string | null;
    generatedAt: string;
    cached: boolean;
    refreshAvailableAt: string;
    cooldownMs: number;
    canRefresh: boolean;
}

export interface WrappedInsightResponse {
    insight: WrappedInsight | null;
    archetype: string | null;
    updatedAt: string | null;
}
