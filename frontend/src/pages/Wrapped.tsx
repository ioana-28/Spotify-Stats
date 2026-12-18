import { useCallback, useEffect, useRef, useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowLeft,
    ArrowRight,
    RefreshCw,
    Sparkles,
    X,
} from 'lucide-react';
import SlideRenderer from '../components/wrapped/SlideRenderer';
import { ApiError, api, errorMessage, isUnauthorized } from '../lib/api';
import {
    defaultWrappedTheme,
    wrappedThemes,
    wrappedThemeVars,
} from '../wrapped/themes';
import type { WrappedThemeId } from '../wrapped/themes';
import type {
    WrappedPayload,
    WrappedResponse,
    WrappedTimeRange,
} from '../types/wrapped';
import styles from '../styles/Wrapped.module.css';

const rangeOptions: Array<{ id: WrappedTimeRange; label: string }> = [
    { id: 'short_term', label: 'Past Month' },
    { id: 'medium_term', label: 'Past 6 Months' },
    { id: 'long_term', label: 'All Time' },
];

function collectImages(payload: WrappedPayload): string[] {
    const urls: Array<string | null> = [];

    for (const slide of payload.slides) {
        if (slide.kind === 'heroArtist') {
            urls.push(slide.artist?.imageUrl ?? null);
            for (const artist of slide.topArtists) urls.push(artist.imageUrl);
        }
        if (slide.kind === 'topTracks') {
            for (const track of slide.tracks) urls.push(track.imageUrl);
        }
        if (slide.kind === 'discoveries') {
            for (const artist of slide.newArtists) urls.push(artist.imageUrl);
        }
        if (slide.kind === 'summary') {
            urls.push(slide.topArtist?.imageUrl ?? null);
        }
    }

    return urls.filter((url): url is string => Boolean(url));
}

function preloadImages(urls: string[]): Promise<void> {
    const unique = [...new Set(urls)].slice(0, 40);
    return Promise.all(
        unique.map(
            (url) =>
                new Promise<void>((resolve) => {
                    const image = new Image();
                    image.onload = () => resolve();
                    image.onerror = () => resolve();
                    image.src = url;
                }),
        ),
    ).then(() => undefined);
}

function formatRelativeTime(iso: string, now: number): string {
    const time = new Date(iso).getTime();
    if (Number.isNaN(time)) return 'recently';

    const diff = Math.max(0, now - time);
    const minutes = Math.floor(diff / 60_000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) {
        return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    }

    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
        return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    }

    const days = Math.floor(hours / 24);
    if (days < 30) {
        return `${days} day${days === 1 ? '' : 's'} ago`;
    }

    return new Date(time).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });
}

function formatCountdown(ms: number): string {
    if (ms <= 0) return 'now';

    const totalMinutes = Math.ceil(ms / 60_000);
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;

    if (days > 0) {
        const dayPart = `${days} day${days === 1 ? '' : 's'}`;
        return hours > 0 ? `${dayPart} ${hours}h` : dayPart;
    }
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
}

export default function Wrapped() {
    const [timeRange, setTimeRange] = useState<WrappedTimeRange>('long_term');
    const [themeId, setThemeId] =
        useState<WrappedThemeId>(defaultWrappedTheme);

    const [payload, setPayload] = useState<WrappedPayload | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [imagesReady, setImagesReady] = useState(true);

    const [refreshAvailableAt, setRefreshAvailableAt] = useState<string | null>(
        null,
    );
    const [cooldownMs, setCooldownMs] = useState(0);
    const [now, setNow] = useState(() => Date.now());

    const [index, setIndex] = useState(0);
    const [direction, setDirection] = useState<'next' | 'prev'>('next');

    const touchStart = useRef<number | null>(null);

    const slideCount = payload?.slides.length ?? 0;
    const current = payload?.slides[index] ?? null;

    const refreshAtMs = refreshAvailableAt
        ? new Date(refreshAvailableAt).getTime()
        : null;
    const canRefresh = refreshAtMs === null ? true : now >= refreshAtMs;
    const isStale = cooldownMs > 0 && canRefresh;
    const ageLabel = payload
        ? formatRelativeTime(payload.generatedAt, now)
        : 'recently';
    const countdownLabel =
        refreshAtMs !== null && !canRefresh
            ? formatCountdown(refreshAtMs - now)
            : null;
    const refreshLabel = loading
        ? 'Refreshing…'
        : canRefresh
          ? 'Refresh'
          : `Refresh in ${countdownLabel ?? '…'}`;

    const go = useCallback(
        (delta: number) => {
            setDirection(delta >= 0 ? 'next' : 'prev');
            setIndex((currentIndex) => {
                const next = currentIndex + delta;
                if (next < 0) return 0;
                if (next > slideCount - 1) return Math.max(0, slideCount - 1);
                return next;
            });
        },
        [slideCount],
    );

    const startWrapped = useCallback(
        async (force: boolean) => {
            setLoading(true);
            setError(null);

            try {
                const path = force
                    ? `/api/wrapped/refresh?timeRange=${timeRange}`
                    : `/api/wrapped?timeRange=${timeRange}`;
                const response = await api<WrappedResponse>(path, {
                    method: force ? 'POST' : 'GET',
                });

                setRefreshAvailableAt(response.refreshAvailableAt);
                setCooldownMs(response.cooldownMs);
                setNow(Date.now());
                setIndex(0);
                setDirection('next');

                const urls = collectImages(response.payload);
                setImagesReady(urls.length === 0);
                setPayload(response.payload);

                if (urls.length > 0) {
                    await Promise.race([
                        preloadImages(urls),
                        new Promise<void>((resolve) =>
                            setTimeout(resolve, 2500),
                        ),
                    ]);
                    setImagesReady(true);
                }
            } catch (err) {
                if (isUnauthorized(err)) {
                    window.location.href = '/login';
                    return;
                }
                if (err instanceof ApiError && err.status === 429) {
                    const data = err.data as {
                        refreshAvailableAt?: string;
                    } | null;
                    if (data?.refreshAvailableAt) {
                        setRefreshAvailableAt(data.refreshAvailableAt);
                        setNow(Date.now());
                    }
                }
                setError(errorMessage(err));
                setImagesReady(true);
            } finally {
                setLoading(false);
            }
        },
        [timeRange],
    );

    useEffect(() => {
        if (!payload) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'ArrowRight') {
                event.preventDefault();
                go(1);
            }
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                go(-1);
            }
            if (event.key === 'Escape') {
                setPayload(null);
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [payload, go]);

    useEffect(() => {
        if (!payload) return;

        const interval = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(interval);
    }, [payload]);

    const onTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
        touchStart.current = event.touches[0]?.clientX ?? null;
    };

    const onTouchEnd = (event: ReactTouchEvent<HTMLElement>) => {
        const start = touchStart.current;
        if (start === null) return;

        const end = event.changedTouches[0]?.clientX ?? start;
        const delta = end - start;
        if (Math.abs(delta) > 50) {
            go(delta < 0 ? 1 : -1);
        }
        touchStart.current = null;
    };

    if (!payload) {
        return (
            <div className={styles.page} style={wrappedThemeVars(themeId)}>
                <main className={styles.landing}>
                    <section className={styles.landingCard}>
                        <Link to="/dashboard" className={styles.backLink}>
                            <ArrowLeft size={15} aria-hidden="true" /> Back to dashboard
                        </Link>
                        <span className={styles.kicker}>
                            <Sparkles size={15} aria-hidden="true" /> SpotiStats
                            Wrapped
                        </span>
                        <h1 className={styles.landingTitle}>
                            Your listening, in scenes.
                        </h1>

                        <div className={styles.field}>
                            <span className={styles.fieldLabel}>Time window</span>
                            <div className={styles.rangeTabs}>
                                {rangeOptions.map((option) => (
                                    <button
                                        key={option.id}
                                        type="button"
                                        className={`${styles.rangeTab} ${
                                            timeRange === option.id
                                                ? styles.rangeTabActive
                                                : ''
                                        }`}
                                        onClick={() => setTimeRange(option.id)}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className={styles.field}>
                            <span className={styles.fieldLabel}>Theme</span>
                            <div className={styles.themeGrid}>
                                {wrappedThemes.map((theme) => (
                                    <button
                                        key={theme.id}
                                        type="button"
                                        className={`${styles.themeCard} ${
                                            themeId === theme.id
                                                ? styles.themeCardActive
                                                : ''
                                        }`}
                                        onClick={() => setThemeId(theme.id)}
                                    >
                                        <span className={styles.themeSwatch}>
                                            <span
                                                style={{
                                                    background:
                                                        theme.vars['--w-surface'],
                                                }}
                                            />
                                            <span
                                                style={{
                                                    background:
                                                        theme.vars['--w-accent'],
                                                }}
                                            />
                                            <span
                                                style={{
                                                    background:
                                                        theme.vars['--w-accent-2'],
                                                }}
                                            />
                                        </span>
                                        <span className={styles.themeName}>
                                            {theme.label}
                                        </span>
                                        <span className={styles.themeDesc}>
                                            {theme.description}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {error && (
                            <p className={styles.errorText}>{error}</p>
                        )}

                        <button
                            type="button"
                            className={styles.startButton}
                            onClick={() => void startWrapped(false)}
                            disabled={loading}
                        >
                            {loading
                                ? 'Building your Wrapped…'
                                : 'Start my Wrapped'}
                        </button>
                        <p className={styles.generatedNote}>
                            Uses your saved taste data. The first build can take
                            a few seconds while genres resolve.
                        </p>
                    </section>
                </main>
            </div>
        );
    }

    return (
        <div className={styles.page} style={wrappedThemeVars(themeId)}>
            <main
                className={styles.stage}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
                aria-label="Your Wrapped slideshow"
            >
                <div className={styles.stageTop}>
                    <div className={styles.stageNav}>
                        <Link to="/dashboard" className={styles.ghostButton}>
                            <ArrowLeft size={14} aria-hidden="true" /> Dashboard
                        </Link>
                        <button
                            type="button"
                            className={styles.ghostButton}
                            onClick={() => setPayload(null)}
                        >
                            <X size={15} aria-hidden="true" /> Exit
                        </button>
                    </div>

                    <div className={styles.stageStatus}>
                        <span className={styles.stageMeta}>
                            Updated {ageLabel}
                        </span>
                        {isStale && (
                            <span className={styles.stalePill}>Stale</span>
                        )}
                    </div>

                    <button
                        type="button"
                        className={styles.ghostButton}
                        onClick={() => void startWrapped(true)}
                        disabled={loading || !canRefresh}
                        title={canRefresh ? 'Rebuild this Wrapped' : refreshLabel}
                        aria-label={refreshLabel}
                    >
                        <RefreshCw
                            size={14}
                            aria-hidden="true"
                            className={loading ? styles.spinner : undefined}
                        />
                        {refreshLabel}
                    </button>
                </div>

                <div className={styles.progressBar} aria-hidden="true">
                    {payload.slides.map((slide, slideIndex) => (
                        <span
                            key={slide.id}
                            className={`${styles.progressSegment} ${
                                slideIndex < index
                                    ? styles.progressDone
                                    : slideIndex === index
                                      ? styles.progressActive
                                      : ''
                            }`}
                        />
                    ))}
                </div>

                {error && <p className={styles.stageError}>{error}</p>}

                <div className={styles.slideArea}>
                    {!imagesReady ? (
                        <div className={styles.loaderCard}>
                            <RefreshCw
                                size={20}
                                className={styles.spinner}
                                aria-hidden="true"
                            />
                            Loading artwork…
                        </div>
                    ) : (
                        current && (
                            <div
                                key={current.id}
                                className={`${styles.slide} ${
                                    direction === 'next'
                                        ? styles.slideNext
                                        : styles.slidePrev
                                }`}
                            >
                                <SlideRenderer
                                    slide={current}
                                    onRestart={() => {
                                        setDirection('prev');
                                        setIndex(0);
                                    }}
                                />
                            </div>
                        )
                    )}
                </div>

                <div className={styles.controls}>
                    <button
                        type="button"
                        className={styles.navButton}
                        onClick={() => go(-1)}
                        disabled={index === 0}
                        aria-label="Previous slide"
                    >
                        <ArrowLeft size={18} aria-hidden="true" />
                    </button>

                    <span className={styles.counter}>
                        {index + 1} / {slideCount}
                    </span>

                    <button
                        type="button"
                        className={styles.navButton}
                        onClick={() => go(1)}
                        disabled={index === slideCount - 1}
                        aria-label="Next slide"
                    >
                        <ArrowRight size={18} aria-hidden="true" />
                    </button>
                </div>

                <p className={styles.srOnly} aria-live="polite">
                    {current
                        ? `Slide ${index + 1} of ${slideCount}: ${current.headline}`
                        : ''}
                </p>
            </main>
        </div>
    );
}
