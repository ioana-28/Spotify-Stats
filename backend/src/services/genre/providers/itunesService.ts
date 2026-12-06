import axios from 'axios';

const ITUNES_URL = 'https://itunes.apple.com/search';
const MIN_INTERVAL_MS = 3200;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 2000;
const USER_AGENT =
  'SpotifyStats/1.0.0 (https://github.com/ioana-28/Spotify-Stats)';

interface ITunesArtist {
  artistName?: string;
  primaryGenreName?: string;
}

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

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function searchArtist(
  name: string,
): Promise<ITunesArtist[]> {
  return schedule(async () => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        const response = await axios.get<{ results?: ITunesArtist[] }>(
          ITUNES_URL,
          {
            params: {
              term: name,
              entity: 'musicArtist',
              limit: 10,
            },
            headers: { 'User-Agent': USER_AGENT },
            timeout: REQUEST_TIMEOUT_MS,
          },
        );
        return Array.isArray(response.data?.results)
          ? response.data.results
          : [];
      } catch (error) {
        lastError = error;
        if (attempt >= MAX_ATTEMPTS || !isRetryable(error)) {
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

export async function getArtistGenres(name: string): Promise<string[]> {
  const cleaned = name.trim();
  if (!cleaned) return [];

  const results = await searchArtist(cleaned);
  const target = normalizeName(cleaned);
  const match = results.find(
    (result) =>
      typeof result.artistName === 'string' &&
      normalizeName(result.artistName) === target,
  );

  const genre = match?.primaryGenreName;
  if (typeof genre !== 'string' || !genre.trim()) {
    return [];
  }
  return [genre.trim()];
}
