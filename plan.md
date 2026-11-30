# Spotify Stats — Implementation Plan

Working document. Update the checkboxes and the Progress Log as features land.
**Do not commit or push until explicitly requested.**

Last updated: 2026-11-30

---

## Current status

| # | Feature | Status | Notes |
|---|---------|--------|-------|
| 1 | Secure Spotify login | 🟢 Done | Token refresh + expiry, `state` validated, signed session cookie, refresh token encrypted at rest |
| 2 | Top artists & top tracks | 🟢 Done | 10-item lists; artist and track snapshots decoupled (no cross-copy) |
| 3 | Genre breakdown | 🟢 Done | MusicBrainz primary + Last.fm fallback; DB cache, throttling, broad categories |
| 4 | Decade / release-year analysis | 🟢 Done | Time Capsule + Era Timeline UI (newest-first, 10 + show-all); multi-range repeats kept by design |
| 5 | Mainstream vs. underground score | 🔴 Not started | `artist.popularity` already available from Spotify |
| 6 | Now playing widget | 🟢 Done | Live progress bar, paused state shows current track, podcast episodes handled |
| 7 | Animated Wrapped slideshow + AI text | 🔴 Not started | Needs slideshow UI + LLM integration |
| 8 | Friend comparison | 🟡 Partial | Step 6/7: full UI landed; two-account end-to-end pending |
| 9 | Listening history & activity patterns | 🔴 Not started | Spotify only returns last 50 plays; needs periodic sync |

Legend: 🟢 done · 🟡 partial / needs hardening · 🔴 not started

---

## Ground rules

- One phase at a time; each phase ends in a verifiable state.
- After each phase: update this file (status table, checklists, Progress Log).
- Run `npm run lint` (frontend) and a type/build check before marking a phase done.
- Do not commit or push until the user says so.

---

## Local dev host convention

Use **`127.0.0.1` everywhere** — frontend, API, and the Spotify redirect URI. Cookies are scoped by hostname, so mixing `localhost` and `127.0.0.1` breaks both the OAuth `state` cookie and the session cookie.

- Frontend: `http://127.0.0.1:5173`
- Backend: `http://127.0.0.1:5000`
- Spotify Redirect URI (must match the developer dashboard exactly): `http://127.0.0.1:5000/api/auth/callback`

---

## Phase 1 — Harden authentication & session (Feature 1)

**Why first:** everything depends on a valid token; the app currently breaks ~1h after login.

- [x] Add `expiresAt` (from `expires_in`) to the `User` model + migration.
      Migration: `20261125173152_add_token_expiry`.
- [x] Create a shared `getValidAccessToken(user)` helper that refreshes via the token endpoint when expired, persists new `accessToken`/`refreshToken`/`expiresAt`. (`src/lib/spotify.ts`)
- [x] Replace direct `user.accessToken` usage in every controller with the helper
      (`dashboardController`, `genreController`, `topArtistController`, `topTrackController`, `statsController`).
- [x] Validate OAuth `state`: store in an httpOnly cookie at `/login`, compare in `/callback`, clear after use.
- [x] Sign the session cookie (via `cookieParser(SESSION_SECRET)`) so the raw user id can't be spoofed.
- [x] Remove the public `/api/auth/session?userId=` endpoint (was an auth bypass).
- [x] Move hardcoded redirect URLs to env vars (`FRONTEND_URL`); backend no longer redirects to itself.
- [x] Handle refresh failure → controllers return `401`, frontend redirects to login.
- [x] Encrypt the refresh token at rest (AES-256-GCM, `src/lib/crypto.ts`); legacy plaintext values still decrypt and get upgraded on next refresh.
- [x] Friendly redirect on Spotify cancel/denial (`/login?error=...`).

**Decisions:** signed cookie session (no new table); refresh token encrypted, access token left plaintext (short-lived); PKCE deferred (confidential server-side client).

**Verification done:** `prisma generate` + `migrate dev` applied; `tsc --noEmit` clean; crypto encrypt/decrypt round-trip tested; frontend lint errors are pre-existing in the unrelated in-progress restyle.

**Done when:** a request still works after the access token has expired; a tampered/absent state or session cookie is rejected.

---

## Phase 2 — Improve existing features (2, 3, 4, 6)

### Feature 2 — Top artists & tracks
- [x] Keep the page lists at **10** (decided). Decade/Time Capsule and Genres keep fetching **50** behind the scenes.
- [x] Decouple artist/track snapshots: Top Artists stores only artists, Top Tracks stores only tracks; the dashboard reads the latest artist snapshot and latest track snapshot separately. Queries filter to snapshots that actually contain that list, so no cross-copy and no empty-panel mixups.

### Feature 3 — Genre breakdown
- [x] Genre source pipeline: **MusicBrainz primary, Last.fm fallback**.
      - `services/musicBrainzService.ts`: artist search returns `tags` (not `genres`); serialized at ~1 request/sec per MusicBrainz policy; meaningful `User-Agent` (override with `MUSICBRAINZ_USER_AGENT`).
      - `services/lastFmService.ts`: existing top-tags call, now up to 5 tags (fallback only).
      - `services/genreService.ts`: per-artist resolution, canonical-genre filtering, DB cache, MusicBrainz budget, Last.fm concurrency.
- [x] Caching + throttling:
      - New `ArtistGenreCache` table (`nameKey` unique, `genres`, `source`, `updatedAt`); migration `20261125201710_add_artist_genre_cache`.
      - TTLs: MusicBrainz 30 days, Last.fm 7 days, empty result 1 day.
      - MusicBrainz calls serialized at ~1.1s; Last.fm capped at 4 concurrent requests.
      - `GENRE_MB_BUDGET` (default **10**): only the top-ranked artists try MusicBrainz; the rest go straight to Last.fm so cold loads stay reasonable. If MusicBrainz fails (e.g. 503), remaining MB attempts are skipped and everything falls back to Last.fm.
- [x] Broad categories: `services/genreCategoryMapper.ts` maps raw tags to Pop, Rock, Hip-Hop/Rap, R&B/Soul, Electronic/Dance, Indie/Alternative, Metal, Punk, Country, Folk/Acoustic, Jazz, Blues, Classical, Latin, Reggae, World, Soundtrack, Other.
- [x] Per-artist categories are de-duplicated before scoring: an artist tagged `dance pop` + `electropop` counts once toward Pop.
- [x] **"Other" is never shown as a genre**: unmapped tags are excluded from both the list and the percentage denominator, so `Other` can't rank first.
- [x] Junk filtering for Last.fm tags: `isJunkTag()` removes decades/years (`80s`), nationalities/locations (`australian`, `texas`, `puerto rico`), artist names (any of the user's top-artist names, e.g. "Ariana Grande"), and generic phrases (`my top songs`). Seeded `JUNK_TAGS` still covers `seen live`, `favourite`, etc.
- [x] Existing cached rows were re-cleaned so the junk already stored no longer appears.
- [x] Empty state message on the Genres page now reads "Not enough genre data yet."

**Notes / trade-offs**
- Cold load (uncached artists) can take roughly 5–15s due to MusicBrainz's 1 req/sec limit; cached loads are instant. Verified on 5 artists: **4.9s cold → 0.7s warm**.
- Only the top `GENRE_MB_BUDGET` artists per time range get MusicBrainz-quality genres; tail artists use Last.fm and are cached. If a Last.fm-cached artist later enters the MB budget, it upgrades after the 7-day TTL.
- The MusicBrainz canonical genre list is fetched once and cached in memory; if that fetch fails (MusicBrainz can return 503), it is **not cached as empty** — the next request retries.
- Optional env vars: `MUSICBRAINZ_USER_AGENT` (include contact/URL), `GENRE_MB_BUDGET`.

### Feature 4 — Decade / release-year analysis
- [x] Surface era history in the UI: new **"Era Timeline"** section on Statistics using `GET /api/stats/time-capsule/history`.
      - Newest-first; shows the latest 10 with a "Show all (N)" / "Show less" toggle.
      - Each row: date, dominant-decade chip, and a stacked era bar (segment widths from each era's `score` share).
      - History is fetched **after** the time-capsule call so the snapshot just saved is included; empty/loading/error states handled.
- [x] Weighting decision: **keep the current triple-count** — a track that appears in multiple time ranges intentionally counts multiple times as a stronger long-term signal. No `eraService` change.

### Feature 6 — Now playing
- [x] Render a progress bar using `progressMs` / `durationMs` already returned by the API.
- [x] Show a paused/ended state cleanly and avoid `Left: -1s` style bugs when polling lags.
      The bar ticks locally every 1s between 10s polls; paused state keeps the current track visible.
- [x] Handle podcast episodes (request `additional_types=track,episode`, image from `item.images` or `item.show.images`, show name instead of artist, no album).

---

## Phase 3 — Mainstream vs. underground score (Feature 5)

- [ ] Store `popularity` on `TopArtist` (model + migration).
- [ ] Populate it when fetching top artists (Spotify `/me/top/artists` returns it).
- [ ] Compute a 0–100 taste score (e.g. rank-weighted average popularity) in a new service.
- [ ] Expose via API + add a UI card with a plain-language label (mainstream / balanced / underground).
- [ ] Time ranges: compute per range, consistent with other pages.

---

## Phase 4 — Now playing / dashboard polish + Wrapped slideshow (Feature 7)

- [ ] Aggregate existing data (top artists/tracks, genres, eras, score) into slide payloads.
- [ ] Build swipeable, animated slideshow component (count-up numbers, transitions).
- [ ] Add AI-generated personalized text per slide:
  - [ ] Choose provider + add key to env (server-side only).
  - [ ] Generate text server-side, cache per user + snapshot to avoid repeat cost.
  - [ ] Graceful fallback to template text if the LLM call fails.

---

## Phase 5 — Friend comparison (Feature 8)

**Implementation steps** (one at a time; update this file after each):
1. [x] Schema: invites + friendship (consent state); cascade on snapshot children.
2. [x] Invite + friends API (token link, preview/accept/decline/list/revoke).
3. [x] Login preserves the invite link (`next` + open-redirect guard).
4. [x] Build each user's merged top-50 comparison profile from all three ranges.
5. [x] Comparison math + endpoint.
6. [x] Friends UI (invite card, accept page, comparison panel, sidebar entry).
7. [ ] Verify end-to-end with two allowlisted Spotify accounts.

**Decisions**
- Comparison uses each user's **saved** merged top 50; the friend's data is never fetched live at compare time.
- Merge: fetch 50 per range for artists and tracks, dedupe by **Spotify ID**, sum rank points across ranges (weights: short ×1.5, medium ×1.2, long ×1.0), keep the top 50 combined.
- Profile storage: `Snapshot` with `timeRange: 'comparison'`; replaced on refresh (cascade on `TopArtist`/`TopTrack` children).
- Comparison results are computed live — no persisted results table.
- Invite token: 256-bit random (`crypto.randomBytes(32).toString('base64url')`), stored as-is, 7-day expiry, one-time accept.
- Login return path: 10-minute httpOnly cookie; only relative in-app paths are accepted (rejects `//`, absolute URLs, backslashes, whitespace, control chars, and >512 chars), otherwise `/dashboard`.
- Track dedupe by Spotify ID only.
- Score: weighted Dice on saved ranks (artists 45% / tracks 35% / genres 20%); genres use cosine on broad-category proportions; components with no data are dropped and the weights renormalized; a missing profile returns `null` (never a fabricated score).
- Opening `/friends` auto-refreshes **the caller's own** top-50 profile (6 Spotify calls; guarded against React StrictMode double-invoke). It never refreshes the friend's profile — that only happens when they open the page. There is no profile card or header/manual refresh button; reloading the page re-runs the auto-refresh.
- "Score similarity" dropped: `artist.popularity` was removed for development-mode apps (Feb 2026).

- [x] Schema: invites (token, inviter, expiry), consent state, comparison results.
      `FriendInvite` + `Friendship` (migration `20261130100416_add_friend_collaboration`); results are computed live, so no results table.
- [x] Invite link + consent step (both users must opt in).
- [x] Taste compatibility score (shared artists/tracks/genres; merged across ranges).
- [x] UI for shared items and compatibility percentage.

**API surface (Step 2):** `POST/GET /api/friends/invites`, `GET /api/friends/invites/:token`, `POST /api/friends/invites/:token/accept`, `POST /api/friends/invites/:token/decline`, `GET /api/friends`, `DELETE /api/friends/:friendshipId`. Preview exposes only inviter display name/avatar (no ids or email); accepting is one-time and transactional.

**Profile API (Step 4):** `GET /api/friends/profile` (exists, `updatedAt`, counts), `POST /api/friends/profile/refresh` (fetch + merge + save). The refresh does 6 Spotify calls (3 ranges × artists/tracks, `limit=50`) and is the only place the comparison profile is built; Step 5 reads only the saved snapshot.

**Comparison API (Step 5):** `GET /api/friends/:friendshipId/comparison` — 200 with `{ friend, compatibility, breakdown, sharedArtists, sharedTracks, sharedGenres, data }`; `403` if the caller is not in the friendship; `404` if it does not exist; `compatibility: null` when either profile is missing. No Spotify calls.

**UI (Step 6):** Sidebar **Friends** → `/friends` (auto-refreshed own profile, invite link + copy, friends list, comparison with score/breakdown/shared items) and `/friends/invite/:token` (public preview, login-to-accept, accept/decline). Reuses the shared stats shell and theme; comparison has no time-range tabs because profiles are pre-merged. Opening `/friends` auto-refreshes the signed-in user's own profile; there is no profile card or header/manual refresh button — reload the page to re-run it. The comparison card's **Refresh** still re-reads the comparison from the DB, and a chevron collapses/expands the card once stats are shown (collapsed header keeps a score pill). Removing a friend opens an in-app confirmation dialog (Cancel, Escape, or backdrop click closes it).

---

## Phase 6 — Listening history & activity patterns (Feature 9)

**Feasibility caveat:** Spotify `/me/player/recently-played` returns only the last 50 plays — no past backfill.

- [ ] Schema: `Play` (userId, trackId, artist, playedAt, …) with dedupe on (userId, trackId, playedAt).
- [ ] Periodic sync job to poll recently-played and accumulate history.
- [ ] Listening clock (hours of day) derived from `playedAt`.
- [ ] Day-of-week × hour heatmap.
- [ ] Daily activity calendar (only meaningful after data accumulates).

---

## Deferred / open questions

- Deployment target & redirect URIs (login is env-driven now; update `.env` / Spotify dashboard on deploy).
- PKCE for the OAuth flow (deferred; optional for a confidential client).
- MusicBrainz has a 1 req/sec limit, so first-time genre loads are slower; consider a background warm-up job/endpoint if it becomes annoying.
- Set `MUSICBRAINZ_USER_AGENT` with real contact info (required by MusicBrainz) before any public deployment.
- LLM provider and budget for Feature 7.
- How long to retain play history (Feature 9) and privacy implications.

---

## Progress Log

| Date | Phase | What changed | Verified by |
|------|-------|--------------|-------------|
| 2026-11-23 | — | Created plan; audited codebase (5/9 features done) | code review |
| 2026-11-25 | 1 | Login fixed: token refresh + `expiresAt`, `state` check, signed cookie, removed `/session` bypass, encrypted refresh token, env-driven redirects | `tsc --noEmit`, prisma migrate, crypto round-trip test |
| 2026-11-25 | 1 | Local dev aligned to `127.0.0.1` (frontend fetches, login link, `FRONTEND_URL`, redirect URI) after `localhost`/`127.0.0.1` cookie-host mismatch | Spotify redirect URI acceptance + manual login |
| 2026-11-25 | 2 | Now playing: live progress bar (local 1s tick), paused state keeps track visible, podcast episodes handled (`additional_types=track,episode`) | `tsc` (backend/frontend); manually verified: songs, pause, progress, podcast episode |
| 2026-11-25 | 2 | Top lists: decoupled artist/track snapshots, removed cross-copy; page limit kept at 10 | `tsc --noEmit` (backend) |
| 2026-11-25 | 2 | Genres: MusicBrainz primary + Last.fm fallback, `ArtistGenreCache` (migration `20261125201710_add_artist_genre_cache`), throttling/concurrency, broad category mapping, empty state | `tsc` (backend/frontend); live pipeline test (4.9s cold → 0.7s warm) |
| 2026-11-25 | 2 | Genres: fixed "Other" dominating — expanded junk filter (decades, locations, artist-name tags, generic phrases), excluded Other from the chart, re-cleaned cached rows, retry MusicBrainz genre-list fetch | `tsc` (backend); live check: Other removed, Pop now #1 |
| 2026-11-25 | 2 | Genres page: removed artist counts and artist pills (category/percentage/bar only); unused CSS cleaned | `tsc -b` (frontend) |
| 2026-11-25 | 2 | Era analysis: added Era Timeline UI (newest-first, latest 10 + show-all toggle, stacked era bars); kept multi-range weighting by design | `tsc -b` (frontend) |
| 2026-11-30 | 5 | Step 1: added invite consent schema (`FriendInvite`, `Friendship`, `InviteStatus`) and cascade delete on `TopArtist`/`TopTrack` snapshot children; comparison results stay live (no table) | `prisma migrate dev` (`20261130100416_add_friend_collaboration`), `prisma migrate status` up to date, `tsc --noEmit` clean |
| 2026-11-30 | 5 | Step 2: invite/friends API (`/api/friends`) — 256-bit base64url tokens (7-day expiry), one-time transactional accept, preview hides ids/email, revoke on new invite, `pairKey` prevents duplicate friendships | `tsc --noEmit` clean; temporary DB integration script: 30/30 checks passed (create/preview/accept/decline/expired/self/non-member/revoke) |
| 2026-11-30 | 5 | Step 3: login preserves a safe `next` path (10-min httpOnly cookie) so invite links survive Spotify login; unsafe/absolute targets fall back to `/dashboard` | `tsc --noEmit` + `tsc -b` clean; `safeNextPath` 16/16 checks; live `Set-Cookie` check (next stored for `/stats`, cleared for `//evil.com`); full OAuth round-trip deferred to Step 6; frontend lint reports only 7 pre-existing errors in unrelated files |
| 2026-11-30 | 5 | Step 4: merged comparison profile — top 50 artists/tracks across short/medium/long, dedupe by Spotify ID, weighted rank points (short ×1.5, medium ×1.2, long ×1.0), keep top 50, genre-enrich, save as `Snapshot(timeRange='comparison')` and replace the old profile | `tsc --noEmit` clean; fixture/DB script 18/18 checks (dedupe, weighting, 50 cap, metadata, replace + cascade, status, auth); route smoke: profile GET/POST 401 unauthenticated; live Spotify fetch deferred to Step 6 |
| 2026-11-30 | 5 | Step 5: comparison math + `GET /api/friends/:friendshipId/comparison` — weighted Dice on saved ranks (artists/tracks), genre cosine, 45/35/20 blend with renormalization, shared artists/tracks/genres, `null` when a profile is missing; reads only saved profiles | `tsc --noEmit` clean; fixture + DB script 20/20 checks (identical 100, partial 85, disjoint 0, missing null, renormalization, shared ordering, 403/404/401); route smoke 401 unauthenticated |
| 2026-11-30 | 5 | Step 6: Friends UI — `/friends` (profile save/refresh, invite link + copy, friends list, score/breakdown/shared items) and `/friends/invite/:token` (public preview, login-to-accept, accept/decline); sidebar entry + shared `ApiError` helper | `tsc -b` + `npm run build` clean; lint only the 7 pre-existing unrelated errors; two-account end-to-end still pending |
| 2026-11-30 | 5 | Friends: opening `/friends` now auto-refreshes the signed-in user's own top-50 profile (GET saved status, then POST refresh; ref guard prevents React StrictMode double-run). Manual and top **Refresh** still work; friend data is untouched | `tsc -b` + `npm run build` clean; lint only the 7 pre-existing unrelated errors; live behavior pending two-account check |
| 2026-11-30 | 5 | Friends: removed the "Your comparison profile" card, the manual "Refresh my stats" button, and the extra profile-status read; page-open auto-refresh (POST only) is now the only profile trigger, with a compact header status line for refreshing/error | `tsc -b` + `npm run build` clean; lint only the 7 pre-existing unrelated errors |
| 2026-11-30 | 5 | Friends: removed the header **Refresh** button, `refreshAll`, and `reloadKey`; profile/invites/friends load once on page open (browser refresh re-runs the auto-refresh). The comparison card's DB-only **Refresh** remains | `tsc -b` + `npm run build` clean; lint only the 7 pre-existing unrelated errors |
| 2026-11-30 | 5 | Friends: added a collapse/expand chevron to the comparison card (visible when stats are shown); collapsed header keeps a compatibility score pill; selecting a friend re-expands the card | `tsc -b` + `npm run build` clean; lint only the 7 pre-existing unrelated errors |
| 2026-11-30 | 5 | Friends: replaced the native `window.confirm` with an in-app remove-friend confirmation dialog (Cancel, Escape, or backdrop click; busy state and inline error; danger button) | `tsc -b` + `npm run build` clean; lint only the 7 pre-existing unrelated errors |
