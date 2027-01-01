/** Realistic articulated 3D human characters & hunters with sculpted lathe anatomy, procedural PBR textures, blinking eyes, and natural motion. */
import * as THREE from 'three';
import { CHARS, HUNTERS, SURVIVAL_CHARS } from '../../shared/chars';
import { COSMETICS } from '../../shared/cosmetics';

const geos = new Map<string, THREE.BufferGeometry>();
const mats = new Map<string, THREE.Material>();
const texs = new Map<string, THREE.Texture>();

const geo = (k: string, make: () => THREE.BufferGeometry) => geos.get(k) ?? geos.set(k, make()).get(k)!;
const mat = (k: string, make: () => THREE.Material) => mats.get(k) ?? mats.set(k, make()).get(k)!;

function makeNoiseTex(key: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, repeatX = 1, repeatY = 1): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined') return undefined;
  const cached = texs.get(key);
  if (cached) return cached as THREE.CanvasTexture;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  draw(ctx, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  texs.set(key, t);
  return t;
}

const skinBump = () => makeNoiseTex('skin_bump', (ctx, w, h) => {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  let seed = 42;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 2400; i++) {
    const v = 110 + Math.floor(rand() * 36);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
  }
}, 2, 2);

const fabricBump = () => makeNoiseTex('fabric_bump', (ctx, w, h) => {
  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? '#929292' : '#646464';
    ctx.fillRect(0, y, w, 2);
  }
  for (let x = 0; x < w; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(200,200,200,0.35)' : 'rgba(60,60,60,0.35)';
    ctx.fillRect(x, 0, 2, h);
  }
}, 3, 3);

const leatherBump = () => makeNoiseTex('leather_bump', (ctx, w, h) => {
  ctx.fillStyle = '#7a7a7a';
  ctx.fillRect(0, 0, w, h);
  let seed = 1337;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 1200; i++) {
    const v = 90 + Math.floor(rand() * 70);
    ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, 1.2 + rand() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}, 2, 2);

const hairBump = () => makeNoiseTex('hair_bump', (ctx, w, h) => {
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, w, h);
  let seed = 99;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let x = 0; x < w; x += 2) {
    const v = 60 + Math.floor(rand() * 130);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1.5, h);
  }
}, 3, 2);

const cloth = (color: number, rough = 0.82, sheen = 0.25) =>
  mat(`c${color}_${rough}_${sheen}`, () => new THREE.MeshPhysicalMaterial({
    color,
    roughness: rough,
    metalness: 0.04,
    sheen,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35),
    bumpMap: fabricBump(),
    bumpScale: 0.008,
    emissive: color,
    emissiveIntensity: 0.04,
  }));

const leather = (color: number, rough = 0.42) =>
  mat(`l${color}_${rough}`, () => new THREE.MeshStandardMaterial({
    color,
    roughness: rough,
    metalness: 0.12,
    bumpMap: leatherBump(),
    bumpScale: 0.01,
  }));

const hairMat = (color: number) =>
  mat(`h${color}`, () => new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.56,
    metalness: 0.05,
    sheen: 0.45,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffe6cc), 0.3),
    bumpMap: hairBump(),
    bumpScale: 0.016,
  }));

const skinMat = (color: number, shade = 0) => {
  const c = new THREE.Color(color);
  if (shade !== 0) c.offsetHSL(0, shade > 0 ? 0.04 : -0.02, shade);
  const key = `s${c.getHexString()}`;
  return mat(key, () => new THREE.MeshPhysicalMaterial({
    color: c,
    roughness: 0.54,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xff9c84),
    clearcoat: 0.08,
    clearcoatRoughness: 0.65,
    bumpMap: skinBump(),
    bumpScale: 0.003,
    emissive: c,
    emissiveIntensity: 0.04,
  }));
};

const eyeWhiteMat = () =>
  mat('eye_white', () => new THREE.MeshPhysicalMaterial({
    color: 0xf4f1ed,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  }));

const irisMat = (color: number) =>
  mat(`iris_${color}`, () => new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  }));

const metal = (color: number, rough = 0.28, metalness = 0.85) =>
  mat(`m${color}_${rough}_${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness }));

const glow = (color: number, intensity = 1) =>
  mat(`g${color}_${intensity}`, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.25, fog: false }));

export function disposeCharacters() {
  geos.forEach(g => g.dispose());
  mats.forEach(m => m.dispose());
  texs.forEach(t => t.dispose());
  geos.clear();
  mats.clear();
  texs.clear();
}

const lathe = (k: string, pts: [number, number][], seg = 18) =>
  geo(`lh_${k}_${seg}`, () => {
    const vecs = pts.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
    const g = new THREE.LatheGeometry(vecs, seg);
    g.computeVertexNormals();
    return g;
  });

const box = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (a: number, b: number, h: number, seg = 12) => geo(`y${a},${b},${h},${seg}`, () => new THREE.CylinderGeometry(a, b, h, seg));
const ball = (r: number, seg = 16) => geo(`s${r},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(10, seg - 2)));
const cone = (r: number, h: number, seg = 12) => geo(`n${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg));
const cap = (r: number, len: number, seg = 12) => geo(`cp${r},${len},${seg}`, () => new THREE.CapsuleGeometry(r, len, 6, seg));

function part(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  if (sx !== 1 || sy !== 1 || sz !== 1) mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}

/** Build a sculpted human hand with palm, thumb, and tapered fingers. */
function buildHand(parent: THREE.Object3D, m: THREE.Material, side: number, y: number) {
  const hand = new THREE.Group();
  hand.position.set(0, y, 0);
  parent.add(hand);
  // Palm
  part(hand, ball(0.036, 10), m, 0, -0.025, -0.005, 0.92, 1.18, 0.56);
  // 4 curled fingers
  for (let i = 0; i < 4; i++) {
    const fx = (i - 1.5) * 0.015;
    const fLen = i === 1 || i === 2 ? 0.048 : 0.04;
    const finger = part(hand, cap(0.0072, fLen, 6), m, fx, -0.072, -0.012);
    finger.rotation.x = 0.28;
  }
  // Thumb angled inward
  const thumb = part(hand, cap(0.0085, 0.034, 6), m, side * -0.032, -0.028, -0.024);
  thumb.rotation.set(0.45, 0, side * 0.55);
  return hand;
}

/** Build a realistic sneaker/boot with rounded toe box, ankle collar, heel counter, tongue & rubber sole. */
function buildShoe(parent: THREE.Object3D, upperColor: number, soleColor: number, isBoot: boolean) {
  const shoe = new THREE.Group();
  shoe.position.set(0, -0.39, 0);
  parent.add(shoe);

  const upperMat = leather(upperColor, isBoot ? 0.5 : 0.58);
  const soleMat = cloth(soleColor, 0.92, 0.04);

  // Ankle collar / cuff
  part(shoe, cyl(0.06, 0.064, isBoot ? 0.11 : 0.055, 14), upperMat, 0, isBoot ? 0.03 : 0.005, 0.004, 0.95, 1, 1.06);
  // Rounded vamp & toe box
  part(shoe, ball(0.064, 14), upperMat, 0, -0.022, -0.058, 1.02, 0.62, 1.65);
  // Heel counter
  part(shoe, ball(0.058, 12), upperMat, 0, -0.014, 0.022, 0.98, 0.85, 1.08);
  // Tongue & crisp laces
  part(shoe, box(0.054, 0.052, 0.016), upperMat, 0, 0.015, -0.052).rotation.x = -0.35;
  for (let i = 0; i < 3; i++) {
    part(shoe, box(0.062, 0.008, 0.01), cloth(0xdcd6cc, 0.8, 0.1), 0, -0.002 + i * 0.012, -0.072 + i * 0.016).rotation.x = -0.25;
  }
  // Contoured midsole & tread sole
  part(shoe, ball(0.068, 14), soleMat, 0, -0.056, -0.054, 1.04, 0.34, 1.72);
  part(shoe, cyl(0.058, 0.058, 0.026, 12), soleMat, 0, -0.058, 0.022, 1.0, 1, 1.08);
  return shoe;
}

export type Rig = {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  legs: { hip: THREE.Group; knee: THREE.Group; foot?: THREE.Group }[];
  arms: { shoulder: THREE.Group; elbow: THREE.Group }[];
  lids?: THREE.Mesh[];
  effectRing?: THREE.Mesh;
  effectOrbs: THREE.Object3D[];
  pony?: THREE.Object3D;
  phase: number;
  blinkTimer?: number;
};

/** Characters face -z. */
export function buildCharacter(role: 'survivor' | 'hunter', id: string, outfitId = 'outfit_classic', effectId = 'effect_none'): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const h = role === 'hunter' ? HUNTERS.find(x => x.id === id) ?? HUNTERS[0] : null;
  const c = [...CHARS, ...SURVIVAL_CHARS].find(x => x.id === id) ?? CHARS[0];
  const isFemale = !h && !!c.female;
  const baseLook = h ? { skin: h.face, hair: h.coat, top: h.coat, pants: 0x15141c, accent: 0x7a121d } : c.look;
  const outfit = COSMETICS.find(item => item.id === outfitId && item.slot === 'outfit');
  const l = outfit?.colors ? { ...baseLook, ...outfit.colors } : baseLook;

  const mySkin = skinMat(l.skin);
  const mySkinShade = skinMat(l.skin, -0.07);
  const myLips = skinMat(l.skin, isFemale ? -0.11 : -0.08);
  const myHair = hairMat(l.hair);
  const myTop = cloth(l.top, 0.8, 0.28);
  const myPants = cloth(l.pants, 0.88, 0.12);
  const myAccent = cloth(l.accent, 0.62, 0.2);

  // Sculpted pelvis & hip contour
  const pelvisGeo = lathe(isFemale ? 'pelvis_f' : 'pelvis_m', [
    [0.125, -0.1],
    [0.172, -0.03],
    [isFemale ? 0.195 : 0.178, 0.04],
    [0.168, 0.1],
    [0.155, 0.13],
  ], 20);
  part(body, pelvisGeo, myPants, 0, 0.9, 0, isFemale ? 1.12 : 1.08, 1, 0.82);

  // Leather belt, loops & brushed buckle
  part(body, cyl(0.168, 0.165, 0.046, 20), leather(0x1b1512, 0.42), 0, 0.995, 0, isFemale ? 1.1 : 1.08, 1, 0.82);
  for (const lx of [-0.14, -0.07, 0.07, 0.14]) {
    part(body, box(0.014, 0.056, 0.016), myPants, lx, 0.995, -0.134 * (Math.abs(lx) > 0.1 ? 0.72 : 1));
  }
  part(body, box(0.062, 0.044, 0.022), metal(h ? 0x9aa0aa : 0xd9b15e, 0.26, 0.9), 0, 0.995, -0.142);
  part(body, box(0.036, 0.024, 0.024), leather(0x1b1512, 0.42), 0, 0.995, -0.143);

  // Sculpted anatomical legs (hip -> contoured thigh -> knee -> contoured calf -> ankle -> shoe)
  const thighGeo = lathe(isFemale ? 'thigh_f' : 'thigh_m', [
    [0.064, -0.42],
    [0.068, -0.34],
    [0.082, -0.22],
    [isFemale ? 0.098 : 0.094, -0.1],
    [0.094, -0.02],
    [0.076, 0.03],
  ], 16);
  const calfGeo = lathe('calf', [
    [0.046, -0.38],
    [0.052, -0.28],
    [0.072, -0.15],
    [0.069, -0.06],
    [0.062, 0.0],
    [0.052, 0.03],
  ], 16);

  const legs = [-1, 1].map(s => {
    const hip = new THREE.Group();
    hip.position.set(s * (isFemale ? 0.112 : 0.108), 0.88, 0);
    body.add(hip);
    part(hip, thighGeo, myPants, 0, 0, 0, 1, 1, 1.04);

    const knee = new THREE.Group();
    knee.position.set(0, -0.41, 0);
    hip.add(knee);
    // Subtle rounded kneecap crease
    part(knee, ball(0.064, 12), myPants, 0, 0, -0.012, 0.96, 1.0, 1.05);
    part(knee, calfGeo, myPants, 0, 0, 0.008, 0.98, 1, 1.04);
    // Pant hem cuff
    part(knee, cyl(0.057, 0.056, 0.036, 14), cloth(l.pants, 0.9, 0.08), 0, -0.335, 0.004, 1.04, 1, 1.08);

    const foot = buildShoe(knee, h ? 0x161314 : isFemale ? 0x262024 : 0x1d1a19, h ? 0x0b0a0a : 0xd5d0c8, !!h || c.id === 'builder' || c.id === 'tracker');
    return { hip, knee, foot };
  });

  // Sculpted anatomical torso (waist -> ribcage -> chest/pectorals -> clavicle/shoulders)
  const torso = new THREE.Group();
  torso.position.set(0, 0.98, 0);
  body.add(torso);

  const torsoPts: [number, number][] = h
    ? [[0.18, -0.02], [0.19, 0.1], [0.225, 0.24], [0.265, 0.36], [0.275, 0.44], [0.22, 0.5], [0.11, 0.52]]
    : isFemale
      ? [[0.15, -0.02], [0.145, 0.12], [0.165, 0.23], [0.196, 0.34], [0.198, 0.42], [0.175, 0.47], [0.095, 0.495]]
      : [[0.158, -0.02], [0.156, 0.11], [0.182, 0.24], [0.218, 0.36], [0.232, 0.43], [0.195, 0.48], [0.105, 0.505]];
  part(torso, lathe(h ? 'torso_h' : isFemale ? 'torso_f' : 'torso_m', torsoPts, 24), myTop, 0, 0, 0, h ? 1.18 : 1.08, 1, 0.78);

  // Subtle chest contour for natural human silhouette
  if (isFemale) {
    for (const s of [-1, 1]) {
      part(torso, ball(0.088, 12), myTop, s * 0.068, 0.305, -0.095, 1.05, 0.9, 0.92);
    }
  } else {
    for (const s of [-1, 1]) {
      part(torso, ball(0.092, 12), myTop, s * (h ? 0.098 : 0.08), 0.33, -0.092, 1.25, 0.85, 0.65);
    }
  }

  // Trapezius muscles & sculpted neck
  const neckGeo = lathe('neck', [
    [0.088, -0.02],
    [0.068, 0.045],
    [0.062, 0.11],
    [0.065, 0.165],
  ], 16);
  part(torso, neckGeo, h ? cloth(0x141218, 0.85) : mySkin, 0, 0.465, -0.008, 1.0, 1, 0.96);
  // Subtle throat shadow
  if (!h) {
    part(torso, cyl(0.066, 0.072, 0.025, 14), mySkinShade, 0, 0.56, -0.01);
  }

  // Real clothing collar, lapels & zipper
  part(torso, lathe('collar', [[0.118, 0], [0.106, 0.045], [0.098, 0.08]], 18), myAccent, 0, 0.445, -0.004, 1.08, 1, 0.92);
  if (h) {
    // Heavy leather/wool trench coat skirt with split back
    const coatGeo = lathe('hunter_coat', [
      [0.37, -0.34],
      [0.31, -0.15],
      [0.24, 0.06],
      [0.21, 0.24],
    ], 18);
    part(body, coatGeo, cloth(h.coat, 0.82, 0.18), 0, 0.72, 0.015, 1.14, 1, 0.88);
    // Broad structured shoulder pads / epaulets
    for (const s of [-1, 1]) {
      part(torso, ball(0.112, 12), metal(h.id === 'warden' ? 0x454a54 : h.coat, 0.45, 0.42), s * 0.285, 0.425, 0, 1.12, 0.76, 1.02);
    }
  } else {
    // Jacket front zipper seam + angled lapel flaps
    part(torso, box(0.018, 0.44, 0.018), metal(0xb8bcc4, 0.3, 0.8), 0, 0.225, -0.154);
    for (const s of [-1, 1]) {
      const lapel = part(torso, box(0.078, 0.17, 0.018), myAccent, s * 0.068, 0.38, -0.145);
      lapel.rotation.set(-0.18, s * 0.22, s * 0.28);
      // Chest pocket seam
      part(torso, box(0.076, 0.022, 0.014), cloth(l.top, 0.92), s * 0.095, 0.28, -0.152);
    }
    if (isFemale) {
      part(body, lathe('jacket_hem', [[0.21, -0.12], [0.185, 0.0], [0.165, 0.08]], 18), myTop, 0, 0.92, 0, 1.08, 1, 0.84);
    }
  }

  // Character-specific torso gear
  if (!h) {
    if (c.id === 'runner') {
      part(torso, box(0.22, 0.27, 0.11), leather(0x2d2420, 0.6), 0, 0.26, 0.16);
      part(torso, box(0.24, 0.042, 0.33), myAccent, 0, 0.3, 0).rotation.z = 0.55;
    } else if (c.id === 'mechanic') {
      for (const s of [-1, 1]) part(torso, box(0.095, 0.11, 0.032), cloth(0x243342, 0.72), s * 0.095, 0.22, -0.156);
      part(torso, box(0.21, 0.26, 0.12), metal(0x4f5b66, 0.4, 0.65), 0, 0.25, 0.17);
      part(torso, box(0.11, 0.042, 0.026), glow(0xf0c040, 1.1), 0, 0.32, 0.232);
    } else if (c.id === 'medic') {
      part(torso, box(0.04, 0.13, 0.016), glow(l.accent, 0.9), 0, 0.29, -0.168);
      part(torso, box(0.13, 0.04, 0.016), glow(l.accent, 0.9), 0, 0.29, -0.168);
      part(torso, box(0.21, 0.23, 0.11), cloth(0x2b5943, 0.68), 0, 0.24, 0.16);
    } else if (c.id === 'ghost') {
      part(torso, cyl(0.145, 0.165, 0.12, 16), cloth(0x2a2244, 0.88), 0, 0.47, -0.01, 1.12, 1, 1.05);
      part(torso, cone(0.24, 0.5, 12), cloth(l.top, 0.9), 0, 0.2, 0.1, 1.08, 1, 0.55);
    } else if (c.id === 'forager') {
      part(torso, box(0.21, 0.28, 0.12), leather(0x59462b, 0.78), 0, 0.23, 0.165);
      part(torso, box(0.12, 0.1, 0.024), glow(l.accent, 0.5), 0.11, 0.31, -0.162);
    } else if (c.id === 'tracker') {
      part(torso, cyl(0.148, 0.148, 0.14, 14), cloth(0x374852, 0.9), 0, 0.47, 0.02, 1.2, 1, 1.1);
      part(torso, box(0.22, 0.27, 0.11), leather(0x2a3540, 0.75), 0, 0.24, 0.165);
    } else if (c.id === 'builder') {
      part(torso, box(0.26, 0.1, 0.03), leather(0x4d3924, 0.65), 0, 0.07, -0.16);
      part(torso, box(0.1, 0.12, 0.045), metal(0x697477, 0.5), -0.1, 0.11, -0.185);
      part(torso, box(0.1, 0.12, 0.045), metal(0x967243, 0.55), 0.1, 0.11, -0.185);
    } else if (c.id === 'field_medic') {
      part(torso, box(0.04, 0.12, 0.02), glow(0xe9f1e7, 0.8), 0, 0.29, -0.172);
      part(torso, box(0.12, 0.04, 0.02), glow(0xe9f1e7, 0.8), 0, 0.29, -0.172);
      part(torso, box(0.22, 0.24, 0.12), cloth(0x344c48, 0.82), 0, 0.24, 0.16);
    }
  }

  // Sculpted articulated arms (deltoid -> bicep/tricep -> elbow -> tapered forearm -> cuff -> articulated hand)
  const upperArmLen = h ? 0.32 : 0.27;
  const foreArmLen = h ? 0.3 : 0.25;
  const upperArmGeo = lathe('u_arm', [
    [0.048, -upperArmLen],
    [0.056, -upperArmLen * 0.58],
    [0.062, -upperArmLen * 0.25],
    [0.066, 0.0],
    [0.048, 0.038],
  ], 14);
  const foreArmGeo = lathe('f_arm', [
    [0.036, -foreArmLen],
    [0.044, -foreArmLen * 0.55],
    [0.052, -foreArmLen * 0.15],
    [0.047, 0.015],
  ], 14);

  const arms = [-1, 1].map(s => {
    const armX = s * (h ? 0.31 : isFemale ? 0.215 : 0.245);
    const shoulder = new THREE.Group();
    shoulder.position.set(armX, h ? 0.425 : 0.415, 0);
    torso.add(shoulder);
    // Rounded deltoid cap
    part(shoulder, ball(h ? 0.074 : isFemale ? 0.06 : 0.066, 12), myTop, 0, 0, 0);
    part(shoulder, upperArmGeo, myTop, 0, 0, 0, 1, 1, 1.02);

    const elbow = new THREE.Group();
    elbow.position.set(0, -upperArmLen, 0);
    shoulder.add(elbow);
    const bareForearm = !h && c.id === 'runner';
    part(elbow, ball(0.048, 10), bareForearm ? mySkin : myTop, 0, 0, 0);
    part(elbow, foreArmGeo, bareForearm ? mySkin : myTop, 0, 0, 0);
    // Folded sleeve cuff
    part(elbow, cyl(0.044, 0.042, 0.042, 12), myAccent, 0, -foreArmLen + 0.036, 0);

    const handMat = h ? leather(0x3a3840, 0.48) : (c.id === 'runner' || c.id === 'ghost') ? leather(0x23202a, 0.65) : mySkin;
    buildHand(elbow, handMat, s, -foreArmLen + 0.008);

    if (h) {
      if (s < 0) {
        for (const f of [-0.022, 0, 0.022]) {
          part(elbow, cone(0.011, 0.16, 8), metal(0xd8d2c7, 0.2, 0.9), f, -foreArmLen - 0.145, -0.022).rotation.x = Math.PI;
        }
      } else if (h.id === 'warden') {
        part(elbow, cyl(0.018, 0.016, 0.64, 10), metal(0x2c2f36), 0, -foreArmLen - 0.05, -0.22).rotation.x = Math.PI / 2;
        part(elbow, cyl(0.046, 0.034, 0.2, 10), metal(0x6d7480), 0, -foreArmLen - 0.05, -0.46).rotation.x = Math.PI / 2;
      } else if (h.id === 'scarecrow') {
        part(elbow, cyl(0.018, 0.018, 0.46, 8), leather(0x3a2614, 0.85), 0, -foreArmLen - 0.05, -0.18).rotation.x = Math.PI / 2;
        const blade = part(elbow, box(0.018, 0.068, 0.34), metal(0x9ca4ad), 0, -foreArmLen - 0.12, -0.4);
        blade.rotation.x = 0.75;
      } else {
        part(elbow, cone(0.032, 0.54, 8), glow(h.eyes, 0.75), 0, -foreArmLen - 0.05, -0.28).rotation.x = -Math.PI / 2;
      }
    }
    return { shoulder, elbow };
  });

  // Sculpted realistic human head
  const head = new THREE.Group();
  head.position.set(0, h ? 0.68 : 0.665, -0.005);
  torso.add(head);

  let pony: THREE.Object3D | undefined;
  const lids: THREE.Mesh[] = [];

  if (!h) {
    // Anatomically sculpted head lathe (chin -> jaw -> cheeks -> temples -> cranium crown)
    const headGeo = lathe(isFemale ? 'head_f' : 'head_m', [
      [0.01, -0.128],
      [0.058, -0.118],
      [0.098, -0.088],
      [0.124, -0.04],
      [0.132, 0.015],
      [0.138, 0.065],
      [0.135, 0.115],
      [0.116, 0.156],
      [0.072, 0.182],
      [0.008, 0.19],
    ], 24);
    part(head, headGeo, mySkin, 0, -0.008, 0.008, isFemale ? 0.94 : 0.98, 1.04, 1.12);

    // Subtle sculpted cheekbones & jaw fill
    for (const s of [-1, 1]) {
      part(head, ball(0.048, 10), mySkin, s * 0.068, -0.015, -0.095, 1.15, 0.85, 0.8);
    }

    // Subtle male jawline stubble shading
    if (!isFemale && c.id !== 'ghost') {
      part(head, cyl(0.094, 0.068, 0.068, 16), mySkinShade, 0, -0.092, -0.068, 1.0, 1, 0.95);
    }

    // Sculpted nose bridge, tip & nostril wings
    const noseBridge = part(head, cap(0.014, 0.046, 8), mySkin, 0, -0.002, -0.146);
    noseBridge.rotation.x = 0.22;
    part(head, ball(0.019, 10), mySkin, 0, -0.025, -0.16, 1.1, 0.88, 1.02);
    for (const s of [-1, 1]) {
      part(head, ball(0.011, 8), mySkinShade, s * 0.016, -0.032, -0.148, 1, 0.72, 0.9);
    }

    // Realistic contoured upper & lower lips
    part(head, ball(0.026, 10), myLips, 0, -0.064, -0.132, 1.48, 0.36, 0.62);
    part(head, ball(0.024, 10), myLips, 0, -0.075, -0.13, 1.32, 0.38, 0.65);

    // Detailed angled ears
    for (const s of [-1, 1]) {
      const ear = part(head, ball(0.032, 10), mySkin, s * 0.132, 0.008, 0.014, 0.38, 1.18, 0.78);
      ear.rotation.y = s * -0.25;
      part(head, ball(0.018, 8), mySkinShade, s * 0.134, 0.004, 0.012, 0.3, 0.95, 0.55);
    }

    // Realistic glossy eyes (eye socket shade + sclera + iris + pupil + specular catchlight + blinking eyelid + brow)
    const irisColor = c.id === 'mechanic' ? 0x3b6e8c : c.id === 'medic' || c.id === 'field_medic' ? 0x457054 : c.id === 'ghost' ? 0x5c5182 : 0x4a3122;
    for (const s of [-1, 1]) {
      const ex = s * 0.052;
      const ey = 0.018;
      // Soft socket recess shadow
      part(head, ball(0.03, 10), mySkinShade, ex, ey, -0.118, 1.25, 0.85, 0.55);
      // Glossy eyeball
      part(head, ball(0.022, 12), eyeWhiteMat(), ex, ey, -0.128, 1.1, 0.9, 0.78);
      // Colored iris ring
      part(head, ball(0.0135, 10), irisMat(irisColor), ex, ey, -0.141, 1, 1, 0.45);
      // Dark pupil
      part(head, ball(0.007, 8), cloth(0x09080a, 0.05, 0), ex, ey, -0.146, 1, 1, 0.35);
      // Upper blinking eyelid
      const lid = part(head, ball(0.0245, 12), mySkinShade, ex, ey + 0.004, -0.129, 1.16, 0.92, 0.85);
      lid.scale.y = 0.22;
      lids.push(lid);
      // Arched natural eyebrow
      const brow = part(head, cap(0.0068, 0.038, 6), myHair, ex, ey + 0.04, -0.132);
      brow.rotation.set(0, 0, Math.PI / 2 + s * -0.12);
    }

    // Keep the hair volume above the brow so it does not cover the face.
    const hairCap = geo('hair_cap', () => new THREE.SphereGeometry(0.144, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.525));
    part(head, hairCap, myHair, 0, 0.068, 0.026, 0.98, 1.04, 1.12);
    // Textured bangs / hairline locks
    for (let i = -2; i <= 2; i++) {
      const lock = part(head, cap(0.022, 0.072, 8), myHair, i * 0.038, 0.116 - Math.abs(i) * 0.008, -0.102 + Math.abs(i) * 0.016);
      lock.rotation.set(-0.35, i * 0.12, i * -0.18 + 0.08);
    }
    // Side temple hair
    for (const s of [-1, 1]) {
      part(head, cap(0.024, 0.085, 8), myHair, s * 0.118, 0.045, 0.005);
    }

    if (c.id === 'runner') {
      pony = new THREE.Group();
      pony.position.set(0, 0.075, 0.165);
      head.add(pony);
      part(pony, cyl(0.038, 0.038, 0.028, 10), myAccent, 0, 0, 0).rotation.x = Math.PI / 2;
      part(pony, cone(0.064, 0.36, 12), myHair, 0, -0.15, 0.1).rotation.x = 2.55;
    } else if (c.id === 'mechanic') {
      part(head, cyl(0.142, 0.154, 0.078, 16), myAccent, 0, 0.15, 0.01, 1.0, 1, 1.08);
      part(head, box(0.18, 0.02, 0.13), myAccent, 0, 0.118, -0.168);
      for (const s of [-1, 1]) {
        part(head, cyl(0.036, 0.036, 0.034, 12), metal(0x2a2f36), s * 0.052, 0.165, -0.148).rotation.x = Math.PI / 2;
        part(head, cyl(0.026, 0.026, 0.038, 12), glow(0x66e0ff, 0.7), s * 0.052, 0.165, -0.152).rotation.x = Math.PI / 2;
      }
    } else if (c.id === 'medic') {
      part(head, ball(0.08, 12), myHair, 0, 0.095, 0.175);
      part(head, cyl(0.146, 0.15, 0.048, 16), cloth(0xd8e2dc, 0.65), 0, 0.14, 0.016, 1.0, 1, 1.1);
    } else if (c.id === 'ghost') {
      part(head, cone(0.215, 0.36, 14), cloth(l.top, 0.9), 0, 0.12, 0.045, 0.95, 1, 1.08);
      part(head, cyl(0.132, 0.138, 0.095, 14), cloth(0x201a36, 0.92), 0, -0.068, -0.022);
    } else if (c.id === 'forager') {
      part(head, cone(0.032, 0.22, 8), glow(0xa6c45b, 0.55), -0.1, 0.185, 0.02).rotation.z = 0.55;
    } else if (c.id === 'tracker') {
      part(head, cyl(0.155, 0.168, 0.062, 14), cloth(0x394b59, 0.9), 0, 0.125, 0.015, 1.0, 1, 1.08);
      part(head, box(0.22, 0.032, 0.09), myAccent, 0, -0.095, -0.135);
    } else if (c.id === 'builder') {
      part(head, cyl(0.158, 0.18, 0.088, 14), leather(0xd19a3e, 0.42), 0, 0.16, 0.02, 1.0, 1, 1.08);
      part(head, box(0.22, 0.026, 0.11), leather(0xe4ae4f, 0.42), 0, 0.112, -0.115);
    } else if (c.id === 'field_medic') {
      part(head, cyl(0.15, 0.158, 0.052, 16), cloth(0xe9f1e7, 0.65), 0, 0.142, 0.016, 1.0, 1, 1.1);
      part(head, box(0.026, 0.075, 0.014), glow(l.accent, 0.7), 0, 0.148, -0.165);
      part(head, box(0.075, 0.026, 0.014), glow(l.accent, 0.7), 0, 0.148, -0.165);
    }
  } else {
    // Detailed menacing horror hunter heads
    const headMat = h.id === 'warden' ? metal(h.face, 0.3, 0.8) : h.id === 'scarecrow' ? cloth(h.face, 0.96, 0.1) : leather(h.face, 0.55);
    part(head, ball(0.18, 16), headMat, 0, 0.015, 0, 0.94, 1.12, 1.02);
    for (const s of [-1, 1]) {
      part(head, ball(0.044, 10), cloth(0x050408, 0.95, 0), s * 0.064, 0.024, -0.148, 1.1, 0.8, 0.6);
      part(head, ball(0.02, 10), glow(h.eyes, 1.8), s * 0.064, 0.024, -0.175);
    }
    if (h.id === 'warden') {
      part(head, cone(0.24, 0.38, 14), metal(0x2b2d35, 0.36, 0.85), 0, 0.165, 0.03);
      part(head, box(0.018, 0.22, 0.018), glow(0x520b12, 0.85), 0.04, -0.02, -0.182).rotation.z = 0.45;
      part(head, box(0.2, 0.038, 0.038), metal(0x4b4e59), 0, -0.088, -0.162);
    } else if (h.id === 'scarecrow') {
      part(head, cyl(0.41, 0.41, 0.026, 18), cloth(0x2b1d10, 0.94, 0.08), 0, 0.155, 0);
      part(head, cone(0.195, 0.35, 14), cloth(0x2b1d10, 0.94, 0.08), 0, 0.33, 0);
      for (const x of [-0.072, -0.024, 0.024, 0.072]) {
        part(head, box(0.012, 0.062, 0.014), cloth(0x160a04, 0.9), x, -0.078, -0.178);
      }
    } else {
      for (const s of [-1, 1]) {
        part(head, cone(0.044, 0.46, 10), cloth(0xc7bca6, 0.65, 0.1), s * 0.15, 0.28, 0).rotation.z = -s * 0.52;
        part(head, cone(0.022, 0.2, 8), cloth(0xc7bca6, 0.65, 0.1), s * 0.24, 0.38, -0.04).rotation.z = -s * 0.15;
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

  return { root, body, torso, head, legs, arms, lids, effectRing, effectOrbs, pony, phase: Math.random() * 6, blinkTimer: 1.5 + Math.random() * 3.5 };
}

export function animate(r: Rig, dt: number, speed: number, state: { down?: boolean; hit?: boolean; hunter?: boolean; crouching?: boolean; pose?: string }) {
  r.phase += dt * (speed > 0.3 ? 2.25 + speed * 1.65 : 1.75);
  const stride = speed > 0.3 ? Math.min(1, speed / 5.2) : 0;
  const swing = stride * Math.sin(r.phase);
  const idle = Math.sin(r.phase) * 0.04;
  const breath = Math.sin(r.phase * 0.85);

  // Natural blinking eyes every ~2.5-5 seconds
  if (r.lids?.length) {
    r.blinkTimer = (r.blinkTimer ?? 2.5) - dt;
    let close = 0.22;
    if (r.blinkTimer < 0) {
      const t = -r.blinkTimer;
      if (t < 0.08) close = 0.22 + (t / 0.08) * 0.82;
      else if (t < 0.16) close = 1.04 - ((t - 0.08) / 0.08) * 0.82;
      else r.blinkTimer = 2.6 + Math.random() * 2.8;
    }
    for (const lid of r.lids) lid.scale.y = close;
  }

  r.effectOrbs.forEach((orb, i) => {
    const angle = r.phase * 0.75 + i * Math.PI * 2 / 3;
    orb.position.set(Math.cos(angle) * 0.42, 0.9 + Math.sin(angle * 1.6) * 0.38, Math.sin(angle) * 0.42);
  });
  if (r.effectRing) r.effectRing.scale.setScalar(1 + Math.sin(r.phase * 2) * 0.04);

  if (state.down) {
    r.body.position.y = -0.52;
    r.body.rotation.set(0.28, 0, 0);
    r.torso.rotation.set(0, 0, 0);
    r.head.rotation.set(0.32, 0, 0);
    r.legs[0].hip.rotation.x = -1.35;
    r.legs[1].hip.rotation.x = -1.35;
    r.legs[0].knee.rotation.x = 1.5;
    r.legs[1].knee.rotation.x = 1.5;
    r.arms[0].shoulder.rotation.set(0.4, 0, 0);
    r.arms[1].shoulder.rotation.set(0.4, 0, 0);
    r.arms[0].elbow.rotation.x = -0.7;
    r.arms[1].elbow.rotation.x = -0.7;
    return;
  }

  if (state.pose === 'pose_hero' || state.pose === 'pose_dread') {
    r.body.position.y = breath * 0.008;
    r.body.rotation.set(0, 0, 0);
    r.torso.rotation.set(0, state.pose === 'pose_dread' ? 0.16 : 0, 0);
    r.head.rotation.set(state.pose === 'pose_dread' ? 0.16 : -0.06, Math.sin(r.phase * 0.35) * 0.06, state.pose === 'pose_dread' ? -0.1 : 0);
    r.legs.forEach(({ hip, knee, foot }) => {
      hip.rotation.set(0, 0, 0);
      knee.rotation.set(0, 0, 0);
      if (foot) foot.rotation.set(0, 0, 0);
    });
    if (state.pose === 'pose_hero') {
      r.arms[0].shoulder.rotation.set(-0.25, 0, -1.05);
      r.arms[1].shoulder.rotation.set(-0.25, 0, 1.05);
      r.arms[0].elbow.rotation.x = -0.55;
      r.arms[1].elbow.rotation.x = -0.55;
    } else {
      r.arms[0].shoulder.rotation.set(1.05, 0, -0.48);
      r.arms[1].shoulder.rotation.set(-0.65, 0, 0.78);
      r.arms[0].elbow.rotation.x = -0.25;
      r.arms[1].elbow.rotation.x = -0.75;
    }
    return;
  }

  if (state.crouching) {
    r.body.position.y = -0.22 + (stride > 0 ? Math.abs(Math.cos(r.phase)) * 0.018 : breath * 0.004);
    r.body.rotation.set(0.08, 0, 0);
    r.torso.rotation.set(0.12, swing * 0.07, 0);
    r.head.rotation.set(-0.08 + breath * 0.01, stride === 0 ? Math.sin(r.phase * 0.32) * 0.08 : -swing * 0.04, 0);
    r.legs[0].hip.rotation.x = 0.36 + swing * 0.2;
    r.legs[1].hip.rotation.x = 0.36 - swing * 0.2;
    r.legs[0].knee.rotation.x = -0.72 + stride * Math.max(0, -Math.sin(r.phase - 0.55)) * 0.2;
    r.legs[1].knee.rotation.x = -0.72 + stride * Math.max(0, Math.sin(r.phase - 0.55)) * 0.2;
    if (r.legs[0].foot) r.legs[0].foot.rotation.x = -0.12;
    if (r.legs[1].foot) r.legs[1].foot.rotation.x = -0.12;
    r.arms[0].shoulder.rotation.set(-swing * 0.28, 0, -0.08);
    r.arms[1].shoulder.rotation.set(swing * 0.28, 0, 0.08);
    r.arms[0].elbow.rotation.x = -0.48;
    r.arms[1].elbow.rotation.x = -0.48;
    return;
  }

  // Natural hip/leg stride with knee bend & subtle ankle pitch
  r.legs[0].hip.rotation.x = swing * 0.92;
  r.legs[1].hip.rotation.x = -swing * 0.92;
  r.legs[0].knee.rotation.x = stride * Math.max(0, -Math.sin(r.phase - 0.55)) * 1.02;
  r.legs[1].knee.rotation.x = stride * Math.max(0, Math.sin(r.phase - 0.55)) * 1.02;
  if (r.legs[0].foot) r.legs[0].foot.rotation.x = stride * Math.sin(r.phase + 0.5) * 0.16;
  if (r.legs[1].foot) r.legs[1].foot.rotation.x = -stride * Math.sin(r.phase + 0.5) * 0.16;

  // Natural arm swing & breathing shoulder poise
  if (state.hit) {
    r.arms[0].shoulder.rotation.set(1.2, 0, -0.15);
    r.arms[1].shoulder.rotation.set(2.05, 0, 0.15);
    r.arms[0].elbow.rotation.x = -0.5;
    r.arms[1].elbow.rotation.x = -0.35;
  } else if (state.hunter) {
    r.arms[0].shoulder.rotation.set(0.42 - swing * 0.55, 0, -0.06);
    r.arms[1].shoulder.rotation.set(0.55 + swing * 0.45, 0, 0.06);
    r.arms[0].elbow.rotation.x = -0.55;
    r.arms[1].elbow.rotation.x = -0.65;
  } else {
    r.arms[0].shoulder.rotation.set(-swing * 0.78 + idle * 0.5, 0, -0.055 - breath * 0.015);
    r.arms[1].shoulder.rotation.set(swing * 0.78 - idle * 0.5, 0, 0.055 + breath * 0.015);
    r.arms[0].elbow.rotation.x = -0.22 - stride * 0.42;
    r.arms[1].elbow.rotation.x = -0.22 - stride * 0.42;
  }

  // Realistic human weight shift: hip bob, slight roll, shoulder counter-twist & natural head poise
  r.body.position.y = stride > 0 ? Math.abs(Math.cos(r.phase)) * 0.048 : breath * 0.009;
  r.body.rotation.x = speed > 4.5 ? -0.16 : state.hunter ? -0.06 : 0;
  r.body.rotation.z = stride > 0 ? Math.sin(r.phase) * 0.025 : breath * 0.006;
  r.torso.rotation.y = swing * 0.16;
  r.torso.rotation.x = stride === 0 ? breath * 0.018 : -0.02;
  r.head.rotation.x = state.hunter ? 0.11 : breath * 0.016;
  r.head.rotation.y = stride === 0 ? Math.sin(r.phase * 0.32) * 0.1 : -swing * 0.06;
  r.head.rotation.z = state.hunter && stride === 0 ? Math.sin(r.phase * 0.5) * 0.06 : 0;
  if (r.pony) r.pony.rotation.x = stride * 0.35 + Math.sin(r.phase * 2) * stride * 0.12;
}
