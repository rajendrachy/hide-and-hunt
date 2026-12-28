/** Guest & account progression. Uses PostgreSQL when DATABASE_URL is set, otherwise memory. */
import crypto from 'node:crypto';
import pg from 'pg';
import { COSMETICS, createCosmeticProfile, normalizeCosmeticProfile } from '../shared/cosmetics';
import type { CosmeticSlot } from '../shared/cosmetics';

export type Match = { at: number; role: string; won: boolean; xp: number };
export type Profile = { xp: number; coins: number; matches: number; wins: number; history: Match[]; cosmetics: ReturnType<typeof createCosmeticProfile> };
export type Account = { username: string; displayName: string; passHash: string; uid: string; token: string };

const empty = (): Profile => ({ xp: 0, coins: 0, matches: 0, wins: 0, history: [], cosmetics: createCosmeticProfile() });
const url = process.env.DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url, max: 5 }) : null;
const mem = new Map<string, Profile>();
const memAccounts = new Map<string, Account>();
if (!url && process.env.NODE_ENV === 'production')
  console.warn('DATABASE_URL is unset; accounts and progression are temporary and will be lost when this server restarts.');

const hashPass = (password: string, salt = crypto.randomBytes(16).toString('hex')) => {
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
};

const verifyPass = (password: string, stored: string) => {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 32);
  const expBuf = Buffer.from(expected, 'hex');
  return actual.length === expBuf.length && crypto.timingSafeEqual(actual, expBuf);
};

const newId = () => crypto.randomBytes(16).toString('hex');

export async function initDb() {
  await pool?.query('CREATE TABLE IF NOT EXISTS players (id text PRIMARY KEY, xp int NOT NULL DEFAULT 0, matches int NOT NULL DEFAULT 0, wins int NOT NULL DEFAULT 0)');
  await pool?.query("ALTER TABLE players ADD COLUMN IF NOT EXISTS coins int NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS history jsonb NOT NULL DEFAULT '[]', ADD COLUMN IF NOT EXISTS cosmetics jsonb NOT NULL DEFAULT '{}'");
  await pool?.query('CREATE TABLE IF NOT EXISTS accounts (username text PRIMARY KEY, display_name text NOT NULL, pass_hash text NOT NULL, uid text NOT NULL, token text NOT NULL)');
}

export async function getProfile(id: string): Promise<Profile> {
  if (!pool) return mem.get(id) ?? empty();
  const r = await pool.query('SELECT xp, coins, matches, wins, history, cosmetics FROM players WHERE id=$1', [id]);
  return r.rows[0] ? { ...r.rows[0], cosmetics: normalizeCosmeticProfile(r.rows[0].cosmetics) } : empty();
}

export async function updateCosmetic(id: string, action: 'buy' | 'equip', cosmeticId: string): Promise<{ profile: Profile } | { error: string; status: number }> {
  const item = COSMETICS.find(c => c.id === cosmeticId);
  if (!item) return { error: 'Cosmetic not found.', status: 404 };
  const profile = pool ? await getProfile(id) : mem.get(id) ?? empty();

  if (action === 'buy') {
    if (profile.cosmetics.owned.includes(item.id)) return { error: 'You already own this cosmetic.', status: 409 };
    if (profile.coins < item.price) return { error: 'Not enough coins.', status: 400 };
    const cosmetics = { ...profile.cosmetics, owned: [...profile.cosmetics.owned, item.id] };
    if (!pool) {
      const updated = { ...profile, coins: profile.coins - item.price, cosmetics };
      mem.set(id, updated);
      return { profile: updated };
    }

    const result = await pool.query(
      `UPDATE players
       SET coins = coins - $2,
           cosmetics = jsonb_set(COALESCE(cosmetics, '{}'::jsonb), '{owned}', COALESCE(cosmetics->'owned', '[]'::jsonb) || jsonb_build_array($3::text), true)
       WHERE id = $1 AND coins >= $2
         AND NOT (COALESCE(cosmetics->'owned', '[]'::jsonb) @> jsonb_build_array($3::text))
       RETURNING xp, coins, matches, wins, history, cosmetics`,
      [id, item.price, item.id],
    );
    if (!result.rows[0]) {
      const latest = await getProfile(id);
      return latest.cosmetics.owned.includes(item.id)
        ? { error: 'You already own this cosmetic.', status: 409 }
        : { error: 'Not enough coins.', status: 400 };
    }
    return { profile: { ...result.rows[0], cosmetics: normalizeCosmeticProfile(result.rows[0].cosmetics) } };
  }

  if (!profile.cosmetics.owned.includes(item.id)) return { error: 'Unlock this cosmetic before equipping it.', status: 403 };
  const equipped = { ...profile.cosmetics.equipped, [item.slot as CosmeticSlot]: item.id };
  const cosmetics = { ...profile.cosmetics, equipped };
  if (!pool) {
    const updated = { ...profile, cosmetics };
    mem.set(id, updated);
    return { profile: updated };
  }

  const result = await pool.query(
    `UPDATE players
     SET cosmetics = jsonb_set(COALESCE(cosmetics, '{}'::jsonb), ARRAY['equipped', $2::text], to_jsonb($3::text), true)
     WHERE id = $1 AND (
       COALESCE(cosmetics->'owned', '[]'::jsonb) @> jsonb_build_array($3::text)
       OR $3 = ANY(ARRAY['outfit_classic', 'effect_none', 'pose_default'])
     )
     RETURNING xp, coins, matches, wins, history, cosmetics`,
    [id, item.slot, item.id],
  );
  if (!result.rows[0]) return { error: 'Could not equip this cosmetic. Please try again.', status: 409 };
  return { profile: { ...result.rows[0], cosmetics: normalizeCosmeticProfile(result.rows[0].cosmetics) } };
}

export async function addResult(id: string, xp: number, won: boolean, role: string) {
  const match: Match = { at: Date.now(), role, won, xp };
  if (!pool) {
    const p = mem.get(id) ?? empty();
    mem.set(id, {
      ...p,
      xp: p.xp + xp,
      coins: p.coins + Math.floor(xp / 5),
      matches: p.matches + 1,
      wins: p.wins + (won ? 1 : 0),
      history: [match, ...p.history].slice(0, 10),
    });
    return;
  }
  await pool.query(
    `INSERT INTO players (id,xp,coins,matches,wins,history)
     VALUES ($1,$2,$3,1,$4,jsonb_build_array($5::jsonb))
     ON CONFLICT (id) DO UPDATE SET
       xp = players.xp + EXCLUDED.xp,
       coins = players.coins + EXCLUDED.coins,
       matches = players.matches + 1,
       wins = players.wins + EXCLUDED.wins,
       history = (
         SELECT jsonb_agg(entry ORDER BY ord)
         FROM jsonb_array_elements(jsonb_build_array($5::jsonb) || COALESCE(players.history, '[]'::jsonb))
           WITH ORDINALITY AS h(entry, ord)
         WHERE ord <= 10
       )`,
    [id, xp, Math.floor(xp / 5), won ? 1 : 0, JSON.stringify(match)],
  );
}

export async function registerAccount(rawUser: string, password: string): Promise<{ username: string; uid: string; token: string } | { error: string; status: number }> {
  const displayName = rawUser.trim();
  const username = displayName.toLowerCase();
  if (!/^[a-zA-Z0-9_]{3,14}$/.test(displayName)) return { error: 'Username must be 3–14 letters, numbers, or _', status: 400 };
  if (password.length < 4) return { error: 'Password must be at least 4 characters.', status: 400 };

  const passHash = hashPass(password);
  const uid = newId();
  const token = newId();

  if (!pool) {
    if (memAccounts.has(username)) return { error: 'Username already taken.', status: 409 };
    memAccounts.set(username, { username, displayName, passHash, uid, token });
    return { username: displayName, uid, token };
  }

  const existing = await pool.query('SELECT 1 FROM accounts WHERE username=$1', [username]);
  if (existing.rows.length) return { error: 'Username already taken.', status: 409 };
  await pool.query('INSERT INTO accounts (username, display_name, pass_hash, uid, token) VALUES ($1,$2,$3,$4,$5)', [username, displayName, passHash, uid, token]);
  return { username: displayName, uid, token };
}

export async function loginAccount(rawUser: string, password: string): Promise<{ username: string; uid: string; token: string } | { error: string; status: number }> {
  const username = rawUser.trim().toLowerCase();
  if (!username || !password) return { error: 'Enter username and password.', status: 400 };

  let acc: Account | undefined;
  if (!pool) {
    acc = memAccounts.get(username);
  } else {
    const r = await pool.query('SELECT username, display_name, pass_hash, uid, token FROM accounts WHERE username=$1', [username]);
    if (r.rows[0]) acc = { username: r.rows[0].username, displayName: r.rows[0].display_name, passHash: r.rows[0].pass_hash, uid: r.rows[0].uid, token: r.rows[0].token };
  }

  if (!acc || !verifyPass(password, acc.passHash)) return { error: 'Invalid username or password.', status: 401 };
  return { username: acc.displayName, uid: acc.uid, token: acc.token };
}

export async function getAccountByToken(token: string): Promise<{ username: string; uid: string } | null> {
  if (!token) return null;
  if (!pool) {
    for (const acc of memAccounts.values()) if (acc.token === token) return { username: acc.displayName, uid: acc.uid };
    return null;
  }
  const r = await pool.query('SELECT display_name, uid FROM accounts WHERE token=$1', [token]);
  return r.rows[0] ? { username: r.rows[0].display_name, uid: r.rows[0].uid } : null;
}

export async function getAccountByUid(uid: string): Promise<boolean> {
  if (!pool) return [...memAccounts.values()].some(acc => acc.uid === uid);
  const r = await pool.query('SELECT 1 FROM accounts WHERE uid=$1', [uid]);
  return r.rows.length > 0;
}
