import type { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
import { getSessionUser } from '../lib/session.js';
import { getValidAccessToken, SpotifyAuthError } from '../lib/spotify.js';
import {
    getCachedInsight,
    getOrBuildWrapped,
} from '../services/wrapped/wrappedService.js';
import { WrappedRefreshCooldownError } from '../services/wrapped/refresh.js';
import {
    isWrappedTimeRange,
    RANGE_LABELS,
    WRAPPED_TIME_RANGES,
} from '../services/wrapped/types.js';
import type { WrappedTimeRange } from '../services/wrapped/types.js';

const { Pool } = pkg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

function parseTimeRange(value: unknown): WrappedTimeRange {
    return isWrappedTimeRange(value) ? value : 'long_term';
}

export const getWrapped = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const timeRange = parseTimeRange(req.query.timeRange);
        const accessToken = await getValidAccessToken(user, prisma);
        const result = await getOrBuildWrapped(
            prisma,
            user.id,
            user.displayName,
            timeRange,
            accessToken,
            false,
        );

        return res.json(result);
    } catch (error) {
        if (error instanceof SpotifyAuthError) {
            return res
                .status(401)
                .json({ error: 'Session expired. Please log in again.' });
        }
        console.error('Error building wrapped:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const refreshWrapped = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const timeRange = parseTimeRange(req.query.timeRange);
        const accessToken = await getValidAccessToken(user, prisma);
        const result = await getOrBuildWrapped(
            prisma,
            user.id,
            user.displayName,
            timeRange,
            accessToken,
            true,
        );

        return res.json(result);
    } catch (error) {
        if (error instanceof WrappedRefreshCooldownError) {
            res.setHeader('Retry-After', String(error.retryAfterSeconds));
            return res.status(429).json({
                error: 'Wrapped was refreshed recently.',
                refreshAvailableAt: error.refreshAvailableAt.toISOString(),
                retryAfterSeconds: error.retryAfterSeconds,
            });
        }
        if (error instanceof SpotifyAuthError) {
            return res
                .status(401)
                .json({ error: 'Session expired. Please log in again.' });
        }
        console.error('Error refreshing wrapped:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const getWrappedInsight = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const requested = parseTimeRange(req.query.timeRange);
        const order: WrappedTimeRange[] = [
            requested,
            ...WRAPPED_TIME_RANGES.filter((range) => range !== requested),
        ];

        let cached = null;
        for (const range of order) {
            cached = await getCachedInsight(prisma, user.id, range);
            if (cached) break;
        }

        return res.json({
            insight: cached?.insight ?? null,
            archetype: cached?.archetype ?? null,
            updatedAt: cached?.updatedAt ?? null,
            timeRange: cached?.timeRange ?? null,
            rangeLabel: cached ? RANGE_LABELS[cached.timeRange] : null,
        });
    } catch (error) {
        console.error('Error reading wrapped insight:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};
