import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { HideRoom } from './room';
import {
  initDb, getProfile, registerAccount, loginAccount, getAccountByToken, getAccountByUid, deleteAccount, updateCosmetic,
  touchPresence, getSocialSnapshot, sendFriendRequest, respondFriendRequest, removeFriend,
  getFriendMessages, sendFriendMessage,
} from './db';

const app = express();
app.use(express.json({ limit: '16kb' }));
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist');
app.get('/health', (_q, r) => { r.send('ok'); });
app.get('/.well-known/assetlinks.json', (q, r, next) => {
  const pkg = process.env.ANDROID_PACKAGE_NAME?.trim();
  const sha = process.env.ASSETLINKS_SHA256?.trim();
  if (!pkg || !sha) return next();
  r.type('application/json').json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: pkg,
      sha256_cert_fingerprints: sha.split(',').map(s => s.trim()).filter(Boolean),
    },
  }]);
});
app.get('/api/active-players', async (_q, r) => {
  try {
    const listings = await matchMaker.query({ name: 'hide' });
    const rooms = listings
      .filter(room => !room.private)
      .map(room => {
        const meta = (room.metadata ?? {}) as {
          phase?: string;
          mapId?: string;
          mapName?: string;
          mode?: 'ghost' | 'survival';
          playerCount?: number;
          maxPlayers?: number;
          locked?: boolean;
          players?: { name: string; isHost: boolean; ready: boolean; char: string; connected?: boolean }[];
        };
        const phase = meta.phase ?? 'lobby';
        const playerCount = typeof meta.playerCount === 'number' ? meta.playerCount : room.clients;
        const maxPlayers = typeof meta.maxPlayers === 'number' ? meta.maxPlayers : room.maxClients;
        const locked = !!meta.locked;
        const isPlaying = phase === 'prep' || phase === 'playing';
        const isEnding = phase === 'results';
        const isFull = playerCount >= maxPlayers;
        const joinable = phase === 'lobby' && !locked && !isFull && !room.locked;
        const statusText = isPlaying
          ? 'Already playing — you are not able to join'
          : isEnding
            ? 'Match ending'
            : locked || room.locked
              ? 'Room locked'
              : isFull
                ? 'Room full'
                : 'Starting phase — Join now';
        return {
          roomId: room.roomId,
          phase,
          mapId: meta.mapId ?? 'mansion',
          mapName: meta.mapName ?? 'Manor',
          mode: meta.mode ?? 'ghost',
          playerCount,
          maxPlayers,
          locked: locked || room.locked,
          joinable,
          statusText,
          players: Array.isArray(meta.players) ? meta.players : [],
        };
      })
      .filter(room => room.playerCount > 0)
      .sort((a, b) => Number(b.joinable) - Number(a.joinable) || b.playerCount - a.playerCount);
    const totalActivePlayers = rooms.reduce((sum, room) => sum + room.playerCount, 0);
    r.json({ totalActivePlayers, rooms });
  } catch (error) {
    console.error('Could not load active players:', error);
    r.status(500).json({ error: 'Could not load active players.' });
  }
});
app.get('/api/profile/:id', async (q, r) => {
  try { r.json(await getProfile(String(q.params.id).slice(0, 64))); } catch { r.status(500).json({}); }
});
app.post('/api/cosmetics', async (q, r) => {
  try {
    const action = q.body?.action;
    if (action !== 'buy' && action !== 'equip') return r.status(400).json({ error: 'Invalid cosmetic action.' });
    const cosmeticId = String(q.body?.id ?? '');
    const token = String(q.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    let uid: string;
    if (token) {
      const account = await getAccountByToken(token);
      if (!account) return r.status(401).json({ error: 'Unauthorized.' });
      uid = account.uid;
    } else {
      uid = String(q.body?.uid ?? '').slice(0, 64);
      if (!uid || await getAccountByUid(uid)) return r.status(401).json({ error: 'Sign in to change this account’s cosmetics.' });
    }

    const result = await updateCosmetic(uid, action, cosmeticId);
    if ('error' in result) return r.status(result.status).json({ error: result.error });
    r.json(result.profile);
  } catch {
    r.status(500).json({ error: 'Could not update cosmetics.' });
  }
});
async function socialAccount(q: express.Request, r: express.Response): Promise<string | null> {
  const token = String(q.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  const account = token ? await getAccountByToken(token) : null;
  if (!account) {
    r.status(401).json({ error: 'Sign in to use friends and chat.' });
    return null;
  }
  return account.uid;
}
app.get('/api/social', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    r.json(await getSocialSnapshot(uid));
  } catch (error) {
    console.error('Could not load social data:', error);
    r.status(500).json({ error: 'Could not load friends.' });
  }
});
app.post('/api/social/presence', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    await touchPresence(uid);
    r.json({ ok: true });
  } catch (error) {
    console.error('Could not update social presence:', error);
    r.status(500).json({ error: 'Could not update online status.' });
  }
});
app.post('/api/social/requests', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    const result = await sendFriendRequest(uid, typeof q.body?.friendCode === 'string' ? q.body.friendCode : '');
    if ('error' in result) return r.status(result.status).json({ error: result.error });
    r.status(201).json(result);
  } catch (error) {
    console.error('Could not send friend request:', error);
    r.status(500).json({ error: 'Could not send friend request.' });
  }
});
app.patch('/api/social/requests/:id', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    if (typeof q.body?.accept !== 'boolean') return r.status(400).json({ error: 'Choose whether to accept the request.' });
    const result = await respondFriendRequest(uid, String(q.params.id), q.body.accept);
    if ('error' in result) return r.status(result.status).json({ error: result.error });
    r.json(result);
  } catch (error) {
    console.error('Could not update friend request:', error);
    r.status(500).json({ error: 'Could not update friend request.' });
  }
});
app.delete('/api/social/friends/:uid', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    const result = await removeFriend(uid, String(q.params.uid));
    if ('error' in result) return r.status(result.status).json({ error: result.error });
    r.json(result);
  } catch (error) {
    console.error('Could not remove friend:', error);
    r.status(500).json({ error: 'Could not remove friend.' });
  }
});
app.get('/api/social/friends/:uid/messages', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    const result = await getFriendMessages(uid, String(q.params.uid));
    if (!Array.isArray(result)) return r.status(result.status).json({ error: result.error });
    r.json(result);
  } catch (error) {
    console.error('Could not load friend chat:', error);
    r.status(500).json({ error: 'Could not load chat messages.' });
  }
});
app.post('/api/social/friends/:uid/messages', async (q, r) => {
  try {
    const uid = await socialAccount(q, r);
    if (!uid) return;
    const result = await sendFriendMessage(uid, String(q.params.uid), typeof q.body?.text === 'string' ? q.body.text : '');
    if ('error' in result) return r.status(result.status).json({ error: result.error });
    r.status(201).json(result);
  } catch (error) {
    console.error('Could not send friend chat message:', error);
    r.status(500).json({ error: 'Could not send chat message.' });
  }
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
app.delete('/api/auth/account', async (q, r) => {
  try {
    const token = String(q.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const acc = await getAccountByToken(token);
    if (!acc) return r.status(401).json({ error: 'Unauthorized' });
    await deleteAccount(acc.uid);
    r.json({ ok: true });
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
