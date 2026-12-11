import { useEffect, useRef, useState } from 'react';
import {
    Check,
    ChevronDown,
    ChevronUp,
    Copy,
    RefreshCw,
    Trash2,
    UserPlus,
} from 'lucide-react';
import { StatsPageShell } from '../assets/StatsShared';
import { colors } from '../theme';
import { api, errorMessage, isUnauthorized } from '../lib/api';
import shared from '../styles/StatsShared.module.css';
import styles from '../styles/Friends.module.css';

interface Invite {
    id: string;
    token: string;
    url: string;
    expiresAt: string;
    createdAt: string;
}

interface Friend {
    friendshipId: string;
    displayName: string | null;
    avatarUrl: string | null;
    friendsSince: string;
}

interface Breakdown {
    artists: number | null;
    tracks: number | null;
    genres: number | null;
}

interface SharedArtist {
    spotifyId: string;
    name: string;
    imageUrl: string | null;
    myRank: number;
    theirRank: number;
}

interface SharedTrack {
    spotifyId: string;
    name: string;
    artist: string;
    album: string;
    imageUrl: string | null;
    myRank: number;
    theirRank: number;
}

interface SharedGenre {
    genre: string;
    myPct: number;
    theirPct: number;
}

interface ComparisonData {
    hasProfile: boolean;
    updatedAt: string | null;
    artistCount: number;
    trackCount: number;
}

interface ComparisonResponse {
    friend: {
        friendshipId: string;
        displayName: string | null;
        avatarUrl: string | null;
    };
    compatibility: number | null;
    breakdown: Breakdown;
    sharedArtists: SharedArtist[];
    sharedTracks: SharedTrack[];
    sharedGenres: SharedGenre[];
    data: {
        me: ComparisonData;
        friend: ComparisonData;
    };
}

function formatDate(value: string | null): string {
    if (!value) return 'never';
    return new Date(value).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });
}

function initials(name: string | null): string {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/).slice(0, 2);
    const letters = parts
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');
    return letters || '?';
}

function scoreLabel(score: number): string {
    if (score >= 80) return 'Very in sync';
    if (score >= 60) return 'Lots in common';
    if (score >= 40) return 'Some overlap';
    if (score >= 20) return 'Different lanes';
    return 'Worlds apart';
}

function BreakdownBar({
    label,
    value,
    color,
}: {
    label: string;
    value: number | null;
    color: string;
}) {
    return (
        <div>
            <div className={styles.breakdownTop}>
                <span className={styles.breakdownLabel}>{label}</span>
                <span className={styles.breakdownValue}>
                    {value === null ? '—' : `${value}%`}
                </span>
            </div>
            <div className={styles.barTrack}>
                <div
                    className={styles.barFill}
                    style={{
                        width: `${value ?? 0}%`,
                        backgroundColor: color,
                    }}
                />
            </div>
        </div>
    );
}

function MissingProfileNotice({
    comparison,
    friendName,
}: {
    comparison: ComparisonResponse;
    friendName: string;
}) {
    const meMissing = !comparison.data.me.hasProfile;
    const friendMissing = !comparison.data.friend.hasProfile;

    return (
        <div className={styles.notice}>
            <p className={styles.noticeTitle}>Not enough saved data yet</p>
            <p className={styles.cardText}>
                {meMissing
                    ? 'Your stats could not be refreshed. Reopen the Friends page to try again.'
                    : friendMissing
                      ? `Ask ${friendName} to open the Friends page once so their top 50 is saved.`
                      : 'One of the profiles is empty right now.'}
            </p>
        </div>
    );
}

type ComparisonTab = 'artists' | 'tracks' | 'genres';

function ComparisonBody({
    comparison,
}: {
    comparison: ComparisonResponse;
}) {
    const { friend, breakdown, sharedArtists, sharedTracks, sharedGenres, data } =
        comparison;
    const compatibility = comparison.compatibility ?? 0;
    const friendName = friend.displayName ?? 'your friend';

    const tabs: { id: ComparisonTab; label: string; count: number }[] = [
        { id: 'artists', label: 'Artists', count: sharedArtists.length },
        { id: 'tracks', label: 'Tracks', count: sharedTracks.length },
        { id: 'genres', label: 'Genres', count: sharedGenres.length },
    ];
    const [activeTab, setActiveTab] = useState<ComparisonTab>('artists');

    const moveTab = (direction: 1 | -1) => {
        const currentIndex = tabs.findIndex((tab) => tab.id === activeTab);
        const nextIndex =
            (currentIndex + direction + tabs.length) % tabs.length;
        setActiveTab(tabs[nextIndex].id);
        document
            .getElementById(`comparison-tab-${tabs[nextIndex].id}`)
            ?.focus();
    };

    return (
        <>
            <div className={styles.verdict}>
                <div className={styles.scoreBlock}>
                    <div className={styles.scoreValue}>
                        {compatibility}
                        <span className={styles.scorePercent}>%</span>
                    </div>
                    <div className={styles.scoreText}>
                        <div className={styles.scoreLabel}>
                            {scoreLabel(compatibility)}
                        </div>
                        <p className={styles.scoreNote}>
                            A taste-overlap score, not a relationship score.
                        </p>
                    </div>
                </div>

                <div className={styles.breakdown}>
                    <BreakdownBar
                        label="Artists"
                        value={breakdown.artists}
                        color={colors.coral}
                    />
                    <BreakdownBar
                        label="Tracks"
                        value={breakdown.tracks}
                        color={colors.sky}
                    />
                    <BreakdownBar
                        label="Genres"
                        value={breakdown.genres}
                        color={colors.mint}
                    />
                </div>
            </div>

            <p className={styles.meta}>
                Based on your saved profiles: you {formatDate(data.me.updatedAt)},{' '}
                {friendName} {formatDate(data.friend.updatedAt)}.
            </p>

            <div
                className={styles.tabs}
                role="tablist"
                aria-label="Shared listening"
            >
                {tabs.map((tab) => {
                    const isActive = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            id={`comparison-tab-${tab.id}`}
                            aria-selected={isActive}
                            aria-controls={`comparison-panel-${tab.id}`}
                            tabIndex={isActive ? 0 : -1}
                            className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}
                            onClick={() => setActiveTab(tab.id)}
                            onKeyDown={(event) => {
                                if (event.key === 'ArrowRight') {
                                    event.preventDefault();
                                    moveTab(1);
                                } else if (event.key === 'ArrowLeft') {
                                    event.preventDefault();
                                    moveTab(-1);
                                }
                            }}
                        >
                            {tab.label}
                            <span className={styles.tabCount}>
                                {tab.count}
                            </span>
                        </button>
                    );
                })}
            </div>

            <div
                className={styles.panel}
                id="comparison-panel-artists"
                role="tabpanel"
                aria-labelledby="comparison-tab-artists"
                tabIndex={0}
                hidden={activeTab !== 'artists'}
            >
                {sharedArtists.length === 0 ? (
                    <p className={styles.muted}>
                        No artists in common in your top 50s.
                    </p>
                ) : (
                    <div className={styles.sharedGrid}>
                        {sharedArtists.map((artist) => (
                            <div
                                key={artist.spotifyId}
                                className={styles.sharedArtist}
                            >
                                {artist.imageUrl ? (
                                    <img
                                        src={artist.imageUrl}
                                        alt={artist.name}
                                        className={styles.sharedAvatar}
                                    />
                                ) : (
                                    <div className={styles.sharedAvatar} />
                                )}
                                <div className={styles.sharedInfo}>
                                    <div className={styles.sharedName}>
                                        {artist.name}
                                    </div>
                                    <div className={styles.sharedRanks}>
                                        You #{artist.myRank} · {friendName} #
                                        {artist.theirRank}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div
                className={styles.panel}
                id="comparison-panel-tracks"
                role="tabpanel"
                aria-labelledby="comparison-tab-tracks"
                tabIndex={0}
                hidden={activeTab !== 'tracks'}
            >
                {sharedTracks.length === 0 ? (
                    <p className={styles.muted}>
                        No tracks in common in your top 50s.
                    </p>
                ) : (
                    <div className={styles.trackList}>
                        {sharedTracks.map((track) => (
                            <div
                                key={track.spotifyId}
                                className={styles.trackRow}
                            >
                                {track.imageUrl ? (
                                    <img
                                        src={track.imageUrl}
                                        alt=""
                                        className={styles.trackImage}
                                    />
                                ) : (
                                    <div className={styles.trackImage} />
                                )}
                                <div className={styles.trackInfo}>
                                    <div className={styles.trackName}>
                                        {track.name}
                                    </div>
                                    <div className={styles.trackMeta}>
                                        {track.artist}
                                        {track.album ? ` · ${track.album}` : ''}
                                    </div>
                                </div>
                                <div className={styles.trackRanks}>
                                    You #{track.myRank} · {friendName} #
                                    {track.theirRank}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div
                className={styles.panel}
                id="comparison-panel-genres"
                role="tabpanel"
                aria-labelledby="comparison-tab-genres"
                tabIndex={0}
                hidden={activeTab !== 'genres'}
            >
                {sharedGenres.length === 0 ? (
                    <p className={styles.muted}>
                        No broad genres in common yet.
                    </p>
                ) : (
                    <div className={styles.genreChips}>
                        {sharedGenres.map((genre) => (
                            <span
                                key={genre.genre}
                                className={styles.genreChip}
                            >
                                {genre.genre}
                                <span className={styles.genrePct}>
                                    you {genre.myPct}% · {friendName}{' '}
                                    {genre.theirPct}%
                                </span>
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}

export default function Friends() {
    const [profileBusy, setProfileBusy] = useState(true);
    const [profileError, setProfileError] = useState<string | null>(null);

    const [invites, setInvites] = useState<Invite[]>([]);
    const [invitesBusy, setInvitesBusy] = useState(true);
    const [inviteError, setInviteError] = useState<string | null>(null);
    const [inviteBusy, setInviteBusy] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);

    const [friends, setFriends] = useState<Friend[]>([]);
    const [friendsBusy, setFriendsBusy] = useState(true);
    const [friendsError, setFriendsError] = useState<string | null>(null);

    const [selectedFriendshipId, setSelectedFriendshipId] = useState<
        string | null
    >(null);
    const [comparison, setComparison] = useState<ComparisonResponse | null>(
        null,
    );
    const [comparisonBusy, setComparisonBusy] = useState(false);
    const [comparisonError, setComparisonError] = useState<string | null>(null);
    const [comparisonCollapsed, setComparisonCollapsed] = useState(false);

    const [friendToRemove, setFriendToRemove] = useState<Friend | null>(null);
    const [removeBusy, setRemoveBusy] = useState(false);
    const [removeError, setRemoveError] = useState<string | null>(null);

    const [comparisonReloadKey, setComparisonReloadKey] = useState(0);
    const didAutoRefresh = useRef(false);

    useEffect(() => {
        if (didAutoRefresh.current) return;
        didAutoRefresh.current = true;

        (async () => {
            try {
                await api<unknown>('/api/friends/profile/refresh', {
                    method: 'POST',
                });
                setProfileError(null);
                setComparisonReloadKey((key) => key + 1);
            } catch (error) {
                if (isUnauthorized(error)) {
                    window.location.href = '/login';
                    return;
                }
                setProfileError(errorMessage(error));
            } finally {
                setProfileBusy(false);
            }
        })();
    }, []);

    useEffect(() => {
        let ignore = false;

        (async () => {
            try {
                const data = await api<{ invites: Invite[] }>(
                    '/api/friends/invites',
                );
                if (!ignore) {
                    setInvites(data.invites);
                    setInviteError(null);
                }
            } catch (error) {
                if (ignore) return;
                if (isUnauthorized(error)) {
                    window.location.href = '/login';
                    return;
                }
                setInviteError(errorMessage(error));
            } finally {
                if (!ignore) setInvitesBusy(false);
            }
        })();

        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => {
        let ignore = false;

        (async () => {
            try {
                const data = await api<{ friends: Friend[] }>(
                    '/api/friends',
                );
                if (!ignore) {
                    setFriends(data.friends);
                    setFriendsError(null);
                }
            } catch (error) {
                if (ignore) return;
                if (isUnauthorized(error)) {
                    window.location.href = '/login';
                    return;
                }
                setFriendsError(errorMessage(error));
            } finally {
                if (!ignore) setFriendsBusy(false);
            }
        })();

        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => {
        if (!selectedFriendshipId) return;

        let ignore = false;

        (async () => {
            try {
                const data = await api<ComparisonResponse>(
                    `/api/friends/${selectedFriendshipId}/comparison`,
                );
                if (!ignore) {
                    setComparison(data);
                    setComparisonError(null);
                }
            } catch (error) {
                if (ignore) return;
                if (isUnauthorized(error)) {
                    window.location.href = '/login';
                    return;
                }
                setComparison(null);
                setComparisonError(errorMessage(error));
            } finally {
                if (!ignore) setComparisonBusy(false);
            }
        })();

        return () => {
            ignore = true;
        };
    }, [selectedFriendshipId, comparisonReloadKey]);

    useEffect(() => {
        if (!friendToRemove) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !removeBusy) {
                setFriendToRemove(null);
                setRemoveError(null);
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [friendToRemove, removeBusy]);

    const refreshComparison = () => {
        setComparisonBusy(true);
        setComparisonReloadKey((key) => key + 1);
    };

    const createInvite = async () => {
        setInviteBusy(true);
        setInviteError(null);

        try {
            const invite = await api<Invite>('/api/friends/invites', {
                method: 'POST',
            });
            setInvites([invite]);
            setInviteError(null);
        } catch (error) {
            if (isUnauthorized(error)) {
                window.location.href = '/login';
                return;
            }
            setInviteError(errorMessage(error));
        } finally {
            setInviteBusy(false);
        }
    };

    const copyInvite = async (url: string, key: string) => {
        try {
            await navigator.clipboard.writeText(url);
            setCopied(key);
            window.setTimeout(() => {
                setCopied((current) => (current === key ? null : current));
            }, 1800);
        } catch {
            setInviteError('Could not copy the link. Select it and copy manually.');
        }
    };

    const selectFriend = (friendshipId: string) => {
        setComparisonCollapsed(false);

        if (friendshipId === selectedFriendshipId) {
            refreshComparison();
            return;
        }

        setComparisonBusy(true);
        setComparison(null);
        setComparisonError(null);
        setSelectedFriendshipId(friendshipId);
    };

    const requestRemove = (friend: Friend) => {
        setFriendToRemove(friend);
        setRemoveError(null);
    };

    const cancelRemove = () => {
        if (removeBusy) return;
        setFriendToRemove(null);
        setRemoveError(null);
    };

    const confirmRemove = async () => {
        const friend = friendToRemove;
        if (!friend) return;

        setRemoveBusy(true);
        setRemoveError(null);

        try {
            await api<{ ok: boolean }>(
                `/api/friends/${friend.friendshipId}`,
                { method: 'DELETE' },
            );
            setFriends((current) =>
                current.filter(
                    (entry) => entry.friendshipId !== friend.friendshipId,
                ),
            );
            setFriendsError(null);

            if (selectedFriendshipId === friend.friendshipId) {
                setSelectedFriendshipId(null);
                setComparison(null);
                setComparisonError(null);
                setComparisonCollapsed(false);
            }

            setFriendToRemove(null);
        } catch (error) {
            if (isUnauthorized(error)) {
                window.location.href = '/login';
                return;
            }
            setRemoveError(errorMessage(error));
        } finally {
            setRemoveBusy(false);
        }
    };

    const selectedFriend =
        friends.find(
            (friend) => friend.friendshipId === selectedFriendshipId,
        ) ?? null;

    const statsVisible =
        Boolean(selectedFriendshipId) &&
        !comparisonBusy &&
        !comparisonError &&
        comparison !== null &&
        comparison.compatibility !== null;
    const shownScore =
        statsVisible && comparison ? comparison.compatibility : null;

    return (
        <StatsPageShell>
            <div className={shared.header}>
                <div className={shared.eyebrowRow}>
                    <span className={shared.eyebrowDot} />
                    <span className={shared.eyebrow}>Friend Comparison</span>
                </div>

                <h2 className={shared.title}>
                    Your{' '}
                    <span className={shared.titleHighlight}>
                        <span
                            className={shared.titleHighlightBackdrop}
                            style={{ backgroundColor: colors.matcha }}
                        />
                        <span className={shared.titleHighlightText}>
                            Friends
                        </span>
                    </span>
                </h2>


                {(profileBusy || profileError) && (
                    <div className={styles.toolbar}>
                        {profileBusy ? (
                            <span className={styles.toolbarStatus}>
                                Refreshing your stats…
                            </span>
                        ) : (
                            <span
                                className={`${styles.toolbarStatus} ${styles.toolbarStatusError}`}
                            >
                                Could not refresh your stats: {profileError}
                            </span>
                        )}
                    </div>
                )}
            </div>

            <div className={styles.pageContent}>
                <section className={styles.card}>
                    <div className={styles.cardHeader}>
                        <div>
                            <h3 className={styles.cardTitle}>
                                Invite a friend
                            </h3>

                        </div>
                    </div>

                        {invitesBusy && (
                            <div className={styles.loadingRow}>
                                <span className={styles.spinner} />
                                Loading your invites…
                            </div>
                        )}

                        {!invitesBusy && inviteError && (
                            <p className={styles.errorText}>{inviteError}</p>
                        )}

                        {!invitesBusy &&
                            !inviteError &&
                            invites.length === 0 && (
                                <p className={styles.muted}>
                                    No active invite link.
                                </p>
                            )}

                        {!invitesBusy &&
                            !inviteError &&
                            invites.map((invite) => (
                                <div key={invite.id}>
                                    <div className={styles.linkRow}>
                                        <input
                                            className={styles.linkInput}
                                            value={invite.url}
                                            readOnly
                                            onFocus={(event) =>
                                                event.currentTarget.select()
                                            }
                                            aria-label="Invite link"
                                        />
                                        <button
                                            type="button"
                                            className={styles.button}
                                            onClick={() => {
                                                void copyInvite(
                                                    invite.url,
                                                    invite.id,
                                                );
                                            }}
                                        >
                                            {copied === invite.id ? (
                                                <Check size={15} />
                                            ) : (
                                                <Copy size={15} />
                                            )}
                                            {copied === invite.id
                                                ? 'Copied'
                                                : 'Copy'}
                                        </button>
                                    </div>
                                    <p className={styles.meta}>
                                        Expires {formatDate(invite.expiresAt)} ·
                                        creating a new link cancels this one.
                                    </p>
                                </div>
                            ))}

                        <div className={styles.cardActions}>
                            <button
                                type="button"
                                className={styles.button}
                                onClick={() => {
                                    void createInvite();
                                }}
                                disabled={inviteBusy}
                            >
                                <UserPlus size={15} />
                                {inviteBusy
                                    ? 'Creating…'
                                    : invites.length > 0
                                      ? 'New link'
                                      : 'Create invite link'}
                            </button>
                        </div>
                    </section>

                <section className={styles.card}>
                    <div className={styles.cardHeader}>
                        <div>
                            <h3 className={styles.cardTitle}>Friends</h3>
                            <p className={styles.cardText}>
                                Everyone who has accepted your invite.
                            </p>
                        </div>
                        {friends.length > 0 && (
                            <span className={styles.meta}>
                                {friends.length} connected
                            </span>
                        )}
                    </div>

                    {friendsBusy && (
                        <div className={styles.loadingRow}>
                            <span className={styles.spinner} />
                            Loading friends…
                        </div>
                    )}

                    {!friendsBusy && friendsError && (
                        <p className={styles.errorText}>{friendsError}</p>
                    )}

                    {!friendsBusy &&
                        !friendsError &&
                        friends.length === 0 && (
                            <p className={styles.muted}>
                                No friends yet. Create an invite link and send it
                                to someone.
                            </p>
                        )}

                    {!friendsBusy &&
                        !friendsError &&
                        friends.length > 0 && (
                            <div className={styles.friendList}>
                                {friends.map((friend) => {
                                    const isActive =
                                        friend.friendshipId ===
                                        selectedFriendshipId;
                                    return (
                                        <div
                                            key={friend.friendshipId}
                                            className={`${styles.friendRow} ${isActive ? styles.friendRowActive : ''}`}
                                        >
                                            {friend.avatarUrl ? (
                                                <img
                                                    src={friend.avatarUrl}
                                                    alt={
                                                        friend.displayName ??
                                                        'Friend'
                                                    }
                                                    className={
                                                        styles.friendAvatar
                                                    }
                                                />
                                            ) : (
                                                <div
                                                    className={
                                                        styles.friendAvatar
                                                    }
                                                >
                                                    {initials(
                                                        friend.displayName,
                                                    )}
                                                </div>
                                            )}

                                            <div
                                                className={styles.friendInfo}
                                            >
                                                <div
                                                    className={
                                                        styles.friendName
                                                    }
                                                >
                                                    {friend.displayName ??
                                                        'Spotify friend'}
                                                </div>
                                                <div
                                                    className={
                                                        styles.friendMeta
                                                    }
                                                >
                                                    Friends since{' '}
                                                    {formatDate(
                                                        friend.friendsSince,
                                                    )}
                                                </div>
                                            </div>

                                            <div
                                                className={styles.friendActions}
                                            >
                                                <button
                                                    type="button"
                                                    className={`${styles.button} ${isActive ? styles.buttonSecondary : ''}`}
                                                    onClick={() =>
                                                        selectFriend(
                                                            friend.friendshipId,
                                                        )
                                                    }
                                                    disabled={
                                                        profileBusy ||
                                                        (comparisonBusy &&
                                                            isActive)
                                                    }
                                                >
                                                    {isActive
                                                        ? 'Viewing'
                                                        : 'Compare'}
                                                </button>
                                                <button
                                                    type="button"
                                                    className={
                                                        styles.iconButton
                                                    }
                                                    aria-label={`Remove ${friend.displayName ?? 'friend'}`}
                                                    onClick={() => {
                                                        requestRemove(friend);
                                                    }}
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                </section>

                <section
                    className={`${styles.card} ${comparisonCollapsed ? styles.cardCollapsed : ''}`}
                >
                    <div className={styles.cardHeader}>
                        <div>
                            <h3 className={styles.cardTitle}>Comparison</h3>
                            <p className={styles.cardText}>
                                {selectedFriend
                                    ? `You and ${selectedFriend.displayName ?? 'your friend'}.`
                                    : 'Pick a friend to compare.'}
                            </p>
                        </div>
                        <div className={styles.cardHeaderActions}>
                            {comparisonCollapsed && shownScore !== null && (
                                <span className={styles.scorePill}>
                                    {shownScore}%
                                </span>
                            )}
                            {selectedFriendshipId && (
                                <button
                                    type="button"
                                    className={`${styles.button} ${styles.buttonSecondary}`}
                                    onClick={refreshComparison}
                                    disabled={comparisonBusy}
                                >
                                    <RefreshCw size={15} />
                                    Refresh
                                </button>
                            )}
                            {statsVisible && (
                                <button
                                    type="button"
                                    className={styles.chevronButton}
                                    onClick={() =>
                                        setComparisonCollapsed((value) => !value)
                                    }
                                    aria-expanded={!comparisonCollapsed}
                                    aria-controls="comparison-body"
                                    aria-label={
                                        comparisonCollapsed
                                            ? 'Expand comparison'
                                            : 'Collapse comparison'
                                    }
                                    title={
                                        comparisonCollapsed
                                            ? 'Expand comparison'
                                            : 'Collapse comparison'
                                    }
                                >
                                    {comparisonCollapsed ? (
                                        <ChevronDown size={16} />
                                    ) : (
                                        <ChevronUp size={16} />
                                    )}
                                </button>
                            )}
                        </div>
                    </div>


                    {selectedFriendshipId && comparisonBusy && (
                        <div className={styles.loadingRow}>
                            <span className={styles.spinner} />
                            Comparing your top 50s…
                        </div>
                    )}

                    {selectedFriendshipId &&
                        !comparisonBusy &&
                        comparisonError && (
                            <p className={styles.errorText}>
                                {comparisonError}
                            </p>
                        )}

                    {selectedFriendshipId &&
                        !comparisonBusy &&
                        !comparisonError &&
                        comparison &&
                        (comparison.compatibility === null ? (
                            <MissingProfileNotice
                                comparison={comparison}
                                friendName={
                                    selectedFriend?.displayName ??
                                    'your friend'
                                }
                            />
                        ) : (
                            <div
                                id="comparison-body"
                                hidden={comparisonCollapsed}
                            >
                                <ComparisonBody comparison={comparison} />
                            </div>
                        ))}
                </section>
            </div>

            {friendToRemove && (
                <div
                    className={styles.modalOverlay}
                    role="presentation"
                    onClick={cancelRemove}
                >
                    <div
                        className={styles.modalCard}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="remove-friend-title"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <h3
                            id="remove-friend-title"
                            className={styles.modalTitle}
                        >
                            Remove{' '}
                            {friendToRemove.displayName ?? 'this friend'}?
                        </h3>
                        <p className={styles.modalText}>
                            You will stop seeing each other's comparisons. They
                            will be removed from your friends list.
                        </p>
                        {removeError && (
                            <p className={styles.errorText}>{removeError}</p>
                        )}
                        <div className={styles.modalActions}>
                            <button
                                type="button"
                                className={`${styles.button} ${styles.buttonSecondary}`}
                                onClick={cancelRemove}
                                disabled={removeBusy}
                                autoFocus
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className={`${styles.button} ${styles.buttonDanger}`}
                                onClick={() => {
                                    void confirmRemove();
                                }}
                                disabled={removeBusy}
                            >
                                <Trash2 size={15} />
                                {removeBusy ? 'Removing…' : 'Remove friend'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </StatsPageShell>
    );
}
