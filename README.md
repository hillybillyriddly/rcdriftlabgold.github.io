# Drift Lab Creator Kit v3 — shared monthly competition, gold cars, styles, key egg

## How the season works (as built)
1. **Track of the month** — same track for everyone (`tracks[(year*12+month) % n]`, UTC).
2. **All month long** every player's runs on that track go into one pool. Each run carries its mistakes
   (pits, wrongWay, covered, resets, wallHits). `quality = score × (1 − Σ penalty×count)`, so a clean run beats a messy high score.
3. **Last 3 days** — the cleanest run across ALL players is frozen as the target. Everyone races its ghost (3 tries each).
4. **Month end** — whoever beats the target with the best quality wins (if nobody does, the target's driver defends and wins).
   Prize = a **golden version of the car used in the target run**. Each car can be golden once.
5. **If that car already has a golden** (note: with `prizeOverrides` the prize car is the override) it's retired for gold: a brand-new car from `fleet` is released and everyone can earn its
   **silver** (10 runs with ≤ 2 mistakes). The golden owner of the old car **may** open a second competition for it
   (`openChallenge(car)`): 3 days, everyone races the owner's golden run on its original track; beat it and you take the golden
   (`goldenTransfer:false` mints an extra golden instead). Nobody can force it — only the owner opens it.
6. **Dev-only cars** (`devOnly`, e.g. the P1) are never eligible for gold/silver.

## Launch plan (all in `server/rules.json`)
- **`launchAt`** — set this to your launch date/time. For `cupsOpenAfterDays` (90) the monthly cups only crown a champion ("practice") — no gold.
  You can open a showcase cup early any time from the creator panel (**Open early cup**).
- **`prizeOverrides`** — `{"2027-04": "mclaren_xxx"}`: the first gold cup's prize is that specific McLaren (not the P1), instead of the champion's car.
- **The clock** — a new golden owner has `openWithinDays` (14) to open a gold competition (`openChallenge`). Miss it and the car goes into **safe keeping**:
  out of the garage (not drivable, not in `cars()`), still theirs — opening a competition puts it straight back. The winner gets the warning in the award result,
  a toast, a notice (`status().notices`, urgent in the last `warnDays` days) and, after a transfer, a DM. Wire `ctx.notice` to show a permanent banner.
- **Styles (pass)** — one new style per month since you got the golden (`styles.list`, or `styles.perCar[car].list`); after the last one you get the car's
  tailored `styles.signature[car]`. Earned styles are kept for good, even if the golden later moves or is vaulted.
- **Key Easter egg** — `eggs[car] = {map, styles, from, message, grant}`. When the player grabs the keys in the pits of `map`, call `DL.claimKey(car, map)`:
  server checks they have that golden in their garage, adds the styles, drops your DM in their inbox (`status().inbox`, `DL.readInbox()`), and grants `grant`
  (`"drivers"` = a flag in `status().mine.access` — tell me what it should actually unlock).

## Files
- `season.js` — the rules engine (pure, tested). `drift-lab-creator.js` — game-side client + creator panel (F9).
- `server/server.mjs` + `server/rules.json` — the shared server (Node 20+, no deps, JSON-file storage). Fill in your real
  track ids and car ids in `rules.json`, then `node server/server.mjs` (env: PORT, DATA, ORIGIN).
- `cars/mclaren_p1_dev.glb.enc` — encrypted McLaren P1 (needs a dev token). `tools/devkit.mjs` — keygen / encrypt / mint.
- `test-season.mjs`, `test-season2.mjs` — `node test-season.mjs && node test-season2.mjs` (60 rule checks).

## Wire-up
```js
import * as DL from './drift-lab-creator.js';
const cfg = await (await fetch('drift-lab-config.json')).json();
await DL.init({ config: { publicKeyJwk: cfg.publicKeyJwk, api: 'https://YOUR-SERVER' /* omit = offline, not shared */,
                          rules: { tracks: [...], fleet: [...] } },
                registerCar: (def) => game.addCar(def),      // dev P1, and gold/silver finishes you've earned (def.base = your car id)
                toast: (m) => game.toast(m), loadTrack: (id) => game.loadTrack(id) });

const { mode, ghost } = await DL.runStart({ trackId, car });  // ghost = champion to race (window open) else null
// during the run:  DL.runSample(t, x, z, yaw);   DL.mistake('pits' | 'wrongWay' | 'covered' | 'resets' | 'wallHits');
const res = await DL.runEnd(lapScore);                        // {kind:'pool'|'entry', beats, attemptsLeft, silverEarned}
// golden owner:  await DL.openChallenge(carId);  race it with DL.runStart({trackId, car, challenge: carId})
```
Dev/creator login: open the game once at `…/#dev=<token>`. Creator panel (F9): time-warp, force-resolve, grant golden, reset.

## Limits you should know
- Players are anonymous ids and the server can't see the game being played, so a determined cheater can post a fake score.
  The server already rejects absurd scores (`maxScore`), caps attempts and sanitises input; real protection means the server
  replaying the ghost against the track physics (a later step).
- The "AI" that picks the best run is a deterministic cleanliness scorer, not an LLM — tunable via `penalties`.
- New keys before launch: `node tools/devkit.mjs keygen`, then `encrypt`, then `mint` (re-keying invalidates old tokens).
