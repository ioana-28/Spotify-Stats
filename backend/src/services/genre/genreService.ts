import type { ArtistGenreCache, PrismaClient } from '@prisma/client';
import { getArtistGenres as getItunesGenres } from './providers/itunesService.js';
import {
  getCanonicalGenreSet,
  getMusicBrainzGenres,
} from './providers/musicBrainzService.js';
import { isJunkTag } from './categories.js';

export type GenreSource = 'musicbrainz' | 'itunes' | 'lastfm' | 'none';

export interface ResolvedGenres {
  genres: string[];
  source: GenreSource;
}

export interface ResolveGenresOptions {
  allowItunes?: boolean;
  maxItunesCalls?: number;
}

const MB_FAILURE_THRESHOLD = 2;
const MB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ITUNES_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LASTFM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NONE_TTL_MS = 24 * 60 * 60 * 1000;

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

function ttlFor(source: string): number {
  if (source === 'musicbrainz') return MB_TTL_MS;
  if (source === 'itunes') return ITUNES_TTL_MS;
  if (source === 'lastfm') return LASTFM_TTL_MS;
  return NONE_TTL_MS;
}

function isFresh(entry: ArtistGenreCache): boolean {
  return Date.now() - entry.updatedAt.getTime() < ttlFor(entry.source);
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function cleanGenres(
  raw: string[],
  genreSet: Set<string>,
  knownArtistNames: Set<string>,
): string[] {
  const deduped = dedupe(raw);
  const withoutJunk = deduped.filter(
    (genre) => !isJunkTag(genre, knownArtistNames),
  );
  const canonical =
    genreSet.size > 0
      ? withoutJunk.filter((genre) => genreSet.has(genre.toLowerCase()))
      : withoutJunk;
  const chosen = canonical.length > 0 ? canonical : withoutJunk;
  return chosen.slice(0, 5);
}

async function saveGenres(
  prisma: PrismaClient,
  name: string,
  genres: string[],
  source: GenreSource,
): Promise<void> {
  await prisma.artistGenreCache.upsert({
    where: { nameKey: nameKey(name) },
    update: { genres, source },
    create: { nameKey: nameKey(name), genres, source },
  });
}

async function loadCache(
  prisma: PrismaClient,
  artists: string[],
): Promise<Map<string, ArtistGenreCache>> {
  const cached = await prisma.artistGenreCache.findMany({
    where: { nameKey: { in: artists.map(nameKey) } },
  });
  return new Map(cached.map((entry) => [entry.nameKey, entry] as const));
}

export async function getCachedArtistGenres(
  prisma: PrismaClient,
  artists: string[],
): Promise<Map<string, ResolvedGenres>> {
  const result = new Map<string, ResolvedGenres>();
  if (artists.length === 0) return result;

  const cacheByKey = await loadCache(prisma, artists);
  for (const name of artists) {
    const entry = cacheByKey.get(nameKey(name));
    if (!entry) continue;
    if (isFresh(entry)) {
      result.set(name, {
        genres: entry.genres,
        source: entry.source as GenreSource,
      });
      continue;
    }
    // Stale-while-revalidate: show the last known genres while the value is
    // queued for a background refresh.
    if (entry.genres.length > 0) {
      result.set(name, {
        genres: entry.genres,
        source: entry.source as GenreSource,
      });
    }
  }
  return result;
}

export async function resolveArtistGenres(
  prisma: PrismaClient,
  artists: string[],
  options: ResolveGenresOptions = {},
): Promise<Map<string, ResolvedGenres>> {
  const result = new Map<string, ResolvedGenres>();
  if (artists.length === 0) return result;

  const allowItunes = options.allowItunes ?? true;
  const maxItunesCalls = options.maxItunesCalls ?? Number.POSITIVE_INFINITY;
  let itunesCalls = 0;
  let musicBrainzHealthy = true;
  let consecutiveFailures = 0;

  const knownArtistNames = new Set(
    artists.map((name) => name.trim().toLowerCase()).filter(Boolean),
  );

  const cacheByKey = await loadCache(prisma, artists);

  const pending: string[] = [];
  for (const name of artists) {
    const entry = cacheByKey.get(nameKey(name));
    if (entry && isFresh(entry)) {
      result.set(name, {
        genres: entry.genres,
        source: entry.source as GenreSource,
      });
      continue;
    }
    // Stale-while-revalidate: keep the last known genres if the refresh below
    // cannot reach a provider.
    if (entry && entry.genres.length > 0) {
      result.set(name, {
        genres: entry.genres,
        source: entry.source as GenreSource,
      });
    }
    pending.push(name);
  }

  if (pending.length === 0) return result;

  const genreSet = await getCanonicalGenreSet();

  for (const name of pending) {
    let musicBrainzGenres: string[] = [];
    let musicBrainzSucceeded = false;

    if (musicBrainzHealthy) {
      try {
        musicBrainzGenres = cleanGenres(
          await getMusicBrainzGenres(name),
          genreSet,
          knownArtistNames,
        );
        musicBrainzSucceeded = true;
        consecutiveFailures = 0;
      } catch {
        consecutiveFailures += 1;
        if (consecutiveFailures >= MB_FAILURE_THRESHOLD) {
          musicBrainzHealthy = false;
        }
      }
    }

    if (musicBrainzGenres.length > 0) {
      await saveGenres(prisma, name, musicBrainzGenres, 'musicbrainz');
      result.set(name, { genres: musicBrainzGenres, source: 'musicbrainz' });
      continue;
    }

    const canTryItunes = allowItunes && itunesCalls < maxItunesCalls;
    let itunesGenres: string[] = [];
    let itunesSucceeded = false;

    if (canTryItunes) {
      itunesCalls += 1;
      try {
        itunesGenres = cleanGenres(
          await getItunesGenres(name),
          genreSet,
          knownArtistNames,
        );
        itunesSucceeded = true;
      } catch {
        // iTunes failed this round; leave the artist unresolved.
      }
    }

    if (itunesGenres.length > 0) {
      await saveGenres(prisma, name, itunesGenres, 'itunes');
      result.set(name, { genres: itunesGenres, source: 'itunes' });
      continue;
    }

    const seeded = result.get(name);
    const hasStaleValue = seeded !== undefined && seeded.genres.length > 0;
    // Only cache "none" when MusicBrainz and iTunes both answered with no
    // genres. If iTunes was skipped (sync budget) or failed, retry later.
    if (!hasStaleValue && musicBrainzSucceeded && itunesSucceeded) {
      await saveGenres(prisma, name, [], 'none');
      result.set(name, { genres: [], source: 'none' });
    }
  }

  return result;
}
