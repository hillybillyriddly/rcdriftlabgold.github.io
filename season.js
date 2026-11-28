/* Drift Lab season engine v2 — pure rules, JSON state. Runs on the server (authoritative) or in the browser (local mode).
 * No I/O in here: pass `now` in, persist the state yourself. */
export const RULES = {
  // --- schedule ---
  launchAt: null,               // ISO date/time the game launches. null = gold cups already open.
  cupsOpenAfterDays: 90,        // no gold cups for the first ~3 months (months still crown a champion, as "practice")
  prizeOverrides: {},           // {'2027-04': 'mclaren_xyz'} the month's gold car is this, instead of the champion's car
  // --- competition ---
  windowDays: 3, maxAttempts: 3, challengeDays: 3,
  penalties: { pits: 0.08, wrongWay: 0.05, covered: 0.02, resets: 0.10, wallHits: 0.03 },   // per mistake, fraction of score
  fleet: [], devOnly: ['p1_dev'],
  silver: { runs: 10, maxMistakes: 2 },
  goldenTransfer: true,
  // --- owning a golden ---
  openWithinDays: 14,           // owner must open a gold competition within this long, or the car goes to the vault
  warnDays: 3,                  // "last chance" notices start this many days before the vault
  // --- styles (battle-pass style drip) ---
  styles: { list: [], perCar: {}, signature: {} },   // list: default style ids in unlock order; perCar:{car:{list}}; signature:{car:'styleId'}
  // --- key Easter egg ---   eggs: { carId: { map, styles:[...], from, message, grant } }
  eggs: {},
  tracks: [], trackOverrides: {},
};
const DAY = 864e5;
export const newState = () => ({ months: {}, golden: {}, silver: {}, silverOpen: null, challenges: {}, released: [], styles: {}, inbox: {}, access: {}, eggs: {} });
const ensure = (s) => { for (const [k, v] of Object.entries(newState())) s[k] ??= v; return s; };
export const monthKey = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
export const monthEnd = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
const monthsBetween = (a, b) => { const x = new Date(a), y = new Date(b); return (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth(); };
const keyEnd = (key) => { const [y, m] = key.split('-').map(Number); return Date.UTC(y, m, 1); };       // first ms after that month
export function trackOfMonth(key, R = RULES) {
  if (R.trackOverrides[key]) return R.trackOverrides[key];
  if (!R.tracks.length) return null; const [y, m] = key.split('-').map(Number);
  return R.tracks[(y * 12 + m - 1) % R.tracks.length];
}
export const cupsOpenAt = (R = RULES) => R.launchAt ? Date.parse(R.launchAt) + R.cupsOpenAfterDays * DAY : 0;
const isGoldCup = (key, m, R) => !!m.forceCup || keyEnd(key) - R.windowDays * DAY >= cupsOpenAt(R);
export const mistakeCount = (m) => Object.values(m || {}).reduce((a, b) => a + (+b || 0), 0);
export function quality(run, R = RULES) {
  const pen = Object.entries(R.penalties).reduce((a, [k, w]) => a + w * (+run.mistakes?.[k] || 0), 0);
  return +(run.score * Math.max(0, 1 - pen)).toFixed(3);
}
const better = (a, b) => b.quality - a.quality || mistakeCount(a.mistakes) - mistakeCount(b.mistakes) || a.at - b.at;
export const champion = (runs) => [...runs].sort(better)[0] || null;
const M = (s, k) => (s.months[k] ||= { runs: [], entries: [], attempts: {}, target: null, result: null });
const strip = (r) => r && { id: r.id, player: r.player, name: r.name, car: r.car, track: r.track, score: r.score, quality: r.quality, mistakes: r.mistakes };
export const warnText = (R = RULES) => `Heads up: you have ${R.openWithinDays} days to open a gold competition for this car. If you don't, it goes into safe keeping — removed from your garage until you open one.`;
const dm = (s, to, from, text, at) => (s.inbox[to] ||= []).push({ id: at.toString(36) + Math.random().toString(36).slice(2, 6), from, text, at, read: false });

/* ---------- styles: drip one per month since you got the golden; the signature style comes last ---------- */
function stylesFor(car, R) { const c = R.styles.perCar?.[car]?.list || R.styles.list; return { list: c, signature: R.styles.signature?.[car] || null }; }
function collectStyles(s, now, R) {
  for (const [car, g] of Object.entries(s.golden)) {
    const { list, signature } = stylesFor(car, R); if (!list.length && !signature) continue;
    const n = monthsBetween(g.since, now), got = list.slice(0, n + 1);
    if (signature && n >= list.length) got.push(signature);          // finished the pass -> the car's own tailored style
    const mine = ((s.styles[g.owner] ||= {})[car] ||= []);
    for (const id of got) if (!mine.includes(id)) mine.push(id);     // collected styles are kept for good
  }
}

/* ---------- time moves: freeze target, resolve months/challenges, vault overdue goldens, drip styles ---------- */
export function tick(s, now, R = RULES) {
  ensure(s); const key = monthKey(now), m = M(s, key);
  if (!m.target && monthEnd(now) - now <= R.windowDays * DAY && m.runs.length && isGoldCup(key, m, R)) m.target = champion(m.runs);
  for (const [k, mm] of Object.entries(s.months)) if (!mm.result && k < key) resolveMonth(s, k, R);
  for (const c of Object.values(s.challenges)) if (c.open && now >= c.endsAt) resolveChallenge(s, c, R, now);
  for (const g of Object.values(s.golden)) if (g.status === 'active' && g.mustOpenBy && now > g.mustOpenBy) { g.status = 'vaulted'; g.vaultedAt = g.mustOpenBy; }
  collectStyles(s, now, R);
}
function nextCar(s, used, R) { return R.fleet.find(c => c !== used && !s.golden[c] && !s.released.includes(c) && !R.devOnly.includes(c)) || null; }
const newGolden = (win, key, at, R) => ({ owner: win.player, name: win.name, month: key, track: win.track, run: win, extra: [], since: at, status: 'active', mustOpenBy: at + R.openWithinDays * DAY });

export function resolveMonth(s, key, R = RULES) {
  ensure(s); const m = M(s, key); if (m.result) return m.result;
  const target = m.target || champion(m.runs);
  if (!target) return (m.result = { type: 'none' });
  if (!isGoldCup(key, m, R)) return (m.result = { type: 'practice', champion: strip(target), note: 'gold cups are not open yet' });
  const beat = m.entries.filter(e => e.quality > target.quality).sort(better)[0];
  const win = beat || target, car = R.prizeOverrides[key] || target.car, at = keyEnd(key);
  if (!s.golden[car]) {
    s.golden[car] = newGolden(win, key, at, R);
    return (m.result = { type: 'gold', car, winner: win.player, winnerName: win.name, beatChampion: !!beat, champion: strip(target), warning: warnText(R), mustOpenBy: s.golden[car].mustOpenBy });
  }
  const nc = nextCar(s, car, R);
  if (nc) { s.released.push(nc); s.silverOpen = { car: nc, goal: R.silver, progress: {} }; }
  return (m.result = { type: 'repeat', usedCar: car, goldenOwner: s.golden[car].owner, newCar: nc, champion: strip(target) });
}

export function submitRun(s, run, now, R = RULES) {
  tick(s, now, R);
  if (!run?.player || !run.car || !run.track || !Number.isFinite(run.score) || run.score < 0) return { ok: false, reason: 'bad run' };
  const r = { ...run, id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: now, mistakes: run.mistakes || {} };
  r.quality = quality(r, R);
  if (run.challenge) {
    const c = s.challenges[run.challenge];
    if (!c?.open || now >= c.endsAt || r.track !== c.target.track) return { ok: false, reason: 'no such open challenge' };
    if ((c.attempts[r.player] || 0) >= R.maxAttempts) return { ok: false, reason: 'no attempts left' };
    c.attempts[r.player] = (c.attempts[r.player] || 0) + 1; c.entries.push(r);
    return { ok: true, kind: 'challenge', quality: r.quality, toBeat: c.target.quality, beats: r.quality > c.target.quality, attemptsLeft: R.maxAttempts - c.attempts[r.player] };
  }
  const key = monthKey(now), m = M(s, key);
  if (r.track !== trackOfMonth(key, R)) return { ok: false, reason: 'not the track of the month' };
  if (R.devOnly.includes(r.car)) return { ok: false, reason: 'dev car is not eligible' };
  const out = { ok: true, quality: r.quality };
  if (m.target) {
    if ((m.attempts[r.player] || 0) >= R.maxAttempts) return { ok: false, reason: 'no attempts left' };
    m.attempts[r.player] = (m.attempts[r.player] || 0) + 1; m.entries.push(r);
    Object.assign(out, { kind: 'entry', toBeat: m.target.quality, beats: r.quality > m.target.quality, attemptsLeft: R.maxAttempts - m.attempts[r.player] });
  } else {
    m.runs.push(r); if (m.runs.length > 300) m.runs = [...m.runs].sort(better).slice(0, 200);
    Object.assign(out, { kind: 'pool' });
  }
  const so = s.silverOpen;
  if (so && !(s.silver[so.car] || []).includes(r.player) && mistakeCount(r.mistakes) <= so.goal.maxMistakes) {
    so.progress[r.player] = (so.progress[r.player] || 0) + 1;
    if (so.progress[r.player] >= so.goal.runs) (s.silver[so.car] ||= []).push(r.player), out.silverEarned = so.car;
  }
  return out;
}

/* owner opens their gold competition (also pulls a vaulted golden back into the garage) */
export function openChallenge(s, car, player, now, R = RULES) {
  tick(s, now, R); const g = s.golden[car];
  if (!g) return { ok: false, reason: 'no golden for that car' };
  if (g.owner !== player) return { ok: false, reason: 'only the golden owner can open it' };
  if (s.challenges[car]?.open) return { ok: false, reason: 'already open' };
  g.status = 'active'; g.mustOpenBy = null; delete g.vaultedAt;
  s.challenges[car] = { car, opener: player, openedAt: now, endsAt: now + R.challengeDays * DAY, target: g.run, entries: [], attempts: {}, open: true, result: null };
  return { ok: true, endsAt: s.challenges[car].endsAt, track: g.run.track, toBeat: g.run.quality };
}
function resolveChallenge(s, c, R, now) {
  c.open = false; const g = s.golden[c.car]; const win = c.entries.filter(e => e.quality > c.target.quality).sort(better)[0];
  if (!win) return (c.result = { type: 'held', owner: g.owner });
  if (R.goldenTransfer) {                                             // new owner starts their own clock + style pass, with the warning
    c.result = { type: 'transferred', from: g.owner, to: win.player };
    Object.assign(g, { owner: win.player, name: win.name, run: win, since: c.endsAt, status: 'active', mustOpenBy: c.endsAt + R.openWithinDays * DAY });
    delete g.vaultedAt; dm(s, win.player, 'Drift Lab', `You won the golden ${c.car}! ${warnText(R)}`, c.endsAt);
  } else { g.extra.push(win.player); c.result = { type: 'minted', to: win.player }; }
}

/* ---------- key Easter egg: owner drives to the map, grabs the keys in the pits ---------- */
export function claimKey(s, car, player, map, now, R = RULES) {
  tick(s, now, R); const egg = R.eggs[car], g = s.golden[car];
  if (!egg) return { ok: false, reason: 'no key for that car' };
  if (!g || g.status !== 'active' || (g.owner !== player && !g.extra.includes(player))) return { ok: false, reason: 'you need that golden in your garage' };
  if (egg.map && map !== egg.map) return { ok: false, reason: 'wrong map' };
  const done = ((s.eggs[player] ||= {})[car]); if (done) return { ok: false, reason: 'already claimed' };
  s.eggs[player][car] = now;
  const mine = ((s.styles[player] ||= {})[car] ||= []); for (const id of egg.styles || []) if (!mine.includes(id)) mine.push(id);
  const text = egg.message || 'Hey, glad you found the key. Enjoy these styles.';
  dm(s, player, egg.from || 'Hunter', text, now);
  const grant = egg.grant || 'drivers'; const acc = (s.access[player] ||= []); if (!acc.includes(grant)) acc.push(grant);
  return { ok: true, styles: egg.styles || [], message: text, from: egg.from || 'Hunter', grant };
}
export function readInbox(s, player) { (s.inbox[player] || []).forEach(m => m.read = true); return { ok: true }; }

export function status(s, player, now, R = RULES) {
  tick(s, now, R); const key = monthKey(now), m = M(s, key);
  const last = Object.keys(s.months).filter(k => k < key && s.months[k].result).sort().pop();
  const own = Object.entries(s.golden).filter(([, g]) => g.owner === player), extras = Object.entries(s.golden).filter(([, g]) => g.extra.includes(player));
  const notices = own.flatMap(([car, g]) => g.status === 'vaulted'
    ? [{ type: 'vaulted', car, text: `Your golden ${car} is in safe keeping. Open a gold competition to get it back in your garage.` }]
    : g.mustOpenBy ? [{ type: 'open_by', car, daysLeft: Math.max(0, Math.ceil((g.mustOpenBy - now) / DAY)), urgent: g.mustOpenBy - now <= R.warnDays * DAY, text: `Open a gold competition for your golden ${car} within ${Math.max(0, Math.ceil((g.mustOpenBy - now) / DAY))} day(s) or it goes into safe keeping.` }] : []);
  return {
    month: key, track: trackOfMonth(key, R), daysLeft: Math.ceil((monthEnd(now) - now) / DAY),
    cups: { open: now >= cupsOpenAt(R) || !!m.forceCup, opensAt: cupsOpenAt(R) || null, prize: R.prizeOverrides[key] || null },
    window: m.target ? { open: true, target: strip(m.target), attemptsLeft: Math.max(0, R.maxAttempts - (m.attempts[player] || 0)) } : { open: false },
    lastResult: last ? { month: last, ...s.months[last].result } : null,
    golden: Object.fromEntries(Object.entries(s.golden).map(([c, g]) => [c, { owner: g.owner, name: g.name, status: g.status, extra: g.extra.length }])),
    mine: { golden: [...own, ...extras].filter(([, g]) => g.status === 'active').map(([c]) => c), vault: own.filter(([, g]) => g.status === 'vaulted').map(([c]) => c),
      silver: Object.keys(s.silver).filter(c => s.silver[c].includes(player)), styles: s.styles[player] || {}, access: s.access[player] || [] },
    notices, inbox: (s.inbox[player] || []).slice(-20),
    silver: s.silverOpen && { car: s.silverOpen.car, goal: s.silverOpen.goal, progress: s.silverOpen.progress[player] || 0 },
    challenges: Object.values(s.challenges).filter(c => c.open).map(c => ({ car: c.car, opener: c.opener, endsAt: c.endsAt, track: c.target.track, toBeat: c.target.quality, ghostId: c.target.id, attemptsLeft: Math.max(0, R.maxAttempts - (c.attempts[player] || 0)) })),
  };
}
export function ghostOf(s, id) {
  for (const m of Object.values(s.months)) for (const r of [...m.runs, ...m.entries, m.target].filter(Boolean)) if (r.id === id) return r.ghost || null;
  for (const g of Object.values(s.golden)) if (g.run.id === id) return g.run.ghost || null;
  return null;
}

/* creator-only tools (the server checks the creator token first; time-warp is handled by the caller) */
export function admin(s, a, now, R = RULES) {
  ensure(s);
  if (a.action === 'reset') { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, newState()); return { ok: true }; }
  if (a.action === 'resolve') return { ok: true, result: resolveMonth(s, monthKey(now), R) };
  if (a.action === 'openCup') { M(s, monthKey(now)).forceCup = true; return { ok: true, note: 'this month is now a gold cup (early/showcase cup)' }; }
  if (a.action === 'grant' && a.player && a.car) {
    const track = trackOfMonth(monthKey(now), R) || '';
    s.golden[a.car] = newGolden({ id: 'granted-' + a.car, player: a.player, name: a.player, car: a.car, track, quality: 0, mistakes: {} }, monthKey(now), now, R);
    return { ok: true };
  }
  return { ok: false, reason: 'unknown action' };
}
