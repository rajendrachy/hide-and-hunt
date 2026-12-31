import { useEffect, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { View } from '../../server/game';
import { CHARS, HUNTERS, SURVIVAL_CHARS, LANGS, Lang, charIntro } from '../../shared/chars';
import { MAPS, MAP_IDS } from '../../shared/map';
import type { GameMode } from '../../shared/map';
import { SURVIVAL_TIME_OPTIONS } from '../../shared/rules';
import { COSMETICS, DEFAULT_LOADOUT } from '../../shared/cosmetics';
import type { CosmeticItem, CosmeticSlot } from '../../shared/cosmetics';
import Preview from './Preview';
import MapArt from './MapArt';
import { speak } from './voice';
import type { FriendMessage, Profile, SocialSnapshot } from '../../server/db';
import GameScreen from './Game';
import { client, uid, remember, remembered, profileUrlFor, apiBase, loadAuth, saveAuth, AuthUser } from './net';
import { load, save, defaultLayout, Settings, Quality } from './settings';
import { VoiceChat } from './rtc';

type Snapshot = View & { host: string; priv?: boolean; locked?: boolean };
type Panel = '' | 'settings' | 'install' | 'profile' | 'friends' | 'characters' | 'help' | 'shop' | 'active';
type ActiveRoomPlayer = { name: string; isHost: boolean; ready: boolean; char: string; connected?: boolean };
type ActiveRoomInfo = {
  roomId: string;
  phase: 'lobby' | 'prep' | 'playing' | 'results';
  mapId: string;
  mapName: string;
  mode: 'ghost' | 'survival';
  playerCount: number;
  maxPlayers: number;
  locked: boolean;
  joinable: boolean;
  statusText: string;
  players: ActiveRoomPlayer[];
};
type ActivePlayersResponse = { totalActivePlayers: number; rooms: ActiveRoomInfo[] };
const stored = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const lowMemory = ((navigator as any).deviceMemory ?? 4) < 4;

export default function App() {
  const [room, setRoom] = useState<Room | null>(null);
  const activeRoom = useRef<Room | null>(null);
  const [view, setView] = useState<Snapshot | null>(null);
  const viewRef = useRef<View | null>(null);
  const [name, setName] = useState(() => stored('hh-name', ''));
  const [char, setChar] = useState(() => stored('hh-char', 'runner'));
  const [survivalChar, setSurvivalChar] = useState(() => stored('hh-survival-char', 'forager'));
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [panel, setPanel] = useState<Panel>('');
  const [panelHistory, setPanelHistory] = useState<Panel[]>([]);
  const openPanel = (next: Panel) => { setPanelHistory(history => [...history, panel]); setPanel(next); };
  const backPanel = () => {
    setPanel(panelHistory[panelHistory.length - 1] ?? '');
    setPanelHistory(history => history.slice(0, -1));
  };
  const clearPanels = () => { setPanel(''); setPanelHistory([]); };
  const [editing, setEditing] = useState(false);
  const [settings, setS] = useState(load);
  const setSettings = (s: Settings) => { setS(s); save(s); };
  const [installer, setInstaller] = useState<any>(null);
  const [installPop, setInstallPop] = useState(() => {
    try { return !matchMedia('(display-mode: standalone)').matches && !sessionStorage.getItem('hh-install-dismissed'); }
    catch { return false; }
  });
  const [xp, setXp] = useState<Profile | null>(null);
  const leaving = useRef(false);
  const [hunter, setHunterId] = useState(() => stored('hh-hunter', 'warden'));
  const [tab, setTab] = useState<'survivor' | 'hunter'>('survivor');
  const [mapCategory, setMapCategory] = useState<GameMode>('ghost');
  const [micOn, setMicOn] = useState(false);
  const rtc = useRef<VoiceChat | null>(null);
  const [auth, setAuth] = useState<AuthUser | null>(loadAuth);
  const [authMode, setAuthMode] = useState<'register' | 'login'>('login');
  const [authUser, setAuthUser] = useState(() => stored('hh-name', ''));
  const [authPass, setAuthPass] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [social, setSocial] = useState<SocialSnapshot | null>(null);
  const [socialError, setSocialError] = useState('');
  const [socialNotice, setSocialNotice] = useState('');
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [selectedFriend, setSelectedFriend] = useState('');
  const [messages, setMessages] = useState<FriendMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [socialBusy, setSocialBusy] = useState(false);
  const [friendCodeCopied, setFriendCodeCopied] = useState(false);
  const [shopSlot, setShopSlot] = useState<CosmeticSlot>('outfit');
  const [shopPreviewId, setShopPreviewId] = useState('');
  const [shopError, setShopError] = useState('');
  const [activeData, setActiveData] = useState<ActivePlayersResponse>({ totalActivePlayers: 0, rooms: [] });
  const [activeError, setActiveError] = useState('');
  const [activeLoading, setActiveLoading] = useState(false);
  const [confirmDeleteAcc, setConfirmDeleteAcc] = useState(false);
  const activeUid = auth?.uid ?? uid;

  useEffect(() => { const c = new URLSearchParams(location.search).get('room'); if (c) setCode(c.toUpperCase().slice(0, 5)); }, []);
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setInstaller(e); };
    addEventListener('beforeinstallprompt', f);
    return () => removeEventListener('beforeinstallprompt', f);
  }, []);
  useEffect(() => {
    if (room) return;
    let active = true;
    fetch(profileUrlFor(activeUid))
      .then(async r => {
        if (!r.ok) throw new Error('Profile request failed.');
        return r.json() as Promise<Profile>;
      })
      .then(profile => { if (active) setXp(profile); })
      .catch(() => { if (active) setError('Could not load player profile.'); });
    return () => { active = false; };
  }, [room, activeUid]);
  useEffect(() => { if (view?.phase && view.phase !== 'results') setError(''); }, [view?.phase]);
  useEffect(() => {
    if (!room) return;
    const keepAlive = window.setInterval(() => {
      try { room.send('ping', Date.now()); } catch { /* ignore */ }
    }, 15_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        try { room.send('ping', Date.now()); } catch { /* ignore */ }
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(keepAlive);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [room]);
  useEffect(() => {
    if (!view || !rtc.current) return;
    rtc.current.syncPeers(view.players.filter(p => !p.ai && p.connected).map(p => p.id));
  }, [view]);

  function attach(r: Room) {
    if (activeRoom.current && activeRoom.current !== r) {
      leaving.current = true;
      try { activeRoom.current.leave(true); } catch { /* ignore */ }
    }
    activeRoom.current = r;
    leaving.current = false;
    rtc.current?.dispose();
    rtc.current = new VoiceChat(r, msg => setError(msg));
    setMicOn(false);
    remember(r); setRoom(r); setError(''); setLost(false); clearPanels();
    r.onMessage('say', () => {});
    r.onMessage('s', (v: Snapshot) => {
      if (activeRoom.current !== r) return;
      viewRef.current = v; setView(v); remember(r);
    });
    r.onMessage('pong', () => {});
    r.onLeave(async (code) => {
      if (leaving.current || activeRoom.current !== r) return;
      const phase = viewRef.current?.phase;
      if (code === 1000 || code === 4000) return reset(code === 4000 ? 'Removed from room.' : '');
      if (!phase || phase === 'lobby' || phase === 'results') return reset('Disconnected from room.');
      const token = r.reconnectionToken;
      const startedAt = Date.now();
      for (let i = 0; Date.now() - startedAt < 300_000; i++) {
        if (i === 1) setLost(true);
        if (i > 0) await new Promise(res => setTimeout(res, i < 5 ? 1500 : 3000));
        if (leaving.current || activeRoom.current !== r) return;
        try {
          return attach(await client.reconnect(token));
        } catch (err: any) {
          const msg = String(err?.message ?? '').toLowerCase();
          if (msg.includes('not found') || msg.includes('expired') || msg.includes('invalid') || err?.code === 4212) {
            return reset('Match ended or inactive for over 5 minutes.');
          }
        }
      }
      reset('Connection lost after 5 minutes of inactivity.');
    });
  }
  function reset(message = '') {
    activeRoom.current = null;
    rtc.current?.dispose(); rtc.current = null; setMicOn(false);
    remember(null); setRoom(null); setView(null); viewRef.current = null; setLost(false); clearPanels(); setEditing(false); setError(message);
    setMapCategory('ghost'); setTab('survivor');
  }
  const toggleMic = async () => {
    if (!rtc.current) return;
    setMicOn(await rtc.current.setMic(!micOn));
  };
  const leave = () => { leaving.current = true; room?.leave(true); reset(); };

  useEffect(() => {
    const token = remembered();
    if (!token) return;
    setBusy(true);
    client.reconnect(token).then(attach).catch(() => remember(null)).finally(() => setBusy(false));
  }, []);
  const lobbyVote = view?.players.find(player => player.id === view.me.id)?.vote;
  const lobbyMode = lobbyVote ? MAPS[lobbyVote].mode ?? 'ghost' : 'ghost';
  const lobbyCharacter = lobbyMode === 'survival' ? survivalChar : char;
  useEffect(() => {
    if (!room || view?.phase !== 'lobby' || !lobbyVote) return;
    setMapCategory(MAPS[lobbyVote].mode ?? 'ghost');
  }, [room, view?.phase, lobbyVote]);
  useEffect(() => {
    if (room && view?.phase === 'lobby') room.send('char', lobbyCharacter);
  }, [room, view?.phase, lobbyCharacter]);
  useEffect(() => {
    if (mapCategory === 'survival' && tab === 'hunter') setTab('survivor');
  }, [mapCategory, tab]);

  async function submitAuth(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true); setAuthErr('');
    try {
      const res = await fetch(`${apiBase}/api/auth/${authMode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: authUser, password: authPass }),
      });
      const data = await res.json();
      if (!res.ok) { setAuthErr(data.error || 'Authentication failed.'); return; }
      const user: AuthUser = { username: data.username, uid: data.uid, token: data.token, friendCode: data.friendCode };
      saveAuth(user); setAuth(user);
      setName(user.username); keep('hh-name', user.username);
      setAuthPass('');
    } catch {
      setAuthErr('Could not reach the server.');
    } finally { setBusy(false); }
  }
  const playAsGuest = () => {
    const g: AuthUser = { username: name.trim() || 'Guest', uid, token: '', guest: true };
    saveAuth(g); setAuth(g); setAuthErr('');
  };
  const logout = () => {
    setConfirmDeleteAcc(false);
    saveAuth(null); setAuth(null); clearPanels(); setXp(null);
  };
  const deleteMyAccount = async () => {
    if (!auth?.token || auth.guest || busy) return;
    setBusy(true); setError('');
    try {
      const res = await fetch(`${apiBase}/api/auth/account`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      if (!res.ok) throw new Error('Could not delete account.');
      logout();
    } catch {
      setError('Could not delete account right now.');
    } finally {
      setBusy(false);
    }
  };
  async function socialRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if (!auth?.token || auth.guest) throw new Error('Sign in with an account to use friends and chat.');
    const response = await fetch(`${apiBase}${path}`, {
      method,
      headers: { Authorization: `Bearer ${auth.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json() as T & { error?: string };
    if (!response.ok) throw new Error(data.error || 'The social request failed.');
    return data;
  }
  async function refreshSocial() {
    const snapshot = await socialRequest<SocialSnapshot>('/api/social');
    setSocial(snapshot);
    setSelectedFriend(current => current && snapshot.friends.some(friend => friend.uid === current) ? current : '');
  }
  useEffect(() => {
    if (!auth?.token || auth.guest) {
      setSocial(null); setSelectedFriend(''); setMessages([]);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        await socialRequest('/api/social/presence', 'POST');
        const snapshot = await socialRequest<SocialSnapshot>('/api/social');
        if (active) {
          setSocial(snapshot);
          setSocialError('');
          setSelectedFriend(current => current && snapshot.friends.some(friend => friend.uid === current) ? current : '');
        }
      } catch (error) {
        if (active) setSocialError(error instanceof Error ? error.message : 'Could not load friends.');
      }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 12_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [auth?.token, auth?.guest]);
  useEffect(() => {
    if (panel !== 'friends' || !selectedFriend || !auth?.token || auth.guest) {
      setMessages([]);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const list = await socialRequest<FriendMessage[]>(`/api/social/friends/${encodeURIComponent(selectedFriend)}/messages`);
        if (active) setMessages(list);
      } catch (error) {
        if (active) setSocialError(error instanceof Error ? error.message : 'Could not load chat.');
      }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 2_500);
    return () => { active = false; window.clearInterval(timer); };
  }, [panel, selectedFriend, auth?.token, auth?.guest]);
  async function onSendFriendRequest(event: React.FormEvent) {
    event.preventDefault();
    setSocialBusy(true); setSocialError(''); setSocialNotice('');
    try {
      await socialRequest('/api/social/requests', 'POST', { friendCode: friendCodeInput });
      setFriendCodeInput(''); setSocialNotice('Friend request sent.');
      await refreshSocial();
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Could not send friend request.');
    } finally { setSocialBusy(false); }
  }
  async function onRespondFriendRequest(requestId: string, accept: boolean) {
    setSocialBusy(true); setSocialError(''); setSocialNotice('');
    try {
      await socialRequest(`/api/social/requests/${encodeURIComponent(requestId)}`, 'PATCH', { accept });
      setSocialNotice(accept ? 'Friend request accepted.' : 'Friend request declined.');
      await refreshSocial();
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Could not update friend request.');
    } finally { setSocialBusy(false); }
  }
  async function onRemoveFriend(friendUid: string) {
    setSocialBusy(true); setSocialError(''); setSocialNotice('');
    try {
      await socialRequest(`/api/social/friends/${encodeURIComponent(friendUid)}`, 'DELETE');
      if (selectedFriend === friendUid) { setSelectedFriend(''); setMessages([]); }
      setSocialNotice('Friend removed.');
      await refreshSocial();
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Could not remove friend.');
    } finally { setSocialBusy(false); }
  }
  async function onSendChat(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedFriend || !chatDraft.trim()) return;
    setSocialBusy(true); setSocialError('');
    try {
      const message = await socialRequest<FriendMessage>(
        `/api/social/friends/${encodeURIComponent(selectedFriend)}/messages`, 'POST', { text: chatDraft },
      );
      setMessages(current => [...current.filter(item => item.id !== message.id), message].slice(-50));
      setChatDraft('');
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Could not send chat message.');
    } finally { setSocialBusy(false); }
  }
  async function copyFriendCode() {
    const friendCode = social?.friendCode ?? auth?.friendCode;
    if (!friendCode) return;
    try {
      await navigator.clipboard.writeText(friendCode);
      setFriendCodeCopied(true);
      window.setTimeout(() => setFriendCodeCopied(false), 1800);
    } catch {
      setSocialError('Could not copy the friend code. Select and copy it manually.');
    }
  }
  async function changeCosmetic(item: CosmeticItem, action: 'buy' | 'equip') {
    if (busy) return;
    setBusy(true); setShopError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth?.token) headers.Authorization = `Bearer ${auth.token}`;
      const response = await fetch(`${apiBase}/api/cosmetics`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ uid: activeUid, id: item.id, action }),
      });
      const data = await response.json() as Profile | { error?: string };
      if (!response.ok) { setShopError(('error' in data && data.error) || 'Could not update this cosmetic.'); return; }
      if (!('cosmetics' in data)) throw new Error('The server returned an invalid player profile.');
      setXp(data);
    } catch (error) {
      setShopError(error instanceof Error ? error.message : 'Could not reach the server.');
    } finally { setBusy(false); }
  }

  async function refreshActivePlayers(showSpinner = false) {
    if (showSpinner) setActiveLoading(true);
    try {
      const response = await fetch(`${apiBase}/api/active-players`);
      if (!response.ok) throw new Error('Could not load active players.');
      const data = await response.json() as ActivePlayersResponse;
      setActiveData({
        totalActivePlayers: typeof data.totalActivePlayers === 'number' ? data.totalActivePlayers : 0,
        rooms: Array.isArray(data.rooms) ? data.rooms : [],
      });
      setActiveError('');
    } catch (error) {
      setActiveError(error instanceof Error ? error.message : 'Could not load active players.');
    } finally {
      if (showSpinner) setActiveLoading(false);
    }
  }
  useEffect(() => {
    if (room) return;
    void refreshActivePlayers(panel === 'active');
    const timer = window.setInterval(() => { void refreshActivePlayers(false); }, 5_000);
    return () => window.clearInterval(timer);
  }, [room, panel]);
  async function connect(kind: 'solo' | 'quick' | 'create' | 'join', targetRoomId?: string) {
    if (busy) return;
    setBusy(true); setError(''); setActiveError('');
    if (activeRoom.current) {
      leaving.current = true;
      try { activeRoom.current.leave(true); } catch { /* ignore */ }
      reset();
    }
    const playerName = auth && !auth.guest ? auth.username : (name.trim() || 'Player');
    keep('hh-name', playerName);
    const opts = { name: playerName, char, hunter, uid: activeUid, token: auth?.token ?? '' };
    const joinId = (targetRoomId ?? code).trim().toUpperCase();
    try {
      const joined = kind === 'quick' ? await client.joinOrCreate('hide', opts)
        : kind === 'create' ? await client.create('hide', { ...opts, private: true })
        : kind === 'solo' ? await client.create('hide', opts)
        : await client.joinById(joinId, opts);
      attach(joined);
    } catch (e: any) {
      const joinError = String(e?.message ?? '');
      if (auth && !auth.guest && /unauthorized account/i.test(joinError)) {
        saveAuth(null);
        setName(auth.username);
        setAuth(null);
        setAuthErr('Your saved sign-in has expired. Sign in again, or continue as a guest. If your account was created without persistent storage, it may need to be created again.');
        return;
      }
      const msg = kind === 'join'
        ? (/already playing/i.test(joinError) || /locked/i.test(joinError)
          ? 'Already playing — you are not able to join this game.'
          : 'Could not join. Check the code, or the room is full or already playing.')
        : `Could not connect to the server. ${e?.message ?? ''}`;
      setError(msg);
      if (targetRoomId) {
        setActiveError(msg);
        void refreshActivePlayers(false);
      }
    } finally { setBusy(false); }
  }

  const say = (text: string, pitch: number, rate: number, lang: Lang = settings.lang) => { if (settings.voice) speak(text, pitch, rate, lang); };
  const pickChar = (id: string) => {
    const roster = mapCategory === 'survival' ? SURVIVAL_CHARS : CHARS;
    const selected = roster.find(x => x.id === id);
    if (!selected) return;
    if (mapCategory === 'survival') {
      setSurvivalChar(id); keep('hh-survival-char', id);
    } else {
      setChar(id); keep('hh-char', id);
    }
    say(charIntro('survivor', selected.id, settings.lang), selected.pitch, selected.rate);
  };
  const pickHunter = (id: string) => {
    setHunterId(id); keep('hh-hunter', id); room?.send('hunter', id);
    const h = HUNTERS.find(x => x.id === id)!; say(charIntro('hunter', h.id, settings.lang), h.pitch, h.rate);
  };
  const inMatch = view && (view.phase === 'prep' || view.phase === 'playing');
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
  const myChar = CHARS.find(c => c.id === char) ?? CHARS[0];
  const lobbyPreviewChar = mapCategory === 'survival'
    ? SURVIVAL_CHARS.find(c => c.id === survivalChar) ?? SURVIVAL_CHARS[0]
    : myChar;
  const myHunter = HUNTERS.find(h => h.id === hunter) ?? HUNTERS[0];
  const loadout = xp?.cosmetics?.equipped ?? DEFAULT_LOADOUT;
  const previewCosmetic = COSMETICS.find(item => item.id === (shopPreviewId || loadout[shopSlot]));

  const charGrid = (
    <div className="chars">
      {tab === 'survivor'
        ? (mapCategory === 'survival' ? SURVIVAL_CHARS : CHARS).map(c => (
          <button key={c.id} className={(mapCategory === 'survival' ? survivalChar : char) === c.id ? 'on' : ''} onClick={() => pickChar(c.id)}>
            <div className="char-head"><i style={{ background: hex(c.color) }} /><b>{c.name}</b><span>{c.role}</span></div>
            <small>{c.ability}: {c.info}</small>
          </button>
        ))
        : HUNTERS.map(h => (
          <button key={h.id} className={hunter === h.id ? 'on' : ''} onClick={() => pickHunter(h.id)}>
            <div className="char-head"><i style={{ background: hex(h.eyes) }} /><b>{h.name}</b></div>
            <small>{h.ability}: {h.info}</small>
            <small className="muted">{h.bio}</small>
          </button>
        ))}
    </div>
  );

  const characters = <>
    <Preview interactive figures={[{ role: tab, id: tab === 'survivor' ? lobbyPreviewChar.id : hunter, outfit: loadout.outfit, effect: loadout.effect, pose: loadout.pose }]} height={240} />
    <div className="tabs">
      <button className={tab === 'survivor' ? 'on' : ''} onClick={() => setTab('survivor')}>Survivor</button>
      {mapCategory === 'ghost' && <button className={tab === 'hunter' ? 'on' : ''} onClick={() => setTab('hunter')}>Hunter</button>}
    </div>
    {charGrid}
  </>;

  const invite = async () => {
    const link = `${location.origin}/?room=${room!.roomId}`;
    try {
      if (navigator.share) await navigator.share({ title: 'HIDE & HUNT', text: `Join my room ${room!.roomId}`, url: link });
      else { await navigator.clipboard.writeText(link); setError('Invite link copied.'); }
    } catch { /* cancelled */ }
  };

  const settingsPanel = panel === 'settings' && (
    <div className="modal"><div>
      <h2>{inMatch ? 'Paused (the match continues)' : 'Settings'}</h2>
      <label>Graphics
        <select value={settings.quality} onChange={e => setSettings({ ...settings, quality: e.target.value as Quality })}>
          <option value="low">Low (battery saver)</option><option value="balanced">Balanced</option>
          <option value="high" disabled={lowMemory}>High{lowMemory ? ' (needs 4 GB)' : ''}</option>
        </select></label>
      <label>Camera sensitivity<input type="range" min="0.4" max="2.5" step="0.1" value={settings.sens} onChange={e => setSettings({ ...settings, sens: +e.target.value })} /></label>
      <label>Joystick size<input type="range" min="90" max="180" step="5" value={settings.stick} onChange={e => setSettings({ ...settings, stick: +e.target.value })} /></label>
      <button onClick={() => setSettings({ ...settings, voice: !settings.voice })}>Character voices: {settings.voice ? 'On' : 'Off'}</button>
      <label>Voice Mode (Hunter Callouts)
        <div className="tabs compact">
          <button type="button" className={settings.banterMode === 'normal' ? 'on' : ''} onClick={() => setSettings({ ...settings, banterMode: 'normal' })}>
            Normal Mode
          </button>
          <button type="button" className={settings.banterMode === 'roast' ? 'on' : ''} onClick={() => setSettings({ ...settings, banterMode: 'roast' })}>
            Funny Roast Mode 🔥
          </button>
        </div>
      </label>
      <label>Voice language
        <select value={settings.lang} onChange={e => {
          const lang = e.target.value as Lang;
          setSettings({ ...settings, lang });
          const who = tab === 'hunter' ? HUNTERS.find(h => h.id === hunter)!
            : (mapCategory === 'survival' ? SURVIVAL_CHARS : CHARS).find(c => c.id === (mapCategory === 'survival' ? survivalChar : char))!;
          if (settings.voice) speak(charIntro(tab, who.id, lang), who.pitch, who.rate, lang);
        }}>
          {LANGS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </label>
      <button onClick={() => setSettings({ ...settings, sound: !settings.sound })}>Sound effects: {settings.sound ? 'On' : 'Off'}</button>
      {inMatch && <button onClick={() => { setEditing(true); backPanel(); }}>Customize touch buttons</button>}
      <button onClick={() => setSettings({ ...settings, layout: defaultLayout() })}>Reset touch positions</button>
      {room && <button className="danger-btn" onClick={leave}>Leave match</button>}
      <button className="back-btn" onClick={backPanel}>← Back</button>
    </div></div>
  );
  const cosmeticPanel = panel === 'shop' && (
    <div className="modal wide"><div className="cosmetic-shop">
      <button className="back-btn" onClick={backPanel}>← Back</button>
      <div className="shop-heading">
        <div><h2>Cosmetics Shop</h2><p className="sub">Unlock looks with coins earned from matches.</p></div>
        <span className="tag">{xp?.coins ?? 0} COINS</span>
      </div>
      <Preview
        interactive
        figures={[{
          role: tab,
          id: tab === 'survivor' ? char : hunter,
          outfit: previewCosmetic?.slot === 'outfit' ? previewCosmetic.id : loadout.outfit,
          effect: previewCosmetic?.slot === 'effect' ? previewCosmetic.id : loadout.effect,
          pose: previewCosmetic?.slot === 'pose' ? previewCosmetic.id : loadout.pose,
          victory: shopSlot === 'pose',
        }]}
        height={220}
      />
      <div className="tabs compact">
        {(['outfit', 'effect', 'pose'] as const).map(slot => (
          <button key={slot} className={shopSlot === slot ? 'on' : ''} onClick={() => { setShopSlot(slot); setShopPreviewId(loadout[slot]); }}>
            {slot === 'outfit' ? 'Outfits' : slot === 'effect' ? 'Effects' : 'Victory Poses'}
          </button>
        ))}
      </div>
      <div className="cosmetic-grid">
        {COSMETICS.filter(item => item.slot === shopSlot).map(item => {
          const owned = xp?.cosmetics?.owned.includes(item.id) ?? item.price === 0;
          const equipped = loadout[shopSlot] === item.id;
          return (
            <article key={item.id} className="cosmetic-item">
              <div><strong>{item.name}</strong><p>{item.description}</p></div>
              <span className="cosmetic-price">{item.price === 0 ? 'FREE' : `${item.price} coins`}</span>
              <button className={previewCosmetic?.id === item.id ? 'on' : ''} onClick={() => setShopPreviewId(item.id)}>Preview</button>
              {equipped ? <button disabled>Equipped</button>
                : owned ? <button onClick={() => changeCosmetic(item, 'equip')} disabled={busy}>Equip</button>
                  : <button className="primary" onClick={() => changeCosmetic(item, 'buy')} disabled={busy || (xp?.coins ?? 0) < item.price}>
                    {busy ? 'Please wait…' : `Unlock · ${item.price}`}
                  </button>}
            </article>
          );
        })}
      </div>
      {shopError && <p className="error">{shopError}</p>}
      <button className="primary" onClick={() => { backPanel(); setShopError(''); }}>Done</button>
    </div></div>
  );

  const xpVal = xp?.xp ?? 0;
  const level = 1 + Math.floor(xpVal / 200);
  const levelPct = Math.round(((xpVal % 200) / 200) * 100);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  const standalone = matchMedia('(display-mode: standalone)').matches;
  const dismissInstallPop = () => {
    setInstallPop(false);
    try { sessionStorage.setItem('hh-install-dismissed', '1'); } catch { /* ignore */ }
  };
  const triggerInstall = async () => {
    setInstallPop(false);
    if (installer) { installer.prompt(); await installer.userChoice; setInstaller(null); } else openPanel('install');
  };

  let screen;
  if ((!room || !view) && !auth) {
    screen = (
      <main className="shell">
        <section className="panel-card">
          <div className="hero-head">
            <span className="tag">3D MULTIPLAYER HORROR</span>
            <h1 className="title">HIDE <span>&amp;</span> HUNT</h1>
            <p className="sub">Create an account to save your XP, coins &amp; match history</p>
          </div>

          <div className="tabs">
            <button className={authMode === 'register' ? 'on' : ''} onClick={() => { setAuthMode('register'); setAuthErr(''); }}>Create Account</button>
            <button className={authMode === 'login' ? 'on' : ''} onClick={() => { setAuthMode('login'); setAuthErr(''); }}>Sign In</button>
          </div>

          <form className="field-group" onSubmit={submitAuth} style={{ gap: 10 }}>
            <div className="field-group">
              <label className="field-label">{authMode === 'register' ? 'Username (3–14 letters, numbers, _)' : 'Username'}</label>
              <input placeholder={authMode === 'register' ? 'Choose username' : 'Enter username'} maxLength={14} value={authUser} onChange={e => setAuthUser(e.target.value)} required />
            </div>
            <div className="field-group">
              <label className="field-label">Password (4+ characters)</label>
              <input type="password" placeholder="Enter password" value={authPass} onChange={e => setAuthPass(e.target.value)} required />
            </div>
            {authErr && <p className="error">{authErr}</p>}
            <button className="primary big-cta" type="submit" disabled={busy}>
              {busy ? 'Please wait…' : authMode === 'register' ? 'Create Account & Enter' : 'Sign In & Enter'}
            </button>
          </form>

          <button className="ghost-btn" disabled={busy} onClick={playAsGuest}>Continue as Guest</button>
          {!standalone && isMobile && (
            <button className="install-hero" onClick={triggerInstall}>
              <img src="/icon-192.png" alt="HIDE & HUNT" className="install-thumb" />
              <div className="install-copy">
                <strong>Install HIDE &amp; HUNT App</strong>
                <span>Add to your Android home screen for full-screen play</span>
              </div>
            </button>
          )}
          {!standalone && !isMobile && (
            <button onClick={triggerInstall}>Install App</button>
          )}
        </section>

        <section className="stage-card">
          <div className="stage-top">
            <div className="tabs compact">
              <button className={tab === 'survivor' ? 'on' : ''} onClick={() => setTab('survivor')}>Survivor · {myChar.name}</button>
              <button className={tab === 'hunter' ? 'on' : ''} onClick={() => setTab('hunter')}>Hunter · {myHunter.name}</button>
            </div>
            <span className="hint-pill">Drag to rotate 3D</span>
          </div>
          {!panel && (
            <div className="stage-view">
              <Preview interactive figures={[{ role: tab, id: tab === 'survivor' ? char : hunter, outfit: loadout.outfit, effect: loadout.effect, pose: loadout.pose }]} height={330} />
            </div>
          )}
          <div className="stage-bio">
            <p>{tab === 'survivor' ? `${myChar.name} (${myChar.role}) — ${myChar.info}` : `${myHunter.name} — ${myHunter.bio}`}</p>
          </div>
        </section>
      </main>
    );
  } else if (!room || !view) {
    screen = (
      <main className="shell">
        <section className="panel-card">
          <div className="hero-head">
            <span className="tag">3D MULTIPLAYER HORROR</span>
            <h1 className="title">HIDE <span>&amp;</span> HUNT</h1>
            <p className="sub">1–10 players · Play solo vs AI Hunter or with friends</p>
          </div>

          <div className="profile-strip">
            <div>
              <strong>{auth?.guest ? 'Guest' : `@${auth?.username}`} · Level {level}</strong>
              <span>{xpVal % 200}/200 XP · {xp?.coins ?? 0} coins</span>
            </div>
            <div className="xpbar"><i style={{ width: `${levelPct}%` }} /></div>
          </div>

          <div className="field-group">
            <label className="field-label">{auth && !auth.guest ? 'Account Name (Unique)' : 'Player name'}</label>
            <input
              placeholder="Enter your name"
              maxLength={14}
              value={auth && !auth.guest ? auth.username : name}
              readOnly={!!(auth && !auth.guest)}
              onChange={e => setName(e.target.value)}
            />
          </div>

          <button className="primary big-cta" disabled={busy} onClick={() => connect('solo')}>
            {busy ? 'Connecting…' : 'Play Solo · Choose Mode'}
          </button>
          <button disabled={busy} onClick={() => connect('quick')}>
            Play Quick Match (Online)
          </button>

          <button className="active-players-btn" onClick={() => { setActiveError(''); openPanel('active'); void refreshActivePlayers(true); }}>
            <span className="active-players-label">
              <i className="live-dot" aria-hidden="true" />
              <strong>Active Players</strong>
            </span>
            <em className="active-count-pill">
              {activeData.totalActivePlayers} {activeData.totalActivePlayers === 1 ? 'online' : 'online'}
            </em>
          </button>

          <div className="split-actions">
            <button disabled={busy} onClick={() => connect('create')}>Create Room (Admin)</button>
            <div className="row">
              <input placeholder="CODE" maxLength={5} value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
              <button disabled={busy || code.length !== 5} onClick={() => connect('join')}>Join</button>
            </div>
          </div>

          {error && <p className="error">{error}</p>}

          <div className="nav-grid">
            <button onClick={() => openPanel('characters')}>Characters</button>
            <button onClick={() => openPanel('friends')}>Friends</button>
            <button onClick={() => openPanel('profile')}>Profile</button>
            <button onClick={() => { setShopError(''); openPanel('shop'); }}>Cosmetics Shop</button>
            <button onClick={() => openPanel('settings')}>Settings</button>
          </div>
          <div className="nav-foot">
            <button onClick={() => openPanel('help')}>How to play &amp; Controls</button>
            <a className="privacy-link" href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a>
            {!standalone && !isMobile && <button onClick={triggerInstall}>Install App</button>}
          </div>
          {!standalone && isMobile && (
            <button className="install-hero" onClick={triggerInstall}>
              <img src="/icon-192.png" alt="HIDE & HUNT" className="install-thumb" />
              <div className="install-copy">
                <strong>Install HIDE &amp; HUNT App</strong>
                <span>Add to your Android home screen for full-screen play</span>
              </div>
            </button>
          )}
        </section>

        <section className="stage-card">
          <div className="stage-top">
            <div className="tabs compact">
              <button className={tab === 'survivor' ? 'on' : ''} onClick={() => setTab('survivor')}>Survivor · {myChar.name}</button>
              <button className={tab === 'hunter' ? 'on' : ''} onClick={() => setTab('hunter')}>Hunter · {myHunter.name}</button>
            </div>
            <span className="hint-pill">Drag to rotate 3D</span>
          </div>

          {!panel && (
            <div className="stage-view">
              <Preview interactive figures={[{ role: tab, id: tab === 'survivor' ? char : hunter, outfit: loadout.outfit, effect: loadout.effect, pose: loadout.pose }]} height={330} />
            </div>
          )}

          <div className="stage-bio">
            {tab === 'survivor' ? (
              <>
                <div className="bio-title">
                  <i style={{ background: hex(myChar.color) }} />
                  <div><strong>{myChar.name}</strong><span>{myChar.role}</span></div>
                  <em className="ability-pill">{myChar.ability}</em>
                </div>
                <p>{myChar.bio} — {myChar.info}.</p>
              </>
            ) : (
              <>
                <div className="bio-title">
                  <i style={{ background: hex(myHunter.eyes) }} />
                  <div><strong>{myHunter.name}</strong><span>Hunter</span></div>
                  <em className="ability-pill red">{myHunter.ability}</em>
                </div>
                <p>{myHunter.bio} {myHunter.info}.</p>
              </>
            )}
          </div>
          <button className="ghost-btn" onClick={() => openPanel('characters')}>Change {tab === 'survivor' ? 'Survivor' : 'Hunter'}</button>
        </section>
      </main>
    );
  } else if (view.phase === 'lobby') {
    const mine = view.players.find(p => p.id === view.me.id)!;
    const isHost = view.host === view.me.id;
    const solo = view.players.length === 1;
    const survivalVote = MAPS[mine.vote].mode === 'survival';
    const allReady = view.players.length >= 1 && view.players.every(p => p.id === view.host || (p.ready && p.connected));
    screen = (
      <main className="shell lobby">
        <section className="panel-card">
          <div className="room-hero">
            <div>
              <span className="tag">{isHost ? 'YOU ARE ROOM ADMIN' : 'ROOM LOBBY'} · {view.priv ? 'PRIVATE (CODE ONLY)' : 'PUBLIC (QUICK MATCH)'}{view.locked ? ' · 🔒 LOCKED' : ''}</span>
              <h1 className="code">{room.roomId}</h1>
              <p className="sub">{view.players.length}/10 players · {survivalVote
                ? 'Co-op Survival · gather, hunt, craft and build'
                : solo ? 'Solo vs AI Hunter (or wait for friends)' : `${view.players.length >= 6 ? '2 Hunters' : '1 Hunter'} · Random roles on start`}</p>
            </div>
            <button className="primary" onClick={invite}>Invite Friends</button>
          </div>
          {error && <p className="sub">{error}</p>}

          <h2>Players</h2>
          <ul className="roster">
            {view.players.map(p => {
              const ch = [...CHARS, ...SURVIVAL_CHARS].find(c => c.id === p.char) ?? CHARS[0];
              return (
                <li key={p.id}>
                  <span className="roster-name"><i style={{ background: hex(ch.color) }} />{p.name} <small>({ch.name})</small>{p.mic && <span title="Mic on"> 🎙️</span>}</span>
                  <span className="roster-actions">
                    <em className={!p.connected ? 'warn' : p.id === view.host ? 'host' : p.ready ? 'ready' : 'blink-wait'}>
                      {!p.connected ? 'reconnecting' : p.id === view.host ? 'ADMIN' : p.ready ? 'READY' : 'NOT READY'}
                    </em>
                    {isHost && p.id !== view.me.id && (
                      <button className="kick-btn" title="Remove player" onClick={() => room.send('kick', p.id)}>Kick</button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="lobby-actions">
            {isHost
              ? <button className={`primary big-cta ${!allReady ? 'blink-wait' : ''}`} disabled={!allReady} onClick={() => room.send('start')}>
                  {solo ? survivalVote ? 'Start Survival Solo' : 'Start Solo (vs AI Hunter)' : allReady ? 'Start Match' : 'Waiting for Ready…'}
                </button>
              : <button className={`primary big-cta ${!mine.ready ? 'blink-ready' : ''}`} onClick={() => room.send('ready', !mine.ready)}>
                  {mine.ready ? '✓ Ready (Cancel)' : 'Ready Up!'}
                </button>}
            <div className="split-actions">
              <button className={`mic-btn ${micOn ? 'on' : ''}`} onClick={toggleMic}>{micOn ? '🎙️ Mic: ON' : '🔇 Mic: OFF'}</button>
              {isHost
                ? <button onClick={() => room.send('toggleLock')}>{view.locked ? '🔓 Unlock Room' : '🔒 Lock Room'}</button>
                : <button onClick={() => openPanel('settings')}>Settings</button>}
            </div>
            <div className="split-actions">
              {isHost && <button onClick={() => openPanel('settings')}>Settings</button>}
              <button className="danger-btn" onClick={leave}>← Back to Main Menu</button>
            </div>
          </div>
        </section>

        <section className="stage-card">
          <h2>Choose Game Mode &amp; Map</h2>
          <div className="tabs compact map-categories">
            <button className={mapCategory === 'ghost' ? 'on' : ''} onClick={() => setMapCategory('ghost')}>
              Ghost Hunt · {MAP_IDS.filter(id => (MAPS[id].mode ?? 'ghost') === 'ghost').length} maps
            </button>
            <button className={mapCategory === 'survival' ? 'on' : ''} onClick={() => setMapCategory('survival')}>
              Survival · {MAP_IDS.filter(id => MAPS[id].mode === 'survival').length} maps
            </button>
          </div>
          <div className="tabs compact" role="group" aria-label="Voice Banter Mode">
            <button type="button" className={settings.banterMode === 'normal' ? 'on' : ''} onClick={() => setSettings({ ...settings, banterMode: 'normal' })}>
              Normal Mode
            </button>
            <button type="button" className={settings.banterMode === 'roast' ? 'on' : ''} onClick={() => setSettings({ ...settings, banterMode: 'roast' })}>
              Funny Roast Mode 🔥
            </button>
          </div>
          <p className="sub">{mapCategory === 'ghost'
            ? 'Hide from the hunter, complete objectives and escape.'
            : 'Choose Wildwood, Minecraft Survival, Kathmandu city, or the rural village Ghodsuwa Gaun.'}</p>
          {mapCategory === 'survival' && (
            <div className="survival-duration-control">
              <label>Survival match length
                {isHost ? (
                  <select aria-label="Survival match length" value={view.survivalDuration}
                    onChange={e => room.send('survivalDuration', Number(e.target.value))}>
                    {SURVIVAL_TIME_OPTIONS.map(seconds => (
                      <option key={seconds} value={seconds}>{seconds / 60} minutes</option>
                    ))}
                  </select>
                ) : <strong>{view.survivalDuration / 60} minutes · chosen by the host</strong>}
              </label>
              <small>Default: 30 minutes. Applies to every Survival map in this room.</small>
            </div>
          )}
          <div className="maps">
            {MAP_IDS.filter(id => (MAPS[id].mode ?? 'ghost') === mapCategory).map(id => (
              <button key={id} className={mine.vote === id ? 'on' : ''} onClick={() => room.send('vote', id)}>
                <MapArt id={id} />
                <div className="map-meta">
                  <b>{MAPS[id].name}</b>
                  <small>{view.players.filter(p => p.vote === id).length} votes</small>
                </div>
              </button>
            ))}
          </div>
          <h2>Loadout</h2>
          {!panel && characters}
        </section>
      </main>
    );
  } else if (view.phase === 'results') {
    const connected = view.players.filter(p => !p.ai && p.connected);
    const rematches = connected.filter(p => p.rematch).length;
    const won = (view.me.role === 'hunter') === (view.winner === 'hunters');
    const scoreOf = (p: typeof view.players[number]) => p.caught * 2 + p.repaired + p.rescued + (p.status === 'escaped' ? 2 : 0);
    const mvp = [...view.players].sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    screen = (
      <main className="shell results">
        <section className="panel-card">
          <span className={`tag ${won ? 'win' : 'lose'}`}>{won ? 'VICTORY' : 'DEFEAT'}</span>
          <h1 className="title">{view.mode === 'survival'
            ? view.winner === 'survivors' ? 'Camp Survived' : 'Lost in Wildwood'
            : view.winner === 'hunters' ? 'The Hunt Is Over' : 'Survivors Escaped'}</h1>
          <p className="sub">+{view.me.reward} XP · +{Math.floor(view.me.reward / 5)} coins earned{mvp ? ` · 🏆 MVP: ${mvp.name}` : ''}</p>

          <ul className="roster">
            {view.players.map(p => (
              <li key={p.id}>
                <span>{p.name}</span>
                <em>{view.mode === 'survival'
                  ? p.status === 'out' ? 'Lost in the wilderness' : 'Survived the wilderness'
                  : p.role === 'hunter' ? `Hunter · ${p.caught} caught` : `${p.status === 'escaped' ? 'Escaped' : 'Caught'} · ${p.repaired} repairs · ${p.rescued} rescues`}</em>
              </li>
            ))}
          </ul>

          <button className="primary big-cta" disabled={view.me.rematch} onClick={() => { room.send('rematch'); setError('Rematch requested.'); }}>
            {view.me.rematch ? `Rematch Ready (${rematches}/${connected.length})` : `Rematch (${rematches}/${connected.length})`}
          </button>
          <p className="sub">{error} Returning to lobby in {view.time}s…</p>
          <button onClick={leave}>← Back to Main Menu</button>
        </section>

        <section className="stage-card">
          <span className="tag">MATCH WINNERS</span>
          <Preview interactive figures={view.players.filter(p => (p.role === 'hunter') === (view.winner === 'hunters')).slice(0, 3).map(p => ({
            role: p.role,
            id: p.role === 'hunter' ? p.hunter : p.char,
            outfit: p.cosmetics.outfit,
            effect: p.cosmetics.effect,
            pose: p.cosmetics.pose,
            victory: true,
          }))} height={330} />
        </section>
      </main>
    );
  } else {
    screen = <GameScreen key={`${room.roomId}:${room.sessionId}`} room={room} view={view} viewRef={viewRef} settings={settings} setSettings={setSettings}
      editing={editing} doneEditing={() => setEditing(false)} onPause={() => openPanel('settings')} onExit={leave} micOn={micOn} toggleMic={toggleMic} />;
  }

  return <>
    {screen}
    {settingsPanel}
    {cosmeticPanel}
    {!room && panel === 'characters' && <div className="modal wide"><div>
      <button className="back-btn" onClick={backPanel}>← Back</button><h2>Characters &amp; Hunters</h2>{characters}
      <button className="primary" onClick={backPanel}>Done</button></div></div>}
    {panel === 'friends' && <div className="modal wide"><div className="friends-modal">
      <button className="back-btn" onClick={backPanel}>← Back</button><h2>Friends</h2>
      {(!auth?.token || auth.guest) ? <>
        <p>Sign in or create an account to get a friend code, send requests, see who is online, and chat.</p>
        <button className="primary" onClick={logout}>Create Account / Sign In</button>
      </> : <>
        <div className="friend-code-card">
          <div><span>Your friend code</span><strong>{social?.friendCode ?? auth.friendCode ?? 'Loading…'}</strong></div>
          <button onClick={copyFriendCode} disabled={!social?.friendCode && !auth.friendCode}>{friendCodeCopied ? 'Copied' : 'Copy code'}</button>
        </div>
        <form className="friend-add-form" onSubmit={onSendFriendRequest}>
          <input aria-label="Friend code" placeholder="Enter 8-character friend code" maxLength={8} value={friendCodeInput}
            onChange={event => setFriendCodeInput(event.target.value.toUpperCase())} />
          <button className="primary" disabled={socialBusy || friendCodeInput.length !== 8}>Send request</button>
        </form>
        {socialError && <p className="error">{socialError}</p>}
        {socialNotice && <p className="social-notice">{socialNotice}</p>}
        <section className="social-section">
          <h3>Incoming requests {social?.incoming.length ? `(${social.incoming.length})` : ''}</h3>
          {social?.incoming.length ? <ul className="social-list">{social.incoming.map(request => <li key={request.id}>
            <span><b>{request.username}</b><small>Code {request.friendCode}</small></span>
            <div className="social-actions">
              <button className="primary" disabled={socialBusy} onClick={() => onRespondFriendRequest(request.id, true)}>Accept</button>
              <button disabled={socialBusy} onClick={() => onRespondFriendRequest(request.id, false)}>Decline</button>
            </div>
          </li>)}</ul> : <p className="social-empty">No incoming requests.</p>}
        </section>
        <section className="social-section">
          <h3>Friends {social?.friends.length ? `(${social.friends.length})` : ''}</h3>
          {social?.friends.length ? <ul className="social-list">{social.friends.map(friend => <li key={friend.uid} className={selectedFriend === friend.uid ? 'selected' : ''}>
            <button className="friend-select" onClick={() => { setSelectedFriend(friend.uid); setSocialError(''); }}>
              <i className={friend.online ? 'online' : ''} /><span><b>{friend.username}</b><small>{friend.online ? 'Online' : 'Offline'}</small></span>
            </button>
            <button className="danger-btn" disabled={socialBusy} onClick={() => onRemoveFriend(friend.uid)}>Remove</button>
          </li>)}</ul> : <p className="social-empty">Add a friend with their code to start chatting.</p>}
        </section>
        {social?.outgoing.length ? <section className="social-section">
          <h3>Sent requests</h3><ul className="social-list">{social.outgoing.map(request => <li key={request.id}>
            <span><b>{request.username}</b><small>Waiting for a response</small></span>
          </li>)}</ul>
        </section> : null}
        {selectedFriend && social?.friends.some(friend => friend.uid === selectedFriend) && <section className="social-section chat-section">
          <h3>Chat with {social.friends.find(friend => friend.uid === selectedFriend)?.username}</h3>
          <div className="chat-messages" aria-live="polite">
            {messages.map(message => <div key={message.id} className={`chat-message${message.fromUid === auth.uid ? ' mine' : ''}`}>
              <span>{message.fromUid === auth.uid ? 'You' : social.friends.find(friend => friend.uid === selectedFriend)?.username}</span>
              <p>{message.text}</p><small>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
            </div>)}
            {!messages.length && <p className="social-empty">No messages yet. Say hello!</p>}
          </div>
          <form className="chat-form" onSubmit={onSendChat}>
            <input aria-label="Chat message" placeholder="Write a message…" maxLength={500} value={chatDraft} onChange={event => setChatDraft(event.target.value)} />
            <button className="primary" disabled={socialBusy || !chatDraft.trim()}>Send</button>
          </form>
        </section>}
        <p className="social-footnote">Online status updates while the player has the game open. Chat refreshes automatically.</p>
      </>}
      <button onClick={backPanel}>Close</button>
    </div></div>}
    {panel === 'profile' && <div className="modal"><div>
      <div className="profile-modal-top">
        <button className="back-btn" onClick={backPanel}>← Back</button>
        <button className="danger-btn profile-signout-btn" onClick={logout}>{auth?.guest ? 'Sign In' : 'Sign Out'}</button>
      </div>
      <h2>{auth?.guest ? (name || 'Guest') : `@${auth?.username}`}</h2>
      {auth && !auth.guest && <div className="friend-code-card">
        <div><span>Your friend code</span><strong>{social?.friendCode ?? auth.friendCode ?? 'Loading…'}</strong></div>
        <button onClick={copyFriendCode} disabled={!social?.friendCode && !auth.friendCode}>{friendCodeCopied ? 'Copied' : 'Copy code'}</button>
      </div>}
      <p>Level {level} · {xpVal} XP · {xp?.coins ?? 0} coins<br />{xp?.wins ?? 0} wins in {xp?.matches ?? 0} matches ({xp?.matches ? Math.round(((xp?.wins ?? 0) / xp.matches) * 100) : 0}%)</p>
      <div className="xpbar"><i style={{ width: `${levelPct}%` }} /></div>
      <ul className="roster profile-history">{xp?.history?.map(h => <li key={h.at}><span>{h.role} · {h.won ? 'won' : 'lost'}</span><em>+{h.xp} XP</em></li>)}</ul>
      <div className="split-actions">
        <button onClick={() => { setShopError(''); openPanel('shop'); }}>Cosmetics Shop</button>
        <button className="danger-btn" onClick={logout}>{auth?.guest ? 'Create Account / Sign In' : 'Sign Out'}</button>
      </div>
      {auth && !auth.guest && (
        confirmDeleteAcc ? (
          <div className="split-actions">
            <button onClick={() => setConfirmDeleteAcc(false)} disabled={busy}>Keep Account</button>
            <button className="danger-btn" onClick={() => void deleteMyAccount()} disabled={busy}>
              {busy ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        ) : (
          <button className="ghost-btn danger-btn" onClick={() => setConfirmDeleteAcc(true)}>Delete Account</button>
        )
      )}
      <button className="primary" onClick={backPanel}>Close</button></div></div>}
    {panel === 'help' && <div className="modal"><div>
      <button className="back-btn" onClick={backPanel}>← Back</button><h2>How to Play</h2>
      <p><b>Survivors:</b> Find 3 keys and repair 3 generators (hold Use while standing still), then escape through the east door. Rescue captured teammates before the timer runs out—a 3rd capture is final.</p>
      <p><b>Hunters:</b> Catch survivors, search wardrobes, set up to 3 traps, and use Sense to reveal active survivors. Final minute triggers Frenzy speed!</p>
      <p><b>Workshop:</b> Find the green-marked Salvage Workbench in the west yard. Gather scrap and cloth, then craft a Scrap Guard (blocks one hit) or Signal Flare (stuns a nearby hunter). You can craft during prep or a match.</p>
      <p><b>Survival mode:</b> Forage for wood, stone and berries, hunt deer and boar for meat and hide, and eat to keep your hunger up. Craft a hatchet or spear, then build a campfire, shelter or garden with your group—or play alone.</p>
      <p><b>Desktop:</b> WASD move · Click view to look (or drag / ← →) · Shift sprint · Space jump · E use · Q ability · T trap.</p>
      <p><b>Mobile:</b> Left stick move · Drag screen look · Tap buttons (moveable in Settings).</p>
      <button className="primary" onClick={backPanel}>Got it</button></div></div>}
    {panel === 'install' && <div className="modal"><div>
      <button className="back-btn" onClick={backPanel}>← Back</button><h2>Install on your phone</h2>
      <p>Open this page in Chrome, tap the ⋮ menu, then choose “Add to Home screen” or “Install app”.</p>
      <button className="primary" onClick={backPanel}>Got it</button></div></div>}
    {!room && panel === 'active' && <div className="modal wide"><div className="active-players-modal">
      <button className="back-btn" onClick={backPanel}>← Back</button>
      <div className="active-modal-head">
        <div>
          <h2 className="active-modal-title"><i className="live-dot" aria-hidden="true" /> Active Players ({activeData.totalActivePlayers})</h2>
          <p className="sub">Join a room while it is in the starting phase. Once a match begins, joining is closed.</p>
        </div>
        <button className="small" disabled={activeLoading} onClick={() => void refreshActivePlayers(true)}>
          {activeLoading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {activeError && <p className="error">{activeError}</p>}
      {activeData.rooms.length > 0 ? (
        <ul className="active-rooms-list">
          {activeData.rooms.map(item => (
            <li key={item.roomId} className={`active-room-card ${item.joinable ? 'joinable' : 'locked'}`}>
              <div className="active-room-top">
                <div className="active-room-meta">
                  <strong>{item.mapName}</strong>
                  <span className="active-room-mode">{item.mode === 'survival' ? 'Survival' : 'Ghost Hunt'} · {item.playerCount}/{item.maxPlayers} players</span>
                </div>
                <span className={`active-status-badge ${item.joinable ? 'open' : 'playing'}`}>
                  {item.joinable ? 'Starting Phase' : (item.phase === 'prep' || item.phase === 'playing') ? 'Already Playing' : item.phase === 'results' ? 'Match Ending' : item.locked ? 'Locked' : 'Full'}
                </span>
              </div>
              <div className="active-room-players">
                {item.players.map((p, idx) => {
                  const ch = [...CHARS, ...SURVIVAL_CHARS].find(c => c.id === p.char) ?? CHARS[0];
                  return (
                    <span key={`${p.name}-${idx}`} className="active-player-chip">
                      <i className={`live-dot tiny${p.connected === false ? ' off' : ''}`} aria-hidden="true" />
                      <b>{p.name}</b>
                      <small>{p.isHost ? 'Admin' : ch.name}</small>
                    </span>
                  );
                })}
              </div>
              {item.joinable ? (
                <button className="primary active-join-btn" disabled={busy} onClick={() => void connect('join', item.roomId)}>
                  {busy ? 'Joining…' : 'Join Game'}
                </button>
              ) : (
                <button className="active-join-btn blocked" disabled>
                  {item.statusText}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="active-empty">
          <p>{activeLoading ? 'Checking active games…' : 'No active public games right now.'}</p>
          <p className="sub">Click Play Quick Match to start a public game so other players can see and join you.</p>
        </div>
      )}
      <button className="primary" onClick={backPanel}>Close</button>
    </div></div>}
    {installPop && !standalone && !room && !panel && (
      <div className="modal" onClick={dismissInstallPop}>
        <div className="install-pop" onClick={e => e.stopPropagation()}>
          <img src="/icon-192.png" alt="HIDE & HUNT App Icon" className="install-icon" />
          <span className="tag">APP AVAILABLE</span>
          <h2>Install HIDE &amp; HUNT</h2>
          <p>Install on your phone or desktop for full-screen 3D horror gameplay and instant launch from your home screen.</p>
          <button className="primary big-cta" onClick={triggerInstall}>📲 Install App Now</button>
          <button className="ghost-btn" onClick={dismissInstallPop}>Maybe Later</button>
        </div>
      </div>
    )}
    {lost && <div className="modal"><div><h2>Reconnecting…</h2><p>Your place is held for up to 5 minutes.</p><button onClick={leave}>Leave</button></div></div>}
  </>;
}
