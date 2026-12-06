import {
    Clock3,
    Disc3,
    Flame,
    RefreshCw,
    Sparkles,
    TrendingUp,
    Users,
} from 'lucide-react';
import type { WrappedArtist, WrappedSlide } from '../../types/wrapped';
import styles from '../../styles/Wrapped.module.css';

function initial(name: string): string {
    return name.trim().charAt(0).toUpperCase() || '?';
}

function formatDuration(ms: number | null): string {
    if (ms === null || !Number.isFinite(ms) || ms <= 0) return '0:00';
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function formatGenre(genre: string): string {
    return genre.replace(/\b\w/g, (char) => char.toUpperCase());
}

function ArtistAvatar({
    artist,
    size = 44,
}: {
    artist: WrappedArtist;
    size?: number;
}) {
    const dimension = { width: size, height: size };

    if (artist.imageUrl) {
        return (
            <img
                className={`${styles.avatar} ${styles.avatarRound}`}
                src={artist.imageUrl}
                alt=""
                style={dimension}
            />
        );
    }

    return (
        <span
            className={`${styles.avatar} ${styles.avatarRound} ${styles.avatarFallback}`}
            style={dimension}
            aria-hidden="true"
        >
            {initial(artist.name)}
        </span>
    );
}

function AxisBar({
    name,
    left,
    right,
    value,
}: {
    name: string;
    left: string;
    right: string;
    value: number;
}) {
    return (
        <div className={styles.axis}>
            <div className={styles.axisTop}>
                <span className={styles.axisName}>{name}</span>
                <span className={styles.axisValue}>{value}</span>
            </div>
            <div className={styles.axisTrack}>
                <div
                    className={styles.axisFill}
                    style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
                />
            </div>
            <div className={styles.axisLabels}>
                <span>{left}</span>
                <span>{right}</span>
            </div>
        </div>
    );
}

function IntroSlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'intro' }>;
}) {
    return (
        <div className={styles.intro}>
            <span className={styles.kicker}>
                <Sparkles size={15} aria-hidden="true" /> SpotiStats Wrapped
            </span>
            <h2 className={styles.megaTitle}>{slide.headline}</h2>
            {slide.displayName && (
                <p className={styles.introName}>Hey {slide.displayName},</p>
            )}
            <p className={styles.body}>{slide.body}</p>
            <span className={styles.pill}>{slide.rangeLabel}</span>
        </div>
    );
}

function HeroArtistSlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'heroArtist' }>;
}) {
    return (
        <div className={styles.split}>
            <div className={styles.heroArtWrap}>
                {slide.artist?.imageUrl ? (
                    <img
                        className={styles.heroArt}
                        src={slide.artist.imageUrl}
                        alt={slide.artist.name}
                    />
                ) : (
                    <div
                        className={`${styles.heroArt} ${styles.artFallback}`}
                        aria-hidden="true"
                    >
                        {slide.artist ? initial(slide.artist.name) : '?'}
                    </div>
                )}
            </div>

            <div className={styles.heroText}>
                <span className={styles.kicker}>{slide.eyebrow}</span>
                <h2 className={styles.bigTitle}>
                    {slide.artist?.name ?? slide.headline}
                </h2>
                <p className={styles.body}>{slide.body}</p>

                <ol className={styles.rankList}>
                    {slide.topArtists.map((artist) => (
                        <li key={artist.spotifyId} className={styles.rankRow}>
                            <span className={styles.rankNum}>{artist.rank}</span>
                            <ArtistAvatar artist={artist} size={34} />
                            <span className={styles.rankText}>
                                <span className={styles.rankName}>
                                    {artist.name}
                                </span>
                                <span className={styles.rankSub}>
                                    {artist.genres.length > 0
                                        ? artist.genres
                                              .slice(0, 2)
                                              .map(formatGenre)
                                              .join(' · ')
                                        : 'Artist'}
                                </span>
                            </span>
                        </li>
                    ))}
                </ol>
            </div>
        </div>
    );
}

function TopTracksSlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'topTracks' }>;
}) {
    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>{slide.eyebrow}</span>
            <h2 className={styles.bigTitle}>{slide.headline}</h2>
            <p className={styles.body}>{slide.body}</p>

            {slide.obsession && (
                <div className={styles.obsession}>
                    <span className={styles.obsessionLabel}>
                        <TrendingUp size={14} aria-hidden="true" /> Current
                        obsession
                    </span>
                    <span className={styles.obsessionName}>
                        {slide.obsession.name}
                    </span>
                    <span className={styles.rankSub}>
                        {slide.obsession.artist}
                    </span>
                </div>
            )}

            <ol className={styles.trackList}>
                {slide.tracks.map((track) => (
                    <li key={track.spotifyId} className={styles.trackRow}>
                        <span className={styles.rankNum}>{track.rank}</span>
                        {track.imageUrl ? (
                            <img
                                className={`${styles.avatar} ${styles.avatarSquare}`}
                                src={track.imageUrl}
                                alt=""
                            />
                        ) : (
                            <span
                                className={`${styles.avatar} ${styles.avatarSquare} ${styles.avatarFallback}`}
                                aria-hidden="true"
                            >
                                {initial(track.name)}
                            </span>
                        )}
                        <span className={styles.rankText}>
                            <span className={styles.rankName}>
                                {track.name}
                            </span>
                            <span className={styles.rankSub}>{track.artist}</span>
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

function GenresSlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'genres' }>;
}) {
    const visible = slide.genres.slice(0, 6);
    const max = Math.max(1, ...visible.map((genre) => genre.percentage));

    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>
                <Disc3 size={14} aria-hidden="true" /> {slide.eyebrow}
            </span>
            <h2 className={styles.bigTitle}>{slide.headline}</h2>
            <p className={styles.body}>{slide.description}</p>

            <div className={styles.bars}>
                {visible.map((genre, index) => (
                    <div className={styles.barRow} key={genre.genre}>
                        <span className={styles.barLabel}>
                            {formatGenre(genre.genre)}
                        </span>
                        <div className={styles.barTrack}>
                            <div
                                className={`${styles.barFill} ${
                                    styles[`barColor${index % 3}`]
                                }`}
                                style={{
                                    width: `${(genre.percentage / max) * 100}%`,
                                }}
                            />
                        </div>
                        <span className={styles.barValue}>
                            {genre.percentage}%
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

function ErasSlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'eras' }>;
}) {
    const visible = slide.eras.filter((era) => era.count > 0);
    const max = Math.max(1, ...visible.map((era) => era.percentage));

    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>{slide.eyebrow}</span>
            <h2 className={styles.bigTitle}>{slide.headline}</h2>
            <p className={styles.body}>{slide.body}</p>

            <div className={styles.eraHead}>
                {slide.dominantDecade && (
                    <span className={styles.eraChip}>
                        {slide.dominantDecade}
                    </span>
                )}
                <span className={styles.eraMeta}>
                    {slide.averageYear
                        ? `Average release year · ${slide.averageYear}`
                        : 'Average release year unavailable'}
                </span>
            </div>

            <div className={styles.bars}>
                {visible.map((era, index) => (
                    <div className={styles.barRow} key={era.decade}>
                        <span className={styles.barLabel}>{era.decade}</span>
                        <div className={styles.barTrack}>
                            <div
                                className={`${styles.barFill} ${
                                    styles[`barColor${index % 3}`]
                                }`}
                                style={{
                                    width: `${(era.percentage / max) * 100}%`,
                                }}
                            />
                        </div>
                        <span className={styles.barValue}>
                            {era.percentage}%
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

function DiscoveriesSlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'discoveries' }>;
}) {
    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>
                <TrendingUp size={14} aria-hidden="true" /> {slide.eyebrow}
            </span>
            <div className={styles.statHero}>
                <span className={styles.statNumber}>{slide.newArtists.length}</span>
                <span className={styles.statLabel}>
                    new artists in your recent rotation
                </span>
            </div>
            <p className={styles.body}>{slide.body}</p>

            {slide.newArtists.length > 0 && (
                <div className={styles.avatarRow}>
                    {slide.newArtists.slice(0, 8).map((artist) => (
                        <div key={artist.spotifyId} className={styles.avatarItem}>
                            <ArtistAvatar artist={artist} size={56} />
                            <span className={styles.avatarName}>
                                {artist.name}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

function QuirkySlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'quirky' }>;
}) {
    const cards = [
        {
            icon: Clock3,
            label: 'Average track',
            value: formatDuration(slide.averageLengthMs),
        },
        {
            icon: Users,
            label: 'Top 5 artist share',
            value: `${slide.concentration}%`,
        },
    ];

    if (slide.explicitPct !== null) {
        cards.push({
            icon: Flame,
            label: 'Explicit tracks',
            value: `${slide.explicitPct}%`,
        });
    }

    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>{slide.eyebrow}</span>
            <h2 className={styles.bigTitle}>{slide.headline}</h2>
            <p className={styles.body}>{slide.body}</p>

            <div className={styles.statGrid}>
                {cards.map(({ icon: Icon, label, value }) => (
                    <div className={styles.statCard} key={label}>
                        <span className={styles.statIcon}>
                            <Icon size={18} aria-hidden="true" />
                        </span>
                        <span className={styles.statValue}>{value}</span>
                        <span className={styles.statCardLabel}>{label}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

function PersonalitySlide({
    slide,
}: {
    slide: Extract<WrappedSlide, { kind: 'personality' }>;
}) {
    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>{slide.eyebrow}</span>
            <h2 className={styles.megaTitle}>{slide.archetype}</h2>
            <p className={styles.body}>{slide.insight.body}</p>

            <div className={styles.axes}>
                <AxisBar
                    name="Novelty"
                    left="Loyalist"
                    right="Explorer"
                    value={slide.axes.novelty}
                />
                <AxisBar
                    name="Era"
                    left="Nostalgic"
                    right="Current"
                    value={slide.axes.era}
                />
                <AxisBar
                    name="Breadth"
                    left="Specialist"
                    right="Omnivore"
                    value={slide.axes.breadth}
                />
                <AxisBar
                    name="Focus"
                    left="Spread out"
                    right="Fan-focused"
                    value={slide.axes.focus}
                />
            </div>

            <span className={styles.insightSource}>
                {slide.insight.source === 'ai'
                    ? 'AI interpretation from your stats'
                    : 'Built from your stats'}
            </span>
        </div>
    );
}

function SummarySlide({
    slide,
    onRestart,
}: {
    slide: Extract<WrappedSlide, { kind: 'summary' }>;
    onRestart: () => void;
}) {
    return (
        <div className={styles.stack}>
            <span className={styles.kicker}>{slide.eyebrow}</span>
            <h2 className={styles.bigTitle}>{slide.headline}</h2>

            <div className={styles.summaryCard}>
                <div className={styles.summaryArtist}>
                    {slide.topArtist && (
                        <ArtistAvatar artist={slide.topArtist} size={72} />
                    )}
                    <div className={styles.summaryMeta}>
                        <span className={styles.summaryBadge}>
                            {slide.archetype}
                        </span>
                        <span className={styles.rankName}>
                            {slide.topArtist?.name ?? 'No top artist yet'}
                        </span>
                        <span className={styles.rankSub}>
                            {slide.topGenre
                                ? `${formatGenre(slide.topGenre.genre)} · ${slide.topGenre.percentage}%`
                                : 'Not enough data for a top genre'}
                        </span>
                    </div>
                </div>

                <p className={styles.body}>{slide.body}</p>
            </div>

            <button type="button" className={styles.replayButton} onClick={onRestart}>
                <RefreshCw size={16} aria-hidden="true" /> Watch again
            </button>
        </div>
    );
}

export default function SlideRenderer({
    slide,
    onRestart,
}: {
    slide: WrappedSlide;
    onRestart: () => void;
}) {
    switch (slide.kind) {
        case 'intro':
            return <IntroSlide slide={slide} />;
        case 'heroArtist':
            return <HeroArtistSlide slide={slide} />;
        case 'topTracks':
            return <TopTracksSlide slide={slide} />;
        case 'genres':
            return <GenresSlide slide={slide} />;
        case 'eras':
            return <ErasSlide slide={slide} />;
        case 'discoveries':
            return <DiscoveriesSlide slide={slide} />;
        case 'quirky':
            return <QuirkySlide slide={slide} />;
        case 'personality':
            return <PersonalitySlide slide={slide} />;
        case 'summary':
            return <SummarySlide slide={slide} onRestart={onRestart} />;
    }
}
