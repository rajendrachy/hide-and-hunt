import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { HideRoom } from './room';
import { initDb, getProfile, registerAccount, loginAccount, getAccountByToken } from './db';

const app = express();
app.use(express.json({ limit: '16kb' }));
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist');
app.get('/health', (_q, r) => { r.send('ok'); });
app.get('/api/profile/:id', async (q, r) => {
  try { r.json(await getProfile(String(q.params.id).slice(0, 64))); } catch { r.status(500).json({}); }
});
app.post('/api/auth/register', async (q, r) => {
  try {
    const out = await registerAccount(String(q.body?.username ?? ''), String(q.body?.password ?? ''));
    if ('error' in out) return r.status(out.status).json({ error: out.error });
    r.json(out);
  } catch { r.status(500).json({ error: 'Server error' }); }
});
app.post('/api/auth/login', async (q, r) => {
  try {
    const out = await loginAccount(String(q.body?.username ?? ''), String(q.body?.password ?? ''));
    if ('error' in out) return r.status(out.status).json({ error: out.error });
    r.json(out);
  } catch { r.status(500).json({ error: 'Server error' }); }
});
app.get('/api/auth/me', async (q, r) => {
  try {
    const token = String(q.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const acc = await getAccountByToken(token);
    if (!acc) return r.status(401).json({ error: 'Unauthorized' });
    r.json(acc);
  } catch { r.status(500).json({ error: 'Server error' }); }
});
app.use(express.static(dist, { setHeaders: (r, f) => { if (/sw\.js$|\.html$/.test(f)) r.setHeader('Cache-Control', 'no-cache'); } }));

await initDb();
const server = http.createServer(app);
const game = new Server({ transport: new WebSocketTransport({ server, maxPayload: 4096 }) });
game.define('hide', HideRoom);
const port = Number(process.env.PORT) || 2567;
await game.listen(port);
console.log(`HIDE & HUNT on http://localhost:${port}`);
