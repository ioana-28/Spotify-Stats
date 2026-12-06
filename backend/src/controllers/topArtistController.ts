import type { Request, Response } from "express";
import axios from "axios";
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pkg from 'pg';
import { resolveArtistGenres } from "../services/genre/genreService.js";
import { scheduleGenreWarmup } from "../services/genre/genreWarmupService.js";
import { getSessionUser } from "../lib/session.js";
import { getValidAccessToken, SpotifyAuthError } from "../lib/spotify.js";

const { Pool } = pkg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

function sameGenres(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const left = a.map((genre) => genre.trim().toLowerCase()).sort();
    const right = b.map((genre) => genre.trim().toLowerCase()).sort();
    return left.every((genre, index) => genre === right[index]);
}



export const getTopArtists = async (req: Request, res: Response) => {
    try {
        const user = await getSessionUser(req, prisma);

        if (!user) {
            return res.status(401).json({ error: 'No user found. Please log in first.' });
        }

        const validTimeRanges = ['short_term', 'medium_term', 'long_term'];
        const timeRange = validTimeRanges.includes(req.query.timeRange as string)
            ? (req.query.timeRange as string)
            : 'short_term';

        const accessToken = await getValidAccessToken(user, prisma);
        const response = await axios.get(`https://api.spotify.com/v1/me/top/artists?limit=10&time_range=${timeRange}`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const spotifyArtists = response.data.items;

        if (spotifyArtists.length === 0) {
            return res.json({ items: [] });
        }

        const latestSnapshot = await prisma.snapshot.findFirst({
            where: { userId: user.id, timeRange, artists: { some: {} } },
            orderBy: { createdAt: 'desc' },
            include: {
                artists: {
                    orderBy: { rank: 'asc' },
                },
            },
        });

        const needsGenreResolution =
            !latestSnapshot ||
            latestSnapshot.artists.length !== spotifyArtists.length ||
            latestSnapshot.artists.some((savedArtist, index) => {
                const currentArtist = spotifyArtists[index];
                return (
                    !currentArtist ||
                    savedArtist.spotifyId !== currentArtist.id ||
                    savedArtist.genres.length === 0
                );
            });

        let activeSnapshot = latestSnapshot;

        if (needsGenreResolution) {
            const artistNames: string[] = spotifyArtists
                .map((artist: any) => String(artist.name ?? ""))
                .filter(Boolean);

            const resolved = await resolveArtistGenres(prisma, artistNames, {
                maxItunesCalls: 3,
            });

            const unresolved = artistNames.filter((name) => {
                const entry = resolved.get(name);
                return (
                    entry === undefined ||
                    (entry.genres.length === 0 && entry.source !== 'none')
                );
            });
            if (unresolved.length > 0) {
                scheduleGenreWarmup(prisma, unresolved);
            }

            const enrichedArtists: {
                spotifyId: string;
                name: string;
                genres: string[];
                imageUrl: string | null;
                rank: number;
            }[] = spotifyArtists.map((artist: any, index: number) => ({
                spotifyId: artist.id,
                name: artist.name,
                genres: resolved.get(artist.name)?.genres ?? [],
                imageUrl: artist.images?.[0]?.url || null,
                rank: index + 1,
            }));

            const isUnchanged =
                latestSnapshot !== null &&
                latestSnapshot.artists.length === enrichedArtists.length &&
                enrichedArtists.every((artist, index) => {
                    const savedArtist = latestSnapshot.artists[index];
                    return (
                        savedArtist !== undefined &&
                        savedArtist.spotifyId === artist.spotifyId &&
                        sameGenres(savedArtist.genres, artist.genres)
                    );
                });

            if (!isUnchanged) {
                activeSnapshot = await prisma.snapshot.create({
                    data: {
                        userId: user.id,
                        timeRange,
                        artists: {
                            create: enrichedArtists,
                        },
                    },
                    include: {
                        artists: {
                            orderBy: { rank: 'asc' },
                        },
                    },
                });
            }
        }

        res.json({ items: activeSnapshot?.artists || [] });
    }
    catch (error) {
        if (error instanceof SpotifyAuthError) {
            return res.status(401).json({ error: 'Session expired. Please log in again.' });
        }
        console.error('Error fetching and saving top artists:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};
