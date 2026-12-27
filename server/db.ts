/** Guest progression. Uses PostgreSQL when DATABASE_URL is set, otherwise memory. */
import pg from 'pg';
export type Match = { at: number; role: string; won: boolean; xp: number };
export type Profile = { xp: number; coins: number; matches: number; wins: number; history: Match[] };
const empty = (): Profile => ({ xp: 0, coins: 0, matches: 0, wins: 0, history: [] });
const url = process.env.DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url, max: 5 }) : null;
const mem = new Map<string, Profile>();

export async function initDb() {
  await pool?.query('CREATE TABLE IF NOT EXISTS players (id text PRIMARY KEY, xp int NOT NULL DEFAULT 0, matches int NOT NULL DEFAULT 0, wins int NOT NULL DEFAULT 0)');
  await pool?.query("ALTER TABLE players ADD COLUMN IF NOT EXISTS coins int NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS history jsonb NOT NULL DEFAULT '[]'");
}
export async function getProfile(id: string): Promise<Profile> {
  if (!pool) return mem.get(id) ?? empty();
  const r = await pool.query('SELECT xp, coins, matches, wins, history FROM players WHERE id=$1', [id]);
  return r.rows[0] ?? empty();
}
export async function addResult(id: string, xp: number, won: boolean, role: string) {
  const p = await getProfile(id);
  const history = [{ at: Date.now(), role, won, xp }, ...p.history].slice(0, 10);
  const n: Profile = { xp: p.xp + xp, coins: p.coins + Math.floor(xp / 5), matches: p.matches + 1, wins: p.wins + (won ? 1 : 0), history };
  if (!pool) { mem.set(id, n); return; }
  await pool.query('INSERT INTO players (id,xp,coins,matches,wins,history) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE SET xp=$2, coins=$3, matches=$4, wins=$5, history=$6',
    [id, n.xp, n.coins, n.matches, n.wins, JSON.stringify(history)]);
}
