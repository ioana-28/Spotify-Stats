import crypto from 'crypto';
import type { Request, Response } from 'express';
import { InviteStatus, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
import { getSessionUser } from '../lib/session.js';
import { getValidAccessToken, SpotifyAuthError } from '../lib/spotify.js';
import {
    buildAndSaveComparisonProfile,
    COMPARISON_RANGE,
    getComparisonProfileStatus,
} from '../services/comparison/comparisonProfileService.js';
import { computeCompatibility } from '../services/comparison/comparisonService.js';
import type { ComparisonProfile } from '../services/comparison/comparisonService.js';

const { Pool } = pkg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type EffectiveInviteStatus = InviteStatus | 'EXPIRED';

function inviteUrl(token: string): string {
    return `${FRONTEND_URL}/friends/invite/${token}`;
}

function effectiveStatus(invite: {
    status: InviteStatus;
    expiresAt: Date;
}): EffectiveInviteStatus {
    if (
        invite.status === InviteStatus.PENDING &&
        invite.expiresAt.getTime() <= Date.now()
    ) {
        return 'EXPIRED';
    }
    return invite.status;
}

function readToken(req: Request): string | null {
    const token = req.params.token;
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) {
        return null;
    }
    return token;
}

function pairIds(
    a: string,
    b: string,
): { userAId: string; userBId: string } {
    return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a };
}

export const createInvite = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const token = crypto.randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

        const invite = await prisma.$transaction(async (tx) => {
            await tx.friendInvite.updateMany({
                where: {
                    inviterId: user.id,
                    status: InviteStatus.PENDING,
                },
                data: {
                    status: InviteStatus.REVOKED,
                    respondedAt: new Date(),
                },
            });

            return tx.friendInvite.create({
                data: {
                    token,
                    inviterId: user.id,
                    expiresAt,
                },
            });
        });

        return res.status(201).json({
            token: invite.token,
            url: inviteUrl(invite.token),
            expiresAt: invite.expiresAt,
        });
    } catch (error) {
        console.error('Error creating friend invite:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const listInvites = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const invites = await prisma.friendInvite.findMany({
            where: {
                inviterId: user.id,
                status: InviteStatus.PENDING,
                expiresAt: { gt: new Date() },
            },
            orderBy: { createdAt: 'desc' },
        });

        return res.json({
            invites: invites.map((invite) => ({
                id: invite.id,
                token: invite.token,
                url: inviteUrl(invite.token),
                expiresAt: invite.expiresAt,
                createdAt: invite.createdAt,
            })),
        });
    } catch (error) {
        console.error('Error listing friend invites:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const previewInvite = async (req: Request, res: Response) => {
    try {
        const token = readToken(req);
        if (!token) {
            return res.status(400).json({ error: 'Invalid invite link.' });
        }

        const invite = await prisma.friendInvite.findUnique({
            where: { token },
            include: {
                inviter: {
                    select: { displayName: true, avatarUrl: true },
                },
            },
        });

        if (!invite) {
            return res.status(404).json({ error: 'Invite not found.' });
        }

        const status = effectiveStatus(invite);
        const sessionUser = await getSessionUser(req, prisma);

        const payload: {
            status: EffectiveInviteStatus;
            expiresAt: Date;
            isSelf: boolean;
            inviter?: {
                displayName: string | null;
                avatarUrl: string | null;
            };
        } = {
            status,
            expiresAt: invite.expiresAt,
            isSelf: sessionUser?.id === invite.inviterId,
        };

        if (status === InviteStatus.PENDING || status === 'EXPIRED') {
            payload.inviter = {
                displayName: invite.inviter.displayName,
                avatarUrl: invite.inviter.avatarUrl,
            };
        }

        return res.json(payload);
    } catch (error) {
        console.error('Error previewing friend invite:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const acceptInvite = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const token = readToken(req);
        if (!token) {
            return res.status(400).json({ error: 'Invalid invite link.' });
        }

        const invite = await prisma.friendInvite.findUnique({
            where: { token },
            include: {
                inviter: {
                    select: {
                        id: true,
                        displayName: true,
                        avatarUrl: true,
                    },
                },
            },
        });

        if (!invite) {
            return res.status(404).json({ error: 'Invite not found.' });
        }

        if (invite.inviterId === user.id) {
            return res
                .status(400)
                .json({ error: 'You cannot accept your own invite.' });
        }

        if (effectiveStatus(invite) === 'EXPIRED') {
            return res.status(410).json({ error: 'This invite has expired.' });
        }

        if (invite.status !== InviteStatus.PENDING) {
            return res
                .status(409)
                .json({ error: 'This invite is no longer available.' });
        }

        const { userAId, userBId } = pairIds(user.id, invite.inviterId);
        const pairKey = `${userAId}:${userBId}`;
        const now = new Date();

        const friendship = await prisma.$transaction(async (tx) => {
            const claimed = await tx.friendInvite.updateMany({
                where: { id: invite.id, status: InviteStatus.PENDING },
                data: {
                    status: InviteStatus.ACCEPTED,
                    inviteeId: user.id,
                    respondedAt: now,
                },
            });

            if (claimed.count === 0) {
                return null;
            }

            return tx.friendship.upsert({
                where: { pairKey },
                update: {},
                create: { pairKey, userAId, userBId },
            });
        });

        if (!friendship) {
            return res
                .status(409)
                .json({ error: 'This invite is no longer available.' });
        }

        return res.json({
            friendshipId: friendship.id,
            friend: {
                displayName: invite.inviter.displayName,
                avatarUrl: invite.inviter.avatarUrl,
            },
        });
    } catch (error) {
        console.error('Error accepting friend invite:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const declineInvite = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const token = readToken(req);
        if (!token) {
            return res.status(400).json({ error: 'Invalid invite link.' });
        }

        const invite = await prisma.friendInvite.findUnique({
            where: { token },
        });

        if (!invite) {
            return res.status(404).json({ error: 'Invite not found.' });
        }

        if (invite.inviterId === user.id) {
            return res
                .status(400)
                .json({ error: 'You cannot decline your own invite.' });
        }

        if (effectiveStatus(invite) === 'EXPIRED') {
            return res.status(410).json({ error: 'This invite has expired.' });
        }

        if (invite.status !== InviteStatus.PENDING) {
            return res
                .status(409)
                .json({ error: 'This invite is no longer available.' });
        }

        const result = await prisma.friendInvite.updateMany({
            where: { id: invite.id, status: InviteStatus.PENDING },
            data: {
                status: InviteStatus.DECLINED,
                inviteeId: user.id,
                respondedAt: new Date(),
            },
        });

        if (result.count === 0) {
            return res
                .status(409)
                .json({ error: 'This invite is no longer available.' });
        }

        return res.json({ ok: true });
    } catch (error) {
        console.error('Error declining friend invite:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const listFriends = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const friendships = await prisma.friendship.findMany({
            where: {
                OR: [{ userAId: user.id }, { userBId: user.id }],
            },
            include: {
                userA: {
                    select: {
                        id: true,
                        displayName: true,
                        avatarUrl: true,
                    },
                },
                userB: {
                    select: {
                        id: true,
                        displayName: true,
                        avatarUrl: true,
                    },
                },
            },
        });

        const friends = friendships
            .map((friendship) => {
                const friend =
                    friendship.userAId === user.id
                        ? friendship.userB
                        : friendship.userA;

                return {
                    friendshipId: friendship.id,
                    displayName: friend.displayName,
                    avatarUrl: friend.avatarUrl,
                    friendsSince: friendship.createdAt,
                };
            })
            .sort((a, b) =>
                (a.displayName ?? '').localeCompare(b.displayName ?? ''),
            );

        return res.json({ friends });
    } catch (error) {
        console.error('Error listing friends:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const removeFriend = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const friendshipId = req.params.friendshipId;
        if (typeof friendshipId !== 'string' || !friendshipId) {
            return res.status(400).json({ error: 'Invalid friendship id.' });
        }

        const friendship = await prisma.friendship.findUnique({
            where: { id: friendshipId },
        });

        if (!friendship) {
            return res.status(404).json({ error: 'Friendship not found.' });
        }

        if (
            friendship.userAId !== user.id &&
            friendship.userBId !== user.id
        ) {
            return res
                .status(403)
                .json({ error: 'You are not part of this friendship.' });
        }

        await prisma.friendship.delete({ where: { id: friendshipId } });

        return res.json({ ok: true });
    } catch (error) {
        console.error('Error removing friend:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const getProfile = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const status = await getComparisonProfileStatus(prisma, user.id);
        return res.json(status);
    } catch (error) {
        console.error('Error fetching comparison profile:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const refreshProfile = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const accessToken = await getValidAccessToken(user, prisma);
        const status = await buildAndSaveComparisonProfile(
            prisma,
            user.id,
            accessToken,
        );

        return res.json(status);
    } catch (error) {
        if (error instanceof SpotifyAuthError) {
            return res
                .status(401)
                .json({ error: 'Session expired. Please log in again.' });
        }
        console.error('Error refreshing comparison profile:', error);
        return res
            .status(500)
            .json({ error: 'Failed to build comparison profile.' });
    }
};

export const getComparison = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);
        if (!user) {
            return res
                .status(401)
                .json({ error: 'No user found. Please log in first.' });
        }

        const friendshipId = req.params.friendshipId;
        if (typeof friendshipId !== 'string' || !friendshipId) {
            return res.status(400).json({ error: 'Invalid friendship id.' });
        }

        const friendship = await prisma.friendship.findUnique({
            where: { id: friendshipId },
            include: {
                userA: {
                    select: {
                        id: true,
                        displayName: true,
                        avatarUrl: true,
                    },
                },
                userB: {
                    select: {
                        id: true,
                        displayName: true,
                        avatarUrl: true,
                    },
                },
            },
        });

        if (!friendship) {
            return res.status(404).json({ error: 'Friendship not found.' });
        }

        if (
            friendship.userAId !== user.id &&
            friendship.userBId !== user.id
        ) {
            return res
                .status(403)
                .json({ error: 'You are not part of this friendship.' });
        }

        const friendUser =
            friendship.userAId === user.id
                ? friendship.userB
                : friendship.userA;

        const loadSnapshot = (userId: string) =>
            prisma.snapshot.findFirst({
                where: { userId, timeRange: COMPARISON_RANGE },
                orderBy: { createdAt: 'desc' },
                include: {
                    artists: { orderBy: { rank: 'asc' } },
                    tracks: { orderBy: { rank: 'asc' } },
                },
            });

        const [meSnapshot, friendSnapshot] = await Promise.all([
            loadSnapshot(user.id),
            loadSnapshot(friendUser.id),
        ]);

        const toProfile = (
            snapshot: typeof meSnapshot,
        ): ComparisonProfile => ({
            artists: (snapshot?.artists ?? []).map((artist) => ({
                spotifyId: artist.spotifyId,
                name: artist.name,
                imageUrl: artist.imageUrl,
                rank: artist.rank,
                genres: artist.genres,
            })),
            tracks: (snapshot?.tracks ?? []).map((track) => ({
                spotifyId: track.spotifyId,
                name: track.name,
                artist: track.artist,
                album: track.album,
                imageUrl: track.imageUrl,
                rank: track.rank,
            })),
        });

        const result = computeCompatibility(
            toProfile(meSnapshot),
            toProfile(friendSnapshot),
        );

        const statusFor = (snapshot: typeof meSnapshot) =>
            snapshot
                ? {
                      hasProfile: true,
                      updatedAt: snapshot.createdAt,
                      artistCount: snapshot.artists.length,
                      trackCount: snapshot.tracks.length,
                  }
                : {
                      hasProfile: false,
                      updatedAt: null,
                      artistCount: 0,
                      trackCount: 0,
                  };

        return res.json({
            friend: {
                friendshipId: friendship.id,
                displayName: friendUser.displayName,
                avatarUrl: friendUser.avatarUrl,
            },
            ...result,
            data: {
                me: statusFor(meSnapshot),
                friend: statusFor(friendSnapshot),
            },
        });
    } catch (error) {
        console.error('Error building friend comparison:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};
