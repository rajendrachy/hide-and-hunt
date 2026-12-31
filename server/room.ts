import { Room, Client, matchMaker } from '@colyseus/core';
import { Game } from './game';
import { addResult, getAccountByToken, getAccountByUid, getProfile } from './db';
import { CFG, CHARS } from '../shared/rules';
import { CHAT, LineId, SURVIVAL_CHARS } from '../shared/chars';
import { MAPS } from '../shared/map';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => Array.from({ length: 5 }, () => ALPHABET[Math.random() * ALPHABET.length | 0]).join('');

export class HideRoom extends Room {
  maxClients = CFG.maxPlayers;
  game = new Game();
  host = '';
  private isPrivate = false;
  private roomLocked = false;
  private uids = new Map<string, string>();
  private lastPhase = 'lobby';
  private chatAt = new Map<string, number>();

  private currentMap() {
    if (this.game.phase !== 'lobby') return this.game.map;
    const votes = new Map<string, number>();
    for (const p of this.game.list) {
      if (!p.ai) votes.set(p.vote, (votes.get(p.vote) ?? 0) + 1);
    }
    let bestId = this.game.map.id;
    let bestVotes = -1;
    for (const [id, count] of votes.entries()) {
      if (count > bestVotes) { bestVotes = count; bestId = id as typeof bestId; }
    }
    return MAPS[bestId] ?? this.game.map;
  }

  private async updateMetadata() {
    const humans = this.game.list.filter(p => !p.ai);
    const map = this.currentMap();
    const metadata = {
      phase: this.game.phase,
      mapId: map.id,
      mapName: map.name,
      mode: map.mode ?? 'ghost',
      playerCount: humans.length,
      maxPlayers: this.maxClients,
      locked: this.roomLocked,
      players: humans.map(p => ({
        name: p.name,
        isHost: p.id === this.host,
        ready: p.ready,
        char: p.char,
        connected: p.connected,
      })),
    };
    try {
      await this.setMetadata(metadata);
    } catch {
      /* room may be disposing */
    }
  }

  async onCreate(opts: any) {
    let id = code();
    while ((await matchMaker.query({ roomId: id })).length) id = code();
    this.roomId = id;
    if (opts?.private) { this.isPrivate = true; await this.setPrivate(true); }
    await this.updateMetadata();

    this.onMessage('input', (c, m) => this.game.setInput(c.sessionId, m));
    this.onMessage('action', (c, m) => this.game.action(c.sessionId, String(m)));
    this.onMessage('craft', (c, recipe) => c.send('craftResult', this.game.craft(c.sessionId, recipe)));
    this.onMessage('build', (c, kind) => c.send('craftResult', this.game.build(c.sessionId, kind)));
    this.onMessage('voxel', (c, message) => c.send('craftResult', this.game.voxelAction(c.sessionId, message?.action, message?.target)));
    this.onMessage('voxelSelect', (c, kind) => {
      if (!this.game.selectVoxelBlock(c.sessionId, kind)) c.send('craftResult', { ok: false, message: 'You do not have that block.' });
    });
    this.onMessage('ready', (c, v) => { const p = this.game.players.get(c.sessionId); if (p && this.game.phase === 'lobby') { p.ready = !!v; void this.updateMetadata(); } });
    this.onMessage('survivalDuration', (c, seconds) => {
      if (c.sessionId === this.host) this.game.setSurvivalDuration(seconds);
    });
    this.onMessage('char', (c, v) => { const p = this.game.players.get(c.sessionId); if (p && this.game.phase === 'lobby' && [...CHARS, ...SURVIVAL_CHARS].some(x => x.id === v)) { p.char = v; void this.updateMetadata(); } });
    this.onMessage('start', c => {
      const others = this.game.list.filter(p => !p.ai && p.id !== this.host);
      if (c.sessionId === this.host && this.game.canStart() && others.every(p => p.ready)) { this.game.start(); this.lock(); void this.updateMetadata(); }
    });
    this.onMessage('kick', (c, targetId) => {
      if (c.sessionId !== this.host || this.game.phase !== 'lobby' || typeof targetId !== 'string' || targetId === this.host) return;
      const target = this.clients.find(cl => cl.sessionId === targetId);
      target?.leave(4000);
      this.game.remove(targetId);
      void this.updateMetadata();
    });
    this.onMessage('toggleLock', async c => {
      if (c.sessionId !== this.host || this.game.phase !== 'lobby') return;
      this.roomLocked = !this.roomLocked;
      if (this.roomLocked) await this.lock();
      else await this.unlock();
      await this.updateMetadata();
    });
    this.onMessage('hunter', (c, v) => this.game.setHunter(c.sessionId, v));
    this.onMessage('vote', (c, v) => { if (this.game.phase === 'lobby') { this.game.vote(c.sessionId, v); void this.updateMetadata(); } });
    this.onMessage('rematch', c => this.game.requestRematch(c.sessionId));
    this.onMessage('mic', (c, on) => {
      const p = this.game.players.get(c.sessionId);
      if (p) p.mic = !!on;
    });
    this.onMessage('rtc', (c, m) => {
      if (!m || typeof m.to !== 'string') return;
      const target = this.clients.find(cl => cl.sessionId === m.to);
      if (target) target.send('rtc', { from: c.sessionId, sdp: m.sdp, ice: m.ice });
    });
    this.onMessage('chat', (c, v) => {
      const p = this.game.players.get(c.sessionId);
      if (!p || !CHAT.includes(v as LineId) || p.status !== 'active' || p.role !== 'survivor' || Date.now() - (this.chatAt.get(p.id) ?? 0) < 3000) return;
      this.chatAt.set(p.id, Date.now());
      this.game.say(p, v as LineId);
    });
    this.onMessage('ping', (c, t) => c.send('pong', t));

    let n = 0;
    this.setSimulationInterval(dt => {
      this.game.tick(Math.min(dt, 100) / 1000);
      this.phaseChanged();
      this.sendSpeech();
      // 30 Hz simulation; 15 Hz snapshots in a match, 5 Hz in the lobby
      if (++n % (this.game.phase === 'lobby' ? 6 : 2)) return;
      for (const c of this.clients) if (this.game.players.has(c.sessionId)) c.send('s', { ...this.game.view(c.sessionId), host: this.host, priv: this.isPrivate, locked: this.roomLocked });
    }, 1000 / 30);
  }

  /** Survivor lines reach survivors only. The hunter's voice carries to survivors who are close. */
  private sendSpeech() {
    for (const say of this.game.says.splice(0)) {
      const from = this.game.players.get(say.id);
      if (!from) continue;
      for (const c of this.clients) {
        const to = this.game.players.get(c.sessionId);
        if (!to) continue;
        const hears = to === from || (from.role === 'survivor' ? to.role === 'survivor' : to.role === 'survivor' && Math.hypot(to.x - from.x, to.z - from.z) < 12);
        if (hears) c.send('say', say);
      }
    }
  }

  private phaseChanged() {
    const phase = this.game.phase;
    if (phase === this.lastPhase) return;
    this.lastPhase = phase;
    if (phase === 'results') {
      for (const p of this.game.list) {
        const uid = this.uids.get(p.id);
        if (uid) addResult(uid, this.game.reward(p), (p.role === 'hunter') === (this.game.winner === 'hunters'), p.role).catch(console.error);
      }
    }
    if (phase === 'lobby' && !this.roomLocked) this.unlock();
    void this.updateMetadata();
  }

  async onJoin(client: Client, o: any) {
    if (this.game.phase !== 'lobby') throw new Error('Already playing — you are not able to join.');
    const requestedUid = typeof o?.uid === 'string' ? o.uid.slice(0, 64) : '';
    const token = typeof o?.token === 'string' ? o.token : '';
    let uid = '';
    if (token) {
      const account = await getAccountByToken(token);
      if (!account || (requestedUid && account.uid !== requestedUid)) throw new Error('Unauthorized account.');
      uid = account.uid;
    } else if (requestedUid) {
      if (await getAccountByUid(requestedUid)) throw new Error('Sign in to this account.');
      uid = requestedUid;
    }
    if (uid) {
      for (const [sid, existingUid] of [...this.uids.entries()]) {
        if (existingUid === uid && sid !== client.sessionId) {
          this.clients.find(cl => cl.sessionId === sid)?.leave(4000);
          this.game.remove(sid);
          this.uids.delete(sid);
          if (this.host === sid) this.host = client.sessionId;
        }
      }
    }
    const baseName = String(o?.name || 'Player').trim().slice(0, 14) || 'Player';
    let finalName = baseName;
    let n = 2;
    while (this.game.list.some(p => p.name.toLowerCase() === finalName.toLowerCase())) {
      const suffix = `_${n++}`;
      finalName = baseName.slice(0, 14 - suffix.length) + suffix;
    }
    const player = this.game.add(client.sessionId, finalName, o?.char);
    this.game.setHunter(client.sessionId, o?.hunter);
    if (uid) {
      this.uids.set(client.sessionId, uid);
      try {
        const profile = await getProfile(uid);
        if (this.game.players.get(client.sessionId) === player) player.cosmetics = profile.cosmetics.equipped;
      } catch (error) {
        console.error(`Could not load cosmetics for ${client.sessionId}.`, error);
      }
    }
    if (!this.host || !this.game.players.has(this.host)) this.host = client.sessionId;
    await this.updateMetadata();
  }

  async onLeave(client: Client, consented: boolean) {
    const p = this.game.players.get(client.sessionId);
    if (!p) return;
    p.connected = false;
    p.mic = false;
    p.input = { ...p.input, mx: 0, mz: 0, use: false, sprint: false };
    if (this.host === p.id) this.host = this.game.list.find(o => !o.ai && o.connected)?.id ?? this.host;
    void this.updateMetadata();
    try {
      // Only hold spot for reconnection during an active match; in lobby/results remove immediately.
      if (consented || this.game.phase === 'lobby' || this.game.phase === 'results') throw new Error('left');
      await this.allowReconnection(client, CFG.reconnect);
      p.connected = true;
      void this.updateMetadata();
    } catch {
      this.game.remove(p.id);
      this.uids.delete(p.id);
      if (this.host === p.id) this.host = this.game.list.find(o => !o.ai && o.connected)?.id ?? '';
      void this.updateMetadata();
    }
  }
}
