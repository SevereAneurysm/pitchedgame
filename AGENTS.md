You are writing a Devvit web application that will be executed on Reddit.com.

## Tech Stack

- **Frontend**: React 19, Tailwind CSS 4, Vite, Tone.js (the piano), the Web Audio API (plucked strings), tonal (note spelling)
- **Backend**: Devvit Web serverless environment, Hono, Redis via `@devvit/web/server`
- **Communication**: plain `fetch` to JSON endpoints under `/api` (see `src/client/lib/api.ts`); request and response types live in `src/shared/api.ts`
- **Tooling**: Node 24.18.0 (see `.nvmrc`), TypeScript, ESLint, Prettier, Node's built-in test runner

## Layout & Architecture

- `/src/server`: **Backend Code**. This runs in a secure, serverless environment.
  - `index.ts`: Main server entry point (Hono app).
  - `routes/`: thin Hono routes. `api.ts` (game API), `menu.ts`, `scheduler.ts`, `triggers.ts` (each mapped in `devvit.json`).
  - `core/`: the logic. `play.ts` (Memory, Tuning, comments, Zen), `guests.ts` (logged-out players, and what happens when they log in), `store.ts` (every Redis key and user data), `lock.ts` (one request at a time), `deleteData.ts` (a player deleting their own data), `leaderboard.ts`, `reminders.ts` (daily push notifications), `posts.ts` (daily posts, pinning, the scores comment), `launch.ts` (preview or live data), `kv.ts` (the Redis type), `devvit.ts` (wires the real `redis`/`reddit`/`settings`/`context`).
  - Core code takes a `Kv` (or other dependencies) as an argument instead of importing `redis` or `reddit`, so it can be unit-tested. Only routes and `core/devvit.ts` import from `@devvit/web/server`.
  - Don't use `redis.global`: Reddit refuses it unless it has approved the app for it, and the test kit doesn't show that. Players and scores belong to each subreddit. What must match everywhere comes from app settings: `launchDate` (the number) and `puzzleSecret` (the puzzles).
  - Players and scores go through `stores` from `core/devvit.ts`, picked with `storeFor`. Before the launch date, they go under `preview:` and never count.
  - Anything that reads a value, changes it and writes it back does so inside `withLock`, and has to be safe to send twice: the browser retries. `recordGame` counts each game once, however often it's called. `tests/flaky.test.ts` checks this with random Redis failures.
  - Logged-out players are a `DailyCtx` with `guest: true`. Nothing they do may reach a user record or a leaderboard until `adoptGuestGames` moves it to their account.
  - "Delete my data" has to remove everything about a player, so whatever you store about one, add it to `forgetUser` in `store.ts`. Anything that could still be writing it needs a lock that `deletePlayer` takes. `tests/deleteData.test.ts` checks both. The only thing left is `keys.closed`, for two days, or deleting would give people a second go at a puzzle.
  - By score, `zRange` returns at most 1,000 members unless you pass a `limit`.
  - Push notifications need Reddit's approval, wording included, so everything about them sits behind the `reminders` app setting. Check with a human before changing `REMINDER_TITLE` or `REMINDER_BODY`.
  - Score-only comments must reply to the pinned scores comment, and joining or commenting must stay optional and separate (Devvit review rules).
  - `tests/`: unit tests. `fakeKv.ts` is an in-memory Redis for server tests.
- `/src/client`: **Frontend Code**. This is executed inside of an iFrame on reddit.com
  - To add an entrypoint, create a HTML file and add to the mapping inside of `devvit.json`
  - Entrypoints:
    - `game.html`: The main React entry point (Expanded View).
    - `splash.html`: The initial React entry point (Inline View). This will be shown in the reddit.com feed. Please keep it fast and keep heavy dependencies inside of `game.html`
  - `game.tsx` and `splash.tsx` only ask the server (`lib/init.ts`) and then import the screen, so the answer and the code load side by side. Don't import React or a screen in them directly. The `preload` plugin in `vite.config.ts` tells the browser about those imports up front.
  - The loading screen is written twice: in `App.tsx`, and in `game.html` so it shows before any code has loaded. Keep them the same.
- `/src/shared`: **Shared Code**. Code to share between the client and server: Memory and Zen's rules (`game.ts`), melodies (`melody.ts`), Tuning's rules (`tuning.ts`) and pitch maths (`pitch.ts`), puzzle dates (`daily.ts`), streaks (`streak.ts`), leaderboard order (`ranking.ts`), what a finished game suggests next (`nextStep.ts`), when to send reminders (`reminders.ts`), the timing of the animations in the help and the feed (`demo.ts`). Keep it pure (no Devvit or browser imports).

## The two daily games

- A `Mode` is `'memory'` or `'tuning'`. Both share one post, one puzzle number, the streak and lifetime points. Attempts, results and leaderboards are kept per mode (see `keys` in `store.ts`).
- Each game is worth up to 2,000 points, so keep their top scores equal.
- Leaderboards rank by points, then time. Both are packed into one Redis score, so read them with `readRankScore`.
- A shared score line must never give the puzzle away: no instrument, tuning, key or notes.
- A finished game has one main (orange) button, chosen by `nextStep`. Keep every other button on that screen quiet.
- Practice (`PracticeMemory`, `PracticeTuning`) runs in the browser and never calls the server.
- Tuning measures error in cents, never Hz, so every string is equally fair. The server keeps its clock.
- `components/Instrument.tsx` draws the instruments as hand-written SVG. Keep them flat: one colour, one highlight and one shadow per part.
- The animations (`Demo.tsx` in the help, `FeedShow.tsx` in the feed) never show a real puzzle or name a real instrument. Each frame comes from `shared/demo.ts`, and people with animations turned off get still pictures.

## Wording

- Write like you'd say it to a friend: short sentences, plain words, contractions. Say what to do, not how the app works.
- "Practise" is the verb, "practice" the noun (Australian spelling).

## Policies and licences

- `PRIVACY.md` and `TERMS.md` are shown in the game as they are (`src/client/components/About.tsx`), so write them in the simple Markdown that `src/shared/markdown.ts` reads. If you change what `store.ts` keeps, or for how long, update `PRIVACY.md` and its date.
- `licenses.json` (every bundled library with its licence) is made by the build. Don't write it by hand.

## Frontend

### Rules

- Instead of `window.location` or `window.assign`, use `navigateTo` from `@devvit/web/client`

### Limitations

- `window.alert`: Use `showToast` or `showForm` from `@devvit/web/client`
- File downloads: Use clipboard API with `showToast` to confirm
- Geolocation, camera, microphone, and notifications web APIs: No alternatives
- Inline script tags inside of `html` files: Use a script tag and separate js/ts file

## Commands

Run all five before every push:

- `npm ci`: Install dependencies
- `npm run test:types`: Check TypeScript types (`tsc --build`)
- `npm run lint`: Run ESLint
- `npm run test:unit`: Run every `src/**/*.test.ts` with Node's test runner
- `npm run build`: Build client and server with Vite

To run one test file: `node --experimental-strip-types --no-warnings=ExperimentalWarning --test src/server/tests/rules.test.ts`.
`npm run dev` playtests on the subreddit under `dev.subreddit` in `devvit.json`, which the first `npx devvit upload` fills in. `deploy`, `launch` and `login` touch Reddit; only a human should run them.

## Code Style

- Prefer type aliases over interfaces when writing typescript
- Prefer named exports over default exports
- Never cast typescript types
- Format with Prettier (`npm run prettier`)
- Import with explicit `.ts` extensions in server, shared and test code (the test runner needs them)

## Global Rules

- You may find code that references blocks or `@devvit/public-api` while building a feature. Do NOT use this code as this project is configured to use Devvit web only.
- Whenever you add an endpoint for a new menu item action, ensure that you've added the corresponding mapping to `devvit.json` so that it is properly registered

Docs: https://developers.reddit.com/docs/llms.txt.
