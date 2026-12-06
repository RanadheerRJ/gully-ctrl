# 🎰 Gully Ctrl

**Casino-style games with your friends, in private rooms. Play money only — zero real-world value.**

Gully Ctrl is a mobile-first, installable web app where a group of friends joins a room with a
5-character code and plays **Blackjack** together. You register once with a nickname and a 4-digit
PIN — no email, no password. Everyone starts with **100 chips**, and when you run dry you earn more
by solving quick maths puzzles or grabbing your daily bonus. The architecture is deliberately
plugin-shaped so Teen Patti, Roulette or Ludo can drop in later.

> 🧠 **Play money only.** Chips cannot be bought, sold or cashed out. 18+ · Play responsibly.

---

## What is inside

| Phase | Shipped |
| --- | --- |
| 1 | Vite + React + TypeScript + Tailwind v4 theme, PWA (manifest, 192/512/maskable icons, iOS splash, Workbox service worker, install prompts, update toast), 5-slide first-time intro, GitHub Pages deploy |
| 2 | Supabase schema + RLS, `register` / `login` Edge Functions with HMAC-derived passwords, brute-force protection, profile with 100-chip signup bonus via the ledger |
| 3 | Server-generated maths puzzles (3 tiers, streak bonus, hourly caps), daily bonus, append-only chip ledger |
| 4 | Rooms + lobby, 5-char codes & shareable links, seats, host controls, kick, host hand-off, 60s reconnect window, realtime chat with emoji reactions |
| 5 | Server-authoritative Blackjack: 6-deck crypto shoe, 15s betting + 9s turns, hit/stand/double, 3:2 blackjack, 3D dealer, sound on every control, house pot, rescue-puzzle flow |
| 6 | Leaderboards, lifetime stats, sounds + haptics with mute toggle, 34 tests, ESLint + Prettier, strict TS |

---

## Tech stack

- **Frontend** — Vite 7, React 19, TypeScript (strict), Tailwind CSS v4 (`@theme` tokens),
  React Router (`HashRouter` so GitHub Pages deep links work), Framer Motion, Zustand.
- **Backend** — Supabase only: Postgres (schema, RLS, all game rules as `SECURITY DEFINER`
  functions), Edge Functions (Deno) for auth + thin action wrappers, Realtime for chat/lobby.
- **PWA** — `vite-plugin-pwa` (Workbox, `prompt` update flow), generated icons + iOS splash screens.
- **Hosting** — GitHub Pages via GitHub Actions (`main` → build → deploy).

---

## Quick start (local)

```bash
npm install
cp .env.example .env      # then paste your project URL + anon key
npm run dev               # http://localhost:5173
```

Other scripts:

```bash
npm run build        # typecheck + production build (+ service worker)
npm run preview      # serve the production build
npm test             # vitest: blackjack rules + ledger invariants
npm run lint         # eslint
npm run format       # prettier
npm run icons        # regenerate PWA icons + iOS splash screens from the SVG master
```

---

## 1 · Supabase project setup

1. Create a project at [supabase.com](https://supabase.com) (any region close to your players).
2. Copy **Project URL** and the **anon/publishable key** from *Settings → API*.
3. Put them in `.env`:

   ```env
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```

### Run the migrations

Everything lives in `supabase/migrations/`, in order:

| File | What it does |
| --- | --- |
| `20261206120000_init.sql` | enums, `profiles`, `player_stats`, append-only `chip_transactions`, `rooms`, `room_players`, `room_messages`, `login_attempts`, `account_locks`, `puzzles`, `puzzle_progress`, `daily_bonuses`, `decks`, `game_rounds`, `round_players`, `credit_chips()` |
| `20261206120100_rls.sql` | RLS on every table + `is_room_member` / `is_room_host` / `shares_room_with` helpers, `room_overview` view, `room_roster()` |
| `20261206120200_puzzles.sql` | `create_puzzle()`, `answer_puzzle()`, `claim_daily_bonus()`, `record_round_stats()`, leaderboards, `my_stats()` |
| `20261206120300_rooms.sql` | `create_room()`, `join_room()`, `leave_room()`, `kick_player()`, `room_heartbeat()`, `start_game()`, chat rate limit |
| `20261206120400_blackjack.sql` | the whole Blackjack engine: `bj_draw`, `bj_deal`, `bj_action`, `bj_finish_round`, `bj_tick`, `bj_view`, `my_rounds` |
| `20261206120500_harden_grants.sql` | replaces Supabase's blanket `GRANT ALL … TO anon, authenticated` with a minimum column-level surface (see *Chips are server-owned* below) |

Apply them either with the CLI:

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push
```

…or paste each file into the SQL editor. Both are idempotent (`create ... if not exists`,
`create or replace`).

### Edge Function secret (required)

The 4-digit PIN is never used as a password. The real Supabase password is
`HMAC-SHA256(PIN_SECRET, "username:pin")`, so the server secret must be set:

```bash
npx supabase secrets set PIN_SECRET="$(openssl rand -hex 32)"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

### Deploy the Edge Functions

```bash
npx supabase functions deploy register login puzzle-new puzzle-answer daily-bonus blackjack-action
```

All six run with `verify_jwt = false` because they do their own JWT checks
(`register`/`login` are public by design; the rest validate the caller before touching data).

#### ⚠️ Deploying through the management API / dashboard

The Supabase **CLI bundles** a function directory before upload, so the shared
`../_shared/cors.ts` import works. The **management API and dashboard editor upload
exactly one file** — a relative import there makes the function crash at boot with
*"Function failed to start (please check logs)"*. This bit us in production.

For those paths, upload a self-contained bundle instead:

```bash
npm run functions:bundle        # writes .functions-build/<name>.ts (helpers inlined)
```

`npm run functions:check` (run in CI) verifies every function still bundles cleanly.

### Auth settings

*Settings → Authentication → Providers → Email*: keep **Email** enabled and turn **Confirm email**
off (accounts use the synthetic address `username@gullyctrl.local`; there is no mailbox).

---

## 2 · GitHub Pages deployment

1. Push to `main`. The workflow in `.github/workflows/deploy.yml` runs lint → typecheck → tests →
   build → deploy.
2. **Settings → Secrets and variables → Actions** → add:

   | Secret | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | the anon/publishable key |

3. **Settings → Pages → Source** → **GitHub Actions**.
4. Open `https://<user>.github.io/gully-ctrl/`.

`vite.config.ts` derives `base` (`/gully-ctrl/` for production builds, `/` for dev) and feeds the
same value into the manifest's `start_url`/`scope` and the service-worker navigation fallback. The
workflow also copies `index.html` to `404.html` so deep links such as `/#/room/ABCDE` always load.

> The repo name is the only thing to change if you fork this: update `REPO_NAME` in
> `vite.config.ts`.

---

## 3 · Architecture & security model

### Chips are server-owned

- Every balance change goes through `credit_chips(user, amount, reason, ref)` — a
  `SECURITY DEFINER` function that locks the profile row, refuses to go below **0**, and appends a
  row to `chip_transactions`. Clients have **no** insert/update/delete rights on either table and
  `chip_transactions` rejects UPDATE/DELETE outright.
- `(user_id, reason, ref_id)` is uniquely indexed, so a retried bet, a double-clicked payout or a
  refreshed round **can never double-apply**. Bet refs are `round:<id>:<user>:bet`, payouts are
  `round:<id>:<user>:payout`.
- `profiles.chips` can only be written by the ledger: RLS restricts the client to `avatar` and
  `last_seen`, and a trigger rejects any client attempt to touch `chips`, `username` or `is_admin`.

### RLS at a glance

Row-level security is only half the story: Supabase installs `GRANT ALL ON ALL TABLES … TO anon,
authenticated` by default, and that grant decides which *columns* and *verbs* are reachable at all.
`20261206120500_harden_grants.sql` revokes the blanket grants and rebuilds the surface column by
column, so the table below is enforced twice — **grants** (hard, fails with `42501`) and **RLS**
(row filter). Column-level grants matter for `profiles` in particular: `chips`, `username` and
`is_admin` are simply not in the `UPDATE` grant.

| Table | Client surface (grant **and** policy) |
| --- | --- |
| `profiles` | `select` (self / room-mates / public-room players); `update (avatar, last_seen)` only |
| `chip_transactions` | `select` own rows. No insert/update/delete at all — the append-only trigger is a second line of defence |
| `player_stats`, `puzzle_progress`, `daily_bonuses` | `select` own rows |
| `puzzles` | **nothing** — the `answer_hash` plus the known reward would allow offline brute force of a small answer space. Rows are only reachable through `create_puzzle()` / `answer_puzzle()`; history comes from the ledger |
| `rooms` | `select` public rooms or rooms you're in; `update (name, max_players, min_bet, max_bet, is_private)` for the host |
| `room_players` | `select` for members; `update (is_ready)` only — seats, host hand-off and presence are server-driven |
| `room_messages` | `select` for members; `insert (room_id, user_id, body)`, rate-limited by trigger |
| `room_overview` | `select` (view: public, non-closed rooms with player counts) |
| `decks`, `game_rounds`, `round_players`, `login_attempts`, `account_locks`, `puzzle_rewards`, `app_secrets` | **no grants, no policies** — only `SECURITY DEFINER` functions / the service role |

Function execution is enumerated too: `REVOKE EXECUTE ON ALL FUNCTIONS` followed by explicit
`GRANT … TO authenticated` for the 20-odd client-facing RPCs. `credit_chips`, `bj_draw`, `bj_deal`,
`bj_stand`, `bj_advance`, `bj_finish_round` and `secret` are service-side only.

### Blackjack integrity

- The shoe (`decks`) is shuffled by Postgres with `gen_random_uuid()` ordering and reshuffled at
  75% penetration. No client can read it.
- `bj_view()` is the only read path. While `dealer_hidden` is true the hole card is simply absent
  from the JSON, and the dealer total is the up-card only.
- Timers are database deadlines: any member's poll/action calls `bj_tick()`, which deals, auto-stands
  on timeout, runs the dealer and settles. A backgrounded tab cannot stall a table.
- Standing and "settled" are separate flags (`acted` / `settled`) so a player who stands is still
  paid out — covered by `supabase/tests/e2e.sql`.
- A natural blackjack auto-stands during the deal, so the table never waits 9s for someone who
  cannot improve their hand. Late taps (a stand that lands after the round settled, a double-tap on
  *Hit*) are **no-ops**, not errors.
- Round seats are taken from the player's **room** seat. (Two players both asking for "a free
  seat" independently is how tables used to deadlock on a shared seat number.)
- Interrupted rounds are refunded (`bj_cancel_round`), so a crash cannot swallow a bet.

### Table pacing, the house pot, and empty rooms

- **Clocks:** 15s to bet, **9s to act** (`bj_ensure_round`, `bj_advance`, `bj_deal`). Nine seconds
  is deliberately under ten — casino tables run 5–10s clocks, and a 20s clock meant one distracted
  player froze three others. The client also keeps a local watchdog: if the poll cannot reach the
  server mid-turn it stands for you after ~7s rather than hanging.
- **Dealer pacing:** the dealer draws **one card per `bj_dealer_step`**, each call stamped with
  `dealer_paused_at`; `bj_tick` advances it every ~750ms. That gives the table a card → beat → card
  rhythm with a sound per card, while every decision still lives in Postgres. Drawing the whole hand
  in one transaction (the old behaviour) looked like the dealer teleported to 21.
- **Clock skew:** `bj_view` returns `server_time`; the client measures every deadline against the
  server's clock, so a phone that is a minute fast cannot auto-stand on arrival.
- **House pot:** every chip lost to the house is banked in `casino_vault` and logged in
  `casino_ledger` — busts and losses only, refunds never. `casino_pot()` / `casino_pot_feed()` are
  readable by any signed-in player and surfaced at `/pot` and in the lobby header. For reference, a
  real casino's rake is ~5% in poker and 2–15% by game; this is a transparent play-money number.
- **Empty rooms close themselves after 2 minutes.** `sweep_rooms()` (called by the lobby) and
  `room_sweep()` (called by the table's heartbeat) close any room with no seated activity for two
  minutes, refunding live bets first. Before this, an abandoned table stayed "open" in the lobby
  forever.

### Auth & brute-force protection

- Register: username `^[A-Za-z0-9_]{3,16}$`, 4-digit PIN, synthetic email
  `username@gullyctrl.local`, password derived server-side with `PIN_SECRET`.
- Login: rate-limited per IP and per username, every attempt logged in `login_attempts`, and **5
  wrong PINs lock the account for 15 minutes** (`account_locks`). Errors never reveal whether the
  username exists.
- Profile/PIN input is validated again on the client for instant feedback
  (`src/lib/validation.ts`).

### Puzzles

`create_puzzle(difficulty)` builds the question *and* computes the answer inside Postgres, storing
only `sha256(pepper || id || answer)`. The answer never reaches the client (`puzzles.answer_hash` is
the only answer-ish column exposed, and it's salted with a table no role can read). Each puzzle is
single-use and expires in 18–25 seconds. Rewards: Easy 10 / Medium 25 / Hard 50, +10% per correct
answer in a row (cap +50%), max 30 rewarded puzzles per hour, 1.2s cooldown.

---

## 4 · Extending with a new game

A game is one folder on each side plus a registry entry:

```
src/games/<id>/plugin.ts        → GamePlugin { id, name, emoji, blurb, table: () => import(...) }
src/games/<id>/<Table>.tsx      → receives { roomId }, renders from the server view
src/games/registry.ts           → add it to GAME_REGISTRY
supabase/functions/_shared/…    → optional shared rules module
supabase/migrations/*.sql       → the server-side rules + a <game>_view() read model
```

`rooms.game_type` stores the id and `rooms.game_state jsonb` is free for per-game metadata, so the
rooms/lobby/chat layer needs no changes.

---

## 5 · Project layout

```
src/
  components/     Button, Card, ChipStack, PlayingCard, Modal, Toast/Confetti, Avatar, Wordmark,
                  BottomNav, InstallCard, Intro, OfflineBanner
  games/
    types.ts      GamePlugin + TableProps interface
    registry.ts   the plugin registry
    blackjack/    BlackjackTable.tsx + plugin.ts
  lib/            supabase client, sounds, install prompts, PWA registration, validation,
                  blackjack rules mirror, ledger mirror, storage helpers
  screens/        Home, Register, Login, Lobby, Room, Earn, Profile, Leaderboard, HowToPlay
  store/          auth, room, prefs (Zustand)
  styles/         Tailwind v4 theme + design tokens ("Gully meets Casino")
supabase/
  migrations/     schema, RLS, puzzles, rooms, blackjack engine
  functions/      register, login, puzzle-new, puzzle-answer, daily-bonus, blackjack-action
  tests/          e2e.sql — SQL-level checks for ledger, puzzles and a full blackjack round
public/           icons, splash screens, generated sound effects, favicon
scripts/          generate-icons.mjs (SVG master → every PNG size)
```

## 6 · Design system

Tokens live in `src/styles/index.css` under `@theme`, so they are available as normal Tailwind
utilities (`bg-midnight`, `text-gold`, `felt-surface`, `font-num`, …).

| Role | Token | Hex |
| --- | --- | --- |
| Background | `midnight` | `#120F1C` |
| Surface | `night` | `#1E1A2E` |
| Felt | `felt` / `felt-light` | `#0B4D3A` / `#13694F` |
| Primary | `gold` | `#F5B335` |
| Secondary | `marigold` | `#FF7A1A` |
| Lose | `chilli` | `#E63946` |
| Win | `mint` | `#2EC4A0` |
| Special | `bubblegum` | `#E64A9B` |
| Text | `cream` / `dusty` | `#FFF4DC` / `#B9AE98` |

Chips: 10 cream, 50 marigold, 100 chilli, 500 felt green, 1000 bubblegum, 5000 gold.
Fonts: Bungee (display), Poppins (body), Space Mono (numbers) — self-hosted via `@fontsource`, so
they load offline.

---

## 7 · Testing checklist

```bash
npm test          # 34 tests
npm run lint
npx tsc -b
```

Unit tests cover hand values with one and several aces, soft/hard detection, dealer stand-on-all-17s,
every payout branch, ledger idempotency + overdraw, PIN/username validation, that a face-down card
never leaks its rank into the DOM, and that the app shell mounts under jsdom.

The SQL engine has its own assertions in `supabase/tests/e2e.sql` — run it against a scratch branch
to verify the ledger, puzzles, daily bonus and a complete blackjack round (bet → deal → stand →
payout) without touching production data.

Manual smoke test: register two accounts on two phones → create a room on one → join with the code
on the other → start → bet → hit/stand → see the result banner → send a chat emoji → let a balance
drop below the table minimum and check the rescue puzzle appears.

---

## 8 · Notes & limits

- **Split and insurance** are intentionally out of scope for v1; the data model already stores
  `round_players.hands` as an array and `doubled` per hand, so they slot in without a migration.
- The free Supabase tier sleeps after inactivity — the first request after a break may take a
  second. The offline screen and the update toast keep that from feeling broken.
- Realtime is used for chat and lobby refresh. Table state is polled from `bj_view()` every ~2s,
  which keeps the authoritative timers honest even on flaky mobile networks.
- Sound effects in `public/sounds` are generated WAVs (royalty-free, tiny) and are precached by the
  service worker.
