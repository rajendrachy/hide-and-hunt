import { Client, Room } from 'colyseus.js';

const url = import.meta.env.DEV ? `http://${location.hostname}:2567` : location.origin;
export const client = new Client(url.replace(/^http/, 'ws'));
export const uid = (() => {
  try {
    let v = localStorage.getItem('hh-uid');
    if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('hh-uid', v); }
    return v;
  } catch { return 'guest' + Math.random().toString(36).slice(2); }
})();
export const profileUrl = (import.meta.env.DEV ? url : '') + '/api/profile/' + uid;
export const remember = (r: Room | null) => {
  try { r ? sessionStorage.setItem('hh-room', r.reconnectionToken) : sessionStorage.removeItem('hh-room'); } catch { /* ignore */ }
};
export const remembered = () => { try { return sessionStorage.getItem('hh-room'); } catch { return null; } };
