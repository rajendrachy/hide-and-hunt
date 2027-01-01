import type { Lang } from '../../shared/chars';

export type Quality = 'low' | 'balanced' | 'high';
export type BanterMode = 'normal' | 'roast';
export type Pos = { r: number; b: number };
export type BtnId = 'sprint' | 'use' | 'jump' | 'ability' | 'trap' | 'flare' | 'crouch';
export type Settings = { quality: Quality; sens: number; stick: number; sound: boolean; voice: boolean; lang: Lang; banterMode: BanterMode; layout: Record<'portrait' | 'landscape', Record<BtnId, Pos>> };

// Button centres as a percentage of the screen, measured from the right and bottom edges.
export const defaultLayout = (): Settings['layout'] => ({
  portrait: { use: { r: 17, b: 17 }, sprint: { r: 39, b: 9 }, jump: { r: 13, b: 29 }, ability: { r: 38, b: 21 }, trap: { r: 13, b: 41 }, flare: { r: 38, b: 33 }, crouch: { r: 17, b: 53 } },
  landscape: { use: { r: 10, b: 28 }, sprint: { r: 22, b: 15 }, jump: { r: 8, b: 56 }, ability: { r: 21, b: 40 }, trap: { r: 33, b: 26 }, flare: { r: 33, b: 26 }, crouch: { r: 48, b: 48 } },
});
export function load(): Settings {
  const defLayout = defaultLayout();
  const d: Settings = { quality: 'balanced', sens: 1, stick: 120, sound: true, voice: true, lang: 'en', banterMode: 'normal', layout: defLayout };
  try {
    const parsed = JSON.parse(localStorage.getItem('hh-settings') || '{}');
    const layout = {
      portrait: { ...defLayout.portrait, ...(parsed.layout?.portrait ?? {}) },
      landscape: { ...defLayout.landscape, ...(parsed.layout?.landscape ?? {}) },
    };
    return { ...d, ...parsed, layout };
  } catch { return d; }
}
export const save = (s: Settings) => { try { localStorage.setItem('hh-settings', JSON.stringify(s)); } catch { /* private mode */ } };
