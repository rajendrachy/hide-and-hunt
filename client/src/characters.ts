/** Articulated 3D characters and hunters built from procedural geometry with 2-joint limb animation. */
import * as THREE from 'three';
import { CHARS, HUNTERS, SURVIVAL_CHARS } from '../../shared/chars';
import { COSMETICS } from '../../shared/cosmetics';

const geos = new Map<string, THREE.BufferGeometry>();
const mats = new Map<string, THREE.Material>();
const geo = (k: string, make: () => THREE.BufferGeometry) => geos.get(k) ?? geos.set(k, make()).get(k)!;
const mat = (k: string, make: () => THREE.Material) => mats.get(k) ?? mats.set(k, make()).get(k)!;

const cloth = (color: number, rough = 0.78) =>
  mat(`c${color}_${rough}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.06, emissive: color, emissiveIntensity: 0.08 }));
const skinMat = (color: number) =>
  mat(`s${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, emissive: color, emissiveIntensity: 0.05 }));
const metal = (color: number, rough = 0.32, metalness = 0.82) =>
  mat(`m${color}_${rough}_${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness }));
const glow = (color: number, intensity = 1) =>
  mat(`g${color}_${intensity}`, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.3, fog: false }));

export function disposeCharacters() {
  geos.forEach(g => g.dispose());
  mats.forEach(m => m.dispose());
  geos.clear();
  mats.clear();
}

const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (a: number, b: number, h: number, seg = 10) => geo(`y${a},${b},${h},${seg}`, () => new THREE.CylinderGeometry(a, b, h, seg));
const ball = (r: number, seg = 12) => geo(`s${r},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, seg - 2)));
const cone = (r: number, h: number, seg = 10) => geo(`n${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg));

function part(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  if (sx !== 1 || sy !== 1 || sz !== 1) mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}

export type Rig = {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  legs: { hip: THREE.Group; knee: THREE.Group }[];
  arms: { shoulder: THREE.Group; elbow: THREE.Group }[];
  effectRing?: THREE.Mesh;
  effectOrbs: THREE.Object3D[];
  pony?: THREE.Object3D;
  phase: number;
};

/** Characters face -z. */
export function buildCharacter(role: 'survivor' | 'hunter', id: string, outfitId = 'outfit_classic', effectId = 'effect_none'): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const h = role === 'hunter' ? HUNTERS.find(x => x.id === id) ?? HUNTERS[0] : null;
  const c = [...CHARS, ...SURVIVAL_CHARS].find(x => x.id === id) ?? CHARS[0];
  const baseLook = h ? { skin: h.face, hair: h.coat, top: h.coat, pants: 0x15141c, accent: 0x7a121d } : c.look;
  const outfit = COSMETICS.find(item => item.id === outfitId && item.slot === 'outfit');
  const l = outfit?.colors ? { ...baseLook, ...outfit.colors } : baseLook;

  // Pelvis & belt
  part(body, cyl(0.175, 0.16, 0.18), cloth(l.pants, 0.85), 0, 0.9, 0, 1.15, 1, 0.85);
  part(body, cyl(0.19, 0.185, 0.065), cloth(0x1a1518, 0.55), 0, 0.98, 0, 1.16, 1, 0.86);
  part(body, box(0.07, 0.055, 0.03), metal(h ? 0x8f96a3 : 0xe0b252), 0, 0.98, -0.16);

  // Articulated legs (hip -> thigh -> knee -> shin -> boot)
  const legs = [-0.115, 0.115].map(x => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.88, 0);
    body.add(hip);
    part(hip, ball(0.088), cloth(l.pants, 0.85), 0, 0, 0);
    part(hip, cyl(0.09, 0.072, 0.42), cloth(l.pants, 0.85), 0, -0.21, 0);

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);
    part(knee, ball(0.072), cloth(l.pants, 0.85), 0, 0, 0);
    part(knee, cyl(0.07, 0.055, 0.38), cloth(l.pants, 0.85), 0, -0.19, 0);
    // Boot cuff + upper + sole
    part(knee, cyl(0.07, 0.065, 0.09), cloth(0x1c1718, 0.5), 0, -0.37, 0);
    part(knee, box(0.13, 0.09, 0.24), cloth(0x171212, 0.45), 0, -0.415, -0.045);
    part(knee, box(0.14, 0.03, 0.26), cloth(0x0c0a0b, 0.9), 0, -0.455, -0.045);
    return { hip, knee };
  });

  // Articulated torso
  const torso = new THREE.Group();
  torso.position.set(0, 0.96, 0);
  body.add(torso);

  const chestW = h ? 1.24 : 1.06;
  part(torso, cyl(h ? 0.25 : 0.205, 0.175, 0.48), cloth(l.top), 0, 0.24, 0, chestW, 1, 0.78);
  // Collar & neck
  part(torso, cyl(0.11, 0.13, 0.08), cloth(l.accent, 0.7), 0, 0.48, 0, 1.05, 1, 0.92);
  part(torso, cyl(0.068, 0.08, 0.14), h ? cloth(0x121016) : skinMat(l.skin), 0, 0.54, 0);

  if (h) {
    // Long trench coat skirt + broad shoulders
    part(body, cyl(0.21, 0.42, 0.68, 12), cloth(h.coat, 0.82), 0, 0.62, 0.02, 1.12, 1, 0.88);
    for (const s of [-1, 1]) part(torso, ball(0.115), metal(h.id === 'warden' ? 0x454a54 : h.coat, 0.5, 0.4), s * 0.29, 0.43, 0, 1.1, 0.85, 1);
  } else {
    // Jacket front seam / vest detail
    part(torso, box(0.03, 0.42, 0.02), cloth(l.accent, 0.55), 0, 0.24, -0.165);
    if (c.female) part(body, cyl(0.19, 0.25, 0.24, 10), cloth(l.top), 0, 0.84, 0, 1.1, 1, 0.86);
  }

  // Character-specific torso gear
  if (!h) {
    if (c.id === 'runner') {
      // Crossbody courier strap & slim pack
      part(torso, box(0.24, 0.28, 0.12), cloth(0x2d2420, 0.65), 0, 0.26, 0.17);
      part(torso, box(0.26, 0.05, 0.34), cloth(l.accent, 0.6), 0, 0.31, 0).rotation.z = 0.55;
    } else if (c.id === 'mechanic') {
      // Utility pockets & glowing battery pack
      for (const s of [-1, 1]) part(torso, box(0.1, 0.12, 0.04), cloth(0x243342, 0.7), s * 0.1, 0.24, -0.16);
      part(torso, box(0.22, 0.28, 0.13), metal(0x4f5b66, 0.45, 0.6), 0, 0.25, 0.18);
      part(torso, box(0.12, 0.05, 0.03), glow(0xf0c040, 1.1), 0, 0.32, 0.245);
    } else if (c.id === 'medic') {
      // Red cross badge & med bag
      part(torso, box(0.045, 0.14, 0.02), glow(l.accent, 0.9), 0, 0.29, -0.172);
      part(torso, box(0.14, 0.045, 0.02), glow(l.accent, 0.9), 0, 0.29, -0.172);
      part(torso, box(0.22, 0.24, 0.12), cloth(0x2b5943, 0.6), 0, 0.24, 0.17);
    } else if (c.id === 'ghost') {
      // Layered scarf & draped cloak back
      part(torso, cyl(0.15, 0.17, 0.14), cloth(0x2a2244, 0.85), 0, 0.48, -0.01, 1.15, 1, 1.1);
      part(torso, cone(0.25, 0.52, 8), cloth(l.top, 0.88), 0, 0.2, 0.1, 1.1, 1, 0.6);
    } else if (c.id === 'forager') {
      part(torso, box(0.22, 0.3, 0.13), cloth(0x59462b, 0.9), 0, 0.23, 0.18);
      part(torso, box(0.14, 0.12, 0.03), glow(l.accent, 0.5), 0.12, 0.32, -0.17);
    } else if (c.id === 'tracker') {
      part(torso, cyl(0.15, 0.15, 0.16, 8), cloth(0x374852, 0.9), 0, 0.48, 0.02, 1.25, 1, 1.15);
      part(torso, box(0.24, 0.28, 0.12), cloth(0x2a3540, 0.85), 0, 0.24, 0.18);
    } else if (c.id === 'builder') {
      part(torso, box(0.27, 0.12, 0.035), metal(0x4d3924, 0.7, 0.35), 0, 0.07, -0.17);
      part(torso, box(0.11, 0.14, 0.05), metal(0x697477, 0.55), -0.11, 0.12, -0.2);
      part(torso, box(0.11, 0.14, 0.05), metal(0x967243, 0.6), 0.11, 0.12, -0.2);
    } else if (c.id === 'field_medic') {
      part(torso, box(0.045, 0.14, 0.025), glow(0xe9f1e7, 0.8), 0, 0.29, -0.18);
      part(torso, box(0.14, 0.045, 0.025), glow(0xe9f1e7, 0.8), 0, 0.29, -0.18);
      part(torso, box(0.23, 0.25, 0.13), cloth(0x344c48, 0.8), 0, 0.24, 0.17);
    }
  }

  // Articulated arms (shoulder -> upper arm -> elbow -> forearm -> glove/weapon)
  const arms = [-1, 1].map(s => {
    const armX = s * (h ? 0.32 : 0.255);
    const upperLen = h ? 0.33 : 0.27;
    const foreLen = h ? 0.31 : 0.25;
    const shoulder = new THREE.Group();
    shoulder.position.set(armX, 0.42, 0);
    torso.add(shoulder);
    part(shoulder, ball(0.072), cloth(l.top), 0, 0, 0);
    part(shoulder, cyl(0.068, 0.056, upperLen), cloth(l.top), 0, -upperLen / 2, 0);

    const elbow = new THREE.Group();
    elbow.position.set(0, -upperLen, 0);
    shoulder.add(elbow);
    part(elbow, ball(0.055), cloth(l.top), 0, 0, 0);
    part(elbow, cyl(0.054, 0.044, foreLen), h ? cloth(l.top) : c.id === 'runner' ? skinMat(l.skin) : cloth(l.top), 0, -foreLen / 2, 0);
    // Cuff + hand
    part(elbow, cyl(0.055, 0.055, 0.05), cloth(l.accent, 0.5), 0, -foreLen + 0.03, 0);
    const handMat = h ? cloth(0x4f4d57, 0.5) : c.id === 'runner' || c.id === 'ghost' ? cloth(0x23202a, 0.7) : skinMat(l.skin);
    part(elbow, box(0.068, 0.085, 0.075), handMat, 0, -foreLen - 0.04, -0.01);

    if (h) {
      // Hunter claws on left hand, signature weapon on right hand (+1)
      if (s < 0) {
        for (const f of [-0.025, 0, 0.025]) {
          part(elbow, cone(0.013, 0.16, 6), metal(0xd8d2c7), f, -foreLen - 0.14, -0.02).rotation.x = Math.PI;
        }
      } else {
        if (h.id === 'warden') {
          // Iron spiked baton
          part(elbow, cyl(0.02, 0.018, 0.62, 8), metal(0x2c2f36), 0, -foreLen - 0.04, -0.22).rotation.x = Math.PI / 2;
          part(elbow, cyl(0.048, 0.035, 0.2, 8), metal(0x6d7480), 0, -foreLen - 0.04, -0.46).rotation.x = Math.PI / 2;
        } else if (h.id === 'scarecrow') {
          // Curved sickle handle & blade
          part(elbow, cyl(0.018, 0.018, 0.45, 8), cloth(0x3a2614, 0.9), 0, -foreLen - 0.04, -0.18).rotation.x = Math.PI / 2;
          const blade = part(elbow, box(0.02, 0.07, 0.34), metal(0x9ca4ad), 0, -foreLen - 0.12, -0.4);
          blade.rotation.x = 0.75;
        } else {
          // Hollow shadow blade
          part(elbow, cone(0.035, 0.52, 6), glow(h.eyes, 0.65), 0, -foreLen - 0.04, -0.28).rotation.x = -Math.PI / 2;
        }
      }
    }
    return { shoulder, elbow };
  });

  // Sculpted head
  const head = new THREE.Group();
  head.position.set(0, 0.68, 0);
  torso.add(head);

  let pony: THREE.Object3D | undefined;
  if (!h) {
    // Cranium + jaw + nose + ears
    part(head, ball(0.185, 14), skinMat(l.skin), 0, 0.02, 0, 0.94, 1.05, 0.98);
    part(head, box(0.15, 0.12, 0.16), skinMat(l.skin), 0, -0.08, -0.03);
    part(head, cone(0.022, 0.055, 6), skinMat(l.skin), 0, -0.02, -0.185).rotation.x = -Math.PI / 2;
    for (const s of [-1, 1]) part(head, ball(0.038, 8), skinMat(l.skin), s * 0.175, 0.01, 0.01, 0.5, 1, 0.8);

    // Expressive eyes (sclera + iris) + brows
    for (const s of [-1, 1]) {
      part(head, ball(0.026, 8), cloth(0xf5f5f5, 0.3), s * 0.062, 0.015, -0.165, 1, 0.85, 0.5);
      part(head, ball(0.016, 8), cloth(0x18141c, 0.2), s * 0.062, 0.015, -0.176, 1, 1, 0.5);
      part(head, box(0.05, 0.014, 0.02), cloth(l.hair, 0.9), s * 0.062, 0.05, -0.172).rotation.z = s * -0.08;
    }

    // Hair cap + bangs
    part(head, ball(0.198, 14), cloth(l.hair, 0.85), 0, 0.055, 0.025, 0.98, 1.02, 1.02);
    part(head, box(0.26, 0.08, 0.12), cloth(l.hair, 0.85), 0, 0.12, -0.11);

    if (c.id === 'runner') {
      pony = new THREE.Group();
      pony.position.set(0, 0.07, 0.18);
      head.add(pony);
      part(pony, cyl(0.045, 0.045, 0.03, 8), glow(l.accent, 0.5), 0, 0, 0).rotation.x = Math.PI / 2;
      part(pony, cone(0.07, 0.36, 8), cloth(l.hair, 0.85), 0, -0.15, 0.11).rotation.x = 2.55;
    } else if (c.id === 'mechanic') {
      // Cap + visor + goggles
      part(head, cyl(0.185, 0.205, 0.09, 12), cloth(l.accent, 0.6), 0, 0.16, 0.01);
      part(head, box(0.21, 0.025, 0.15), cloth(l.accent, 0.6), 0, 0.125, -0.2);
      for (const s of [-1, 1]) {
        part(head, cyl(0.042, 0.042, 0.04, 10), metal(0x2a2f36), s * 0.06, 0.18, -0.175).rotation.x = Math.PI / 2;
        part(head, cyl(0.03, 0.03, 0.045, 10), glow(0x66e0ff, 0.7), s * 0.06, 0.18, -0.178).rotation.x = Math.PI / 2;
      }
    } else if (c.id === 'medic') {
      // Hair bun + surgical cap band
      part(head, ball(0.09, 10), cloth(l.hair, 0.85), 0, 0.1, 0.19);
      part(head, cyl(0.196, 0.2, 0.055, 12), cloth(0xd8e2dc, 0.65), 0, 0.15, 0.01);
    } else if (c.id === 'ghost') {
      // Deep hood + face mask wrap
      part(head, cone(0.25, 0.38, 10), cloth(l.top, 0.88), 0, 0.13, 0.04, 0.95, 1, 1.05);
      part(head, cyl(0.17, 0.18, 0.12, 10), cloth(0x201a36, 0.9), 0, -0.06, -0.02);
    } else if (c.id === 'forager') {
      part(head, cone(0.04, 0.24, 6), glow(0xa6c45b, 0.6), -0.12, 0.2, 0.02).rotation.z = 0.55;
    } else if (c.id === 'tracker') {
      part(head, cyl(0.2, 0.22, 0.07, 10), cloth(0x394b59, 0.9), 0, 0.13, 0.01);
      part(head, box(0.28, 0.035, 0.1), cloth(l.accent, 0.75), 0, -0.1, -0.17);
    } else if (c.id === 'builder') {
      part(head, cyl(0.21, 0.24, 0.1, 10), cloth(0xd19a3e, 0.65), 0, 0.17, 0.02);
      part(head, box(0.28, 0.035, 0.12), cloth(0xe4ae4f, 0.65), 0, 0.11, -0.12);
    } else if (c.id === 'field_medic') {
      part(head, cyl(0.2, 0.21, 0.06, 12), cloth(0xe9f1e7, 0.65), 0, 0.15, 0.01);
      part(head, box(0.03, 0.09, 0.018), glow(l.accent, 0.7), 0, 0.16, -0.205);
      part(head, box(0.09, 0.03, 0.018), glow(l.accent, 0.7), 0, 0.16, -0.205);
    }
  } else {
    // Hunter heads
    const headMat = h.id === 'warden' ? metal(h.face, 0.35, 0.75) : h.id === 'scarecrow' ? cloth(h.face, 0.95) : cloth(h.face, 0.6);
    part(head, ball(0.195, 12), headMat, 0, 0.02, 0, 0.95, 1.08, 0.98);
    // Deep sockets + glowing horror eyes
    for (const s of [-1, 1]) {
      part(head, ball(0.046, 8), cloth(0x050408, 0.9), s * 0.068, 0.025, -0.155, 1.1, 0.8, 0.6);
      part(head, ball(0.022, 8), glow(h.eyes, 1.6), s * 0.068, 0.025, -0.188);
    }
    if (h.id === 'warden') {
      // Iron helmet + cracked scar + spiked crown
      part(head, cone(0.25, 0.38, 10), metal(0x2b2d35, 0.4, 0.8), 0, 0.17, 0.03);
      part(head, box(0.02, 0.24, 0.02), glow(0x520b12, 0.8), 0.04, -0.02, -0.192).rotation.z = 0.45;
      part(head, box(0.22, 0.04, 0.04), metal(0x4b4e59), 0, -0.09, -0.175);
    } else if (h.id === 'scarecrow') {
      // Wide brimmed hat + stitched mouth + sack tie
      part(head, cyl(0.42, 0.42, 0.028, 14), cloth(0x2b1d10, 0.92), 0, 0.16, 0);
      part(head, cone(0.2, 0.36, 10), cloth(0x2b1d10, 0.92), 0, 0.34, 0);
      for (const x of [-0.075, -0.025, 0.025, 0.075]) {
        part(head, box(0.013, 0.065, 0.015), cloth(0x160a04, 0.9), x, -0.08, -0.188);
      }
    } else {
      // Hollow curved bone antlers + jagged shroud
      for (const s of [-1, 1]) {
        part(head, cone(0.048, 0.46, 8), cloth(0xc7bca6, 0.65), s * 0.16, 0.28, 0).rotation.z = -s * 0.52;
        part(head, cone(0.024, 0.2, 6), cloth(0xc7bca6, 0.65), s * 0.25, 0.38, -0.04).rotation.z = -s * 0.15;
      }
    }
    root.scale.setScalar(1.15);
  }

  const effectOrbs: THREE.Object3D[] = [];
  let effectRing: THREE.Mesh | undefined;
  const effect = COSMETICS.find(item => item.id === effectId && item.slot === 'effect');
  if (effect?.effectColor) {
    const ringGeo = geo('cosmetic-aura-ring', () => new THREE.TorusGeometry(0.48, 0.018, 6, 32));
    const ringMat = mat(`aura-ring-${effect.effectColor}`, () => new THREE.MeshBasicMaterial({
      color: effect.effectColor, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    effectRing = new THREE.Mesh(ringGeo, ringMat);
    effectRing.rotation.x = Math.PI / 2;
    effectRing.position.y = 0.04;
    root.add(effectRing);
    for (let i = 0; i < 3; i++) {
      effectOrbs.push(part(root, ball(0.045, 8), glow(effect.effectColor, 1.4)));
    }
  }

  return { root, body, torso, head, legs, arms, effectRing, effectOrbs, pony, phase: Math.random() * 6 };
}

export function animate(r: Rig, dt: number, speed: number, state: { down?: boolean; hit?: boolean; hunter?: boolean; pose?: string }) {
  r.phase += dt * (speed > 0.3 ? 2.2 + speed * 1.75 : 1.9);
  const stride = speed > 0.3 ? Math.min(1, speed / 5.2) : 0;
  const swing = stride * Math.sin(r.phase);
  const idle = Math.sin(r.phase) * 0.045;

  r.effectOrbs.forEach((orb, i) => {
    const angle = r.phase * 0.75 + i * Math.PI * 2 / 3;
    orb.position.set(Math.cos(angle) * 0.42, 0.9 + Math.sin(angle * 1.6) * 0.38, Math.sin(angle) * 0.42);
  });
  if (r.effectRing) r.effectRing.scale.setScalar(1 + Math.sin(r.phase * 2) * 0.04);

  if (state.down) {
    r.body.position.y = -0.52;
    r.body.rotation.x = 0.28;
    r.torso.rotation.y = 0;
    r.head.rotation.x = 0.35;
    r.legs[0].hip.rotation.x = -1.35;
    r.legs[1].hip.rotation.x = -1.35;
    r.legs[0].knee.rotation.x = 1.5;
    r.legs[1].knee.rotation.x = 1.5;
    r.arms[0].shoulder.rotation.x = 0.4;
    r.arms[1].shoulder.rotation.x = 0.4;
    r.arms[0].elbow.rotation.x = -0.7;
    r.arms[1].elbow.rotation.x = -0.7;
    return;
  }

  if (state.pose === 'pose_hero' || state.pose === 'pose_dread') {
    r.body.position.y = 0;
    r.body.rotation.set(0, 0, 0);
    r.torso.rotation.set(0, state.pose === 'pose_dread' ? 0.16 : 0, 0);
    r.head.rotation.set(state.pose === 'pose_dread' ? 0.18 : -0.08, 0, state.pose === 'pose_dread' ? -0.12 : 0);
    r.legs.forEach(({ hip, knee }) => { hip.rotation.set(0, 0, 0); knee.rotation.set(0, 0, 0); });
    if (state.pose === 'pose_hero') {
      r.arms[0].shoulder.rotation.set(-0.25, 0, -1.05);
      r.arms[1].shoulder.rotation.set(-0.25, 0, 1.05);
      r.arms[0].elbow.rotation.set(-0.55, 0, 0);
      r.arms[1].elbow.rotation.set(-0.55, 0, 0);
    } else {
      r.arms[0].shoulder.rotation.set(1.05, 0, -0.48);
      r.arms[1].shoulder.rotation.set(-0.65, 0, 0.78);
      r.arms[0].elbow.rotation.set(-0.25, 0, 0);
      r.arms[1].elbow.rotation.set(-0.75, 0, 0);
    }
    return;
  }

  // Legs with real knee bend
  r.legs[0].hip.rotation.x = swing * 0.95;
  r.legs[1].hip.rotation.x = -swing * 0.95;
  r.legs[0].knee.rotation.x = stride * Math.max(0, -Math.sin(r.phase - 0.5)) * 1.05;
  r.legs[1].knee.rotation.x = stride * Math.max(0, Math.sin(r.phase - 0.5)) * 1.05;

  // Arms with natural elbow bend + hunter stalk/slash
  if (state.hit) {
    r.arms[0].shoulder.rotation.x = 1.2;
    r.arms[1].shoulder.rotation.x = 2.05;
    r.arms[0].elbow.rotation.x = -0.5;
    r.arms[1].elbow.rotation.x = -0.35;
  } else if (state.hunter) {
    r.arms[0].shoulder.rotation.x = 0.42 - swing * 0.55;
    r.arms[1].shoulder.rotation.x = 0.55 + swing * 0.45;
    r.arms[0].elbow.rotation.x = -0.55;
    r.arms[1].elbow.rotation.x = -0.65;
  } else {
    r.arms[0].shoulder.rotation.x = -swing * 0.85 + idle;
    r.arms[1].shoulder.rotation.x = swing * 0.85 - idle;
    r.arms[0].elbow.rotation.x = -0.25 - stride * 0.45;
    r.arms[1].elbow.rotation.x = -0.25 - stride * 0.45;
  }

  // Torso bob, twist, lean & head motion
  r.body.position.y = stride > 0 ? Math.abs(Math.cos(r.phase)) * 0.055 : idle * 0.25;
  r.body.rotation.x = speed > 4.5 ? -0.18 : state.hunter ? -0.07 : 0;
  r.torso.rotation.y = swing * 0.14;
  r.head.rotation.x = state.hunter ? 0.12 : idle * 0.4;
  r.head.rotation.z = state.hunter && stride === 0 ? Math.sin(r.phase * 0.5) * 0.08 : 0;
  if (r.pony) r.pony.rotation.x = stride * 0.35 + Math.sin(r.phase * 2) * stride * 0.12;
}
