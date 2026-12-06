import { ERA_BUCKETS } from "./eraService.js";
import type { EraBucket } from "./eraService.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface WeeklyEraInput {
    createdAt: Date;
    eras: Array<{ decade: string; count: number; score: number }>;
}

export interface WeeklyEraShare {
    decade: EraBucket;
    percentage: number;
}

export interface WeeklyEraPoint {
    weekStart: string;
    weekEnd: string;
    sampleCount: number;
    dominantDecade: EraBucket | null;
    eras: WeeklyEraShare[];
}

export function weekStartUtc(date: Date): Date {
    const start = new Date(date.getTime());
    const daysSinceMonday = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - daysSinceMonday);
    start.setUTCHours(0, 0, 0, 0);
    return start;
}

function snapshotShares(
    input: WeeklyEraInput,
): Map<EraBucket, number> | null {
    let totalScore = 0;
    let totalCount = 0;
    for (const era of input.eras) {
        totalScore += era.score;
        totalCount += era.count;
    }

    const useScore = totalScore > 0;
    const total = useScore ? totalScore : totalCount;
    if (total <= 0) return null;

    const shares = new Map<EraBucket, number>();
    for (const bucket of ERA_BUCKETS) {
        const era = input.eras.find((item) => item.decade === bucket);
        const value = useScore ? (era?.score ?? 0) : (era?.count ?? 0);
        shares.set(bucket, value / total);
    }
    return shares;
}

function averageToPercentages(
    averageShares: Map<EraBucket, number>,
): WeeklyEraShare[] {
    const entries = ERA_BUCKETS.map((decade) => {
        const value = (averageShares.get(decade) ?? 0) * 100;
        const floor = Math.floor(value);
        return { decade, value, floor, fraction: value - floor };
    });

    let remainder = 100 - entries.reduce((sum, entry) => sum + entry.floor, 0);
    const order = [...entries]
        .filter((entry) => entry.value > 0)
        .sort((a, b) => b.fraction - a.fraction);

    const extra = new Map<EraBucket, number>();
    let cursor = 0;
    while (remainder > 0 && order.length > 0) {
        const entry = order[cursor % order.length]!;
        extra.set(entry.decade, (extra.get(entry.decade) ?? 0) + 1);
        remainder -= 1;
        cursor += 1;
    }

    return entries.map((entry) => ({
        decade: entry.decade,
        percentage: entry.floor + (extra.get(entry.decade) ?? 0),
    }));
}

function dominantDecade(
    averageShares: Map<EraBucket, number>,
): EraBucket | null {
    let best: EraBucket | null = null;
    let bestShare = 0;
    for (const bucket of ERA_BUCKETS) {
        const share = averageShares.get(bucket) ?? 0;
        if (share > bestShare) {
            best = bucket;
            bestShare = share;
        }
    }
    return best;
}

export function buildWeeklyHistory(
    snapshots: WeeklyEraInput[],
    now: Date = new Date(),
    windowWeeks = 26,
): WeeklyEraPoint[] {
    const currentWeekStart = weekStartUtc(now);
    const cutoff = new Date(
        currentWeekStart.getTime() - Math.max(0, windowWeeks - 1) * WEEK_MS,
    );

    const groups = new Map<
        number,
        { start: Date; samples: number; sumShares: Map<EraBucket, number> }
    >();

    for (const snapshot of snapshots) {
        if (!(snapshot.createdAt instanceof Date)) continue;
        if (Number.isNaN(snapshot.createdAt.getTime())) continue;

        const start = weekStartUtc(snapshot.createdAt);
        if (start.getTime() < cutoff.getTime()) continue;

        const shares = snapshotShares(snapshot);
        if (!shares) continue;

        const key = start.getTime();
        let group = groups.get(key);
        if (!group) {
            group = {
                start,
                samples: 0,
                sumShares: new Map(
                    ERA_BUCKETS.map((bucket) => [bucket, 0]),
                ),
            };
            groups.set(key, group);
        }

        group.samples += 1;
        for (const bucket of ERA_BUCKETS) {
            group.sumShares.set(
                bucket,
                (group.sumShares.get(bucket) ?? 0) +
                    (shares.get(bucket) ?? 0),
            );
        }
    }

    const points: WeeklyEraPoint[] = [];
    for (const group of groups.values()) {
        const averageShares = new Map<EraBucket, number>();
        for (const bucket of ERA_BUCKETS) {
            averageShares.set(
                bucket,
                (group.sumShares.get(bucket) ?? 0) / group.samples,
            );
        }

        points.push({
            weekStart: group.start.toISOString(),
            weekEnd: new Date(
                group.start.getTime() + 6 * 24 * 60 * 60 * 1000,
            ).toISOString(),
            sampleCount: group.samples,
            dominantDecade: dominantDecade(averageShares),
            eras: averageToPercentages(averageShares),
        });
    }

    points.sort(
        (a, b) =>
            new Date(b.weekStart).getTime() -
            new Date(a.weekStart).getTime(),
    );
    return points;
}
