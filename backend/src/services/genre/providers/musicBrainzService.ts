import axios, { type AxiosRequestConfig } from 'axios';

const MB_BASE = 'https://musicbrainz.org/ws/2';
const USER_AGENT =
  process.env.MUSICBRAINZ_USER_AGENT ||
  'SpotifyStats/1.0.0 (https://github.com/ioana-28/Spotify-Stats)';
const MIN_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 1200;

let lastRequestAt = 0;
let queue: Promise<unknown> = Promise.resolve();

function schedule<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(async () => {
    const wait = Math.max(0, lastRequestAt + MIN_INTERVAL_MS - Date.now());
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    lastRequestAt = Date.now();
    return task();
  });
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function isRetryable(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return !status || status === 429 || status === 502 || status === 503 || status === 504;
}

function retryDelayMs(error: unknown, attempt: number): number {
  const retryAfter = Number(
    (error as { response?: { headers?: Record<string, string> } })?.response
      ?.headers?.['retry-after'],
  );
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return retryAfter * 1000;
  }
  return BASE_RETRY_DELAY_MS * attempt;
}

async function scheduledRequest<T>(
  config: AxiosRequestConfig,
  attempts = MAX_ATTEMPTS,
): Promise<T> {
  return schedule(async () => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const response = await axios.request<T>(config);
        return response.data;
      } catch (error) {
        lastError = error;
        if (attempt >= attempts || !isRetryable(error)) {
          throw error;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, retryDelayMs(error, attempt)),
        );
      }
    }
    throw lastError;
  });
}

let genreSetPromise: Promise<Set<string>> | null = null;

export function getCanonicalGenreSet(): Promise<Set<string>> {
  if (!genreSetPromise) {
    genreSetPromise = scheduledRequest<string>({
      url: `${MB_BASE}/genre/all`,
      params: { fmt: 'txt' },
      headers: { 'User-Agent': USER_AGENT },
      responseType: 'text',
      timeout: REQUEST_TIMEOUT_MS,
    })
      .then(
        (data) =>
          new Set(
            String(data)
              .split('\n')
              .map((line) => line.trim().toLowerCase())
              .filter(Boolean),
          ),
      )
      .catch(() => {
        // MusicBrainz can be busy; retry on a later request instead of
        // caching an empty genre list for the lifetime of the process.
        genreSetPromise = null;
        return new Set<string>();
      });
  }
  return genreSetPromise;
}

export async function getMusicBrainzGenres(
  artistName: string,
): Promise<string[]> {
  const cleanedName = artistName.replace(/"/g, ' ').trim();
  if (!cleanedName) return [];

  const response = await scheduledRequest<{
    artists?: { score?: number | string; tags?: { name?: string; count?: number }[] }[];
  }>({
    url: `${MB_BASE}/artist`,
    params: {
      query: `artist:"${cleanedName}"`,
      fmt: 'json',
      limit: 5,
    },
    headers: { 'User-Agent': USER_AGENT },
    timeout: REQUEST_TIMEOUT_MS,
  });

  const artists = response?.artists ?? [];
  const best =
    artists.find((artist) => Number(artist.score) >= 80) ?? artists[0];
  if (!best) return [];

  const tags: any[] = Array.isArray(best.tags) ? best.tags : [];
  return dedupe(
    tags
      .slice()
      .sort((a, b) => Number(b.count ?? 0) - Number(a.count ?? 0))
      .map((tag) => String(tag.name ?? '')),
  );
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
