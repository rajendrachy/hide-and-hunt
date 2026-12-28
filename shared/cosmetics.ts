export type CosmeticSlot = 'outfit' | 'effect' | 'pose';
export type CosmeticLoadout = Record<CosmeticSlot, string>;
export type CosmeticProfile = { owned: string[]; equipped: CosmeticLoadout };

type CosmeticBase = { id: string; slot: CosmeticSlot; name: string; description: string; price: number };
export type CosmeticItem = CosmeticBase & {
  colors?: { top: number; accent: number; pants: number };
  effectColor?: number;
};

export const DEFAULT_LOADOUT: CosmeticLoadout = {
  outfit: 'outfit_classic',
  effect: 'effect_none',
  pose: 'pose_default',
};

export const COSMETICS: CosmeticItem[] = [
  { id: 'outfit_classic', slot: 'outfit', name: 'Classic', description: 'The original survivor look.', price: 0 },
  { id: 'outfit_ember', slot: 'outfit', name: 'Ember Jacket', description: 'Warm ember-red fabric and gold trim.', price: 120, colors: { top: 0x7d3036, accent: 0xf0b35a, pants: 0x24171d } },
  { id: 'outfit_frost', slot: 'outfit', name: 'Frostbite', description: 'Cold blue layers with icy accents.', price: 180, colors: { top: 0x3c7885, accent: 0x9be6f5, pants: 0x18272f } },
  { id: 'outfit_void', slot: 'outfit', name: 'Void Walker', description: 'Deep violet clothing with a spectral finish.', price: 260, colors: { top: 0x3e2d64, accent: 0xb47cff, pants: 0x181322 } },
  { id: 'effect_none', slot: 'effect', name: 'No Effect', description: 'Keep your presence quiet.', price: 0 },
  { id: 'effect_soulfire', slot: 'effect', name: 'Soulfire Aura', description: 'A teal glow circles your feet.', price: 180, effectColor: 0x64e7da },
  { id: 'effect_blood_moon', slot: 'effect', name: 'Blood Moon', description: 'A crimson glow follows you.', price: 220, effectColor: 0xff4b5c },
  { id: 'pose_default', slot: 'pose', name: 'Ready Stance', description: 'Stand ready for the next hunt.', price: 0 },
  { id: 'pose_hero', slot: 'pose', name: 'Victory', description: 'Raise your arms in triumph.', price: 120 },
  { id: 'pose_dread', slot: 'pose', name: 'Dread', description: 'Strike a chilling victory pose.', price: 160 },
];

export const createCosmeticProfile = (): CosmeticProfile => ({
  owned: Object.values(DEFAULT_LOADOUT),
  equipped: { ...DEFAULT_LOADOUT },
});

export function normalizeCosmeticProfile(value: unknown): CosmeticProfile {
  const fallback = createCosmeticProfile();
  if (!value || typeof value !== 'object') return fallback;

  const raw = value as { owned?: unknown; equipped?: unknown };
  const owned = Array.isArray(raw.owned)
    ? [...new Set([...fallback.owned, ...raw.owned.filter((id): id is string => typeof id === 'string' && COSMETICS.some(item => item.id === id))])]
    : fallback.owned;
  const rawEquipped = raw.equipped && typeof raw.equipped === 'object'
    ? raw.equipped as Partial<CosmeticLoadout>
    : {};
  const equipped = { ...fallback.equipped };

  for (const slot of Object.keys(DEFAULT_LOADOUT) as CosmeticSlot[]) {
    const id = rawEquipped[slot];
    if (typeof id === 'string' && owned.includes(id) && COSMETICS.some(item => item.id === id && item.slot === slot)) {
      equipped[slot] = id;
    }
  }

  return { owned, equipped };
}
