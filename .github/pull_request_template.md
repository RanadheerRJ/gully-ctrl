# Gully Ctrl — casino-style games with your friends 🎰

**Play money only, zero real-world value.** A mobile-first, installable PWA where a group of friends
joins a private room with a 5-character code and plays **Blackjack** together. Register with a
nickname and a 4-digit PIN — no email, no password. Everyone starts with 100 chips; when you run dry
you earn more from quick maths puzzles or your daily bonus. The architecture is deliberately
plugin-shaped so Teen Patti, Roulette or Ludo drop in later.

> 📖 Full setup, architecture notes and design tokens live in **[README.md](../blob/main/README.md)**.
> This PR is the description of *what was built and what was fixed*.

---

## What lands in this PR

| Phase | Shipped |
| --- | --- |
| 1 | Vite + React 19 + TS + Tailwind v4 theme, PWA (manifest, 192/512/maskable icons, iOS splash, Workbox service worker, install prompts, update toast), 5-slide first-run intro, GitHub Pages deploy |
| 2 | Supabase schema + RLS, `register`/`login` Edge Functions with HMAC-derived passwords, brute-force protection, profile with a 100-chip signup bonus through the ledger |
| 3 | Server-generated maths puzzles (3 tiers, streak bonus, hourly caps), daily bonus, append-only chip ledger |
| 4 | Rooms + lobby, 5-char codes and shareable links, seats, host controls incl. kick, host hand-off, reconnect window, realtime chat with emoji reactions |
| 5 | Server-authoritative Blackjack: 6-deck crypto shoe, 20s betting + 20s turns, hit/stand/double, 3:2 blackjack, animated felt table, rescue-puzzle flow |
| 6 | Leaderboards, lifetime stats, sounds + haptics with mute toggle, 34 unit tests, ESLint + Prettier, strict TS |

**Stack:** Vite 7 · React 19 · TypeScript (strict) · Tailwind v4 · React Router (HashRouter) ·
Framer Motion · Zustand · Supabase (Postgres + RLS + Realtime + Edge Functions).

---

## Security model — chips are server-owned

Every balance change goes through `credit_chips()` (SECURITY DEFINER), which locks the profile row,
refuses to go below **0**, and appends to `chip_transactions`. Clients have **no** write grant on
either table, and a unique `(user_id, reason, ref_id)` index makes a retried bet, a double-tapped
payout or a refreshed round **impossible to double-apply**.

Supabase installs `GRANT ALL ON ALL TABLES … TO anon, authenticated` by default. This PR replaces
that blanket grant with a minimum column-level surface
(`supabase/migrations/20261206120500_harden_grants.sql`):

- `profiles` — `SELECT` plus `UPDATE (avatar, last_seen)` **only**; `chips`, `username`, `is_admin`
  are not in the grant at all, so a direct write fails with `42501` before RLS is even consulted.
- `puzzles` — **no grant**, not even for your own rows. `answer_hash` plus the known reward would
  let anyone brute-force a small answer space offline. Rows are reachable only through
  `create_puzzle()` / `answer_puzzle()`.
- `decks` (the shoe), `game_rounds`, `round_players`, `login_attempts`, `account_locks`,
  `puzzle_rewards` — no grants, no policies. Only SECURITY DEFINER functions touch them.
- `REVOKE EXECUTE ON ALL FUNCTIONS`, then explicit `GRANT` for the ~20 client-facing RPCs.
  `credit_chips`, `bj_draw`, `bj_deal`, `bj_stand`, `bj_advance`, `bj_finish_round` stay server-side.

The hole card never leaves the database: while `dealer_hidden` is true the card is simply absent from
`bj_view()`'s JSON and the dealer total is the up-card only — verified by a unit test that renders a
face-down card in jsdom and asserts its rank never reaches the DOM.

---

## Bugs found and fixed while running the thing

Every one of these was caught by executing SQL-end-to-end or rendering the app, not by reading code.

| Bug | Impact |
| --- | --- |
| Blanket `GRANT ALL` to `anon`/`authenticated` | Puzzle answers brute-forceable offline; ledger and shoe writable-by-grant with only RLS in the way |
| `create_puzzle` / `answer_puzzle` OUT params shadowed column names | `42702 ambiguous column` on every puzzle request |
| Round seats taken from a *free seat* search | Two players both handed the same seat number → table deadlocked |
| `seat_turn` left at `1` when seat `0` bet first | The first player could never act |
| Natural blackjack never auto-stood | Table waited 20s for a hand that cannot improve |
| Late taps raised `no_active_round` | Tapping Stand as the round settled showed a scary error |
| `room_heartbeat` tripped the profile write guard | Presence failed on every beat, even solo — would have frozen the whole table's connectivity and reconnect sweep |
| `touch_last_seen` same defect | `last_seen` silently never updated |
| PWA precached `sounds/*.mp3`, files are `.wav` | All 7 sound effects missing from the offline cache (72 → 86 precached entries) |
| Silent poll failure in `BlackjackTable` | A dropped connection left a frozen-looking table with no message |

---

## Verification

Real SQL runs **as the `authenticated` role** against a live project:

- 3-player table → unique seats, turn order 0 → 1 → 2, double-down, hit, stand, dealer draw,
  payout, `net = payout − bet`
- ledger idempotency, overdraw refusal, refund on an interrupted round
- puzzle create/answer (answer never leaves the DB), daily bonus 50/24h, leaderboards, `my_stats`
- host-only kick (a non-host gets `42501`), heartbeat and `touch_last_seen` as a client
- client chip write rejected with `42501`; client read of `decks`/`game_rounds` denied

```bash
npm test     # 34 tests: aces (1 and many), soft/hard, dealer stand-on-17, payouts,
             # ledger idempotency + overdraw, PIN/username validation, app shell mounts,
             # face-down card leaks no rank
npm run lint # clean
npx tsc -b   # clean, strict
npm run build # production build + service worker
```

SQL regression suite: `supabase/tests/e2e.sql` (wrapped in `begin … rollback`).

---

## Deploy

Merging this into `main` triggers `.github/workflows/deploy.yml` → lint, typecheck, tests, build,
then publish to GitHub Pages at **https://ranadheerrj.github.io/gully-ctrl/**.

Required repository secrets (**Settings → Secrets and variables → Actions**):
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (both public by design; the service-role key is
never used in the frontend).

---

## Before you merge — two caveats

1. **The Edge Function HTTP path is unverified.** This sandbox blocks direct network to
   `*.supabase.co`, so `register`/`login` were validated by running their exact database steps
   instead of calling them over HTTP. Logic is sound (`email_confirm: true`, service-role profile
   insert and `ensure_signup_bonus` both exercised). One manual sign-up on a phone is the last
   smoke test.
2. **The deploy workflow only runs on `main`**, so GitHub Pages will build on merge, not on this PR.

## Out of scope for v1

Split and insurance — the data model already stores `hands` as an array and `doubled` per hand, so
they slot in without a migration. Chips can never be bought, sold or cashed out. 18+ · Play
responsibly.
