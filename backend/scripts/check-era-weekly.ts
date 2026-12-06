import assert from 'node:assert/strict';
import {
    buildWeeklyHistory,
    weekStartUtc,
} from '../src/services/era/eraWeekly.js';
import type { WeeklyEraInput, WeeklyEraPoint } from '../src/services/era/eraWeekly.js';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-06T12:00:00.000Z');

function snap(createdAt: string, eras: Record<string, number>): WeeklyEraInput {
    return {
        createdAt: new Date(createdAt),
        eras: Object.entries(eras).map(([decade, score]) => ({
            decade,
            count: 1,
            score,
        })),
    };
}

function percentage(point: WeeklyEraPoint, decade: string): number {
    return point.eras.find((era) => era.decade === decade)?.percentage ?? 0;
}

function onlyPoint(points: WeeklyEraPoint[]): WeeklyEraPoint {
    assert.equal(points.length, 1);
    return points[0]!;
}

// Monday is the start of the week in UTC.
assert.equal(
    weekStartUtc(new Date('2026-12-06T23:59:59.999Z')).toISOString(),
    '2026-11-30T00:00:00.000Z',
);
assert.equal(
    weekStartUtc(new Date('2026-11-30T00:00:00.000Z')).toISOString(),
    '2026-11-30T00:00:00.000Z',
);
assert.equal(
    weekStartUtc(new Date('2026-12-01T08:00:00.000Z')).toISOString(),
    '2026-11-30T00:00:00.000Z',
);
// A week that straddles New Year is grouped by its Monday.
assert.equal(
    weekStartUtc(new Date('2027-01-01T12:00:00.000Z')).toISOString(),
    '2026-12-28T00:00:00.000Z',
);

// Equal weight per snapshot: a tiny sample counts as much as a huge one.
const equalWeight = onlyPoint(
    buildWeeklyHistory(
        [
            snap('2026-12-01T10:00:00.000Z', { '80s': 10 }),
            snap('2026-12-03T10:00:00.000Z', { '20s': 90 }),
        ],
        NOW,
    ),
);
assert.equal(equalWeight.sampleCount, 2);
assert.equal(percentage(equalWeight, '80s'), 50);
assert.equal(percentage(equalWeight, '20s'), 50);

// Averaging shares within a week, rounded to whole percentages that sum to 100.
const averaged = onlyPoint(
    buildWeeklyHistory(
        [
            snap('2026-12-01T10:00:00.000Z', { '80s': 1, '20s': 3 }),
            snap('2026-12-02T10:00:00.000Z', { '80s': 1, '20s': 1 }),
        ],
        NOW,
    ),
);
assert.equal(averaged.sampleCount, 2);
assert.equal(percentage(averaged, '80s'), 38);
assert.equal(percentage(averaged, '20s'), 62);
assert.equal(
    averaged.eras.reduce((sum, era) => sum + era.percentage, 0),
    100,
);
assert.equal(averaged.dominantDecade, '20s');

// Snapshots with no score or count data are skipped.
const zeroOnly = buildWeeklyHistory(
    [snap('2026-12-01T10:00:00.000Z', {})],
    NOW,
);
assert.equal(zeroOnly.length, 0);

const zeroMixed = onlyPoint(
    buildWeeklyHistory(
        [
            snap('2026-12-01T10:00:00.000Z', {}),
            snap('2026-12-02T10:00:00.000Z', { '90s': 5 }),
        ],
        NOW,
    ),
);
assert.equal(zeroMixed.sampleCount, 1);
assert.equal(percentage(zeroMixed, '90s'), 100);

// Weeks are separate buckets, returned newest-first with a 7-day span.
const currentWeekStart = weekStartUtc(NOW).getTime();
const ordered = buildWeeklyHistory(
    [
        snap(new Date(currentWeekStart - 1 * WEEK).toISOString(), {
            '10s': 1,
        }),
        snap(new Date(currentWeekStart).toISOString(), { '00s': 1 }),
    ],
    NOW,
);
assert.equal(ordered.length, 2);
const newest = ordered[0]!;
const previous = ordered[1]!;
assert.equal(newest.weekStart, new Date(currentWeekStart).toISOString());
assert.equal(
    previous.weekStart,
    new Date(currentWeekStart - WEEK).toISOString(),
);
assert.equal(newest.dominantDecade, '00s');
assert.equal(
    new Date(newest.weekEnd).getTime() - new Date(newest.weekStart).getTime(),
    6 * 24 * 60 * 60 * 1000,
);

// The 26-week window keeps the current week plus the previous 25, drops the 26th.
const included = onlyPoint(
    buildWeeklyHistory(
        [
            snap(
                new Date(currentWeekStart - 25 * WEEK).toISOString(),
                { '10s': 1 },
            ),
        ],
        NOW,
    ),
);
assert.equal(
    included.weekStart,
    new Date(currentWeekStart - 25 * WEEK).toISOString(),
);

const excluded = buildWeeklyHistory(
    [
        snap(new Date(currentWeekStart - 26 * WEEK).toISOString(), {
            '10s': 1,
        }),
    ],
    NOW,
);
assert.equal(excluded.length, 0);

// Every emitted week still sums to 100%.
for (const point of ordered) {
    assert.equal(
        point.eras.reduce((sum, era) => sum + era.percentage, 0),
        100,
    );
}

console.log('All weekly era checks passed.');
