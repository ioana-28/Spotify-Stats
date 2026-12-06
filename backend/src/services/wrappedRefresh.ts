const DEFAULT_COOLDOWN_HOURS = 72;
const HOUR_MS = 60 * 60 * 1000;

export interface RefreshState {
    ageMs: number;
    stale: boolean;
    canRefresh: boolean;
    refreshAvailableAt: Date;
    cooldownMs: number;
}

// Reads WRAPPED_REFRESH_COOLDOWN_HOURS (default 72). A value of 0 disables the
// cooldown, which is useful for local development.
export function cooldownMsFromEnv(): number {
    const raw = Number(process.env.WRAPPED_REFRESH_COOLDOWN_HOURS);
    if (!Number.isFinite(raw) || raw < 0) {
        return DEFAULT_COOLDOWN_HOURS * HOUR_MS;
    }
    return raw * HOUR_MS;
}

// Works out the age, whether the content is stale, and when a refresh is allowed.
export function computeRefreshState(
    generatedAt: Date,
    cooldownMs: number,
    now: Date = new Date(),
): RefreshState {
    const ageMs = Math.max(0, now.getTime() - generatedAt.getTime());
    const refreshAvailableAt = new Date(generatedAt.getTime() + cooldownMs);
    const canRefresh =
        cooldownMs <= 0 || now.getTime() >= refreshAvailableAt.getTime();
    const stale = cooldownMs > 0 && canRefresh;

    return {
        ageMs,
        stale,
        canRefresh,
        refreshAvailableAt,
        cooldownMs,
    };
}

export class WrappedRefreshCooldownError extends Error {
    readonly refreshAvailableAt: Date;
    readonly retryAfterSeconds: number;

    constructor(refreshAvailableAt: Date) {
        super('Wrapped was refreshed recently.');
        this.name = 'WrappedRefreshCooldownError';
        this.refreshAvailableAt = refreshAvailableAt;
        this.retryAfterSeconds = Math.max(
            0,
            Math.ceil((refreshAvailableAt.getTime() - Date.now()) / 1000),
        );
    }
}
