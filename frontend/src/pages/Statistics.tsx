import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import { Music, Disc, Tv, Mic, Clock, Sparkles, ArrowRight } from "lucide-react";
import { colors } from "../theme";
import styles from "../styles/Statistics.module.css";

interface LibrarySizes {
    tracks: number;
    albums: number;
    shows: number;
    episodes: number;
}

interface EraCount {
    decade: string;
    count: number;
    score: number;
    percentage: number;
}

interface TimeCapsuleData {
    dominantDecade: string | null;
    tracksAnalyzed: number;
    eras: EraCount[];
    changedFrom: string | null;
    createdAt: string | null;
}

interface EraHistoryEra {
    decade: string;
    count: number;
    score: number;
}

interface EraHistoryEntry {
    id: string;
    createdAt: string;
    dominantDecade: string;
    tracksAnalyzed: number;
    eras: EraHistoryEra[];
}

interface WeeklyEraShare {
    decade: string;
    percentage: number;
}

interface WeeklyEraPoint {
    weekStart: string;
    weekEnd: string;
    sampleCount: number;
    dominantDecade: string | null;
    eras: WeeklyEraShare[];
}

interface WeeklyEraResponse {
    windowWeeks: number;
    weeks: WeeklyEraPoint[];
}

interface ListeningRead {
    insight: {
        headline: string;
        body: string;
        source: "ai" | "template";
    } | null;
    archetype: string | null;
    updatedAt: string | null;
    timeRange: string | null;
    rangeLabel: string | null;
}

const RECENT_HISTORY_LIMIT = 10;

function formatHistoryDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
}

function formatWeekRange(startValue: string, endValue: string): string {
    const start = new Date(startValue);
    const end = new Date(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return startValue;
    }

    const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
    const format = (date: Date, includeYear: boolean) =>
        date.toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            ...(includeYear ? { year: "numeric" } : {}),
            timeZone: "UTC",
        });

    if (sameYear) {
        return `${format(start, false)} – ${format(end, true)}`;
    }
    return `${format(start, true)} – ${format(end, true)}`;
}

const eraLabels: Record<string, string> = {
    "Pre-80s": "the Pre-80s",
    "80s": "the 80s",
    "90s": "the 90s",
    "00s": "the 2000s",
    "10s": "the 2010s",
    "20s": "the 2020s",
};

const eraColors: Record<string, string> = {
    "Pre-80s": "#ce6f6f",
    "80s": colors.sky,
    "90s": colors.sunflower,
    "00s": colors.mint,
    "10s": colors.coral,
    "20s": colors.grape,
};

interface TimelineSegment {
    decade: string;
    percentage: number;
}

function EraTimelineBar({ segments }: { segments: TimelineSegment[] }) {
    const [hovered, setHovered] = useState<TimelineSegment | null>(null);
    const [offset, setOffset] = useState(0);
    const barRef = useRef<HTMLDivElement>(null);

    const show = (segment: TimelineSegment, target: HTMLElement) => {
        const width = barRef.current?.clientWidth ?? 0;
        const center = target.offsetLeft + target.offsetWidth / 2;
        const margin = 60;
        setOffset(
            Math.min(Math.max(center, margin), Math.max(margin, width - margin)),
        );
        setHovered(segment);
    };

    return (
        <div className={styles.timelineBarWrap}>
            <div className={styles.timelineBar} ref={barRef}>
                {segments.map((segment) => (
                    <span
                        key={segment.decade}
                        className={styles.timelineSegment}
                        style={{
                            width: `${segment.percentage}%`,
                            backgroundColor:
                                eraColors[segment.decade] ?? colors.sunflower,
                        }}
                        tabIndex={0}
                        role="img"
                        aria-label={`${segment.decade}: ${segment.percentage}%`}
                        onMouseEnter={(event) =>
                            show(segment, event.currentTarget)
                        }
                        onMouseLeave={() => setHovered(null)}
                        onFocus={(event) => show(segment, event.currentTarget)}
                        onBlur={() => setHovered(null)}
                    />
                ))}
            </div>
            {hovered && (
                <span
                    className={styles.timelineTooltip}
                    style={{ left: offset }}
                    role="status"
                >
                    <span
                        className={styles.timelineTooltipDot}
                        style={{
                            backgroundColor:
                                eraColors[hovered.decade] ?? colors.sunflower,
                        }}
                    />
                    {hovered.decade} · {hovered.percentage}%
                </span>
            )}
        </div>
    );
}

export default function Statistics() {
    const [libraryData, setLibraryData] = useState<LibrarySizes | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [capsuleData, setCapsuleData] = useState<TimeCapsuleData | null>(
        null,
    );
    const [capsuleLoading, setCapsuleLoading] = useState(false);
    const [capsuleError, setCapsuleError] = useState<string | null>(null);

    const [history, setHistory] = useState<EraHistoryEntry[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [historyError, setHistoryError] = useState<string | null>(null);
    const [showAllHistory, setShowAllHistory] = useState(false);
    const historyRequested = useRef(false);

    const [weeklyHistory, setWeeklyHistory] = useState<WeeklyEraPoint[]>([]);
    const [weeklyLoading, setWeeklyLoading] = useState(false);
    const [weeklyError, setWeeklyError] = useState<string | null>(null);
    const weeklyRequested = useRef(false);
    const [timelineView, setTimelineView] = useState<"weekly" | "changes">(
        "weekly",
    );

    const [reading, setReading] = useState<ListeningRead | null>(null);
    const [readingLoading, setReadingLoading] = useState(true);
    const [readingError, setReadingError] = useState<string | null>(null);

    useEffect(() => {
        if (libraryData) return;
        setLoading(true);
        fetch("http://127.0.0.1:5000/api/stats", { credentials: "include" })
            .then((res) => {
                if (res.status === 401) {
                    window.location.href = "/login";
                    return;
                }
                if (!res.ok)
                    throw new Error("Failed to fetch library statistics");
                return res.json();
            })
            .then((data) => {
                setLibraryData(data);
                setLoading(false);
            })
            .catch((err) => {
                setError(err.message);
                setLoading(false);
            });
    }, [libraryData]);

    useEffect(() => {
        fetch(
            "http://127.0.0.1:5000/api/wrapped/insight?timeRange=short_term",
            { credentials: "include" },
        )
            .then((res) => {
                if (res.status === 401) {
                    window.location.href = "/login";
                    return null;
                }
                if (!res.ok)
                    throw new Error("Failed to fetch your listening read");
                return res.json();
            })
            .then((payload: ListeningRead | null) => {
                if (payload) setReading(payload);
                setReadingLoading(false);
            })
            .catch((err) => {
                setReadingError(err.message);
                setReadingLoading(false);
            });
    }, []);

    useEffect(() => {
        if (capsuleData) return;
        setCapsuleLoading(true);
        setCapsuleError(null);
        fetch("http://127.0.0.1:5000/api/stats/time-capsule", {
            credentials: "include",
        })
            .then((res) => {
                if (res.status === 401) {
                    window.location.href = "/login";
                    return;
                }
                if (!res.ok)
                    throw new Error("Failed to fetch your time capsule");
                return res.json();
            })
            .then((data: TimeCapsuleData) => {
                setCapsuleData(data);
                setCapsuleLoading(false);
            })
            .catch((err) => {
                setCapsuleError(err.message);
                setCapsuleLoading(false);
            });
    }, [capsuleData]);

    useEffect(() => {
        if (!capsuleData || historyRequested.current) return;
        historyRequested.current = true;

        setHistoryLoading(true);
        setHistoryError(null);
        fetch("http://127.0.0.1:5000/api/stats/time-capsule/history", {
            credentials: "include",
        })
            .then((res) => {
                if (res.status === 401) {
                    window.location.href = "/login";
                    return;
                }
                if (!res.ok)
                    throw new Error("Failed to fetch your era history");
                return res.json();
            })
            .then((data: { history: EraHistoryEntry[] }) => {
                setHistory(data.history);
                setHistoryLoading(false);
            })
            .catch((err) => {
                setHistoryError(err.message);
                setHistoryLoading(false);
            });
    }, [capsuleData]);

    useEffect(() => {
        if (!capsuleData || weeklyRequested.current) return;
        weeklyRequested.current = true;

        setWeeklyLoading(true);
        setWeeklyError(null);
        fetch("http://127.0.0.1:5000/api/stats/time-capsule/weekly", {
            credentials: "include",
        })
            .then((res) => {
                if (res.status === 401) {
                    window.location.href = "/login";
                    return;
                }
                if (!res.ok)
                    throw new Error("Failed to fetch your weekly era history");
                return res.json();
            })
            .then((data: WeeklyEraResponse) => {
                setWeeklyHistory(data.weeks);
                setWeeklyLoading(false);
            })
            .catch((err) => {
                setWeeklyError(err.message);
                setWeeklyLoading(false);
            });
    }, [capsuleData]);

    const cards = [
        {
            title: "Liked Songs",
            count: libraryData?.tracks ?? 0,
            icon: Music,
            color: colors.coral,
        },
        {
            title: "Saved Albums",
            count: libraryData?.albums ?? 0,
            icon: Disc,
            color: colors.sky,
        },
        {
            title: "Podcasts (Shows)",
            count: libraryData?.shows ?? 0,
            icon: Tv,
            color: colors.mint,
        },
        {
            title: "Saved Episodes",
            count: libraryData?.episodes ?? 0,
            icon: Mic,
            color: colors.sunflower,
        },
    ];

    const dominantEra = capsuleData?.eras.find(
        (era) => era.decade === capsuleData.dominantDecade,
    );
    const erasWithTracks =
        capsuleData?.eras.filter((era) => era.count > 0) ?? [];
    const maxPercentage = Math.max(
        1,
        ...erasWithTracks.map((era) => era.percentage),
    );

    const orderedHistory = [...history].reverse();
    const visibleHistory = showAllHistory
        ? orderedHistory
        : orderedHistory.slice(0, RECENT_HISTORY_LIMIT);

    return (
        <div className={styles.page}>
            <Sidebar />
            <main className={styles.main}>
                {/* Library Size + Listening Read */}
                <div className={styles.topRow}>
                    <section
                        className={`${styles.section} ${styles.librarySection}`}
                    >
                        <h2 className={styles.sectionTitle}>
                            Your Library Overview
                        </h2>
                        <p className={styles.sectionSubtitle}>
                            Total media currently saved to your Spotify account.
                        </p>

                        {loading && (
                            <p className={styles.statusText}>
                                Reading your library...
                            </p>
                        )}
                        {error && <p className={styles.errorText}>{error}</p>}

                        {!loading && !error && (
                            <div className={styles.cardsGrid}>
                                {cards.map(
                                    ({ title, count, icon: Icon, color }) => (
                                        <div key={title} className={styles.card}>
                                            <div
                                                className={styles.cardIcon}
                                                style={{ backgroundColor: color }}
                                            >
                                                <Icon
                                                    size={22}
                                                    color={colors.ink}
                                                    strokeWidth={2.5}
                                                />
                                            </div>
                                            <div className={styles.cardCount}>
                                                {count.toLocaleString()}
                                            </div>
                                            <div className={styles.cardLabel}>
                                                {title}
                                            </div>
                                        </div>
                                    ),
                                )}
                            </div>
                        )}
                    </section>

                    <section
                        className={`${styles.section} ${styles.readSection}`}
                        aria-labelledby="listening-read-heading"
                    >
                        <div className={styles.readHead}>
                            <span className={styles.readChip} aria-hidden="true">
                                <Sparkles size={14} />
                            </span>
                            <h2
                                id="listening-read-heading"
                                className={styles.readTitle}
                            >
                                Your listening read
                            </h2>
                            {reading?.archetype && (
                                <span className={styles.readBadge}>
                                    {reading.archetype}
                                </span>
                            )}
                        </div>

                        {readingLoading && (
                            <p className={styles.statusText}>
                                Reading your listening...
                            </p>
                        )}
                        {readingError && (
                            <p className={styles.errorText}>{readingError}</p>
                        )}

                        {!readingLoading &&
                            !readingError &&
                            reading?.insight && (
                                <>
                                    <p className={styles.readHeadline}>
                                        {reading.insight.headline}
                                    </p>
                                    {reading.rangeLabel && (
                                        <span className={styles.readRange}>
                                            {reading.rangeLabel}
                                        </span>
                                    )}
                                    <p className={styles.readBody}>
                                        {reading.insight.body}
                                    </p>
                                </>
                            )}

                        {!readingLoading &&
                            !readingError &&
                            !reading?.insight && (
                                <div className={styles.readEmpty}>
                                    <p className={styles.readEmptyText}>
                                        Your Wrapped hasn't been built yet.
                                        Build it to see your listening read
                                        here.
                                    </p>
                                    <Link
                                        to="/wrapped"
                                        className={styles.readEmptyCta}
                                    >
                                        Build your Wrapped
                                        <ArrowRight
                                            size={15}
                                            aria-hidden="true"
                                        />
                                    </Link>
                                </div>
                            )}
                    </section>
                </div>

                {/* Time Capsule */}
                <section className={styles.section}>
                    <h2 className={styles.sectionTitle}>Your Time Capsule</h2>
                    <p className={styles.sectionSubtitle}>
                        The era your listening lives in, based on your
                        most-listened tracks across all time ranges.
                    </p>

                    {capsuleLoading && (
                        <p className={styles.statusText}>Tuning into your eras...</p>
                    )}
                    {capsuleError && (
                        <p className={styles.errorText}>{capsuleError}</p>
                    )}

                    {!capsuleLoading && !capsuleError && capsuleData && (
                        <>
                            {capsuleData.dominantDecade && dominantEra ? (
                                <div className={`${styles.capsuleCard} ${styles.fade}`}>
                                    <div
                                        className={`${styles.capsuleBadge} ${styles.pop}`}
                                        style={{
                                            backgroundColor:
                                                eraColors[dominantEra.decade] ??
                                                colors.sunflower,
                                        }}
                                    >
                                        <div
                                            className={`${styles.capsuleRing} ${styles.ring}`}
                                        />
                                        <span className={styles.capsuleDecade}>
                                            {dominantEra.decade}
                                        </span>
                                    </div>

                                    <div className={styles.capsuleBody}>
                                        <div className={styles.capsuleEyebrow}>
                                            <Clock
                                                size={14}
                                                color={colors.inkSoft}
                                                strokeWidth={2.5}
                                            />
                                            <span className={styles.capsuleEyebrowText}>
                                                Dominant Era
                                            </span>
                                        </div>
                                        <h3 className={styles.capsuleHeading}>
                                            {eraLabels[dominantEra.decade] ??
                                                dominantEra.decade}
                                        </h3>

                                        <p className={styles.capsuleDescription}>
                                            {dominantEra.percentage}% of the{" "}
                                            {capsuleData.tracksAnalyzed} tracks
                                            analyzed come from this decade.
                                        </p>

                                        {capsuleData.changedFrom &&
                                            capsuleData.changedFrom !==
                                                dominantEra.decade && (
                                                <p className={styles.capsuleDrift}>
                                                    Your capsule has drifted
                                                    from{" "}
                                                    {eraLabels[
                                                        capsuleData.changedFrom
                                                    ] ??
                                                        capsuleData.changedFrom}{" "}
                                                    to{" "}
                                                    {eraLabels[
                                                        dominantEra.decade
                                                    ] ?? dominantEra.decade}
                                                    .
                                                </p>
                                            )}
                                    </div>
                                </div>
                            ) : (
                                <p className={styles.capsuleEmpty}>
                                    Not enough release-date data to build your
                                    capsule yet. Keep listening and check back.
                                </p>
                            )}

                            {erasWithTracks.length > 0 && (
                                <div className={styles.eraList}>
                                    {erasWithTracks.map((era, i) => {
                                        const width =
                                            maxPercentage > 0
                                                ? (era.percentage /
                                                      maxPercentage) *
                                                  100
                                                : 0;
                                        const isDominant =
                                            era.decade ===
                                            capsuleData.dominantDecade;
                                        return (
                                            <div
                                                key={era.decade}
                                                className={`${styles.eraRow} ${styles.fade}`}
                                                style={{
                                                    animationDelay: `${i * 70}ms`,
                                                }}
                                            >
                                                <div
                                                    className={`${styles.eraLabel} ${isDominant ? styles.eraLabelDominant : ''}`}
                                                >
                                                    {era.decade}
                                                </div>
                                                <div className={styles.eraBarTrack}>
                                                    <div
                                                        className={`${styles.eraBarFill} ${styles.bar} ${isDominant ? styles.eraBarFillDominant : ''}`}
                                                        style={
                                                            {
                                                                "--capsule-width": `${width}%`,
                                                                width: `${width}%`,
                                                                backgroundColor:
                                                                    eraColors[
                                                                        era
                                                                            .decade
                                                                    ] ??
                                                                    colors.sunflower,
                                                                animationDelay: `${i * 70 + 120}ms`,
                                                                borderRight:
                                                                    width > 0
                                                                        ? `2px solid ${colors.ink}`
                                                                        : "none",
                                                            } as CSSProperties
                                                        }
                                                    />
                                                </div>

                                                <div className={styles.eraPercentage}>
                                                    {era.percentage}%
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    )}
                </section>

                {/* Era Timeline */}
                <section className={styles.section}>
                    <h2 className={styles.sectionTitle}>Era Timeline</h2>
                    <p className={styles.sectionSubtitle}>
                        Your decade mix averaged by calendar week, or every
                        saved shift. A new point is stored whenever it changes.
                    </p>

                    <div className={styles.timelineToggleGroup}>
                        <button
                            type="button"
                            className={`${styles.timelineToggle} ${timelineView === "weekly" ? styles.timelineToggleActive : ""}`}
                            onClick={() => setTimelineView("weekly")}
                        >
                            Weekly
                        </button>
                        <button
                            type="button"
                            className={`${styles.timelineToggle} ${timelineView === "changes" ? styles.timelineToggleActive : ""}`}
                            onClick={() => setTimelineView("changes")}
                        >
                            Changes
                        </button>
                    </div>

                    {timelineView === "weekly" ? (
                        <>
                            {(capsuleLoading || weeklyLoading) && (
                                <p className={styles.statusText}>
                                    Averaging your weeks...
                                </p>
                            )}
                            {weeklyError && (
                                <p className={styles.errorText}>{weeklyError}</p>
                            )}

                            {capsuleData &&
                                !weeklyLoading &&
                                !weeklyError &&
                                weeklyHistory.length === 0 && (
                                    <p className={styles.timelineEmpty}>
                                        No weekly era data in the last 26 weeks
                                        yet. This timeline grows as your
                                        listening shifts.
                                    </p>
                                )}

                            {!weeklyLoading &&
                                !weeklyError &&
                                weeklyHistory.length > 0 && (
                                    <div className={styles.timelineList}>
                                        {weeklyHistory.map((week, index) => {
                                            const segments = week.eras.filter(
                                                (era) => era.percentage > 0,
                                            );
                                            const label = `${week.sampleCount} recorded ${week.sampleCount === 1 ? "distribution" : "distributions"}`;
                                            return (
                                                <div
                                                    key={week.weekStart}
                                                    className={`${styles.timelineRow} ${styles.fade}`}
                                                    style={{
                                                        animationDelay: `${index * 50}ms`,
                                                    }}
                                                >
                                                    <div
                                                        className={`${styles.timelineDate} ${styles.timelineWeek}`}
                                                    >
                                                        <span>
                                                            {formatWeekRange(
                                                                week.weekStart,
                                                                week.weekEnd,
                                                            )}
                                                        </span>
                                                        <span
                                                            className={
                                                                styles.timelineSample
                                                            }
                                                        >
                                                            {label}
                                                        </span>
                                                    </div>
                                                    <div
                                                        className={
                                                            styles.timelineBadge
                                                        }
                                                        style={{
                                                            backgroundColor:
                                                                week.dominantDecade
                                                                    ? (eraColors[
                                                                          week
                                                                              .dominantDecade
                                                                      ] ??
                                                                      colors.sunflower)
                                                                    : "transparent",
                                                        }}
                                                    >
                                                        {week.dominantDecade ??
                                                            "—"}
                                                    </div>
                                                    <EraTimelineBar
                                                        segments={segments}
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                        </>
                    ) : (
                        <>
                            {(capsuleLoading || historyLoading) && (
                                <p className={styles.statusText}>
                                    Reading your era history...
                                </p>
                            )}
                            {historyError && (
                                <p className={styles.errorText}>
                                    {historyError}
                                </p>
                            )}

                            {capsuleData &&
                                !historyLoading &&
                                !historyError &&
                                orderedHistory.length === 0 && (
                                    <p className={styles.timelineEmpty}>
                                        No era changes recorded yet. This
                                        timeline grows as your listening shifts.
                                    </p>
                                )}

                            {!historyLoading &&
                                !historyError &&
                                orderedHistory.length > 0 && (
                                    <>
                                        <div className={styles.timelineList}>
                                            {visibleHistory.map(
                                                (entry, index) => {
                                                    const totalScore =
                                                        entry.eras.reduce(
                                                            (sum, era) =>
                                                                sum + era.score,
                                                            0,
                                                        );
                                                    const erasWithScore =
                                                        entry.eras.filter(
                                                            (era) =>
                                                                era.score > 0,
                                                        );
                                                    const segments =
                                                        totalScore > 0
                                                            ? erasWithScore.map(
                                                                  (era) => ({
                                                                      decade: era.decade,
                                                                      percentage:
                                                                          Math.round(
                                                                              (era.score /
                                                                                  totalScore) *
                                                                                  100,
                                                                          ),
                                                                  }),
                                                              )
                                                            : [];
                                                    return (
                                                        <div
                                                            key={entry.id}
                                                            className={`${styles.timelineRow} ${styles.fade}`}
                                                            style={{
                                                                animationDelay: `${index * 50}ms`,
                                                            }}
                                                        >
                                                            <div
                                                                className={
                                                                    styles.timelineDate
                                                                }
                                                            >
                                                                {formatHistoryDate(
                                                                    entry.createdAt,
                                                                )}
                                                            </div>
                                                            <div
                                                                className={
                                                                    styles.timelineBadge
                                                                }
                                                                style={{
                                                                    backgroundColor:
                                                                        eraColors[
                                                                            entry
                                                                                .dominantDecade
                                                                        ] ??
                                                                        colors.sunflower,
                                                                }}
                                                            >
                                                                {
                                                                    entry.dominantDecade
                                                                }
                                                            </div>
                                                            <EraTimelineBar
                                                                segments={
                                                                    segments
                                                                }
                                                            />
                                                        </div>
                                                    );
                                                },
                                            )}
                                        </div>

                                        {orderedHistory.length >
                                            RECENT_HISTORY_LIMIT && (
                                            <button
                                                type="button"
                                                className={
                                                    styles.timelineToggle
                                                }
                                                onClick={() =>
                                                    setShowAllHistory(
                                                        (value) => !value,
                                                    )
                                                }
                                            >
                                                {showAllHistory
                                                    ? "Show less"
                                                    : `Show all (${orderedHistory.length})`}
                                            </button>
                                        )}
                                    </>
                                )}
                        </>
                    )}
                </section>
            </main>
        </div>
    );
}
