import { Client, Room } from 'colyseus.js';

const url = import.meta.env.DEV ? `http://${location.hostname}:2567` : location.origin;
export const apiBase = import.meta.env.DEV ? url : '';
export const client = new Client(url.replace(/^http/, 'ws'));

export type AuthUser = { username: string; uid: string; token: string; friendCode?: string; guest?: boolean };

export const uid = (() => {
  try {
    let v = localStorage.getItem('hh-uid');
    if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('hh-uid', v); }
    return v;
  } catch { return 'guest' + Math.random().toString(36).slice(2); }
})();

export const loadAuth = (): AuthUser | null => {
  try {
    const raw = localStorage.getItem('hh-auth');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
};

export const saveAuth = (u: AuthUser | null) => {
  try { u ? localStorage.setItem('hh-auth', JSON.stringify(u)) : localStorage.removeItem('hh-auth'); } catch { /* ignore */ }
};

export const profileUrlFor = (id: string) => `${apiBase}/api/profile/${id}`;
export const profileUrl = profileUrlFor(uid);
export const remember = (r: Room | null) => {
  try { r ? sessionStorage.setItem('hh-room', r.reconnectionToken) : sessionStorage.removeItem('hh-room'); } catch { /* ignore */ }
};
export const remembered = () => { try { return sessionStorage.getItem('hh-room'); } catch { return null; } };
