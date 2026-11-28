/* Drift Lab Creator Kit — shared monthly competition · gold/silver cars · dev-only cars · creator panel
 * ES module, no dependencies (browser + Node 20+). Rules live in season.js; this file is the game-side client. */
import * as S from './season.js';

export const CFG = {
  publicKeyJwk: null,           // from drift-lab-config.json
  api: null,                    // season server base URL, e.g. 'https://drift-lab-api.example.com'. null = offline local mode (NOT shared)
  rules: {},                    // overrides for season.js RULES: tracks, fleet, devOnly, windowDays, penalties...
  sampleHz: 15, prefix: 'dl:',
  devCarUrl: 'cars/mclaren_p1_dev.glb.enc',
};

/* ---------- helpers ---------- */
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64u = {
  enc: (u8) => { u8 = new Uint8Array(u8); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)),
};
const store = {
  get(k, d = null) { try { const v = globalThis.localStorage?.getItem(CFG.prefix + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { globalThis.localStorage?.setItem(CFG.prefix + k, JSON.stringify(v)); } catch {} },
  del(k) { try { globalThis.localStorage?.removeItem(CFG.prefix + k); } catch {} },
};
const rules = () => ({ ...S.RULES, ...CFG.rules });

/* ---------- identity: signed tokens (mint offline with tools/devkit.mjs) ---------- */
let session = { role: 'player', name: null, contentKey: null, token: null };
export async function verifyToken(token, pubJwk = CFG.publicKeyJwk, now = Date.now()) {
  try {
    if (!token || !pubJwk) return null;
    const [p, s] = token.trim().split('.');
    const key = await crypto.subtle.importKey('jwk', pubJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64u.dec(s), b64u.dec(p))) return null;
    const pl = JSON.parse(dec.decode(b64u.dec(p)));
    if (pl.e && now > pl.e) return null;
    return ['dev', 'creator'].includes(pl.r) ? pl : null;
  } catch { return null; }
}
export async function login(token) {
  const pl = await verifyToken(token);
  if (!pl) { session = { role: 'player', name: null, contentKey: null, token: null }; return false; }
  session = { role: pl.r, name: pl.n, contentKey: pl.k, token }; store.set('token', token); return true;
}
export const role = () => session.role;
export const isDev = () => session.role === 'dev' || session.role === 'creator';
export const isCreator = () => session.role === 'creator';
export const whoami = () => ({ role: session.role, name: session.name });
export async function decryptModel(encBuf, keyB64 = session.contentKey) {
  if (!keyB64) throw new Error('dev token required');
  const u8 = new Uint8Array(encBuf);
  const key = await crypto.subtle.importKey('raw', b64u.dec(keyB64), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, key, u8.slice(12));
}

/* ---------- player id (anonymous; a name can be set) ---------- */
export function player() {
  let p = store.get('player');
  if (!p) { p = { id: 'p_' + b64u.enc(crypto.getRandomValues(new Uint8Array(9))), name: 'Driver' + Math.floor(Math.random() * 9000 + 1000) }; store.set('player', p); }
  return p;
}
export function setName(n) { const p = player(); p.name = String(n).slice(0, 24); store.set('player', p); }

/* ---------- backend: remote season server, or the same engine locally ---------- */
function backend() {
  if (CFG.api) {
    const j = async (path, body, auth) => (await fetch(CFG.api + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer ' + auth } : {}) }, body: JSON.stringify(body) } : undefined)).json();
    return {
      status: (id) => j('/api/status?player=' + encodeURIComponent(id)),
      ghost: async (gid) => (await j('/api/ghost?id=' + encodeURIComponent(gid))).ghost,
      run: (r) => j('/api/run', r), challenge: (car, id) => j('/api/challenge', { car, player: id }),
      key: (car, id, map) => j('/api/key', { car, player: id, map }), read: (id) => j('/api/inbox/read', { player: id }),
      admin: (b) => j('/api/admin', b, session.token),
    };
  }
  const st = () => store.get('season') || S.newState(), put = (s) => store.set('season', s), now = () => Date.now() + store.get('offset', 0);
  const run = (f) => { const s = st(), out = f(s); put(s); return out; };
  return {
    status: async (id) => run(s => ({ ...S.status(s, id, now(), rules()), now: now() })),
    ghost: async (gid) => S.ghostOf(st(), gid),
    run: async (r) => run(s => S.submitRun(s, r, now(), rules())),
    challenge: async (car, id) => run(s => S.openChallenge(s, car, id, now(), rules())),
    key: async (car, id, map) => run(s => S.claimKey(s, car, id, map, now(), rules())), read: async (id) => run(s => S.readInbox(s, id)),
    admin: async (b) => b.action === 'warp' ? (store.set('offset', store.get('offset', 0) + b.days * 864e5), { ok: true }) : run(s => S.admin(s, b, now(), rules())),
  };
}
let cache = null;
export async function status() { cache = await backend().status(player().id); return cache; }
export const lastStatus = () => cache;

/* ---------- ghosts ---------- */
export function packGhost(samples) { const f = new Float32Array(samples.length * 4); samples.forEach((s, i) => f.set(s, i * 4)); return b64u.enc(new Uint8Array(f.buffer)); }
export function unpackGhost(str) {
  const u8 = b64u.dec(str), f = new Float32Array(u8.buffer, u8.byteOffset, u8.byteLength / 4), out = [];
  for (let i = 0; i < f.length; i += 4) out.push([f[i], f[i + 1], f[i + 2], f[i + 3]]); return out;
}
export function ghostPose(samples, t) {
  if (!samples.length) return null;
  if (t <= samples[0][0]) return { x: samples[0][1], z: samples[0][2], yaw: samples[0][3] };
  const last = samples[samples.length - 1]; if (t >= last[0]) return { x: last[1], z: last[2], yaw: last[3], done: true };
  let lo = 0, hi = samples.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; samples[m][0] <= t ? lo = m : hi = m; }
  const a = samples[lo], b = samples[hi], k = (t - a[0]) / (b[0] - a[0] || 1);
  return { x: a[1] + (b[1] - a[1]) * k, z: a[2] + (b[2] - a[2]) * k, yaw: a[3] + (b[3] - a[3]) * k };
}

/* ---------- run lifecycle (call from the game) ---------- */
let run = null;
/* start a run. Returns {mode, ghost?} — when the competition window is open (or you pass challenge:'carId'),
 * ghost = {score, samples} is the best run to race; draw it with ghostPose(ghost.samples, t). */
export async function runStart({ trackId, car, challenge = null } = {}) {
  const s = await status(); let target = null, mode = 'pool';
  if (challenge) { const c = s.challenges.find(c => c.car === challenge); if (c) { mode = 'challenge'; target = c.ghostId; } }
  else if (s.window.open) { mode = 'entry'; target = s.window.target.id; }
  run = { trackId, car, challenge, mistakes: {}, samples: [], lastT: -1e9, lastYaw: null, unwrap: 0 };
  const g = target && await backend().ghost(target);
  return { mode, ghost: g ? { samples: unpackGhost(g) } : null, status: s };
}
export function mistake(kind, n = 1) { if (run) run.mistakes[kind] = (run.mistakes[kind] || 0) + n; }   // kinds: pits wrongWay covered resets wallHits
export function runSample(t, x, z, yaw) {
  if (!run || t - run.lastT < 1 / CFG.sampleHz - 1e-6) return;
  if (run.lastYaw !== null) { const d = yaw - run.lastYaw; if (d > Math.PI) run.unwrap -= 2 * Math.PI; else if (d < -Math.PI) run.unwrap += 2 * Math.PI; }
  run.lastYaw = yaw; run.lastT = t; run.samples.push([t, x, z, yaw + run.unwrap]);
}
export async function runEnd(score) {
  if (!run) return null; const r = run; run = null; const p = player();
  const out = await backend().run({ player: p.id, name: p.name, car: r.car, track: r.trackId, score, mistakes: r.mistakes, ghost: packGhost(r.samples), challenge: r.challenge || undefined });
  await status(); return out;      // {kind:'pool'|'entry'|'challenge', beats, toBeat, attemptsLeft, silverEarned?}
}
/* Easter egg: call when the player grabs the keys in the pits of the egg's map. Server checks they own that golden. */
export async function claimKey(car, map) { const out = await backend().key(car, player().id, map); await status(); return out; }   // {ok, styles, message, from, grant}
export async function readInbox() { await backend().read(player().id); return status(); }
export async function openChallenge(car) { const out = await backend().challenge(car, player().id); await status(); return out; }

/* ---------- cars ---------- */
export const FINISH = { gold: { paint: [1.0, 0.76, 0.18], metallic: 1, roughness: 0.2 }, silver: { paint: [0.78, 0.8, 0.84], metallic: 1, roughness: 0.28 } };
export function cars() {            // sync; uses the last fetched status. base = your game's own car id
  const out = [];
  if (isDev()) out.push({ id: 'p1_dev', name: 'McLaren P1 (DEV)', url: CFG.devCarUrl, encrypted: true, wheels: ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'], forward: '+Z', lengthM: 0.46 });
  for (const c of cache?.mine.golden || []) out.push({ id: c + '_gold', base: c, name: 'Golden ' + c, styles: cache.mine.styles[c] || [], ...FINISH.gold });   // vaulted goldens are NOT listed
  for (const c of cache?.mine.silver || []) out.push({ id: c + '_silver', base: c, name: 'Silver ' + c, ...FINISH.silver });
  return out;
}
export async function loadDevCar(THREE, GLTFLoader, url = CFG.devCarUrl) {
  const glb = await decryptModel(await (await fetch(url)).arrayBuffer());
  return (await new Promise((res, rej) => new GLTFLoader().parse(glb, '', res, rej))).scene;
}
export function paint(root, rgb, { metallic = 1, roughness = 0.25 } = {}) {
  root.traverse(o => { if (o.isMesh && o.material?.name === 'paint') { o.material = o.material.clone(); o.material.color.setRGB(...rgb); o.material.metalness = metallic; o.material.roughness = roughness; } });
}
export function spinWheels(root, roll, steer = 0) {
  for (const n of ['FL', 'FR']) { const w = root.getObjectByName('Wheel_' + n); if (w) { w.rotation.order = 'YXZ'; w.rotation.y = steer; w.rotation.x = roll; } }
  for (const n of ['RL', 'RR']) { const w = root.getObjectByName('Wheel_' + n); if (w) w.rotation.x = roll; }
}

/* ---------- init + creator panel (F9) ---------- */
let ctx = {};
export async function init(c = {}) {
  ctx = c; Object.assign(CFG, c.config || {});
  const h = globalThis.location?.hash?.match(/dev=([\w.-]+)/);
  if (h) { await login(h[1]); history.replaceState(null, '', location.pathname + location.search); } else { const t = store.get('token'); if (t) await login(t); }
  const s = await status().catch(() => null);
  if (c.registerCar) cars().forEach(c.registerCar);
  if (s && c.toast) {
    if (s.window.open) c.toast(`Final days! Beat ${s.window.target.name}'s run on ${s.track} — ${s.window.attemptsLeft} tries`);
    if (s.lastResult?.type === 'repeat') c.toast(`${s.lastResult.usedCar} already has a golden — new car ${s.lastResult.newCar} is up for silver!`);
  }
  if (s && c.toast) {
    const seen = store.get('seen', {});
    if (s.lastResult?.type === 'gold' && s.lastResult.winner === player().id && !seen[s.lastResult.month]) {   // make the clock impossible to miss
      c.toast(`YOU WON THE GOLDEN ${s.lastResult.car.toUpperCase()}! ${s.lastResult.warning}`); seen[s.lastResult.month] = 1; store.set('seen', seen);
    }
    for (const n of s.notices) if (n.type === 'vaulted' || n.urgent) c.toast(n.text);
    const unread = s.inbox.filter(m => !m.read).length; if (unread) c.toast(`${unread} new message${unread > 1 ? 's' : ''}`);
    c.notice?.(s.notices);      // optional: render a persistent banner
  }
  if (typeof document !== 'undefined') addEventListener('keydown', e => { if (e.key === 'F9' && isCreator()) togglePanel(); });
  return { status: s, role: role() };
}
let panel = null;
export function togglePanel() {
  if (typeof document === 'undefined') return;
  if (panel) { panel.remove(); panel = null; return; }
  panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;right:12px;top:12px;z-index:99999;background:#0d0e13ee;color:#fff;font:12px/1.5 system-ui;padding:12px 14px;border:1px solid #f90;border-radius:10px;width:280px';
  const render = async () => {
    const s = await status(), w = s.window, lr = s.lastResult;
    panel.innerHTML = `<b style="color:#f90">CREATOR · ${session.name || ''}</b> <a id=x style="float:right;cursor:pointer">✕</a><hr style="border-color:#333">
      ${s.month} · ${s.daysLeft}d left · track <b>${s.track}</b> · ${CFG.api ? 'online' : 'LOCAL'}<br>
      Window: <b>${w.open ? 'OPEN' : 'closed'}</b>${w.open ? ` · champion <b>${w.target.name}</b> (${w.target.car}, q ${w.target.quality})` : ''}<br>
      Cups: <b>${s.cups.open ? 'OPEN' : 'locked until ' + new Date(s.cups.opensAt).toISOString().slice(0, 10)}</b>${s.cups.prize ? ' · prize ' + s.cups.prize : ''}<br>
      Last: <b>${lr ? lr.month + ' ' + lr.type + (lr.car ? ' ' + lr.car : '') : '—'}</b><br>
      Goldens: <b>${Object.entries(s.golden).map(([c, g]) => c + '→' + g.name).join(', ') || '—'}</b><br>
      Silver goal: <b>${s.silver ? s.silver.car + ' ' + s.silver.progress + '/' + s.silver.goal.runs : '—'}</b><hr style="border-color:#333">
      <button data=warp>+1 day</button> <button data=warp3>+3 days</button> <button data=resolve>Resolve month</button><br><br>
      <button data=cup>Open early cup</button> <button data=grant>Grant me golden…</button> <button data=reset>Reset season</button>`;
    panel.querySelector('#x').onclick = togglePanel;
    panel.querySelectorAll('button').forEach(b => b.onclick = async () => {
      const a = b.getAttribute('data');
      if (a === 'warp') await backend().admin({ action: 'warp', days: 1 });
      if (a === 'warp3') await backend().admin({ action: 'warp', days: 3 });
      if (a === 'resolve') await backend().admin({ action: 'resolve' });
      if (a === 'cup') await backend().admin({ action: 'openCup' });
      if (a === 'grant') { const car = prompt('car id'); if (car) await backend().admin({ action: 'grant', player: player().id, car }); }
      if (a === 'reset' && confirm('Reset the whole season?')) await backend().admin({ action: 'reset' });
      ctx.loadTrack && ctx.loadTrack((await status()).track); render();
    });
  };
  document.body.appendChild(panel); render();
}
