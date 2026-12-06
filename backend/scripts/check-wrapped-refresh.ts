import assert from 'node:assert/strict';
import { computeRefreshState } from '../src/services/wrapped/refresh.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const COOLDOWN = 72 * HOUR;
const generatedAt = new Date('2026-01-01T00:00:00.000Z');

function at(hours: number): Date {
    return new Date(generatedAt.getTime() + hours * HOUR);
}

// Just built: age is small, the button is locked, and it is not stale yet.
const fresh = computeRefreshState(generatedAt, COOLDOWN, at(2));
assert.equal(fresh.ageMs, 2 * HOUR);
assert.equal(fresh.canRefresh, false);
assert.equal(fresh.stale, false);
assert.equal(
    fresh.refreshAvailableAt.toISOString(),
    new Date(generatedAt.getTime() + COOLDOWN).toISOString(),
);

// Still inside the cooldown.
const inside = computeRefreshState(generatedAt, COOLDOWN, at(71));
assert.equal(inside.canRefresh, false);
assert.equal(inside.stale, false);

// Exactly at the cooldown boundary.
const boundary = computeRefreshState(generatedAt, COOLDOWN, at(72));
assert.equal(boundary.canRefresh, true);
assert.equal(boundary.stale, true);

// Well past the cooldown: age keeps growing and the button stays usable.
const old = computeRefreshState(generatedAt, COOLDOWN, at(24 * 5));
assert.equal(old.ageMs, 5 * DAY);
assert.equal(old.canRefresh, true);
assert.equal(old.stale, true);

// Cooldown disabled: always refreshable, never marked stale.
const disabled = computeRefreshState(generatedAt, 0, generatedAt);
assert.equal(disabled.canRefresh, true);
assert.equal(disabled.stale, false);

console.log('All refresh checks passed.');
