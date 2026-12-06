import type { PrismaClient } from '@prisma/client';
import { resolveArtistGenres } from './genreService.js';

const pendingKeys = new Set<string>();
let chain: Promise<void> = Promise.resolve();

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Resolve missing/stale artist genres in the background.
 *
 * Fire-and-forget: never blocks the caller. Batches are deduped by artist name
 * so repeated page loads do not queue the same work twice.
 */
export function scheduleGenreWarmup(
  prisma: PrismaClient,
  names: string[],
): void {
  const batch = names.filter((name) => {
    const key = nameKey(name);
    if (!key || pendingKeys.has(key)) return false;
    pendingKeys.add(key);
    return true;
  });

  if (batch.length === 0) return;

  chain = chain.then(async () => {
    try {
      await resolveArtistGenres(prisma, batch);
    } catch (error) {
      console.error('Genre warm-up failed:', error);
    } finally {
      for (const name of batch) {
        pendingKeys.delete(nameKey(name));
      }
    }
  });
}
