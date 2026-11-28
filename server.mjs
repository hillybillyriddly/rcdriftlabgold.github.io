// Drift Lab season server — Node 20+, no dependencies.   node server/server.mjs
// Env: PORT (8787), DATA (data/state.json), ORIGIN (CORS origin, default *)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as S from '../season.js';
import { verifyToken } from '../drift-lab-creator.js';

const here = (p) => new URL(p, import.meta.url);
const cfg = JSON.parse(fs.readFileSync(here('../drift-lab-config.json')));
const R = { ...S.RULES, ...JSON.parse(fs.readFileSync(process.env.RULES || here('./rules.json'))) };
const FILE = process.env.DATA || 'data/state.json', ORIGIN = process.env.ORIGIN || '*';
let state = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : S.newState();
let offset = 0; const now = () => Date.now() + offset;           // offset only moves via creator "warp" (testing)
const save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(state)); fs.renameSync(FILE + '.tmp', FILE); };

const hits = new Map();                                            // tiny per-IP rate limit: 90 req/min
const limited = (ip) => { const t = Math.floor(Date.now() / 6e4), h = hits.get(ip); if (!h || h.t !== t) { hits.set(ip, { t, n: 1 }); return false; } return ++h.n > 90; };
const str = (v, n) => String(v ?? '').slice(0, n);
const MIS = ['pits', 'wrongWay', 'covered', 'resets', 'wallHits'];
function clean(b) {                                                // never trust the client's shape
  const mistakes = {}; for (const k of MIS) mistakes[k] = Math.min(999, Math.max(0, Math.floor(+b.mistakes?.[k] || 0)));
  return { player: str(b.player, 40), name: str(b.name || b.player, 24), car: str(b.car, 40), track: str(b.track, 40),
    score: +b.score, mistakes, ghost: str(b.ghost, 200000), challenge: b.challenge ? str(b.challenge, 40) : undefined };
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'GET,POST,OPTIONS' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((ok, no) => { let d = ''; req.on('data', c => { d += c; if (d.length > 400000) { req.destroy(); no(new Error('too big')); } }); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch (e) { no(e); } }); });

export const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204, {});
    if (limited(req.socket.remoteAddress)) return send(res, 429, { ok: false, reason: 'slow down' });
    const u = new URL(req.url, 'http://x');
    if (req.method === 'GET' && u.pathname === '/api/status') return send(res, 200, { ...S.status(state, str(u.searchParams.get('player'), 40), now(), R), now: now() }), save();
    if (req.method === 'GET' && u.pathname === '/api/ghost') return send(res, 200, { ghost: S.ghostOf(state, str(u.searchParams.get('id'), 80)) });
    if (req.method === 'POST' && u.pathname === '/api/run') {
      const run = clean(await body(req));
      if (!(run.score <= (R.maxScore ?? 1e7))) return send(res, 200, { ok: false, reason: 'implausible score' });   // reject, never clamp
      const out = S.submitRun(state, run, now(), R); save(); return send(res, 200, out);
    }
    if (req.method === 'POST' && u.pathname === '/api/challenge') { const b = await body(req); const out = S.openChallenge(state, str(b.car, 40), str(b.player, 40), now(), R); save(); return send(res, 200, out); }
    if (req.method === 'POST' && u.pathname === '/api/key') { const b = await body(req); const out = S.claimKey(state, str(b.car, 40), str(b.player, 40), str(b.map, 40), now(), R); save(); return send(res, 200, out); }
    if (req.method === 'POST' && u.pathname === '/api/inbox/read') { const b = await body(req); const out = S.readInbox(state, str(b.player, 40)); save(); return send(res, 200, out); }
    if (req.method === 'POST' && u.pathname === '/api/admin') {
      const pl = await verifyToken((req.headers.authorization || '').replace(/^Bearer /, ''), cfg.publicKeyJwk);
      if (pl?.r !== 'creator') return send(res, 403, { ok: false, reason: 'creator only' });
      const b = await body(req);
      if (b.action === 'warp') { offset += (+b.days || 0) * 864e5; S.tick(state, now(), R); save(); return send(res, 200, { ok: true, now: now() }); }
      const out = S.admin(state, b, now(), R); if (b.action === 'reset') offset = 0; save(); return send(res, 200, out);
    }
    send(res, 404, { ok: false });
  } catch (e) { send(res, 400, { ok: false, reason: 'bad request' }); }
});
if (process.argv[1] === new URL(import.meta.url).pathname) server.listen(process.env.PORT || 8787, () => console.log('Drift Lab season server on', server.address().port));
