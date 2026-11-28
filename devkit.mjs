#!/usr/bin/env node
// Drift Lab devkit — run OFFLINE on your own machine. Node 20+.
//   node tools/devkit.mjs keygen                      -> private/creator-private.jwk + drift-lab-config.json (public key)
//   node tools/devkit.mjs encrypt in.glb out.glb.enc  -> encrypts the car, writes private/content-key.txt
//   node tools/devkit.mjs mint <name> <dev|creator> [days]  -> prints a signed token (days omitted = never expires)
import { webcrypto as crypto } from 'node:crypto';
import fs from 'node:fs';
const b64u = (u8) => Buffer.from(u8).toString('base64url');
const [cmd, ...a] = process.argv.slice(2);
fs.mkdirSync('private', { recursive: true });
if (cmd === 'keygen') {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  fs.writeFileSync('private/creator-private.jwk', JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey)));
  fs.writeFileSync('drift-lab-config.json', JSON.stringify({ publicKeyJwk: await crypto.subtle.exportKey('jwk', kp.publicKey) }, null, 2));
  console.log('keys written. KEEP private/ SECRET and out of git.');
} else if (cmd === 'encrypt') {
  const raw = fs.readFileSync(a[0]); const kb = crypto.getRandomValues(new Uint8Array(32)); const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', kb, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, raw));
  fs.writeFileSync(a[1], Buffer.concat([iv, ct])); fs.writeFileSync('private/content-key.txt', b64u(kb));
  console.log('encrypted ->', a[1]);
} else if (cmd === 'mint') {
  const [name, r, days] = a; const priv = JSON.parse(fs.readFileSync('private/creator-private.jwk'));
  const k = fs.readFileSync('private/content-key.txt', 'utf8').trim();
  const pl = Buffer.from(JSON.stringify({ v: 1, n: name, r, e: days ? Date.now() + days * 864e5 : 0, k }));
  const key = await crypto.subtle.importKey('jwk', priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, pl));
  console.log(b64u(pl) + '.' + b64u(sig));
} else console.log('usage: keygen | encrypt <in.glb> <out.enc> | mint <name> <dev|creator> [days]');
