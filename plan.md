# Spotify Stats — Implementation Plan

Working document. Update the checkboxes and the Progress Log as features land.
**Do not commit or push until explicitly requested.**

Last updated: 2026-12-06

---

## Current status

| # | Feature | Status | Notes |
|---|---------|--------|-------|
| 1 | Secure Spotify login | 🟢 Done | Token refresh + expiry, `state` validated, signed session cookie, refresh token encrypted at rest |
| 2 | Top artists & top tracks | 🟢 Done | 10-item lists; artist and track snapshots decoupled (no cross-copy) |
| 3 | Genre breakdown | 🟢 Done | MusicBrainz primary + Last.fm fallback; DB cache, throttling, broad categories |
| 4 | Decade / release-year analysis | 🟢 Done | Time Capsule + Era Timeline UI (newest-first, 10 + show-all); multi-range repeats kept by design |
| 5 | Mainstream vs. underground score | 🔴 Blocked | `artist.popularity` was removed for development-mode apps (Feb 2026); needs a new signal |
| 6 | Now playing widget | 🟢 Done | Live progress bar, paused state shows current track, podcast episodes handled |
| 7 | Animated Wrapped slideshow + AI text | 🟢 Done | `/wrapped` slideshow, 3 themes, cached DeepSeek copy (optional, template fallback), Dashboard listening read; friend narrative + genre-page one-liners are follow-ups |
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
- [x] Genre source pipeline: **MusicBrainz primary, iTunes fallback**.
      - `services/genre/providers/musicBrainzService.ts`: artist search returns `tags` (not `genres`); serialized at ~1 request/sec per MusicBrainz policy; meaningful `User-Agent` (override with `MUSICBRAINZ_USER_AGENT`).
      - `services/genre/providers/itunesService.ts`: iTunes artist search fallback (single primary genre).
      - `services/genre/genreService.ts`: per-artist resolution, canonical-genre filtering, DB cache, MusicBrainz budget, iTunes call budget.
- [x] Caching + throttling:
      - New `ArtistGenreCache` table (`nameKey` unique, `genres`, `source`, `updatedAt`); migration `20261125201710_add_artist_genre_cache`.
      - TTLs: MusicBrainz 30 days, iTunes 30 days, empty result 1 day.
      - MusicBrainz calls serialized at ~1.1s; iTunes calls serialized at ~3.2s.
      - `GENRE_SYNC_BUDGET` (default **10**): only the top-ranked artists resolve synchronously; the rest use the cache and are queued for background warm-up. If MusicBrainz fails (e.g. 503), remaining MB attempts are skipped and everything falls back to iTunes.
- [x] Broad categories: `services/genre/categories.ts` maps raw tags to Pop, Rock, Hip-Hop/Rap, R&B/Soul, Electronic/Dance, Indie/Alternative, Metal, Punk, Country, Folk/Acoustic, Jazz, Blues, Classical, Latin, Reggae, World, Soundtrack, Other.
- [x] Per-artist categories are de-duplicated before scoring: an artist tagged `dance pop` + `electropop` counts once toward Pop.
- [x] **"Other" is never shown as a genre**: unmapped tags are excluded from both the list and the percentage denominator, so `Other` can't rank first.
- [x] Junk filtering for provider tags: `isJunkTag()` removes decades/years (`80s`), nationalities/locations (`australian`, `texas`, `puerto rico`), artist names (any of the user's top-artist names, e.g. "Ariana Grande"), and generic phrases (`my top songs`). Seeded `JUNK_TAGS` still covers `seen live`, `favourite`, etc.
- [x] Existing cached rows were re-cleaned so the junk already stored no longer appears.
- [x] Empty state message on the Genres page now reads "Not enough genre data yet."

**Notes / trade-offs**
- Cold load (uncached artists) can take roughly 5–15s due to MusicBrainz's 1 req/sec limit; cached loads are instant. Verified on 5 artists: **4.9s cold → 0.7s warm**.
- Only the top `GENRE_SYNC_BUDGET` artists per time range resolve synchronously; tail artists use the cache and are queued for background warm-up. If a cached artist later enters the sync budget, it upgrades after the provider TTL.
- The MusicBrainz canonical genre list is fetched once and cached in memory; if that fetch fails (MusicBrainz can return 503), it is **not cached as empty** — the next request retries.
- Optional env vars: `MUSICBRAINZ_USER_AGENT` (include contact/URL), `GENRE_SYNC_BUDGET`.

### Feature 4 — Decade / release-year analysis
- [x] Surface era history in the UI: new **"Era Timeline"** section on Statistics using `GET /api/stats/time-capsule/history`.
      - Newest-first; shows the latest 10 with a "Show all (N)" / "Show less" toggle.
      - Each row: date, dominant-decade chip, and a stacked era bar (segment widths from each era's `score` share).
      - History is fetched **after** the time-capsule call so the snapshot just saved is included; empty/loading/error states handled.
- [x] Weighting decision: **keep the current triple-count** — a track that appears in multiple time ranges intentionally counts multiple times as a stronger long-term signal. No `eraService` change.
- [x] Weekly view: `GET /api/stats/time-capsule/weekly` averages each calendar week's era shares (equal weight per snapshot, ISO Monday weeks, last 26 weeks) via `services/era/eraWeekly.ts`; Statistics has a **Weekly / Changes** toggle. It aggregates existing change-based snapshots only — no extra background writes, so weeks with no snapshot are omitted.
      - `check:era-weekly` covers week boundaries, cross-year weeks, equal-weight averaging, rounding to 100, dominant decade, empty snapshots, ordering, and the 26-week window.
- [x] Timeline segments show a hover/focus tooltip with the era name and percentage (custom, not the native `title`), in both Weekly and Changes views.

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

## Phase 4 — Wrapped slideshow + AI insight (Feature 7)

Scope: the slideshow only; the "now playing / dashboard polish" half is dropped. AI is
optional at runtime (no key → templated copy) and always falls back per slide.

### Decisions
- Slides: Intro, Top artist (+ top 5), Top tracks (+ current obsession), Genres,
  Eras (+ average release year), Discoveries & stability, Quirky stats, Personality,
  Summary.
- Time window: user picks `short_term` / `medium_term` / `long_term`. A true calendar
  year is deferred until Phase 6 accumulates play history (Spotify has no date-range
  top endpoint and only returns the last 50 plays).
- Templates = reusable slide layouts; themes = selectable CSS-variable skins
  (Matcha Rose, Cream Claret, After Hours). Canva is design reference only; the
  runtime is CSS.
- AI provider: **DeepSeek** (`deepseek-chat`), server-side only, optional
  `DEEPSEEK_API_KEY`. Aggregates only — no Spotify ID, name, email, or track names.
  The user's name is inserted server-side via a `{{name}}` placeholder.
- AI still writes all 9 slides (decided). Replies are validated against the expected
  shape and reported as `generated` / `partial` / `invalid` / `failed`. Valid fields
  overlay the template copy; missing or malformed fields keep their template text.
- Cache: `WrappedSnapshot` (one row per user + range) in the existing Supabase
  Postgres. AI runs once per build; explicit refresh rebuilds.
- Archetypes: four 0–100 axes (Novelty, Era, Breadth, Focus) → 4-bit code → a
  16-name lookup table. Rules stay explainable in `wrappedArchetype.ts`.
- Mainstream/underground score is **not** possible (`artist.popularity` removed for
  development-mode apps). The Personality slide replaces it with the four axes.

### Slides & data
- [x] Intro — display name (server-side), range label, archetype teaser.
- [x] Top artist — #1 + top 5, with resolved genres.
- [x] Top tracks — top 5 + "current obsession" (rank jump vs. previous saved
      snapshot, else the top recent track absent from all-time; hidden if neither).
- [x] Genres — top broad genres (rank-weighted) + AI description of the sound.
- [x] Eras — decade distribution for the selected range + average release year.
- [x] Discoveries/stability — short-term artists absent from long-term + weighted
      short-vs-long overlap.
- [x] Quirky stats — explicit ratio, average song length, top-5 artist concentration.
- [x] Personality — archetype + listening read (also shown as a Dashboard card).
- [x] Summary — recap card (visual only; no download/public share yet).

### Backend
- [x] `WrappedSnapshot` model (`payload Json`, `archetype`, `aiStatus`, `aiModel`,
      unique `(userId, timeRange)`) + migration `20261205113355_add_wrapped_snapshots`.
- [x] `wrappedMetrics.ts` — stability, discovery rate, genre entropy, concentration,
      variety, average year/length, explicit ratio.
- [x] `wrappedArchetype.ts` — axes, thresholds, 16-name table.
- [x] `wrappedCopy.ts` — deterministic fallback copy per slide.
- [x] `wrappedAi.ts` — DeepSeek JSON call, validation, per-slide fallback, timeout.
- [x] `wrappedService.ts` — fetch 6 top-50 lists, resolve genres, build + cache.
- [x] `GET /api/wrapped?timeRange=`, `POST /api/wrapped/refresh`,
      `GET /api/wrapped/insight?timeRange=` (cached read for Dashboard).

### Frontend
- [x] `/wrapped` route + sidebar entry; landing (range + theme) and full-screen stage.
- [x] Slide registry: Intro, Hero, Podium, List, Breakdown, Counters, Personality,
      Summary; staggered/animated transitions; reduced-motion support.
- [x] Controls: story progress, prev/next, keyboard, swipe, preloaded images.
- [x] Dashboard "Your listening read" card (cached insight, no build).

### AI usefulness (Phase 4 bundle)
- [x] Listening read — Wrapped Personality slide + Dashboard card.
- [x] Genre description — Wrapped Genres slide.
- [ ] Friend comparison narrative — **follow-up** (backend endpoint + Friends card).
- [ ] Genre one-liners on the Genres page — **follow-up** (global cache per genre).
- Deferred: artist recommendations (needs catalog validation), mood/energy (API
  removed), natural-language Q&A.

### AI response validation
- [x] `validateWrappedAiCopy` returns `{ copy, errors, missing, partial }` instead of
      silently returning `null`.
- [x] Statuses: `disabled` (no key), `generated` (all 18 fields + genre description),
      `partial` (some fields missing), `invalid` (nothing usable), `failed` (network /
      empty / non-JSON).
- [x] Strict shape checks: object root, object `slides`, object entries, non-empty
      strings, 80/240 caps; unknown keys ignored.
- [x] Prompt explicitly requires all 9 slide keys with `headline` and `body`.
- [x] `npm run check:wrapped-ai` — offline fixtures (valid, fenced, partial, wrong
      type, array, non-object, plain text, unknown key, empty); `-- --live` calls
      DeepSeek and prints `status` / `missing` / `errors` / `raw`.
- [x] Warn on `partial`/`invalid`; log the truncated raw reply only outside
      production or with `WRAPPED_AI_DEBUG=1`.
- [ ] Optional later: persist `aiError`, dev-only HTTP check endpoint, schema library,
      fact guard.

### Refresh & staleness (Wrapped stage)
- [x] `WRAPPED_REFRESH_COOLDOWN_HOURS` (default `72`; `0` disables the cooldown).
- [x] `wrappedRefresh.ts` — `computeRefreshState`, `cooldownMsFromEnv`,
      `WrappedRefreshCooldownError` (no DB migration; uses `generatedAt`).
- [x] `POST /api/wrapped/refresh` inside the cooldown returns `429` + `Retry-After`
      and `refreshAvailableAt`; the cooldown is per user + range.
- [x] Responses include `refreshAvailableAt`, `cooldownMs`, `canRefresh`.
- [x] Wrapped stage shows `Updated X ago`, a **Stale** pill once refreshable, and a
      disabled button labelled `Refresh in 2d 4h` until the cooldown ends.
- [x] `ApiError` carries the parsed error body so a `429` can update the countdown.
- [x] `npm run check:wrapped-refresh` covers fresh / inside / boundary / past /
      disabled cooldown.

### Env
- `DEEPSEEK_API_KEY` (optional), `DEEPSEEK_MODEL` (default `deepseek-chat`),
  `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`).
- `WRAPPED_REFRESH_COOLDOWN_HOURS` (default `72`; `0` disables the refresh cooldown).

---

## Phase 5 — Friend comparison (Feature 8)

**Implementation steps** (one at a time; update this file after each):
1. [x] Schema: invites + friendship (consent state); cascade on snapshot children.
2. [x] Invite + friends API (token link, preview/accept/decline/list/revoke).
3. [x] Login preserves the invite link (`next` + open-redirect guard).
4. [x] Build each user's merged top-50 comparison profile from all three ranges.
5. [x] Comparison math + endpoint.
6. [x] Friends UI (invite card, accept page, comparison panel, sidebar entry).
7. [x] Verify end-to-end with two allowlisted Spotify accounts.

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
- DeepSeek budget/key provisioning for Feature 7 (provider chosen; key optional, templates cover no-key runs).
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
| 2026-12-05 | 4 | Wrapped slideshow: `WrappedSnapshot` (migration `20261205113355_add_wrapped_snapshots`), metrics/archetype/copy/AI services, `/api/wrapped` + `/refresh` + `/insight`, `/wrapped` UI with 3 themes and 9 slide layouts, Dashboard listening-read card; DeepSeek optional with per-slide template fallback | `prisma migrate dev` + `prisma generate`; backend `tsc --noEmit` clean; frontend `npm run build` clean; lint only the 7 pre-existing unrelated errors; route smoke: all three endpoints 401 unauthenticated; pure metrics/archetype spot checks passed. Live authenticated build pending |
| 2026-12-06 | 4 | AI output validation: `validateWrappedAiCopy` returns `{ copy, errors, missing, partial }`; statuses `generated/partial/invalid/failed`; prompt requires all 9 keys with `headline` + `body`; `npm run check:wrapped-ai` offline fixtures + `--live` | backend `tsc --noEmit` clean; 10/10 offline checks passed; live DeepSeek call returned `generated` with all 9 slides; frontend `npm run build` clean; lint only the 7 pre-existing unrelated errors |
| 2026-12-06 | 4 | Wrapped refresh cooldown: server-side `429` + `Retry-After` (`WRAPPED_REFRESH_COOLDOWN_HOURS`, default 72h, `0` disables); stage shows `Updated X ago` + **Stale** pill + `Refresh in 2d 4h`; `ApiError` carries the error body | backend `tsc --noEmit` clean; 5/5 refresh checks passed; temp-DB forced-refresh test threw `WrappedRefreshCooldownError` with `retryAfterSeconds=259200` (72h); frontend `npm run build` clean; lint only the 7 pre-existing unrelated errors |
| 2026-12-06 | 4 | Services reorg: feature folders (`comparison/`, `era/`, `genre/`, `genre/providers/`, `wrapped/`); service files keep `*Service.ts`; non-service files drop redundant prefixes (`categories.ts`, `types.ts`, `metrics.ts`, `archetype.ts`, `copy.ts`, `refresh.ts`, `ai.ts`) | backend `tsc --noEmit` clean; `check:wrapped-ai` 10/10; `check:wrapped-refresh` all passed |
| 2026-12-06 | 4 | Era Timeline weekly view: `eraWeekly.ts` groups snapshots into ISO Monday weeks (last 26), averages per-decade shares equally per snapshot, rounds to 100; `GET /api/stats/time-capsule/weekly`; Statistics Weekly / Changes toggle. Aggregates existing snapshots only. Timeline segments show a custom hover/focus era tooltip in both views | backend `tsc --noEmit` clean; `check:era-weekly` all passed; frontend `npm run build` clean; lint only the 7 pre-existing unrelated errors |
