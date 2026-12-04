import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Music2 } from 'lucide-react';
import { ApiError, api, errorMessage, isUnauthorized } from '../lib/api';
import shared from '../styles/StatsShared.module.css';
import styles from '../styles/Friends.module.css';

type InviteStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';

interface InvitePreview {
    status: InviteStatus;
    expiresAt: string;
    isSelf: boolean;
    inviter?: {
        displayName: string | null;
        avatarUrl: string | null;
    };
}

function formatDate(value: string): string {
    return new Date(value).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });
}

export default function FriendsInvite() {
    const { token = '' } = useParams();
    const navigate = useNavigate();

    const [preview, setPreview] = useState<InvitePreview | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
    const [actionBusy, setActionBusy] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [statusOverride, setStatusOverride] = useState<InviteStatus | null>(
        null,
    );

    const loginHref = `/login?next=${encodeURIComponent(
        `/friends/invite/${token}`,
    )}`;

    useEffect(() => {
        let ignore = false;

        (async () => {
            if (!token) {
                if (!ignore) {
                    setError('This invite link is missing its token.');
                    setLoading(false);
                    setLoggedIn(false);
                }
                return;
            }

            try {
                const data = await api<InvitePreview>(
                    `/api/friends/invites/${encodeURIComponent(token)}`,
                );
                if (!ignore) setPreview(data);
            } catch (fetchError) {
                if (!ignore) setError(errorMessage(fetchError));
            } finally {
                if (!ignore) setLoading(false);
            }

            try {
                await api<{ id: string }>('/api/auth/me');
                if (!ignore) setLoggedIn(true);
            } catch {
                if (!ignore) setLoggedIn(false);
            }
        })();

        return () => {
            ignore = true;
        };
    }, [token]);

    const acceptInvite = async () => {
        if (!token) return;

        setActionBusy(true);
        setActionError(null);

        try {
            await api<{ friendshipId: string }>(
                `/api/friends/invites/${encodeURIComponent(token)}/accept`,
                { method: 'POST' },
            );
            navigate('/friends');
        } catch (acceptError) {
            if (isUnauthorized(acceptError)) {
                window.location.href = loginHref;
                return;
            }
            if (acceptError instanceof ApiError && acceptError.status === 409) {
                setStatusOverride('ACCEPTED');
            }
            if (acceptError instanceof ApiError && acceptError.status === 410) {
                setStatusOverride('EXPIRED');
            }
            setActionError(errorMessage(acceptError));
        } finally {
            setActionBusy(false);
        }
    };

    const declineInvite = async () => {
        if (!token) return;

        setActionBusy(true);
        setActionError(null);

        try {
            await api<{ ok: boolean }>(
                `/api/friends/invites/${encodeURIComponent(token)}/decline`,
                { method: 'POST' },
            );
            setStatusOverride('DECLINED');
        } catch (declineError) {
            if (isUnauthorized(declineError)) {
                window.location.href = loginHref;
                return;
            }
            setActionError(errorMessage(declineError));
        } finally {
            setActionBusy(false);
        }
    };

    const status = statusOverride ?? preview?.status ?? null;
    const inviterName = preview?.inviter?.displayName ?? 'A Spotify listener';
    const inviterAvatar = preview?.inviter?.avatarUrl ?? null;

    const nonPendingMessage: Record<string, string> = {
        EXPIRED: 'This invite has expired. Ask your friend to create a new link.',
        ACCEPTED: 'This invite has already been accepted.',
        DECLINED: 'This invite was declined.',
        REVOKED: 'This invite was cancelled by the person who sent it.',
    };

    return (
        <div className={`${shared.pageBg} ${styles.invitePage}`}>
            <div className={styles.inviteCard}>
                <div className={shared.eyebrowRow}>
                    <span className={shared.eyebrowDot} />
                    <span className={shared.eyebrow}>Friend invite</span>
                </div>

                {loading && (
                    <div className={styles.loadingRow}>
                        <span className={styles.spinner} />
                        Loading invite…
                    </div>
                )}

                {!loading && error && (
                    <>
                        <h1 className={styles.inviteTitle}>
                            Invite not found
                        </h1>
                        <p className={styles.inviteText}>{error}</p>
                        <div className={styles.inviteActions}>
                            <button
                                type="button"
                                className={styles.button}
                                onClick={() => navigate('/login')}
                            >
                                Go to login
                            </button>
                        </div>
                    </>
                )}

                {!loading && !error && preview && status === 'PENDING' && (
                    <>
                        <div className={styles.inviterRow}>
                            {inviterAvatar ? (
                                <img
                                    src={inviterAvatar}
                                    alt=""
                                    className={styles.inviterAvatar}
                                />
                            ) : (
                                <div className={styles.inviterAvatar} />
                            )}
                            <div>
                                <h1 className={styles.inviteTitle}>
                                    {inviterName} wants to compare music with
                                    you
                                </h1>
                                <p className={styles.inviteText}>
                                    Expires {formatDate(preview.expiresAt)}.
                                </p>
                            </div>
                        </div>

                        <p className={styles.inviteText}>
                            You will each share the top 50 artists and tracks
                            you have saved. Nothing is shared until you accept,
                            and either of you can remove the connection later.
                        </p>

                        {preview.isSelf && (
                            <>
                                <p className={styles.inviteText}>
                                    This is your own invite link. Send it to a
                                    friend so they can accept it.
                                </p>
                                <div className={styles.inviteActions}>
                                    <button
                                        type="button"
                                        className={styles.button}
                                        onClick={() => navigate('/friends')}
                                    >
                                        <Music2 size={15} />
                                        Go to Friends
                                    </button>
                                </div>
                            </>
                        )}

                        {!preview.isSelf && loggedIn === false && (
                            <div className={styles.inviteActions}>
                                <button
                                    type="button"
                                    className={styles.button}
                                    onClick={() => {
                                        window.location.href = loginHref;
                                    }}
                                >
                                    <Music2 size={15} />
                                    Log in with Spotify to accept
                                </button>
                            </div>
                        )}

                        {!preview.isSelf && loggedIn === null && (
                            <div className={styles.loadingRow}>
                                <span className={styles.spinner} />
                                Checking your session…
                            </div>
                        )}

                        {!preview.isSelf && loggedIn === true && (
                            <>
                                <div className={styles.inviteActions}>
                                    <button
                                        type="button"
                                        className={styles.button}
                                        onClick={() => {
                                            void acceptInvite();
                                        }}
                                        disabled={actionBusy}
                                    >
                                        <Check size={15} />
                                        {actionBusy ? 'Accepting…' : 'Accept'}
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.button} ${styles.buttonSecondary}`}
                                        onClick={() => {
                                            void declineInvite();
                                        }}
                                        disabled={actionBusy}
                                    >
                                        Decline
                                    </button>
                                </div>
                                {actionError && (
                                    <p className={styles.errorText}>
                                        {actionError}
                                    </p>
                                )}
                            </>
                        )}
                    </>
                )}

                {!loading &&
                    !error &&
                    preview &&
                    status &&
                    status !== 'PENDING' && (
                        <>
                            <h1 className={styles.inviteTitle}>
                                {nonPendingMessage[status] ??
                                    'This invite is not available.'}
                            </h1>
                            <div className={styles.inviteActions}>
                                {loggedIn === true ? (
                                    <button
                                        type="button"
                                        className={styles.button}
                                        onClick={() => navigate('/friends')}
                                    >
                                        <Music2 size={15} />
                                        Go to Friends
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        className={styles.button}
                                        onClick={() => {
                                            window.location.href = loginHref;
                                        }}
                                    >
                                        <Music2 size={15} />
                                        Log in with Spotify
                                    </button>
                                )}
                            </div>
                        </>
                    )}

                <p className={styles.inviteFooter}>
                    Private by default. Your listening data stays yours until
                    you accept.
                </p>
            </div>
        </div>
    );
}
