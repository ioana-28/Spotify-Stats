import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Sidebar from '../components/Sidebar';
import { colors } from '../theme';
import shared from '../styles/StatsShared.module.css';
import styles from '../styles/TopGenres.module.css';

type TimeRange = 'short_term' | 'medium_term' | 'long_term';

interface GenreStat {
    genre: string;
    score: number;
    percentage: number;
}

interface TreemapItem extends GenreStat {
    rank: number;
    color: string;
}

const timeRangeOptions: { id: TimeRange; label: string }[] = [
    { id: 'short_term', label: 'Past Month' },
    { id: 'medium_term', label: 'Past 6 Months' },
    { id: 'long_term', label: 'All Time' },
];

const subtitles: Record<TimeRange, string> = {
    short_term: "what's been on repeat, by genre",
    medium_term: 'your genre mix this season',
    long_term: 'the genres that define your library',
};

const barPalette = [colors.coral, colors.sky, colors.mint, colors.grape, colors.sunflower];

type TileSize = 'xl' | 'l' | 'm' | 's' | 't';

const sizeClass: Record<TileSize, string> = {
    xl: styles.tileXL,
    l: styles.tileL,
    m: styles.tileM,
    s: styles.tileS,
    t: styles.tileT,
};

function tileSize(percentage: number): TileSize {
    if (percentage > 30) return 'xl';
    if (percentage > 18) return 'l';
    if (percentage > 10) return 'm';
    if (percentage > 3.5) return 's';
    return 't';
}

let measureContext: CanvasRenderingContext2D | null | undefined;

function fitToWholeCharacters(el: HTMLSpanElement, text: string): string {
    const width = el.clientWidth;
    if (width <= 0) return text;

    if (measureContext === undefined) {
        measureContext = document.createElement('canvas').getContext('2d');
    }
    const ctx = measureContext;
    if (!ctx) return text;

    const style = window.getComputedStyle(el);
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

    const available =
        width -
        parseFloat(style.paddingLeft || '0') -
        parseFloat(style.paddingRight || '0') -
        1;
    if (available <= 0) return '';

    if (ctx.measureText(text).width <= available) return text;

    let lo = 0;
    let hi = text.length;
    let best = '';
    while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (mid > 0 && ctx.measureText(`${text.slice(0, mid)}…`).width <= available) {
            best = `${text.slice(0, mid)}…`;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return best;
}

function GenreName({ genre }: { genre: string }) {
    const ref = useRef<HTMLSpanElement>(null);
    const [label, setLabel] = useState(genre);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;

        let active = true;

        const update = () => {
            if (!active) return;
            setLabel(fitToWholeCharacters(el, genre));
        };

        update();

        const observer = new ResizeObserver(update);
        observer.observe(el);

        void document.fonts.ready.then(update);

        return () => {
            active = false;
            observer.disconnect();
        };
    }, [genre]);

    return (
        <span ref={ref} className={styles.tileName}>
            {label}
        </span>
    );
}

function renderTreemap(items: TreemapItem[], dir: 'row' | 'col'): ReactNode {
    const [first, ...rest] = items;
    if (!first) return null;

    const total = items.reduce((sum, item) => sum + item.percentage, 0);
    const basis =
        rest.length === 0
            ? 100
            : total > 0
              ? (first.percentage / total) * 100
              : 100 / items.length;

    const tile = (
        <div
            className={`${styles.tile} ${sizeClass[tileSize(first.percentage)]}`}
            data-genre={first.genre}
            style={{
                flexBasis: `${basis}%`,
                backgroundColor: first.color,
                animationDelay: `${first.rank * 45}ms`,
            }}
        >
            <GenreName genre={first.genre} />
            <span className={styles.tilePct}>{first.percentage}%</span>
        </div>
    );

    if (rest.length === 0) return tile;

    const childDir = dir === 'row' ? 'col' : 'row';

    return (
        <>
            {tile}
            <div className={childDir === 'row' ? styles.treeRestRow : styles.treeRestCol}>
                {renderTreemap(rest, childDir)}
            </div>
        </>
    );
}

export default function TopGenres() {
    const [loading, setLoading] = useState(true);
    const [genres, setGenres] = useState<GenreStat[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [selectedTimeRange, setSelectedTimeRange] = useState<TimeRange>('short_term');

    useEffect(() => {
        let ignore = false;

        setLoading(true);
        setError(null);

        fetch(`http://127.0.0.1:5000/api/genres?timeRange=${selectedTimeRange}`, { credentials: 'include' })
            .then((res) => {
                if (res.status === 401) {
                    window.location.href = '/login';
                    return;
                }
                if (!res.ok) throw new Error('Failed to fetch stats');
                return res.json();
            })
            .then((data: { genres: GenreStat[] }) => {
                if (ignore) return;
                setGenres(data.genres);
                setError(null);
            })
            .catch((err) => {
                if (!ignore) setError(err.message);
            })
            .finally(() => {
                if (!ignore) setLoading(false);
            });

        return () => {
            ignore = true;
        };
    }, [selectedTimeRange]);

    return (
        <div className={`${shared.pageBg} ${shared.shell}`}>
            <Sidebar />
            <main className={shared.main}>
                <section className={shared.section}>
                    <div className={shared.header}>
                        <div className={shared.eyebrowRow}>
                            <span className={shared.eyebrowDot} />
                            <span className={shared.eyebrow}>Listening Activity</span>
                        </div>

                        <h2 className={shared.title}>
                            Top{' '}
                            <span className={shared.titleHighlight}>
                                <span className={shared.titleHighlightBackdrop} />
                                <span className={shared.titleHighlightText}>Genres</span>
                            </span>
                        </h2>

                        <p className={shared.subtitle}>{subtitles[selectedTimeRange]}</p>

                        <div className={shared.tabBar}>
                            {timeRangeOptions.map((option) => {
                                const isActive = selectedTimeRange === option.id;
                                return (
                                    <button
                                        key={option.id}
                                        className={`${shared.tab} ${isActive ? shared.tabActive : ''}`}
                                        onClick={() => setSelectedTimeRange(option.id)}
                                    >
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {loading && (
                        <div className={shared.skeletonList}>
                            {[0, 1, 2, 3, 4].map((i) => (
                                <div
                                    key={i}
                                    className={`${shared.skeletonShimmer} ${shared.skeletonItem}`}
                                    style={{ opacity: 1 - i * 0.12 }}
                                />
                            ))}
                        </div>
                    )}

                    {error && !loading && (
                        <p className={`${shared.error} ${shared.errorMessage}`}>{error}</p>
                    )}

                    {!loading && !error && genres.length === 0 && (
                        <p className={shared.emptyMessage}>
                            Not enough genre data yet. Keep listening and check back.
                        </p>
                    )}

                    {!loading && !error && genres.length > 0 && (
                        <div className={styles.tree}>
                            {renderTreemap(
                                [...genres]
                                    .sort((a, b) => b.percentage - a.percentage)
                                    .map((genre, i) => ({
                                        ...genre,
                                        rank: i,
                                        color: barPalette[i % barPalette.length],
                                    })),
                                'row',
                            )}
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}
