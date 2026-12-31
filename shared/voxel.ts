export const VOXEL_CHUNK_SIZE = 16;
export const VOXEL_BLOCKS = ['grass', 'dirt', 'stone', 'wood', 'leaves'] as const;
export type VoxelBlock = typeof VOXEL_BLOCKS[number];
export type VoxelCell = [x: number, y: number, z: number, kind: VoxelBlock];
export type VoxelEdit = [x: number, y: number, z: number, kind: VoxelBlock | 'air'];

export function voxelDaylight(time: number) {
  return 0.5 + 0.5 * Math.cos(time * Math.PI * 2);
}

type ChunkData = { cells: VoxelCell[]; blocks: Map<string, VoxelBlock> };
const chunkCache = new Map<string, ChunkData>();
const cellKey = (x: number, y: number, z: number) => `${x}:${y}:${z}`;

function hash(seed: number, x: number, z: number, salt: number) {
  let value = (Math.imul(x, 0x1f123bb5) ^ Math.imul(z, 0x5f356495) ^ Math.imul(seed, 0x6c8e9cf5) ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

export function voxelBiomeAt(seed: number, x: number, z: number): 'grassland' | 'forest' {
  return hash(seed, Math.floor(x / 96), Math.floor(z / 96), 0x4b1d) < 0.48 ? 'forest' : 'grassland';
}

export function voxelHeightAt(seed: number, x: number, z: number) {
  const broad = Math.sin((x + (seed % 181)) / 28) + Math.cos((z - (seed % 137)) / 34);
  const detail = hash(seed, x, z, 0x713) * 1.4;
  return Math.max(0, Math.min(5, Math.round(2 + broad * 1.25 + detail - 0.7)));
}

export function voxelFloorAt(seed: number, x: number, z: number) {
  return voxelHeightAt(seed, Math.floor(x + 0.5), Math.floor(z + 0.5)) + 1;
}

function makeChunk(cx: number, cz: number, seed: number): ChunkData {
  const cacheKey = `${seed}:${cx}:${cz}`;
  const cached = chunkCache.get(cacheKey);
  if (cached) return cached;
  const blocks: VoxelCell[] = [];
  const startX = cx * VOXEL_CHUNK_SIZE, startZ = cz * VOXEL_CHUNK_SIZE;
  for (let x = startX; x < startX + VOXEL_CHUNK_SIZE; x++) {
    for (let z = startZ; z < startZ + VOXEL_CHUNK_SIZE; z++) {
      const top = voxelHeightAt(seed, x, z);
      for (let y = Math.max(0, top - 3); y <= top; y++) {
        const kind: VoxelBlock = y === top ? 'grass' : y >= top - 2 ? 'dirt' : 'stone';
        blocks.push([x, y, z, kind]);
      }

      const localX = x - startX, localZ = z - startZ;
      if (localX < 2 || localX > VOXEL_CHUNK_SIZE - 3 || localZ < 2 || localZ > VOXEL_CHUNK_SIZE - 3) continue;
      if (voxelBiomeAt(seed, x, z) !== 'forest' || hash(seed, x, z, 0x7ee) < 0.965) continue;
      if (Math.hypot(x, z - 10) < 6 || Math.hypot(x - 6, z - 10) < 5) continue;
      for (let y = top + 1; y <= top + 4; y++) blocks.push([x, y, z, 'wood']);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (let dy = 3; dy <= 5; dy++) {
          if (Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - 4) <= 3)
            blocks.push([x + dx, top + dy, z + dz, 'leaves']);
        }
      }
    }
  }
  const data = { cells: blocks, blocks: new Map(blocks.map(([x, y, z, kind]) => [cellKey(x, y, z), kind])) };
  chunkCache.set(cacheKey, data);
  if (chunkCache.size > 128) chunkCache.delete(chunkCache.keys().next().value!);
  return data;
}

export function generateVoxelChunk(cx: number, cz: number, seed: number): VoxelCell[] {
  return makeChunk(cx, cz, seed).cells;
}

export function naturalVoxelBlockAt(seed: number, x: number, y: number, z: number): VoxelBlock | null {
  const cx = Math.floor(x / VOXEL_CHUNK_SIZE), cz = Math.floor(z / VOXEL_CHUNK_SIZE);
  return makeChunk(cx, cz, seed).blocks.get(cellKey(x, y, z)) ?? null;
}

export type NearestVoxelMaterial = { x: number; y: number; z: number; kind: VoxelBlock; dist: number; depth: number };

export function findNearestVoxelMaterials(
  seed: number,
  edits: VoxelEdit[],
  px: number,
  py: number,
  pz: number,
  radius = 28,
): Partial<Record<VoxelBlock, NearestVoxelMaterial>> {
  const editMap = new Map<string, VoxelBlock | 'air'>();
  for (const [ex, ey, ez, kind] of edits) editMap.set(cellKey(ex, ey, ez), kind);
  const cx0 = Math.floor((px - radius) / VOXEL_CHUNK_SIZE);
  const cx1 = Math.floor((px + radius) / VOXEL_CHUNK_SIZE);
  const cz0 = Math.floor((pz - radius) / VOXEL_CHUNK_SIZE);
  const cz1 = Math.floor((pz + radius) / VOXEL_CHUNK_SIZE);
  const wanted: VoxelBlock[] = ['stone', 'wood', 'dirt', 'grass', 'leaves'];
  const best: Partial<Record<VoxelBlock, NearestVoxelMaterial>> = {};
  const bestDist = new Map<VoxelBlock, number>();
  const feetBlock = Math.floor(py) - 1;

  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const chunk = makeChunk(cx, cz, seed);
      for (const [x, y, z, naturalKind] of chunk.cells) {
        const d = Math.hypot(x - px, z - pz);
        if (d > radius) continue;
        const override = editMap.get(cellKey(x, y, z));
        const kind = override === undefined ? naturalKind : override;
        if (kind === 'air') continue;
        const prev = bestDist.get(kind) ?? Infinity;
        if (d < prev) {
          bestDist.set(kind, d);
          best[kind] = { x, y, z, kind, dist: Math.round(d), depth: feetBlock - y };
        }
      }
    }
  }
  for (const [x, y, z, kind] of edits) {
    if (kind === 'air') continue;
    if (!wanted.includes(kind)) continue;
    const d = Math.hypot(x - px, z - pz);
    if (d > radius) continue;
    const prev = bestDist.get(kind) ?? Infinity;
    if (d < prev) {
      bestDist.set(kind, d);
      best[kind] = { x, y, z, kind, dist: Math.round(d), depth: feetBlock - y };
    }
  }
  return best;
}
