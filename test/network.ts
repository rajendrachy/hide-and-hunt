/** Real server, real WebSocket clients (test clients only; the game has no bots). */
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Client, Room } from 'colyseus.js';

const port = 2999;
const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');
const server = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
  env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'inherit'],
  detached: process.platform !== 'win32',
});
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const views = new Map<Room, any>();
const watch = (r: Room) => { r.onMessage('s', v => views.set(r, v)); r.onMessage('pong', () => {}); return r; };
try {
  await new Promise((r, rej) => {
    server.once('error', rej);
    server.stdout!.on('data', d => String(d).includes('HIDE') && r(0));
  });
  // Auth API: register, duplicate reject, wrong pass reject, login, me
  const base = `http://localhost:${port}`;
  const reg = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Hero_1', password: 'secret' }) });
  assert.equal(reg.status, 200);
  const regData = await reg.json() as any;
  assert.equal(regData.username, 'Hero_1');
  assert.ok(regData.token && regData.uid);
  assert.match(regData.friendCode, /^[A-HJ-NP-Z2-9]{8}$/);
  const dup = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'hero_1', password: 'secret' }) });
  assert.equal(dup.status, 409);
  const bad = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Hero_1', password: 'wrong' }) });
  assert.equal(bad.status, 401);
  const ok = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'hero_1', password: 'secret' }) });
  assert.equal(ok.status, 200);
  const loginData = await ok.json() as any;
  assert.equal(loginData.friendCode, regData.friendCode, 'friend code is stable across sign-ins');
  const me = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${regData.token}` } });
  assert.equal(me.status, 200);
  assert.equal((await me.json() as any).uid, regData.uid);
  const guestSocial = await fetch(`${base}/api/social`);
  assert.equal(guestSocial.status, 401, 'guest cannot access account social data');
  const friendReg = await fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Friend_2', password: 'secret' }),
  });
  assert.equal(friendReg.status, 200);
  const friendAccount = await friendReg.json() as any;
  assert.match(friendAccount.friendCode, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.notEqual(friendAccount.friendCode, regData.friendCode);
  const friendHeaders = { Authorization: `Bearer ${friendAccount.token}`, 'Content-Type': 'application/json' };
  const heroHeaders = { Authorization: `Bearer ${regData.token}`, 'Content-Type': 'application/json' };
  const sentRequest = await fetch(`${base}/api/social/requests`, {
    method: 'POST', headers: heroHeaders, body: JSON.stringify({ friendCode: friendAccount.friendCode.toLowerCase() }),
  });
  assert.equal(sentRequest.status, 201, 'friend code accepts lowercase input');
  assert.equal((await fetch(`${base}/api/social/requests`, {
    method: 'POST', headers: heroHeaders, body: JSON.stringify({ friendCode: friendAccount.friendCode }),
  })).status, 409, 'duplicate pending request is rejected');
  assert.equal((await fetch(`${base}/api/social/requests`, {
    method: 'POST', headers: heroHeaders, body: JSON.stringify({ friendCode: regData.friendCode }),
  })).status, 400, 'cannot friend yourself');
  await fetch(`${base}/api/social/presence`, { method: 'POST', headers: heroHeaders });
  await fetch(`${base}/api/social/presence`, { method: 'POST', headers: friendHeaders });
  const incoming = await (await fetch(`${base}/api/social`, { headers: friendHeaders })).json() as any;
  assert.equal(incoming.incoming[0].username, 'Hero_1');
  const requestId = incoming.incoming[0].id;
  assert.equal((await fetch(`${base}/api/social/requests/${requestId}`, {
    method: 'PATCH', headers: heroHeaders, body: JSON.stringify({ accept: true }),
  })).status, 404, 'only recipient can accept a request');
  assert.equal((await fetch(`${base}/api/social/requests/${requestId}`, {
    method: 'PATCH', headers: friendHeaders, body: JSON.stringify({ accept: true }),
  })).status, 200);
  const heroSocial = await (await fetch(`${base}/api/social`, { headers: heroHeaders })).json() as any;
  assert.equal(heroSocial.friends[0].uid, friendAccount.uid);
  assert.equal(heroSocial.friends[0].online, true, 'recent heartbeat is shown as online');
  const chatSend = await fetch(`${base}/api/social/friends/${friendAccount.uid}/messages`, {
    method: 'POST', headers: heroHeaders, body: JSON.stringify({ text: '  Hello friend!  ' }),
  });
  assert.equal(chatSend.status, 201);
  const savedMessage = await chatSend.json() as any;
  assert.equal(savedMessage.text, 'Hello friend!');
  const friendChat = await fetch(`${base}/api/social/friends/${regData.uid}/messages`, { headers: friendHeaders });
  assert.equal((await friendChat.json() as any)[0].text, 'Hello friend!', 'messages are readable by the other friend');
  assert.equal((await fetch(`${base}/api/social/friends/not-a-friend/messages`, { headers: heroHeaders })).status, 403);
  assert.equal((await fetch(`${base}/api/social/friends/${friendAccount.uid}/messages`, {
    method: 'POST', headers: heroHeaders, body: JSON.stringify({ text: 'x'.repeat(501) }),
  })).status, 400, 'chat message length is bounded');
  assert.equal((await fetch(`${base}/api/social/friends/${friendAccount.uid}`, {
    method: 'DELETE', headers: heroHeaders,
  })).status, 200);
  assert.equal((await fetch(`${base}/api/social/friends/${friendAccount.uid}/messages`, { headers: heroHeaders })).status, 403,
    'removed friends can no longer read the chat');
  const guestCosmetic = await fetch(`${base}/api/cosmetics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: regData.uid, id: 'outfit_ember', action: 'buy' }),
  });
  assert.equal(guestCosmetic.status, 401, 'guest request cannot modify an account profile');
  const unaffordableCosmetic = await fetch(`${base}/api/cosmetics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
    body: JSON.stringify({ uid: 'ignored', id: 'outfit_ember', action: 'buy' }),
  });
  assert.equal(unaffordableCosmetic.status, 400, 'server checks coin balance before purchase');

  const client = new Client(`ws://localhost:${port}`);
  const accountRoom = watch(await client.create('hide', { private: true, name: 'Account', uid: regData.uid, token: regData.token }));
  await wait(300);
  assert.equal(views.get(accountRoom).me.cosmetics.outfit, 'outfit_classic', 'authenticated account loadout reaches the match');
  await accountRoom.leave();
  await assert.rejects(client.create('hide', { private: true, name: 'Expired', uid: 'expired-user', token: 'expired-token' }), /Unauthorized account/);
  await assert.rejects(client.create('hide', { private: true, name: 'Spoof', uid: regData.uid }), 'account UID alone cannot join as that account');
  const host = watch(await client.create('hide', { private: true, name: 'Host' }));
  assert.match(host.roomId, /^[A-Z2-9]{5}$/);
  const others: Room[] = [];
  for (let i = 0; i < 9; i++) others.push(watch(await client.joinById(host.roomId, { name: 'G' + i })));
  await assert.rejects(client.joinById(host.roomId, {}), 'room caps at 10');
  const stranger = await client.joinOrCreate('hide', { name: 'PublicHost' });
  assert.notEqual(stranger.roomId, host.roomId, 'quick match skips private rooms');
  await wait(250);
  const activeLobby = await (await fetch(`${base}/api/active-players`)).json() as any;
  assert.equal(activeLobby.rooms.some((r: any) => r.roomId === host.roomId), false, 'private rooms stay hidden from active players list');
  const listedPublic = activeLobby.rooms.find((r: any) => r.roomId === stranger.roomId);
  assert.ok(listedPublic, 'public lobby appears in active players');
  assert.equal(listedPublic.joinable, true, 'public lobby is joinable in starting phase');
  assert.equal(listedPublic.players[0].name, 'PublicHost');
  stranger.send('start'); await wait(300);
  const activePlaying = await (await fetch(`${base}/api/active-players`)).json() as any;
  const listedPlaying = activePlaying.rooms.find((r: any) => r.roomId === stranger.roomId);
  assert.ok(listedPlaying, 'playing public room still appears in active players');
  assert.equal(listedPlaying.joinable, false, 'playing room is not joinable');
  assert.match(listedPlaying.statusText, /Already playing/i);
  await assert.rejects(client.joinById(stranger.roomId, { name: 'LateJoiner' }), 'cannot join a game that already started');
  await stranger.leave();

  others.forEach(r => r.send('ready', true)); await wait(300);
  host.send('mic', true); await wait(300);
  assert.equal(views.get(others[0]).players.find((p: any) => p.id === host.sessionId).mic, true, 'mic on synced');
  host.send('mic', false); await wait(300);
  assert.equal(views.get(others[0]).players.find((p: any) => p.id === host.sessionId).mic, false, 'mic off synced');
  host.send('start'); await wait(400);
  assert.equal(views.get(host).phase, 'prep');
  assert.equal(views.get(host).players.length, 10);

  const mover = others.find(r => views.get(r).me.role === 'survivor')!;
  const before = views.get(mover).me.z;
  mover.send('input', { mz: 1, mx: 0, seq: 1 }); await wait(400); mover.send('input', { seq: 2 }); await wait(200);
  const after = views.get(mover).me.z;
  assert.ok(Math.abs(after - before) > 0.5, 'server moved player');
  const seen = views.get(host).players.find((p: any) => p.id === mover.sessionId).pos;
  if (seen) assert.ok(Math.abs(seen[1] - after) < 0.2, 'others see the movement');

  const token = mover.reconnectionToken, id = mover.sessionId;
  (mover as any).connection.close(4001); await wait(500);
  assert.equal(views.get(host).players.find((p: any) => p.id === id).connected, false);
  const back = watch(await client.reconnect(token)); await wait(400);
  assert.equal(back.sessionId, id);
  assert.ok(Math.abs(views.get(back).me.z - after) < 0.2, 'position preserved');

  // Privacy policy, assetlinks, and Play Store account deletion flow
  const privacy = await fetch(`${base}/privacy.html`);
  assert.equal(privacy.status, 200);
  const delAcc = await fetch(`${base}/api/auth/account`, { method: 'DELETE', headers: friendHeaders });
  assert.equal(delAcc.status, 200);
  const afterDelMe = await fetch(`${base}/api/auth/me`, { headers: friendHeaders });
  assert.equal(afterDelMe.status, 401, 'deleted account token is rejected');
  console.log('network: all passed (10 clients)');
} finally {
  if (server.pid) {
    if (process.platform === 'win32') server.kill();
    else process.kill(-server.pid);
  }
}
process.exit(0);
