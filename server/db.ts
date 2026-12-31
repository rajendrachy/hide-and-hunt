/** Account and progression storage, using PostgreSQL or MongoDB with memory fallbacks. */
import crypto from 'node:crypto';
import pg from 'pg';
import { MongoClient, type Collection, type Document } from 'mongodb';
import { COSMETICS, createCosmeticProfile, normalizeCosmeticProfile } from '../shared/cosmetics';
import type { CosmeticSlot } from '../shared/cosmetics';

export type Match = { at: number; role: string; won: boolean; xp: number };
export type Profile = { xp: number; coins: number; matches: number; wins: number; history: Match[]; cosmetics: ReturnType<typeof createCosmeticProfile> };
export type Account = { username: string; displayName: string; passHash: string; uid: string; token: string; friendCode: string };
export type SocialFriend = { uid: string; username: string; friendCode: string; online: boolean };
export type SocialRequest = { id: string; uid: string; username: string; friendCode: string; createdAt: string };
export type SocialSnapshot = { friendCode: string; friends: SocialFriend[]; incoming: SocialRequest[]; outgoing: SocialRequest[] };
export type FriendMessage = { id: string; fromUid: string; text: string; createdAt: string };
type SocialError = { error: string; status: number };
type MemoryRequest = { id: string; senderUid: string; receiverUid: string; status: 'pending' | 'accepted' | 'declined'; createdAt: string };
type MemoryMessage = FriendMessage & { toUid: string };

const empty = (): Profile => ({ xp: 0, coins: 0, matches: 0, wins: 0, history: [], cosmetics: createCosmeticProfile() });
const url = process.env.DATABASE_URL;
const localDb = !url || /localhost|127\.0\.0\.1/.test(url);
const pool = url ? new pg.Pool({ connectionString: url, max: 5, ...(localDb ? {} : { ssl: { rejectUnauthorized: false } }) }) : null;
const mongoUri = process.env.MONGODB_URI;
const mongoClient = mongoUri ? new MongoClient(mongoUri) : null;
let mongoAccounts: Collection<Account & Document> | null = null;
const mem = new Map<string, Profile>();
const memAccounts = new Map<string, Account>();
const memRequests = new Map<string, MemoryRequest>();
const memFriends = new Set<string>();
const memMessages: MemoryMessage[] = [];
const memPresence = new Map<string, number>();
const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PRESENCE_TTL_MS = 45_000;
if (!url && process.env.NODE_ENV === 'production') {
  if (mongoUri) console.warn('DATABASE_URL is unset; progression and social data are temporary. Account records use MongoDB.');
  else console.warn('DATABASE_URL and MONGODB_URI are unset; accounts and progression are temporary and will be lost when this server restarts.');
}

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
  if (!pool && mongoClient) {
    await mongoClient.connect();
    mongoAccounts = mongoClient.db(process.env.MONGODB_DB_NAME).collection<Account & Document>('accounts');
    await mongoAccounts.createIndex({ username: 1 }, { unique: true });
    await mongoAccounts.createIndex({ uid: 1 }, { unique: true });
    await mongoAccounts.createIndex({ token: 1 }, { unique: true });
  }
  await pool?.query('CREATE TABLE IF NOT EXISTS players (id text PRIMARY KEY, xp int NOT NULL DEFAULT 0, matches int NOT NULL DEFAULT 0, wins int NOT NULL DEFAULT 0)');
  await pool?.query("ALTER TABLE players ADD COLUMN IF NOT EXISTS coins int NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS history jsonb NOT NULL DEFAULT '[]', ADD COLUMN IF NOT EXISTS cosmetics jsonb NOT NULL DEFAULT '{}'");
  await pool?.query('CREATE TABLE IF NOT EXISTS accounts (username text PRIMARY KEY, display_name text NOT NULL, pass_hash text NOT NULL, uid text NOT NULL, token text NOT NULL)');
  await pool?.query('ALTER TABLE accounts ADD COLUMN IF NOT EXISTS friend_code text');
  await pool?.query('CREATE UNIQUE INDEX IF NOT EXISTS accounts_uid_unique ON accounts(uid)');
  await pool?.query('CREATE UNIQUE INDEX IF NOT EXISTS accounts_friend_code_unique ON accounts(friend_code) WHERE friend_code IS NOT NULL');
  await pool?.query("CREATE TABLE IF NOT EXISTS friend_requests (id text PRIMARY KEY, sender_uid text NOT NULL, receiver_uid text NOT NULL, status text NOT NULL CHECK (status IN ('pending','accepted','declined')), created_at timestamptz NOT NULL DEFAULT now())");
  await pool?.query("CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_pending_unique ON friend_requests(sender_uid, receiver_uid) WHERE status = 'pending'");
  await pool?.query("CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_pending_pair_unique ON friend_requests(LEAST(sender_uid, receiver_uid), GREATEST(sender_uid, receiver_uid)) WHERE status = 'pending'");
  await pool?.query('CREATE TABLE IF NOT EXISTS friendships (uid_a text NOT NULL, uid_b text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(uid_a, uid_b), CHECK(uid_a < uid_b))');
  await pool?.query('CREATE TABLE IF NOT EXISTS friend_messages (id text PRIMARY KEY, sender_uid text NOT NULL, recipient_uid text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
  await pool?.query('CREATE INDEX IF NOT EXISTS friend_messages_conversation_idx ON friend_messages(sender_uid, recipient_uid, created_at)');
  await pool?.query('CREATE TABLE IF NOT EXISTS friend_presence (uid text PRIMARY KEY, last_seen timestamptz NOT NULL)');
  const missingCodes = await pool?.query('SELECT uid FROM accounts WHERE friend_code IS NULL');
  for (const row of missingCodes?.rows ?? []) await ensureFriendCode(row.uid);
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

export async function registerAccount(rawUser: string, password: string): Promise<{ username: string; uid: string; token: string; friendCode: string } | { error: string; status: number }> {
  const displayName = rawUser.trim();
  const username = displayName.toLowerCase();
  if (!/^[a-zA-Z0-9_]{3,14}$/.test(displayName)) return { error: 'Username must be 3–14 letters, numbers, or _', status: 400 };
  if (password.length < 4) return { error: 'Password must be at least 4 characters.', status: 400 };

  const passHash = hashPass(password);
  const uid = newId();
  const token = newId();
  const friendCode = newFriendCode();

  if (!pool && mongoAccounts) {
    try {
      await mongoAccounts.insertOne({ username, displayName, passHash, uid, token, friendCode });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000)
        return { error: 'Username already taken.', status: 409 };
      throw error;
    }
    return { username: displayName, uid, token, friendCode };
  }

  if (!pool) {
    if (memAccounts.has(username)) return { error: 'Username already taken.', status: 409 };
    memAccounts.set(username, { username, displayName, passHash, uid, token, friendCode });
    return { username: displayName, uid, token, friendCode };
  }

  try {
    await pool.query('INSERT INTO accounts (username, display_name, pass_hash, uid, token, friend_code) VALUES ($1,$2,$3,$4,$5,$6)', [username, displayName, passHash, uid, token, friendCode]);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      const existing = await pool.query('SELECT 1 FROM accounts WHERE username=$1', [username]);
      return existing.rows.length
        ? { error: 'Username already taken.', status: 409 }
        : registerAccount(displayName, password);
    }
    throw error;
  }
  return { username: displayName, uid, token, friendCode };
}

export async function loginAccount(rawUser: string, password: string): Promise<{ username: string; uid: string; token: string; friendCode: string } | { error: string; status: number }> {
  const username = rawUser.trim().toLowerCase();
  if (!username || !password) return { error: 'Enter username and password.', status: 400 };

  let acc: Account | undefined;
  if (!pool && mongoAccounts) {
    acc = (await mongoAccounts.findOne({ username })) ?? undefined;
  } else if (!pool) {
    acc = memAccounts.get(username);
  } else {
    const r = await pool.query('SELECT username, display_name, pass_hash, uid, token, friend_code FROM accounts WHERE username=$1', [username]);
    if (r.rows[0]) acc = { username: r.rows[0].username, displayName: r.rows[0].display_name, passHash: r.rows[0].pass_hash, uid: r.rows[0].uid, token: r.rows[0].token, friendCode: r.rows[0].friend_code ?? await ensureFriendCode(r.rows[0].uid) };
  }

  if (!acc || !verifyPass(password, acc.passHash)) return { error: 'Invalid username or password.', status: 401 };
  return { username: acc.displayName, uid: acc.uid, token: acc.token, friendCode: acc.friendCode };
}

export async function getAccountByToken(token: string): Promise<{ username: string; uid: string; friendCode: string } | null> {
  if (!token) return null;
  if (!pool && mongoAccounts) {
    const acc = await mongoAccounts.findOne({ token });
    return acc ? { username: acc.displayName, uid: acc.uid, friendCode: acc.friendCode } : null;
  }
  if (!pool) {
    for (const acc of memAccounts.values()) if (acc.token === token) return { username: acc.displayName, uid: acc.uid, friendCode: acc.friendCode };
    return null;
  }
  const r = await pool.query('SELECT display_name, uid, friend_code FROM accounts WHERE token=$1', [token]);
  return r.rows[0] ? { username: r.rows[0].display_name, uid: r.rows[0].uid, friendCode: r.rows[0].friend_code ?? await ensureFriendCode(r.rows[0].uid) } : null;
}

export async function getAccountByUid(uid: string): Promise<boolean> {
  if (!pool && mongoAccounts) return await mongoAccounts.countDocuments({ uid }) > 0;
  if (!pool) return [...memAccounts.values()].some(acc => acc.uid === uid);
  const r = await pool.query('SELECT 1 FROM accounts WHERE uid=$1', [uid]);
  return r.rows.length > 0;
}

export async function deleteAccount(uid: string): Promise<boolean> {
  if (!uid) return false;
  let deleted = false;
  if (!pool && mongoAccounts) {
    const res = await mongoAccounts.deleteOne({ uid });
    deleted = res.deletedCount > 0;
  }
  if (!pool) {
    for (const [key, acc] of memAccounts.entries()) {
      if (acc.uid === uid) { memAccounts.delete(key); deleted = true; }
    }
    mem.delete(uid);
    memPresence.delete(uid);
    for (const key of [...memFriends]) if (key.includes(uid)) memFriends.delete(key);
    for (const [id, req] of [...memRequests.entries()]) if (req.senderUid === uid || req.receiverUid === uid) memRequests.delete(id);
    for (let i = memMessages.length - 1; i >= 0; i--) {
      if (memMessages[i].fromUid === uid || memMessages[i].toUid === uid) memMessages.splice(i, 1);
    }
    return deleted;
  }
  await pool.query('DELETE FROM friend_messages WHERE sender_uid=$1 OR recipient_uid=$1', [uid]);
  await pool.query('DELETE FROM friend_requests WHERE sender_uid=$1 OR receiver_uid=$1', [uid]);
  await pool.query('DELETE FROM friendships WHERE uid_a=$1 OR uid_b=$1', [uid]);
  await pool.query('DELETE FROM friend_presence WHERE uid=$1', [uid]);
  await pool.query('DELETE FROM players WHERE id=$1', [uid]);
  const res = await pool.query('DELETE FROM accounts WHERE uid=$1', [uid]);
  return (res.rowCount ?? 0) > 0;
}

const newFriendCode = () => Array.from(crypto.randomBytes(8), byte => FRIEND_CODE_ALPHABET[byte & 31]).join('');
const friendKey = (a: string, b: string) => [a, b].sort().join(':');
const canonicalPair = (a: string, b: string) => [a, b].sort() as [string, string];

async function ensureFriendCode(uid: string): Promise<string> {
  if (!pool) {
    const account = [...memAccounts.values()].find(item => item.uid === uid);
    if (!account) throw new Error('Account not found while assigning a friend code.');
    return account.friendCode;
  }
  for (;;) {
    const friendCode = newFriendCode();
    try {
      const result = await pool.query(
        'UPDATE accounts SET friend_code=$2 WHERE uid=$1 AND friend_code IS NULL RETURNING friend_code',
        [uid, friendCode],
      );
      if (result.rows[0]) return result.rows[0].friend_code;
      const current = await pool.query('SELECT friend_code FROM accounts WHERE uid=$1', [uid]);
      if (!current.rows[0]) throw new Error('Account not found while assigning a friend code.');
      if (current.rows[0].friend_code) return current.rows[0].friend_code;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === '23505') continue;
      throw error;
    }
  }
}

function socialError(error: string, status: number): SocialError {
  return { error, status };
}

export async function touchPresence(uid: string) {
  if (!pool) { memPresence.set(uid, Date.now()); return; }
  await pool.query(
    'INSERT INTO friend_presence(uid,last_seen) VALUES($1,now()) ON CONFLICT(uid) DO UPDATE SET last_seen=EXCLUDED.last_seen',
    [uid],
  );
}

export async function getSocialSnapshot(uid: string): Promise<SocialSnapshot> {
  const friendCode = await ensureFriendCode(uid);
  if (!pool) {
    const friends = [...memFriends].filter(key => key.split(':').includes(uid)).map(key => {
      const friendUid = key.split(':').find(id => id !== uid)!;
      const account = [...memAccounts.values()].find(item => item.uid === friendUid)!;
      return { uid: account.uid, username: account.displayName, friendCode: account.friendCode, online: Date.now() - (memPresence.get(account.uid) ?? 0) < PRESENCE_TTL_MS };
    }).sort((a, b) => a.username.localeCompare(b.username));
    const requests = [...memRequests.values()].filter(request => request.status === 'pending');
    const asRequest = (request: MemoryRequest, otherUid: string): SocialRequest => {
      const account = [...memAccounts.values()].find(item => item.uid === otherUid)!;
      return { id: request.id, uid: account.uid, username: account.displayName, friendCode: account.friendCode, createdAt: request.createdAt };
    };
    return {
      friendCode,
      friends,
      incoming: requests.filter(request => request.receiverUid === uid).map(request => asRequest(request, request.senderUid)),
      outgoing: requests.filter(request => request.senderUid === uid).map(request => asRequest(request, request.receiverUid)),
    };
  }
  const [friendRows, incomingRows, outgoingRows] = await Promise.all([
    pool.query(
      `SELECT a.uid, a.display_name, a.friend_code,
        COALESCE(p.last_seen > now() - interval '45 seconds', false) AS online
       FROM friendships f
       JOIN accounts a ON a.uid = CASE WHEN f.uid_a=$1 THEN f.uid_b ELSE f.uid_a END
       LEFT JOIN friend_presence p ON p.uid=a.uid
       WHERE f.uid_a=$1 OR f.uid_b=$1
       ORDER BY a.display_name`,
      [uid],
    ),
    pool.query(
      `SELECT r.id, a.uid, a.display_name, a.friend_code, r.created_at
       FROM friend_requests r JOIN accounts a ON a.uid=r.sender_uid
       WHERE r.receiver_uid=$1 AND r.status='pending' ORDER BY r.created_at`,
      [uid],
    ),
    pool.query(
      `SELECT r.id, a.uid, a.display_name, a.friend_code, r.created_at
       FROM friend_requests r JOIN accounts a ON a.uid=r.receiver_uid
       WHERE r.sender_uid=$1 AND r.status='pending' ORDER BY r.created_at`,
      [uid],
    ),
  ]);
  const toRequest = (row: any): SocialRequest => ({
    id: row.id, uid: row.uid, username: row.display_name, friendCode: row.friend_code,
    createdAt: new Date(row.created_at).toISOString(),
  });
  return {
    friendCode,
    friends: friendRows.rows.map((row: any) => ({
      uid: row.uid, username: row.display_name, friendCode: row.friend_code, online: row.online,
    })),
    incoming: incomingRows.rows.map(toRequest),
    outgoing: outgoingRows.rows.map(toRequest),
  };
}

export async function sendFriendRequest(uid: string, rawCode: string): Promise<{ ok: true } | SocialError> {
  const friendCode = rawCode.trim().toUpperCase();
  if (!/^[A-Z2-9]{8}$/.test(friendCode)) return socialError('Enter an 8-character friend code.', 400);
  let target: { uid: string; username: string } | undefined;
  if (!pool) {
    const account = [...memAccounts.values()].find(item => item.friendCode === friendCode);
    if (account) target = { uid: account.uid, username: account.displayName };
  } else {
    const result = await pool.query('SELECT uid, display_name FROM accounts WHERE friend_code=$1', [friendCode]);
    if (result.rows[0]) target = { uid: result.rows[0].uid, username: result.rows[0].display_name };
  }
  if (!target) return socialError('No account uses that friend code.', 404);
  if (target.uid === uid) return socialError('You cannot add your own account.', 400);
  const [uidA, uidB] = canonicalPair(uid, target.uid);
  if (!pool) {
    if (memFriends.has(friendKey(uid, target.uid))) return socialError('You are already friends.', 409);
    if ([...memRequests.values()].some(request => request.status === 'pending'
      && ((request.senderUid === uid && request.receiverUid === target!.uid) || (request.senderUid === target!.uid && request.receiverUid === uid))))
      return socialError('A friend request is already pending between these accounts.', 409);
    const request: MemoryRequest = { id: newId(), senderUid: uid, receiverUid: target.uid, status: 'pending', createdAt: new Date().toISOString() };
    memRequests.set(request.id, request);
    return { ok: true };
  }
  const [friendship, pending] = await Promise.all([
    pool.query('SELECT 1 FROM friendships WHERE uid_a=$1 AND uid_b=$2', [uidA, uidB]),
    pool.query(
      "SELECT 1 FROM friend_requests WHERE status='pending' AND ((sender_uid=$1 AND receiver_uid=$2) OR (sender_uid=$2 AND receiver_uid=$1))",
      [uid, target.uid],
    ),
  ]);
  if (friendship.rows.length) return socialError('You are already friends.', 409);
  if (pending.rows.length) return socialError('A friend request is already pending between these accounts.', 409);
  try {
    await pool.query("INSERT INTO friend_requests(id,sender_uid,receiver_uid,status) VALUES($1,$2,$3,'pending')", [newId(), uid, target.uid]);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505')
      return socialError('A friend request is already pending between these accounts.', 409);
    throw error;
  }
  return { ok: true };
}

export async function respondFriendRequest(uid: string, requestId: string, accept: boolean): Promise<{ ok: true } | SocialError> {
  if (!pool) {
    const request = memRequests.get(requestId);
    if (!request || request.receiverUid !== uid || request.status !== 'pending') return socialError('Friend request not found.', 404);
    request.status = accept ? 'accepted' : 'declined';
    if (accept) memFriends.add(friendKey(request.senderUid, request.receiverUid));
    return { ok: true };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      "SELECT sender_uid, receiver_uid FROM friend_requests WHERE id=$1 AND receiver_uid=$2 AND status='pending' FOR UPDATE",
      [requestId, uid],
    );
    if (!result.rows[0]) {
      await client.query('ROLLBACK');
      return socialError('Friend request not found.', 404);
    }
    const { sender_uid: senderUid, receiver_uid: receiverUid } = result.rows[0];
    if (accept) {
      const [uidA, uidB] = canonicalPair(senderUid, receiverUid);
      await client.query('INSERT INTO friendships(uid_a,uid_b) VALUES($1,$2) ON CONFLICT DO NOTHING', [uidA, uidB]);
    }
    await client.query('UPDATE friend_requests SET status=$2 WHERE id=$1', [requestId, accept ? 'accepted' : 'declined']);
    await client.query('COMMIT');
    return { ok: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function removeFriend(uid: string, friendUid: string): Promise<{ ok: true } | SocialError> {
  if (uid === friendUid) return socialError('Invalid friend account.', 400);
  const [uidA, uidB] = canonicalPair(uid, friendUid);
  if (!pool) {
    return memFriends.delete(friendKey(uid, friendUid)) ? { ok: true } : socialError('Friend not found.', 404);
  }
  const result = await pool.query('DELETE FROM friendships WHERE uid_a=$1 AND uid_b=$2', [uidA, uidB]);
  return result.rowCount ? { ok: true } : socialError('Friend not found.', 404);
}

async function areFriends(uid: string, friendUid: string) {
  if (!pool) return memFriends.has(friendKey(uid, friendUid));
  const [uidA, uidB] = canonicalPair(uid, friendUid);
  const result = await pool.query('SELECT 1 FROM friendships WHERE uid_a=$1 AND uid_b=$2', [uidA, uidB]);
  return result.rows.length > 0;
}

export async function getFriendMessages(uid: string, friendUid: string): Promise<FriendMessage[] | SocialError> {
  if (!await areFriends(uid, friendUid)) return socialError('Chat is available only between accepted friends.', 403);
  if (!pool) return memMessages.filter(message =>
    (message.fromUid === uid && message.toUid === friendUid) || (message.fromUid === friendUid && message.toUid === uid),
  ).slice(-50).map(({ id, fromUid, text, createdAt }) => ({ id, fromUid, text, createdAt }));
  const result = await pool.query(
    `SELECT id, sender_uid, body, created_at FROM (
       SELECT id, sender_uid, body, created_at FROM friend_messages
       WHERE (sender_uid=$1 AND recipient_uid=$2) OR (sender_uid=$2 AND recipient_uid=$1)
       ORDER BY created_at DESC LIMIT 50
     ) recent ORDER BY created_at`,
    [uid, friendUid],
  );
  return result.rows.map((row: any) => ({
    id: row.id, fromUid: row.sender_uid, text: row.body, createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function sendFriendMessage(uid: string, friendUid: string, rawText: string): Promise<FriendMessage | SocialError> {
  const text = rawText.trim();
  if (!text || text.length > 500) return socialError('Messages must be 1 to 500 characters.', 400);
  if (uid === friendUid || !await areFriends(uid, friendUid)) return socialError('Chat is available only between accepted friends.', 403);
  const message: FriendMessage & { toUid: string } = { id: newId(), fromUid: uid, toUid: friendUid, text, createdAt: new Date().toISOString() };
  if (!pool) {
    memMessages.push(message);
    if (memMessages.length > 5000) memMessages.splice(0, memMessages.length - 5000);
    return message;
  }
  const result = await pool.query(
    'INSERT INTO friend_messages(id,sender_uid,recipient_uid,body) VALUES($1,$2,$3,$4) RETURNING created_at',
    [message.id, uid, friendUid, text],
  );
  return { id: message.id, fromUid: uid, text, createdAt: new Date(result.rows[0].created_at).toISOString() };
}
