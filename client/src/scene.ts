import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAPS, exitDoor, Box, MapDef, worldTreesNear, WORLD_CHUNK_SIZE } from '../../shared/map';
import { LINES_BY_LANG, LineId, Lang, CHARS, SURVIVAL_CHARS } from '../../shared/chars';
import { buildCharacter, animate, Rig } from './characters';
import { step, CFG } from '../../shared/rules';
import { generateVoxelChunk, voxelDaylight, voxelFloorAt, VOXEL_BLOCKS, VOXEL_CHUNK_SIZE } from '../../shared/voxel';
import type { VoxelBlock, VoxelCell } from '../../shared/voxel';
import type { View } from '../../server/game';
import type { Quality } from './settings';

export type Controls = { jx: number; jy: number; sprint: boolean; crouch: boolean; use: boolean; yaw: number; pitch: number; turn?: number };
const PRESET = { low: { scale: 0.6, cap: 30, far: 17 }, balanced: { scale: 0.78, cap: 60, far: 24 }, high: { scale: 1, cap: 60, far: 34 } };
const VOXEL_RENDER_RADIUS = 2;
type VoxelView = NonNullable<View['voxel']>;

function texture(base: string, line: string, kind: 'planks' | 'paper' | 'brick' | 'ground' | 'asphalt' | 'pavers') {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  g.fillStyle = line;
  if (kind === 'planks') for (let y = 0; y < 256; y += 32) { g.fillRect(0, y, 256, 3); g.fillRect((y * 5) % 256, y, 3, 32); }
  else if (kind === 'paper') for (let x = 0; x < 256; x += 42) { g.fillRect(x, 0, 6, 256); for (let y = 20; y < 256; y += 64) g.fillRect(x + 20, y, 8, 14); }
  else if (kind === 'brick') {
    for (let y = 0; y < 256; y += 20) {
      g.fillRect(0, y, 256, 2);
      const offset = y % 40 === 0 ? 0 : 28;
      for (let x = offset; x < 256; x += 56) g.fillRect(x, y, 2, 20);
    }
    for (let i = 0; i < 95; i++) {
      g.fillStyle = `rgba(255,218,180,${Math.random() * 0.13})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 30 + Math.random() * 22, 7 + Math.random() * 8);
    }
  } else if (kind === 'ground') {
    for (let i = 0; i < 5200; i++) {
      const shade = Math.random();
      g.fillStyle = shade > 0.8 ? 'rgba(144,132,81,.24)' : shade > 0.4 ? 'rgba(37,76,37,.24)' : 'rgba(14,47,25,.2)';
      g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 4, 1 + Math.random() * 3);
    }
    for (let i = 0; i < 160; i++) {
      g.strokeStyle = i % 3 ? 'rgba(92,126,56,.42)' : 'rgba(168,155,94,.28)';
      g.lineWidth = 1;
      const x = Math.random() * 256, y = Math.random() * 256;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 6, y - 2 - Math.random() * 5); g.stroke();
    }
  } else if (kind === 'asphalt') {
    for (let i = 0; i < 3000; i++) {
      const light = Math.random() > 0.55;
      g.fillStyle = light ? 'rgba(193,190,169,.11)' : 'rgba(4,8,9,.18)';
      g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
    g.strokeStyle = 'rgba(12,14,14,.28)'; g.lineWidth = 1.5;
    for (let i = 0; i < 7; i++) {
      const x = Math.random() * 256, y = Math.random() * 256;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 5 + Math.random() * 12, y + 3 + Math.random() * 9); g.stroke();
    }
  } else if (kind === 'pavers') {
    for (let y = 0; y < 256; y += 32) {
      const offset = y % 64 === 0 ? 0 : 30;
      for (let x = offset; x < 256; x += 60) {
        g.strokeStyle = `rgba(22,27,27,${0.18 + Math.random() * 0.16})`;
        g.lineWidth = 2; g.strokeRect(x, y, 58, 30);
        g.fillStyle = `rgba(224,215,190,${Math.random() * 0.08})`;
        g.fillRect(x + 4, y + 4, 48, 22);
      }
    }
  }
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Lighting is computed once into vertex colours, so there are no real-time lights or shadows. */
function bake(g: THREE.BufferGeometry, map: MapDef, tint = 1) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let l = 0;
    for (const s of map.lamps) {
      const d = Math.hypot(x - s.x, (y - 2.6) * 0.6, z - s.z);
      l += Math.max(0, 1 - d / 9) ** 2 * 2.2;
    }
    const daylight = map.mode === 'survival';
    const sun = daylight ? Math.max(0, n.getX(i) * -0.42 + n.getY(i) * 0.84 + n.getZ(i) * 0.34) * 0.24 : 0;
    const ambient = daylight ? 0.66 : 0.13;
    const shade = (Math.abs(n.getX(i)) > 0.5 ? 0.8 : 1) * tint * (y < 0.05 && n.getY(i) === 0 ? 0.6 : 1);
    const [r, gr, b] = map.theme.light;
    col.set([(ambient + sun + l * r) * shade, (ambient + sun + l * gr) * shade, (ambient + sun + l * b) * shade], i * 3);
    const side = Math.abs(n.getY(i)) > 0.5;
    uv.setXY(i, (side ? x : x + z) / 3, (side ? z : y) / 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const boxGeo = (b: Box) => {
  const g = new THREE.BoxGeometry(b.w, b.h, b.d, Math.ceil(b.w), 3, Math.ceil(b.d));
  g.translate(b.x, b.h / 2, b.z);
  return g;
};

export function createScene(canvas: HTMLCanvasElement, controls: Controls, getView: () => View | null,
  send: (input: object) => void, quality: () => Quality, onDowngrade: () => void, getWatch: () => number = () => 0) {
  const firstView = getView();
  const mapBase = MAPS[firstView?.map ?? 'mansion'];
  const map = { ...mapBase, worldSeed: firstView?.voxel?.seed ?? mapBase.worldSeed };
  const { walls, furniture, hideSpots, generators, lamps, theme } = map;
  const survivalMode = map.mode === 'survival';
  const voxelMode = !!map.voxelSandbox;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme.sky);
  const fog = new THREE.Fog(theme.sky, 10, map.unbounded ? 110 : map.city ? 360 : 24); scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, map.unbounded ? 180 : map.city ? 420 : 60);
  camera.rotation.order = 'YXZ';
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (owned.push(x), x);
  const mat = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) => own(new THREE.MeshBasicMaterial({ color, ...extra }));
  const add = <T extends THREE.Object3D>(o: T) => (scene.add(o), o);
  const cityTraffic: { group: THREE.Group; anchorX: number; anchorZ: number; alongX: boolean; phase: number; kind: 'bus' | 'scooter' | 'rickshaw' }[] = [];

  const staticMesh = (geos: THREE.BufferGeometry[], tex: THREE.Texture) => {
    if (!geos.length) { tex.dispose(); return null; }
    const merged = own(mergeGeometries(geos));
    geos.forEach(g => g.dispose());
    return add(new THREE.Mesh(merged, own(new THREE.MeshBasicMaterial({ map: own(tex), vertexColors: true }))));
  };
  const floorMesh = voxelMode ? null : (() => {
    const floorSize = map.unbounded ? 320 : map.city ? 400 : 80;
    const floor = new THREE.PlaneGeometry(floorSize, map.city ? floorSize : map.unbounded ? floorSize : 56, 1, 1);
    floor.rotateX(-Math.PI / 2);
    if (!map.city && !map.unbounded) floor.translate(-3, 0, 0);
    return staticMesh([bake(floor, map)], texture(...theme.floor, map.id === 'ghodsuwa_gaun' ? 'ground' : map.city ? 'pavers' : map.unbounded ? 'ground' : 'planks'));
  })();
  const voxelMeshes = new Map<VoxelBlock, THREE.InstancedMesh>();
  const voxelCells = new Map<VoxelBlock, VoxelCell[]>();
  const voxelRaycaster = new THREE.Raycaster();
  const voxelTransform = new THREE.Object3D();
  let voxelChunkSignature = '';
  if (voxelMode) {
    const geometry = own(new THREE.BoxGeometry(1, 1, 1));
    const colors: Record<VoxelBlock, number> = {
      grass: 0x649653, dirt: 0x886647, stone: 0x8c9697, wood: 0x795238, leaves: 0x3e773e,
    };
    for (const kind of VOXEL_BLOCKS) {
      const mesh = new THREE.InstancedMesh(
        geometry,
        own(new THREE.MeshLambertMaterial({ color: colors[kind], flatShading: true })),
        30_000,
      );
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      add(mesh);
      voxelMeshes.set(kind, mesh);
      voxelCells.set(kind, []);
    }
  }
  if (map.city) {
    const roadGeometries = map.city.roads.map(road => {
      const geometry = new THREE.PlaneGeometry(road.w, road.d);
      geometry.rotateX(-Math.PI / 2); geometry.translate(road.x, 0.035, road.z);
      return bake(geometry, map, 0.8);
    });
    staticMesh(roadGeometries, map.id === 'ghodsuwa_gaun'
      ? texture('#8b6d46', '#677a42', 'ground')
      : texture('#393e3d', '#474c4a', 'asphalt'));
  }
  // West Entrance Gate frame + glowing Prep Barrier (blocks entry during Prep)
  const gateMat = mat(0x2d3a2c);
  for (const z of [-3.2, 3.2]) {
    const post = add(new THREE.Mesh(own(new THREE.BoxGeometry(0.6, 4.1, 0.35)), gateMat));
    post.position.set(-28, 2.05, z); post.visible = !survivalMode;
  }
  const gateBeam = add(new THREE.Mesh(own(new THREE.BoxGeometry(0.65, 0.4, 6.8)), gateMat));
  gateBeam.position.set(-28, 4.1, 0); gateBeam.visible = !survivalMode;
  const prepBarrier = add(new THREE.Mesh(own(new THREE.BoxGeometry(0.2, 3.9, 6.0)), mat(0xf0b35a, { transparent: true, opacity: 0.42, fog: false })));
  prepBarrier.position.set(-28, 1.95, 0);
  prepBarrier.visible = !survivalMode;
  staticMesh(walls.map((b, i) => bake(boxGeo(b), map, map.city ? 0.83 + (i % 5) * 0.07 : 1)), texture(...theme.wall, map.city ? 'brick' : map.id === 'forest' ? 'planks' : 'paper'));
  if (map.id === 'ghodsuwa_gaun' && map.city) {
    const cottageRoofs: THREE.BufferGeometry[] = [];
    for (const c of map.city.coveredPlaces.slice(3)) {
      const hasSecondFloor = map.decks.some(d => Math.hypot(d.x - c.x, d.z - c.z) < 1);
      if (hasSecondFloor) {
        cottageRoofs.push(bake(boxGeo({ x: c.x, z: c.z, w: 10.8, d: 8.8, h: 0.38 }).translate(0, 6.7, 0), map, 0.78));
        for (const px of [-4.8, 4.8]) for (const pz of [-3.8, 3.8]) {
          cottageRoofs.push(bake(boxGeo({ x: c.x + px, z: c.z + pz, w: 0.3, d: 0.3, h: 3.3 }).translate(0, 3.4, 0), map, 0.78));
        }
      } else {
        cottageRoofs.push(bake(boxGeo({ x: c.x, z: c.z, w: 10.8, d: 8.8, h: 0.42 }).translate(0, 3.5, 0), map, 0.78));
      }
    }
    staticMesh(cottageRoofs, texture('#9e7c4c', '#6e5230', 'planks'));
  }
  if (map.city && map.id !== 'ghodsuwa_gaun') {
    const roofs = walls.map(b => bake(boxGeo({ ...b, w: b.w + 0.9, d: b.d + 0.9, h: 0.35 }).translate(0, b.h, 0), map, 0.72));
    staticMesh(roofs, texture('#57483b', '#645445', 'pavers'));
    const windowGeometry: THREE.BufferGeometry[] = [];
    for (const building of walls) {
      for (let y = 2.4; y < building.h - 1; y += 2.8) {
        for (const xOffset of [-building.w * 0.24, building.w * 0.24]) {
          const front = new THREE.PlaneGeometry(1.25, 1.35); front.translate(building.x + xOffset, y, building.z + building.d / 2 + 0.025); windowGeometry.push(bake(front, map));
          const back = new THREE.PlaneGeometry(1.25, 1.35); back.rotateY(Math.PI); back.translate(building.x + xOffset, y, building.z - building.d / 2 - 0.025); windowGeometry.push(bake(back, map));
        }
        for (const zOffset of [-building.d * 0.24, building.d * 0.24]) {
          const left = new THREE.PlaneGeometry(1.25, 1.35); left.rotateY(-Math.PI / 2); left.translate(building.x - building.w / 2 - 0.025, y, building.z + zOffset); windowGeometry.push(bake(left, map));
          const right = new THREE.PlaneGeometry(1.25, 1.35); right.rotateY(Math.PI / 2); right.translate(building.x + building.w / 2 + 0.025, y, building.z + zOffset); windowGeometry.push(bake(right, map));
        }
      }
    }
    staticMesh(windowGeometry, texture('#263f49', '#4b6871', 'paper'));
    const balconyGeometries: THREE.BufferGeometry[] = [];
    const shopLabels = ['TEA HOUSE', 'MOMO', 'GROCERY', 'TAILOR', 'HOTEL', 'SPICE SHOP'];
    const signMaterials = shopLabels.map((label, i) => {
      const sign = document.createElement('canvas'); sign.width = 512; sign.height = 128;
      const ctx = sign.getContext('2d')!;
      ctx.fillStyle = ['#942f2c', '#365e50', '#335b79', '#9b7138', '#563c68', '#8a4c31'][i];
      ctx.fillRect(0, 0, sign.width, sign.height);
      ctx.strokeStyle = '#e8c887'; ctx.lineWidth = 8; ctx.strokeRect(5, 5, sign.width - 10, sign.height - 10);
      ctx.fillStyle = '#fff2d6'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, sign.width / 2, sign.height / 2, sign.width - 28);
      const mapTexture = own(new THREE.CanvasTexture(sign)); mapTexture.colorSpace = THREE.SRGBColorSpace;
      return own(new THREE.MeshBasicMaterial({ map: mapTexture, side: THREE.DoubleSide }));
    });
    const signGeo = own(new THREE.PlaneGeometry(2.6, 0.64));
    const awningGeo = own(new THREE.BoxGeometry(0.58, 0.14, 1.05));
    const awningMats = [0x9d3e35, 0xe7d2a7, 0x39715d, 0x315e80].map(color => mat(color));
    const awningMeshes = awningMats.map(material => add(new THREE.InstancedMesh(awningGeo, material, 70)));
    const awningCounts = awningMeshes.map(() => 0);
    const signMeshes = signMaterials.map(material => add(new THREE.InstancedMesh(signGeo, material, 12)));
    const signCounts = signMeshes.map(() => 0);
    const cityTransform = new THREE.Object3D();
    const balconyPart = (w: number, h: number, d: number, b: Box, y: number, yaw: number, localX: number, localZ: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.rotateY(yaw);
      const x = b.x + localX * Math.cos(yaw) + localZ * Math.sin(yaw);
      const z = b.z - localX * Math.sin(yaw) + localZ * Math.cos(yaw);
      g.translate(x, y, z);
      return bake(g, map, 0.82);
    };
    for (const [i, building] of walls.entries()) {
      const yaw = [0, Math.PI, Math.PI / 2, -Math.PI / 2][i % 4];
      const faceDepth = (i % 4 < 2 ? building.d : building.w) / 2 + 0.06;
      for (let y = 3.2; y < building.h - 1.4 && y < 13; y += 5.2) {
        const depth = faceDepth + 0.34;
        balconyGeometries.push(
          balconyPart(3.2, 0.16, 0.7, building, y, yaw, 0, depth),
          balconyPart(3.2, 0.1, 0.08, building, y + 0.58, yaw, 0, depth + 0.29),
        );
        for (const x of [-1.45, -0.75, 0, 0.75, 1.45])
          balconyGeometries.push(balconyPart(0.07, 0.55, 0.07, building, y + 0.3, yaw, x, depth + 0.29));
      }
      if (i % 3 !== 0) continue;
      const front = (i % 4 < 2 ? building.d : building.w) / 2 + 0.08;
      const shopIndex = (i / 3 | 0) % signMaterials.length;
      cityTransform.position.set(building.x, 2.0, building.z);
      cityTransform.rotation.set(0, yaw, 0);
      cityTransform.translateZ(front + 0.06);
      cityTransform.updateMatrix();
      signMeshes[shopIndex].setMatrixAt(signCounts[shopIndex]++, cityTransform.matrix);
      for (let stripe = 0; stripe < 5; stripe++) {
        const materialIndex = (stripe + shopIndex) % awningMats.length;
        cityTransform.position.set(building.x, 2.48, building.z);
        cityTransform.rotation.set(0, yaw, 0);
        cityTransform.translateX(-1.16 + stripe * 0.58);
        cityTransform.translateZ(front + 0.5);
        cityTransform.updateMatrix();
        awningMeshes[materialIndex].setMatrixAt(awningCounts[materialIndex]++, cityTransform.matrix);
      }
    }
    staticMesh(balconyGeometries, texture('#665044', '#332b26', 'paper'));
    awningMeshes.forEach((mesh, i) => { mesh.count = awningCounts[i]; mesh.instanceMatrix.needsUpdate = true; });
    signMeshes.forEach((mesh, i) => { mesh.count = signCounts[i]; mesh.instanceMatrix.needsUpdate = true; });

    const cablePoints: number[] = [];
    const addCable = (vertical: boolean, lane: number, strand: number) => {
      const side = strand * 0.32;
      for (let cell = -5; cell < 5; cell++) {
        const start = cell * 36;
        for (let segment = 0; segment < 6; segment++) {
          const a = start + segment * 6, b = a + 6;
          const sagA = 8.4 - Math.sin((segment / 6) * Math.PI) * 0.9 + strand * 0.18;
          const sagB = 8.4 - Math.sin(((segment + 1) / 6) * Math.PI) * 0.9 + strand * 0.18;
          if (vertical) cablePoints.push(lane * 36 + side, sagA, a, lane * 36 + side, sagB, b);
          else cablePoints.push(a, sagA, lane * 36 + side, b, sagB, lane * 36 + side);
        }
      }
    };
    for (let lane = -5; lane <= 5; lane++) {
      addCable(true, lane, -1); addCable(true, lane, 0); addCable(true, lane, 1);
      addCable(false, lane, -1); addCable(false, lane, 0); addCable(false, lane, 1);
    }
    const cableGeo = own(new THREE.BufferGeometry());
    cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cablePoints, 3));
    add(new THREE.LineSegments(cableGeo, own(new THREE.LineBasicMaterial({ color: 0x25292a, transparent: true, opacity: 0.72 }))));

    const tankGeo = own(new THREE.CylinderGeometry(0.65, 0.72, 1.25, 8));
    const tanks = add(new THREE.InstancedMesh(tankGeo, mat(0x586c70), Math.ceil(walls.length / 3)));
    let tankIndex = 0;
    for (const [i, building] of walls.entries()) if (i % 3 === 0) {
      const tank = new THREE.Object3D(); tank.position.set(building.x + building.w * 0.24, building.h + 0.85, building.z);
      tank.updateMatrix(); tanks.setMatrixAt(tankIndex++, tank.matrix);
    }
    tanks.count = tankIndex; tanks.instanceMatrix.needsUpdate = true;
  }
  staticMesh(furniture.map(b => bake(boxGeo(b), map, 1.1)), texture(...theme.prop, 'planks'));
  const bench = add(new THREE.Group());
  const benchY = voxelMode ? voxelFloorAt(map.worldSeed ?? 1, map.workshop.station.x, map.workshop.station.z) : 0;
  bench.position.set(map.workshop.station.x, benchY, map.workshop.station.z);
  const benchWood = mat(0x50351f), benchTop = mat(0x27664c), benchGlow = mat(0x7ddf8a, { fog: false });
  const benchLegGeo = own(new THREE.BoxGeometry(0.14, 0.78, 0.14));
  const benchTopGeo = own(new THREE.BoxGeometry(1.9, 0.18, 0.84));
  for (const x of [-0.78, 0.78]) for (const z of [-0.3, 0.3]) {
    const leg = new THREE.Mesh(benchLegGeo, benchWood);
    leg.position.set(x, 0.39, z);
    bench.add(leg);
  }
  const benchSurface = new THREE.Mesh(benchTopGeo, benchTop);
  benchSurface.position.y = 0.82;
  bench.add(benchSurface);
  const rune = new THREE.Mesh(own(new THREE.TorusGeometry(0.22, 0.035, 6, 18)), benchGlow);
  rune.rotation.x = Math.PI / 2;
  rune.position.set(0, 0.94, 0);
  bench.add(rune);
  const benchLamp = add(new THREE.PointLight(0x74ffb2, 1.5, 5));
  benchLamp.position.set(map.workshop.station.x, benchY + 1.25, map.workshop.station.z);
  // Towering 5-story upper architecture (stories 2, 3, 4 & 5 above y=4) for grand scale
  if (map.id !== 'forest' && !survivalMode) {
    const upperStories = [
      { x: 1, z: -24, w: 58, d: 0.6, h: 13 },
      { x: 1, z: 24, w: 58, d: 0.6, h: 13 },
      { x: -28, z: 0, w: 0.6, d: 48, h: 11 },
      { x: 30, z: 0, w: 0.6, d: 48, h: 13 },
      // 5-story corner towers
      { x: -26, z: -22, w: 4, d: 4, h: 15 },
      { x: 28, z: -22, w: 4, d: 4, h: 15 },
      { x: -26, z: 22, w: 4, d: 4, h: 15 },
      { x: 28, z: 22, w: 4, d: 4, h: 15 },
    ].map(b => boxGeo(b).translate(0, 4, 0));
    staticMesh(upperStories.map(g => bake(g, map, 0.72)), texture(...theme.wall, 'paper'));
  }
  // Walkable 2nd, 3rd, and 4th floor interior decks + connecting staircases
  if (map.decks.length) {
    const deckGeos = map.decks.map(d => {
      const g = new THREE.BoxGeometry(d.w, 0.24, d.d, Math.ceil(d.w / 2), 1, Math.ceil(d.d / 2));
      g.translate(d.x, d.y - 0.12, d.z);
      return bake(g, map, 0.95);
    });
    staticMesh(deckGeos, texture(...theme.floor, 'planks'));
  }
  if (map.ramps.length) {
    const stepGeos: THREE.BufferGeometry[] = [];
    for (const r of map.ramps) {
      const steps = 10;
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1, dy = r.y2 - r.y1;
      const ang = Math.atan2(dx, dz);
      const stepD = Math.hypot(dx, dz) / steps + 0.15;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const g = new THREE.BoxGeometry(r.hw * 1.9, 0.22, stepD);
        g.rotateY(ang);
        g.translate(r.x1 + dx * t, r.y1 + dy * t - 0.06, r.z1 + dz * t);
        stepGeos.push(bake(g, map, 1.05));
      }
    }
    staticMesh(stepGeos, texture(...theme.prop, 'planks'));
  }
  // Detailed wardrobes (cabinet body + crown trim + double-door divider)
  const wardrobeGeos = hideSpots.map(s => {
    const parts = [
      boxGeo({ x: s.x, z: s.z, w: 0.9, d: 0.9, h: 2.0 }),
      boxGeo({ x: s.x, z: s.z, w: 1.0, d: 1.0, h: 0.12 }).translate(0, 1.96, 0),
      boxGeo({ x: s.x, z: s.z, w: 0.06, d: 0.94, h: 1.8 }),
      boxGeo({ x: s.x, z: s.z, w: 0.94, d: 0.06, h: 1.8 }),
    ];
    const g = mergeGeometries(parts);
    parts.forEach(p => p.dispose());
    return bake(g, map, 0.85);
  });
  staticMesh(wardrobeGeos, texture(...theme.hide, 'planks'));

  // Forest tree canopies above eye level
  if (map.id === 'forest') {
    const canopies = walls.filter(b => b.w < 1 && b.d < 1).map(b => {
      const c1 = new THREE.ConeGeometry(1.7, 2.2, 7).translate(b.x, 3.8, b.z);
      const c2 = new THREE.ConeGeometry(1.25, 1.8, 7).translate(b.x, 4.9, b.z);
      const g = mergeGeometries([c1, c2]); c1.dispose(); c2.dispose();
      return bake(g, map, 1.2);
    });
    if (canopies.length) staticMesh(canopies, texture('#1d3d1b', '#122611', 'paper'));
  }
  const treeTrunkGeo = own(new THREE.CylinderGeometry(0.28, 0.42, 1, 6));
  const treeCanopyGeo = own(new THREE.ConeGeometry(1.35, 3.2, 7));
  const treeLowerCanopyGeo = own(new THREE.ConeGeometry(1.8, 2.8, 8));
  const broadleafGeo = own(new THREE.IcosahedronGeometry(1, 1));
  const forestBushGeo = own(new THREE.DodecahedronGeometry(1, 0));
  const forestTrunks = map.unbounded && !voxelMode ? add(new THREE.InstancedMesh(treeTrunkGeo, mat(0x59402b), 2000)) : null;
  const forestCanopies = map.unbounded && !voxelMode ? add(new THREE.InstancedMesh(treeCanopyGeo, mat(0x315b36), 2000)) : null;
  const forestLowerCanopies = map.unbounded && !voxelMode ? add(new THREE.InstancedMesh(treeLowerCanopyGeo, mat(0x294a2e), 2000)) : null;
  const forestBroadleaf = map.unbounded && !voxelMode ? add(new THREE.InstancedMesh(broadleafGeo, mat(0x376b3b), 2000)) : null;
  const forestBroadleafLow = map.unbounded && !voxelMode ? add(new THREE.InstancedMesh(broadleafGeo, mat(0x315c35), 2000)) : null;
  const forestBushes = map.unbounded && !voxelMode ? add(new THREE.InstancedMesh(forestBushGeo, mat(0x3c6738), 700)) : null;
  const treeTransform = new THREE.Object3D();
  let forestChunkKey = '';
  const updateForest = (x: number, z: number) => {
    if (!map.unbounded || !forestTrunks || !forestCanopies || !forestLowerCanopies || !forestBroadleaf || !forestBroadleafLow || !forestBushes) return;
    const key = `${Math.floor(x / WORLD_CHUNK_SIZE)}:${Math.floor(z / WORLD_CHUNK_SIZE)}`;
    if (key === forestChunkKey) return;
    forestChunkKey = key;
    const trees = worldTreesNear(x, z, map, 2).slice(0, forestTrunks.instanceMatrix.count);
    let bushIndex = 0;
    trees.forEach((tree, i) => {
      treeTransform.position.set(tree.x, tree.h * 0.23, tree.z);
      treeTransform.scale.set(1, tree.h * 0.42, 1);
      treeTransform.updateMatrix();
      forestTrunks.setMatrixAt(i, treeTransform.matrix);
      const broadleaf = i % 5 === 1;
      if (broadleaf) {
        treeTransform.position.set(tree.x, 0, tree.z); treeTransform.scale.setScalar(0); treeTransform.updateMatrix();
        forestCanopies.setMatrixAt(i, treeTransform.matrix);
        forestLowerCanopies.setMatrixAt(i, treeTransform.matrix);
        treeTransform.position.set(tree.x, tree.h * 0.72, tree.z);
        treeTransform.scale.set(tree.h * 0.28, tree.h * 0.22, tree.h * 0.28);
        treeTransform.rotation.y = (i * 2.399) % (Math.PI * 2); treeTransform.updateMatrix();
        forestBroadleaf.setMatrixAt(i, treeTransform.matrix);
        forestBroadleaf.setColorAt(i, new THREE.Color().setHSL(0.29 + (i % 5) * 0.008, 0.38 + (i % 3) * 0.05, 0.26 + (i % 4) * 0.02));
        treeTransform.position.y = tree.h * 0.54;
        treeTransform.scale.set(tree.h * 0.22, tree.h * 0.16, tree.h * 0.23);
        treeTransform.updateMatrix();
        forestBroadleafLow.setMatrixAt(i, treeTransform.matrix);
        forestBroadleafLow.setColorAt(i, new THREE.Color().setHSL(0.28 + (i % 5) * 0.008, 0.44, 0.22 + (i % 4) * 0.018));
      } else {
        treeTransform.position.set(tree.x, tree.h * 0.68, tree.z);
        treeTransform.scale.set(tree.h / 6.5, tree.h / 5.2, tree.h / 6.5);
        treeTransform.updateMatrix();
        forestCanopies.setMatrixAt(i, treeTransform.matrix);
        forestCanopies.setColorAt(i, new THREE.Color().setHSL(0.27 + (i % 5) * 0.008, 0.42 + (i % 3) * 0.04, 0.24 + (i % 4) * 0.018));
        treeTransform.position.set(tree.x, tree.h * 0.47, tree.z);
        treeTransform.scale.set(tree.h / 5.2, tree.h / 8.5, tree.h / 5.2);
        treeTransform.rotation.y = (i * 2.399) % (Math.PI * 2);
        treeTransform.updateMatrix();
        forestLowerCanopies.setMatrixAt(i, treeTransform.matrix);
        treeTransform.position.set(tree.x, 0, tree.z); treeTransform.scale.setScalar(0); treeTransform.updateMatrix();
        forestBroadleaf.setMatrixAt(i, treeTransform.matrix);
        forestBroadleafLow.setMatrixAt(i, treeTransform.matrix);
      }
      if (i % 3 === 0 && bushIndex < forestBushes.instanceMatrix.count) {
        treeTransform.position.set(tree.x + (i % 2 ? 1.4 : -1.4), 0.38, tree.z + (i % 4 < 2 ? 0.9 : -0.9));
        treeTransform.scale.set(0.65 + (i % 3) * 0.12, 0.48 + (i % 2) * 0.1, 0.65 + (i % 4) * 0.08);
        treeTransform.rotation.set(0, i * 0.31, i % 2 ? 0.12 : -0.12);
        treeTransform.updateMatrix();
        forestBushes.setMatrixAt(bushIndex, treeTransform.matrix);
        forestBushes.setColorAt(bushIndex, new THREE.Color().setHSL(0.29 + (i % 4) * 0.012, 0.46, 0.25 + (i % 3) * 0.025));
        bushIndex++;
      }
    });
    forestTrunks.count = trees.length;
    forestCanopies.count = trees.length;
    forestLowerCanopies.count = trees.length;
    forestBroadleaf.count = trees.length;
    forestBroadleafLow.count = trees.length;
    forestBushes.count = bushIndex;
    forestTrunks.instanceMatrix.needsUpdate = true;
    forestCanopies.instanceMatrix.needsUpdate = true;
    forestLowerCanopies.instanceMatrix.needsUpdate = true;
    forestBroadleaf.instanceMatrix.needsUpdate = true;
    forestBroadleafLow.instanceMatrix.needsUpdate = true;
    forestBushes.instanceMatrix.needsUpdate = true;
    if (forestCanopies.instanceColor) forestCanopies.instanceColor.needsUpdate = true;
    if (forestBroadleaf.instanceColor) forestBroadleaf.instanceColor.needsUpdate = true;
    if (forestBroadleafLow.instanceColor) forestBroadleafLow.instanceColor.needsUpdate = true;
    if (forestBushes.instanceColor) forestBushes.instanceColor.needsUpdate = true;
  };
  const voxelCellIndex = new Map<string, VoxelCell>();
  const voxelEditKey = (voxel: VoxelView) => voxel.edits.map(edit => edit.join(',')).join(';');
  const rebuildVoxelChunks = (x: number, z: number, voxel: VoxelView) => {
    if (!voxelMode) return;
    const centerX = Math.floor(x / VOXEL_CHUNK_SIZE);
    const centerZ = Math.floor(z / VOXEL_CHUNK_SIZE);
    const key = `${voxel.seed}:${centerX}:${centerZ}:${voxelEditKey(voxel)}`;
    if (key === voxelChunkSignature) return;
    voxelChunkSignature = key;
    voxelCells.forEach(cells => cells.length = 0);
    voxelCellIndex.clear();
    const minChunkX = centerX - VOXEL_RENDER_RADIUS;
    const maxChunkX = centerX + VOXEL_RENDER_RADIUS;
    const minChunkZ = centerZ - VOXEL_RENDER_RADIUS;
    const maxChunkZ = centerZ + VOXEL_RENDER_RADIUS;
    const addCell = (cell: VoxelCell) => {
      const [cellX, cellY, cellZ, kind] = cell;
      const cellKey = `${cellX},${cellY},${cellZ}`;
      voxelCellIndex.set(cellKey, cell);
      const cells = voxelCells.get(kind);
      if (!cells) return;
      cells.push(cell);
    };
    for (let chunkX = minChunkX; chunkX <= maxChunkX; chunkX++) {
      for (let chunkZ = minChunkZ; chunkZ <= maxChunkZ; chunkZ++) {
        for (const cell of generateVoxelChunk(chunkX, chunkZ, voxel.seed)) addCell(cell);
      }
    }
    for (const edit of voxel.edits) {
      const [editX, editY, editZ, editKind] = edit;
      const chunkX = Math.floor(editX / VOXEL_CHUNK_SIZE);
      const chunkZ = Math.floor(editZ / VOXEL_CHUNK_SIZE);
      if (chunkX < minChunkX || chunkX > maxChunkX || chunkZ < minChunkZ || chunkZ > maxChunkZ) continue;
      const cellKey = `${editX},${editY},${editZ}`;
      const natural = voxelCellIndex.get(cellKey);
      if (natural) {
        const cells = voxelCells.get(natural[3]);
        const index = cells?.findIndex(cell => cell[0] === editX && cell[1] === editY && cell[2] === editZ) ?? -1;
        if (index >= 0) cells?.splice(index, 1);
      }
      if (editKind !== 'air') addCell(edit as VoxelCell);
    }
    for (const [kind, mesh] of voxelMeshes) {
      const cells = voxelCells.get(kind) ?? [];
      const limit = Math.min(cells.length, mesh.instanceMatrix.count);
      for (let i = 0; i < limit; i++) {
        const cell = cells[i];
        voxelTransform.position.set(cell[0], cell[1] + 0.5, cell[2]);
        voxelTransform.rotation.set(0, 0, 0);
        voxelTransform.scale.setScalar(1);
        voxelTransform.updateMatrix();
        mesh.setMatrixAt(i, voxelTransform.matrix);
      }
      mesh.count = limit;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingBox = null;
      mesh.boundingSphere = null;
    }
  };
  const getVoxelTarget = (action: 'mine' | 'place', ndc?: { x: number; y: number }) => {
    if (!voxelMode) return null;
    voxelRaycaster.setFromCamera(new THREE.Vector2(ndc?.x ?? 0, ndc?.y ?? 0), camera);
    voxelRaycaster.far = 11;
    const hit = voxelRaycaster.intersectObjects(Array.from(voxelMeshes.values()), false).find(item => item.instanceId !== undefined);
    if (!hit || hit.instanceId === undefined || !hit.face) return null;
    const kind = Array.from(voxelMeshes.entries()).find(([, mesh]) => mesh === hit.object)?.[0];
    const cell = kind ? voxelCells.get(kind)?.[hit.instanceId] : undefined;
    if (!cell) return null;
    if (action === 'mine') return { x: cell[0], y: cell[1], z: cell[2] };
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    return {
      x: cell[0] + Math.round(normal.x),
      y: cell[1] + Math.round(normal.y),
      z: cell[2] + Math.round(normal.z),
      support: { x: cell[0], y: cell[1], z: cell[2] },
    };
  };
  // Carnival festoon bulbs along the midway booths
  if (map.id === 'carnival') {
    const bulbGeo = own(new THREE.SphereGeometry(0.11, 6, 4));
    const bulbColors = [0xff4d7a, 0xffd34d, 0x4de8ff];
    const bulbMats = bulbColors.map(c => mat(c, { fog: false }));
    let bi = 0;
    for (let x = -15; x <= 15; x += 3) for (const z of [-3.75, 3.75]) {
      const b = add(new THREE.Mesh(bulbGeo, bulbMats[bi++ % bulbMats.length]));
      b.position.set(x, 2.75, z);
    }
  }
  if (map.city) {
    const brick = mat(0x9a563d), wood = mat(0x68472f), roof = mat(0x49332b), gold = mat(0xd7ac50), plaster = mat(0xe5d6bd);
    const bodyGeo = own(new THREE.BoxGeometry(1.35, 1.2, 1.35));
    const roofGeo = own(new THREE.ConeGeometry(1.45, 0.55, 4));
    roofGeo.rotateY(Math.PI / 4);
    const platformGeo = own(new THREE.CylinderGeometry(1.1, 1.25, 0.35, 12));
    const domeGeo = own(new THREE.SphereGeometry(0.85, 12, 8));
    const spireGeo = own(new THREE.ConeGeometry(0.18, 0.95, 6));
    const stallTopGeo = own(new THREE.BoxGeometry(1.9, 0.16, 1.4));
    const stallRoofGeo = own(new THREE.BoxGeometry(2.2, 0.18, 1.65));
    const stallLegGeo = own(new THREE.BoxGeometry(0.12, 1.1, 0.12));
    for (const landmark of map.city.landmarks) {
      const marker = add(new THREE.Group());
      marker.position.set(landmark.x, 0, landmark.z);
      if (landmark.kind === 'stupa') {
        const base = new THREE.Mesh(platformGeo, plaster); base.position.y = 0.2;
        const dome = new THREE.Mesh(domeGeo, plaster); dome.scale.y = 0.78; dome.position.y = 1;
        const spire = new THREE.Mesh(spireGeo, gold); spire.position.y = 2.05;
        marker.add(base, dome, spire);
      } else if (landmark.kind === 'market') {
        const counter = new THREE.Mesh(stallTopGeo, wood); counter.position.y = 0.75;
        const canopy = new THREE.Mesh(stallRoofGeo, mat(0x9f4f3d)); canopy.position.y = 1.7;
        for (const x of [-0.82, 0.82]) for (const z of [-0.58, 0.58]) {
          const leg = new THREE.Mesh(stallLegGeo, wood); leg.position.set(x, 0.55, z); marker.add(leg);
        }
        marker.add(counter, canopy);
      } else {
        const platform = new THREE.Mesh(own(new THREE.BoxGeometry(2.4, 0.3, 2.4)), brick); platform.position.y = 0.15;
        const body = new THREE.Mesh(bodyGeo, wood); body.position.y = 0.95;
        const lowerRoof = new THREE.Mesh(roofGeo, roof); lowerRoof.scale.setScalar(1.15); lowerRoof.position.y = 1.75;
        const upperRoof = new THREE.Mesh(roofGeo, roof); upperRoof.scale.setScalar(0.82); upperRoof.position.y = 2.35;
        const finial = new THREE.Mesh(spireGeo, gold); finial.position.y = 2.95;
        marker.add(platform, body, lowerRoof, upperRoof, finial);
      }
      const c = document.createElement('canvas'); c.width = 512; c.height = 96;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(25, 22, 18, 0.9)'; g.beginPath(); g.roundRect(4, 4, 504, 88, 20); g.fill();
      g.strokeStyle = '#e5b866'; g.lineWidth = 4; g.stroke();
      g.fillStyle = '#fff1ce'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(landmark.name, 256, 48, 480);
      const tagTexture = own(new THREE.CanvasTexture(c)); tagTexture.colorSpace = THREE.SRGBColorSpace;
      const tag = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: tagTexture, depthTest: false, fog: false })));
      tag.scale.set(4.4, 0.82, 1); tag.position.set(0, 4, 0); tag.renderOrder = 2;
      marker.add(tag);
    }
    const notice = add(new THREE.Group());
    notice.position.set(map.city.communityBoard.x + 1.5, 0, map.city.communityBoard.z);
    const noticePostGeo = own(new THREE.BoxGeometry(0.12, 1.65, 0.12));
    const noticePanelGeo = own(new THREE.BoxGeometry(1.45, 0.95, 0.16));
    const leftPost = new THREE.Mesh(noticePostGeo, wood); leftPost.position.set(-0.58, 0.82, 0);
    const rightPost = new THREE.Mesh(noticePostGeo, wood); rightPost.position.set(0.58, 0.82, 0);
    const panel = new THREE.Mesh(noticePanelGeo, brick); panel.position.set(0, 1.1, 0);
    const board = new THREE.Mesh(own(new THREE.BoxGeometry(1.2, 0.72, 0.08)), plaster); board.position.set(0, 1.1, -0.1);
    notice.add(leftPost, rightPost, panel, board);
    const labelCanvas = document.createElement('canvas'); labelCanvas.width = 384; labelCanvas.height = 80;
    const labelCtx = labelCanvas.getContext('2d')!;
    labelCtx.fillStyle = '#fff1ce'; labelCtx.font = 'bold 34px sans-serif'; labelCtx.textAlign = 'center'; labelCtx.textBaseline = 'middle';
    labelCtx.fillText('COMMUNITY BOARD', 192, 40, 360);
    const labelTexture = own(new THREE.CanvasTexture(labelCanvas)); labelTexture.colorSpace = THREE.SRGBColorSpace;
    const noticeLabel = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: labelTexture, depthTest: false, fog: false })));
    noticeLabel.scale.set(2.4, 0.5, 1); noticeLabel.position.set(0, 2.15, 0); notice.add(noticeLabel);

    const busBodyGeo = own(new THREE.BoxGeometry(5.2, 1.65, 2.1));
    const busWindowGeo = own(new THREE.BoxGeometry(0.82, 0.72, 0.06));
    const busWheelGeo = own(new THREE.CylinderGeometry(0.42, 0.42, 0.18, 8).rotateX(Math.PI / 2));
    const scooterBodyGeo = own(new THREE.BoxGeometry(1.35, 0.42, 0.55));
    const scooterWheelGeo = own(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 8).rotateX(Math.PI / 2));
    const rickshawBodyGeo = own(new THREE.BoxGeometry(1.3, 0.72, 1.15));
    const rickshawRoofGeo = own(new THREE.BoxGeometry(1.45, 0.14, 1.35));
    const rickshawWheelGeo = own(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 8).rotateX(Math.PI / 2));
    const rickshawMaterials = [mat(0x9f4333), mat(0xe4c56f), mat(0x39725f)];
    const trafficMaterials = [mat(0xc58b3d), mat(0x3e7791), mat(0xa84637), mat(0x304249), mat(0x2d2925)];
    for (const [i, vehicle] of map.city.traffic.entries()) {
      const group = add(new THREE.Group());
      if (vehicle.kind === 'scooter') {
        const body = new THREE.Mesh(scooterBodyGeo, trafficMaterials[i % trafficMaterials.length]); body.position.y = 0.65; group.add(body);
        for (const x of [-0.48, 0.48]) {
          const wheel = new THREE.Mesh(scooterWheelGeo, trafficMaterials[4]); wheel.position.set(x, 0.28, 0); group.add(wheel);
        }
      } else if (vehicle.kind === 'rickshaw') {
        const body = new THREE.Mesh(rickshawBodyGeo, rickshawMaterials[i % rickshawMaterials.length]); body.position.set(-0.2, 0.86, 0); group.add(body);
        const canopy = new THREE.Mesh(rickshawRoofGeo, rickshawMaterials[(i + 1) % rickshawMaterials.length]); canopy.position.set(-0.2, 1.57, 0); group.add(canopy);
        const seat = new THREE.Mesh(scooterBodyGeo, trafficMaterials[4]); seat.scale.set(0.6, 0.42, 1.1); seat.position.set(0.68, 0.88, 0); group.add(seat);
        for (const [x, z] of [[-0.58, -0.62], [-0.58, 0.62], [0.76, 0]] as const) {
          const wheel = new THREE.Mesh(rickshawWheelGeo, trafficMaterials[4]); wheel.position.set(x, 0.34, z); group.add(wheel);
        }
      } else {
        const body = new THREE.Mesh(busBodyGeo, trafficMaterials[i % trafficMaterials.length]); body.position.y = 1.2; group.add(body);
        for (const x of [-1.6, -0.55, 0.55, 1.6]) {
          const window = new THREE.Mesh(busWindowGeo, mat(0x8db8c1)); window.position.set(x, 1.45, 1.06); group.add(window);
        }
        for (const x of [-1.75, 1.75]) for (const z of [-0.86, 0.86]) {
          const wheel = new THREE.Mesh(busWheelGeo, trafficMaterials[4]); wheel.position.set(x, 0.43, z); group.add(wheel);
        }
      }
      const alongX = Math.abs(Math.sin(vehicle.yaw)) > 0.5;
      group.rotation.y = alongX ? 0 : Math.PI / 2;
      group.position.set(vehicle.x, 0, vehicle.z);
      cityTraffic.push({ group, anchorX: vehicle.x, anchorZ: vehicle.z, alongX, phase: i * 1.7, kind: vehicle.kind });
    }
  }

  // moonlit windows on the outer walls (5 stories)
  const pane = own(new THREE.PlaneGeometry(1.4, 1.8)), moonlight = mat(0x8fa8d8, { transparent: true, opacity: 0.55 });
  if (map.id !== 'forest' && !survivalMode) for (const x of [-18, -6, 6, 18]) for (const side of [-1, 1]) for (const y of [2.1, 5.5, 8.9, 12.3, 15.5]) {
    const w = add(new THREE.Mesh(pane, moonlight)); w.position.set(x, y, side * 23.65); w.rotation.y = side > 0 ? Math.PI : 0;
  }
  // characters and lantern use cheap lights; the world itself is pre-lit
  const hemi = add(new THREE.HemisphereLight(survivalMode ? 0xe7f5ff : 0x9aa4d0, survivalMode ? 0x53604c : 0x24141a, survivalMode ? 1.25 : 0.95));
  const moonDir = add(new THREE.DirectionalLight(survivalMode ? 0xffe6c6 : 0x9cb4eb, survivalMode ? 1.25 : 0.85));
  moonDir.position.set(8, 14, -6);
  const lantern = add(new THREE.PointLight(0xffb060, 6.5, 10, 1.4));
  const dust = own(new THREE.BufferGeometry());
  dust.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Array.from({ length: 360 }, (_, i) => i % 3 === 1 ? Math.random() * 2.8 : (Math.random() - 0.5) * 14)), 3));
  const motes = add(new THREE.Points(dust, own(new THREE.PointsMaterial({ color: 0xffd9a8, size: 0.025, transparent: true, opacity: 0.6 }))));
  motes.visible = !map.city;
  const rainPositions = new Float32Array(360 * 3);
  for (let i = 0; i < rainPositions.length; i += 3) {
    rainPositions[i] = (Math.random() - 0.5) * 34;
    rainPositions[i + 1] = Math.random() * 18;
    rainPositions[i + 2] = (Math.random() - 0.5) * 34;
  }
  const rainGeo = own(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rain = add(new THREE.Points(rainGeo, own(new THREE.PointsMaterial({ color: 0xb9d8ed, size: 0.055, transparent: true, opacity: 0.65, fog: false }))));
  rain.frustumCulled = false;
  rain.visible = false;

  // Exit door, frame & illuminated EXIT sign
  const door = add(new THREE.Mesh(own(boxGeo(exitDoor)), mat(0x7a1f28)));
  door.visible = !survivalMode;
  const frameMat = mat(0x2a2533);
  for (const z of [-3.2, 3.2]) {
    const post = add(new THREE.Mesh(own(new THREE.BoxGeometry(0.6, 4.1, 0.35)), frameMat));
    post.position.set(30, 2.05, z); post.visible = !survivalMode;
  }
  const exitBeam = add(new THREE.Mesh(own(new THREE.BoxGeometry(0.65, 0.4, 6.8)), frameMat));
  exitBeam.position.set(30, 4.1, 0); exitBeam.visible = !survivalMode;
  const signCanvas = document.createElement('canvas'); signCanvas.width = 256; signCanvas.height = 96;
  const signCtx = signCanvas.getContext('2d')!;
  const signTex = own(new THREE.CanvasTexture(signCanvas)); signTex.colorSpace = THREE.SRGBColorSpace;
  const drawSign = (open: boolean) => {
    signCtx.fillStyle = open ? '#0d2b18' : '#2b0b12'; signCtx.fillRect(0, 0, 256, 96);
    signCtx.strokeStyle = open ? '#55f298' : '#ff4d5a'; signCtx.lineWidth = 6; signCtx.strokeRect(4, 4, 248, 88);
    signCtx.fillStyle = open ? '#7dffb2' : '#ff6b76'; signCtx.font = 'bold 42px sans-serif';
    signCtx.textAlign = 'center'; signCtx.textBaseline = 'middle';
    signCtx.fillText(open ? 'EXIT OPEN' : 'LOCKED', 128, 49);
    signTex.needsUpdate = true;
  };
  drawSign(false);
  const exitSign = add(new THREE.Mesh(own(new THREE.BoxGeometry(0.18, 0.75, 2.1)), own(new THREE.MeshBasicMaterial({ map: signTex, fog: false }))));
  exitSign.position.set(29.7, 4.55, 0);
  exitSign.visible = !survivalMode;
  let lastOpenSign = false;

  const lampGeo = own(new THREE.SphereGeometry(0.12, 6, 4)), lampMat = mat(0xffd9a0);
  for (const l of lamps) add(new THREE.Mesh(lampGeo, lampMat)).position.set(l.x, 2.8, l.z);
  const genBodyGeo = own(new THREE.BoxGeometry(1.1, 0.72, 0.7));
  const genTopGeo = own(new THREE.BoxGeometry(0.8, 0.28, 0.5));
  const genRotorGeo = own(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 8).rotateZ(Math.PI / 2));
  const genBeaconGeo = own(new THREE.CylinderGeometry(0.06, 0.06, 3.5, 8));
  const gens = generators.map(s => {
    const sy = s.y ?? 0;
    const body = add(new THREE.Mesh(genBodyGeo, mat(0x3a464e)));
    body.position.set(s.x, sy + 0.36, s.z);
    const top = add(new THREE.Mesh(genTopGeo, mat(0x283138)));
    top.position.set(s.x, sy + 0.85, s.z);
    const rotor = add(new THREE.Mesh(genRotorGeo, mat(0x88949e)));
    rotor.position.set(s.x + 0.52, sy + 0.45, s.z);
    const lightMat = mat(0xff3b30, { fog: false });
    const light = add(new THREE.Mesh(own(new THREE.SphereGeometry(0.16, 8, 6)), lightMat));
    light.position.set(s.x, sy + 1.15, s.z);
    const beamMat = mat(0xffa73b, { transparent: true, opacity: 0.28, fog: false });
    const beam = add(new THREE.Mesh(genBeaconGeo, beamMat));
    beam.position.set(s.x, sy + 2.2, s.z);
    return { lightMat, rotor, beam };
  });

  // Mission 3: Attractive, High-Visibility Security Fuse Box (cabinet + breakers + ⚡ sign + tall beacon + halo)
  const fy = map.fuseBox.y ?? 0;
  const fuseGroup = add(new THREE.Group());
  fuseGroup.position.set(map.fuseBox.x, fy, map.fuseBox.z);
  fuseGroup.visible = !survivalMode;
  const fusePedestal = new THREE.Mesh(own(new THREE.BoxGeometry(1.15, 0.25, 0.75)), mat(0x232830));
  fusePedestal.position.y = 0.125;
  const fuseCabinet = new THREE.Mesh(own(new THREE.BoxGeometry(0.95, 1.45, 0.55)), mat(0x3a4756));
  fuseCabinet.position.y = 0.95;
  const fuseTrim = new THREE.Mesh(own(new THREE.BoxGeometry(1.02, 0.14, 0.62)), mat(0xf0b35a, { fog: false }));
  fuseTrim.position.y = 1.68;
  const fusePanel = new THREE.Mesh(own(new THREE.BoxGeometry(0.68, 0.85, 0.6)), mat(0x142230, { fog: false }));
  fusePanel.position.y = 0.98;
  for (const bx of [-0.18, 0, 0.18]) {
    const sw = new THREE.Mesh(own(new THREE.BoxGeometry(0.08, 0.28, 0.64)), mat(0x4de8ff, { fog: false }));
    sw.position.set(bx, 0.96, 0);
    fuseGroup.add(sw);
  }
  const fuseLedMat = mat(0xff3b30, { fog: false });
  const fuseLed = new THREE.Mesh(own(new THREE.SphereGeometry(0.18, 10, 8)), fuseLedMat);
  fuseLed.position.y = 1.9;
  const fuseBeamMat = mat(0x4de8ff, { transparent: true, opacity: 0.34, fog: false });
  const fuseBeam = new THREE.Mesh(own(new THREE.CylinderGeometry(0.08, 0.16, 4.2, 8)), fuseBeamMat);
  fuseBeam.position.y = 3.1;
  const fuseHalo = new THREE.Mesh(own(new THREE.RingGeometry(0.7, 0.88, 24).rotateX(-Math.PI / 2)), mat(0x4de8ff, { transparent: true, opacity: 0.55, fog: false, side: THREE.DoubleSide }));
  fuseHalo.position.y = 0.04;
  // Floating "⚡ FUSE BOX" label
  const fbC = document.createElement('canvas'); fbC.width = 512; fbC.height = 112;
  const fbG = fbC.getContext('2d')!;
  fbG.fillStyle = 'rgba(10, 22, 34, 0.88)'; fbG.beginPath(); fbG.roundRect(12, 10, 488, 92, 22); fbG.fill();
  fbG.strokeStyle = '#4de8ff'; fbG.lineWidth = 5; fbG.stroke();
  fbG.fillStyle = '#4de8ff'; fbG.font = 'bold 42px sans-serif'; fbG.textAlign = 'center'; fbG.textBaseline = 'middle';
  fbG.fillText('⚡ FUSE BOX', 256, 56, 460);
  const fbTex = own(new THREE.CanvasTexture(fbC)); fbTex.colorSpace = THREE.SRGBColorSpace;
  const fuseTag = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: fbTex, depthTest: false, fog: false })));
  fuseTag.scale.set(2.1, 0.46, 1); fuseTag.position.y = 2.45; fuseTag.renderOrder = 2;
  fuseGroup.add(fusePedestal, fuseCabinet, fuseTrim, fusePanel, fuseLed, fuseBeam, fuseHalo, fuseTag);

  // Mission 4: Hunter's Cursed Totem
  const ty = map.totem.y ?? 0;
  const totemGroup = add(new THREE.Group());
  totemGroup.position.set(map.totem.x, ty, map.totem.z);
  totemGroup.visible = !survivalMode;
  const totemMat = mat(0xc837ff, { fog: false });
  const totemPillar = new THREE.Mesh(own(new THREE.CylinderGeometry(0.22, 0.34, 1.6, 6)), mat(0x2a1833));
  totemPillar.position.y = 0.8;
  const totemOrb = new THREE.Mesh(own(new THREE.OctahedronGeometry(0.28)), totemMat);
  totemOrb.position.y = 1.9;
  totemGroup.add(totemPillar, totemOrb);

  // Mission 5: Secret Evidence Folder
  const ey = map.evidence.y ?? 0;
  const evGroup = add(new THREE.Group());
  evGroup.position.set(map.evidence.x, ey + 0.85, map.evidence.z);
  evGroup.visible = !survivalMode;
  evGroup.add(new THREE.Mesh(own(new THREE.BoxGeometry(0.42, 0.08, 0.56)), mat(0xf4efe6, { fog: false })));
  evGroup.add(new THREE.Mesh(own(new THREE.BoxGeometry(0.28, 0.09, 0.14)), mat(0x4de8ff, { fog: false })));

  // Pools: objects are reused and only shown or hidden.
  const pool = (n: number, make: () => THREE.Object3D, followVoxelTerrain = false) => {
    const items = Array.from({ length: n }, () => { const o = add(make()); o.visible = false; return o; });
    return (list: number[][], y: number, each?: (o: THREE.Object3D, i: number) => void) => items.forEach((o, i) => {
      o.visible = i < list.length;
      if (o.visible) {
        const ground = followVoxelTerrain ? voxelFloorAt(map.worldSeed ?? 1, list[i][0], list[i][1]) : 0;
        o.position.set(list[i][0], ground + y, list[i][1]); each?.(o, i);
      }
    });
  };
  // Ornate 3D key geometry (bow + shaft + two teeth)
  const keyParts = [
    new THREE.TorusGeometry(0.14, 0.04, 6, 12).translate(-0.18, 0, 0),
    new THREE.BoxGeometry(0.36, 0.06, 0.06).translate(0.08, 0, 0),
    new THREE.BoxGeometry(0.06, 0.14, 0.05).translate(0.16, -0.07, 0),
    new THREE.BoxGeometry(0.06, 0.11, 0.05).translate(0.25, -0.055, 0),
  ];
  const keyGeo = own(mergeGeometries(keyParts)); keyParts.forEach(p => p.dispose());
  const keyMat = mat(0xffd34d, { fog: false });
  const keyHaloGeo = own(new THREE.RingGeometry(0.28, 0.36, 16).rotateX(-Math.PI / 2));
  const keyHaloMat = mat(0xffd34d, { transparent: true, opacity: 0.45, fog: false, side: THREE.DoubleSide });
  const keys = pool(5, () => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(keyGeo, keyMat));
    const halo = new THREE.Mesh(keyHaloGeo, keyHaloMat); halo.position.y = -0.78;
    g.add(halo);
    return g;
  });

  // Spiky bear-trap geometry
  const trapParts = [
    new THREE.TorusGeometry(0.42, 0.055, 4, 10).rotateX(Math.PI / 2),
    new THREE.ConeGeometry(0.06, 0.16, 4).translate(0.36, 0.08, 0),
    new THREE.ConeGeometry(0.06, 0.16, 4).translate(-0.36, 0.08, 0),
    new THREE.ConeGeometry(0.06, 0.16, 4).translate(0, 0.08, 0.36),
    new THREE.ConeGeometry(0.06, 0.16, 4).translate(0, 0.08, -0.36),
  ];
  const trapGeo = own(mergeGeometries(trapParts)); trapParts.forEach(p => p.dispose());
  const trapMat = mat(0xb8c0cc);
  const traps = pool(6, () => new THREE.Mesh(trapGeo, trapMat));

  const noiseGeo = own(new THREE.OctahedronGeometry(0.3)), noiseMat = mat(0xff4d5a, { depthTest: false, fog: false, transparent: true, opacity: 0.85 });
  const noises = pool(40, () => { const m = new THREE.Mesh(noiseGeo, noiseMat); m.renderOrder = 2; return m; });
  const rescueGeo = own(new THREE.CylinderGeometry(0.14, 0.28, 5, 8));
  const rescueMat = mat(0xff3848, { depthTest: false, fog: false, transparent: true, opacity: 0.38 });
  const rescueBeacons = pool(9, () => { const m = new THREE.Mesh(rescueGeo, rescueMat); m.renderOrder = 1; return m; });

  // Realistic Hanging Brass Bell (arch timber frame, flared LatheGeometry bell, clapper, and swinging pivot)
  const bellPts = [
    new THREE.Vector2(0.01, 0.42),
    new THREE.Vector2(0.14, 0.40),
    new THREE.Vector2(0.19, 0.30),
    new THREE.Vector2(0.21, 0.16),
    new THREE.Vector2(0.29, 0.04),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.26, 0.01),
    new THREE.Vector2(0.18, 0.16),
  ];
  const bellBodyGeo = own(new THREE.LatheGeometry(bellPts, 18));
  const bellPostGeo = own(new THREE.BoxGeometry(0.12, 2.15, 0.12));
  const bellBeamGeo = own(new THREE.BoxGeometry(1.05, 0.14, 0.16));
  const bellYokeGeo = own(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 8));
  const bellClapperGeo = own(new THREE.SphereGeometry(0.075, 10, 8));
  const bellHaloGeo = own(new THREE.RingGeometry(0.45, 0.56, 20).rotateX(-Math.PI / 2));
  const bellWoodMat = mat(0x4a2f1d);
  const bellIronMat = mat(0x282b33);
  const bellMat = mat(0xf5c242, { fog: false });
  const bellCdMat = mat(0x7a6539);
  const bellHaloMat = mat(0xf5c242, { transparent: true, opacity: 0.4, fog: false, side: THREE.DoubleSide });
  const bellMeshes = map.bells.map(b => {
    const g = new THREE.Group();
    const p1 = new THREE.Mesh(bellPostGeo, bellWoodMat); p1.position.set(-0.42, 1.07, 0);
    const p2 = new THREE.Mesh(bellPostGeo, bellWoodMat); p2.position.set(0.42, 1.07, 0);
    const beam = new THREE.Mesh(bellBeamGeo, bellWoodMat); beam.position.set(0, 2.12, 0);
    const halo = new THREE.Mesh(bellHaloGeo, bellHaloMat); halo.position.set(0, 0.03, 0);
    const pivot = new THREE.Group();
    pivot.position.set(0, 2.04, 0);
    const yoke = new THREE.Mesh(bellYokeGeo, bellIronMat); yoke.position.set(0, -0.14, 0);
    const cup = new THREE.Mesh(bellBodyGeo, bellMat); cup.position.set(0, -0.62, 0);
    const clapper = new THREE.Mesh(bellClapperGeo, bellIronMat); clapper.position.set(0, -0.64, 0);
    pivot.add(yoke, cup, clapper);
    g.add(p1, p2, beam, halo, pivot);
    g.position.set(b.x, 0, b.z);
    add(g);
    return { pivot, cup };
  });

  // Protective Materials (Wooden Stick & Cyan Shield Charm)
  const stickGeo = own(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateZ(Math.PI / 3));
  const stickMat = mat(0xa86b32, { fog: false });
  const shieldGeo = own(new THREE.OctahedronGeometry(0.26));
  const shieldMat = mat(0x5ae6ff, { fog: false });
  const sticksPool = pool(4, () => new THREE.Mesh(stickGeo, stickMat));
  const shieldsPool = pool(4, () => new THREE.Mesh(shieldGeo, shieldMat));
  const scrapGeo = own(new THREE.DodecahedronGeometry(0.2, 0));
  const scrapMat = mat(0xb9a777, { fog: false });
  const clothGeo = own(new THREE.BoxGeometry(0.32, 0.1, 0.28));
  const clothMat = mat(0x55c6e8, { fog: false });
  const scrapPool = pool(4, () => new THREE.Mesh(scrapGeo, scrapMat));
  const clothPool = pool(2, () => new THREE.Mesh(clothGeo, clothMat));
  const woodGeo = own(new THREE.CylinderGeometry(0.11, 0.11, 0.72, 7).rotateZ(Math.PI / 2));
  const woodMat = mat(0x8c5a31);
  const stoneGeo = own(new THREE.DodecahedronGeometry(0.28, 0));
  const stoneMat = mat(0x9ca5a1);
  const berryGeo = own(new THREE.SphereGeometry(0.12, 8, 6));
  const berryMat = mat(0xb72d53, { fog: false });
  const woodPool = pool(24, () => new THREE.Mesh(woodGeo, woodMat), voxelMode);
  const stonePool = pool(12, () => new THREE.Mesh(stoneGeo, stoneMat), voxelMode);
  const berryPool = pool(16, () => {
    const bunch = new THREE.Group();
    for (const [x, y, z] of [[-0.12, 0, 0], [0.12, 0.03, 0], [0, 0.08, 0.12]]) {
      const berry = new THREE.Mesh(berryGeo, berryMat);
      berry.position.set(x, y, z); bunch.add(berry);
    }
    return bunch;
  }, voxelMode);
  const animalBodyGeo = own(new THREE.SphereGeometry(0.46, 9, 7));
  const animalHeadGeo = own(new THREE.SphereGeometry(0.22, 8, 6));
  const animalLegGeo = own(new THREE.CylinderGeometry(0.055, 0.07, 0.4, 5));
  const deerMat = mat(0x9b6b3b), boarMat = mat(0x51483e), animalFaceMat = mat(0x34281d);
  const wildlifePool = pool(4, () => {
    const animal = new THREE.Group();
    const body = new THREE.Mesh(animalBodyGeo, deerMat);
    body.name = 'animalBody'; body.scale.set(1.25, 0.75, 0.8); body.position.y = 0.62;
    const head = new THREE.Mesh(animalHeadGeo, animalFaceMat);
    head.position.set(0.48, 0.83, 0);
    animal.add(body, head);
    for (const x of [-0.28, 0.3]) for (const z of [-0.2, 0.2]) {
      const leg = new THREE.Mesh(animalLegGeo, animalFaceMat);
      leg.position.set(x, 0.24, z); animal.add(leg);
    }
    return animal;
  });
  const structurePool = pool(3, () => {
    const structures = new THREE.Group();
    const fire = new THREE.Group();
    const fireBase = new THREE.Mesh(own(new THREE.TorusGeometry(0.48, 0.12, 6, 12).rotateX(Math.PI / 2)), mat(0x77766b));
    const flame = new THREE.Mesh(own(new THREE.ConeGeometry(0.24, 0.72, 6)), mat(0xff762e, { fog: false }));
    flame.position.y = 0.44; fire.add(fireBase, flame);
    const shelter = new THREE.Group();
    const hut = new THREE.Mesh(own(new THREE.BoxGeometry(1.8, 1.25, 1.5)), mat(0x6c4529));
    hut.position.y = 0.64;
    const roof = new THREE.Mesh(own(new THREE.ConeGeometry(1.35, 0.85, 4)), mat(0x3f3023));
    roof.rotation.y = Math.PI / 4; roof.position.y = 1.65; shelter.add(hut, roof);
    const garden = new THREE.Group();
    const dirt = new THREE.Mesh(own(new THREE.BoxGeometry(2.2, 0.18, 1.5)), mat(0x513b27));
    dirt.position.y = 0.09;
    const sproutGeo = own(new THREE.ConeGeometry(0.12, 0.48, 5));
    for (const x of [-0.6, 0, 0.6]) {
      const sprout = new THREE.Mesh(sproutGeo, mat(0x70b54a));
      sprout.position.set(x, 0.38, 0); garden.add(sprout);
    }
    garden.add(dirt);
    structures.add(fire, shelter, garden);
    return structures;
  });
  const flashGeo = own(new THREE.RingGeometry(0.5, 0.9, 24).rotateX(-Math.PI / 2));
  const flashMat = mat(0xfff088, { transparent: true, opacity: 0.85, fog: false, side: THREE.DoubleSide });
  const flashesPool = pool(8, () => new THREE.Mesh(flashGeo, flashMat));

  type Avatar = { rig: Rig; key: string; to: THREE.Vector3; yaw: number; tag: THREE.Sprite; bubble?: THREE.Sprite; until: number };
  type ThreatAvatar = Avatar & { health: number };
  const avatars = new Map<string, Avatar>();
  const threats = new Map<string, ThreatAvatar>();
  const makeRoleTag = (name: string, role: 'survivor' | 'hunter', roleLabel: string) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d')!;
    const isH = role === 'hunter';
    g.fillStyle = isH ? 'rgba(52, 10, 18, 0.86)' : 'rgba(15, 22, 34, 0.84)';
    g.beginPath(); g.roundRect(16, 10, 480, 108, 28); g.fill();
    g.strokeStyle = isH ? '#ff4d5a' : '#7ddf8a'; g.lineWidth = 5; g.stroke();
    g.fillStyle = isH ? '#ff6b76' : '#7ddf8a';
    g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(roleLabel, 256, 42, 450);
    g.fillStyle = '#f4efe6';
    g.font = 'bold 32px sans-serif';
    g.fillText(name, 256, 86, 450);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, fog: true }));
    sprite.scale.set(1.8, 0.45, 1); sprite.renderOrder = 2;
    return sprite;
  };
  const makeBubble = (text: string) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f4efe6'; g.beginPath(); g.roundRect(4, 4, 504, 88, 24); g.fill();
    g.fillStyle = '#17111c'; g.font = 'bold 32px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50, 480);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, fog: false }));
    sprite.scale.set(2.2, 0.41, 1); sprite.renderOrder = 3;
    return sprite;
  };
  const dropBubble = (a: Avatar) => {
    if (!a.bubble) return;
    scene.remove(a.bubble); a.bubble.material.map?.dispose(); a.bubble.material.dispose(); a.bubble = undefined;
  };
  const removeAvatar = (id: string) => {
    const a = avatars.get(id)!;
    dropBubble(a);
    scene.remove(a.tag); a.tag.material.map?.dispose(); a.tag.material.dispose();
    scene.remove(a.rig.root); avatars.delete(id);
  };
  const removeThreat = (id: string) => {
    const a = threats.get(id);
    if (!a) return;
    dropBubble(a);
    scene.remove(a.tag); a.tag.material.map?.dispose(); a.tag.material.dispose();
    scene.remove(a.rig.root); threats.delete(id);
  };
  const makeThreatTag = (health: number) => makeRoleTag('BANDIT', 'hunter', `${Math.ceil(health)} HP · HOSTILE`);

  function syncAvatars(v: View, dt: number, self: { x: number; z: number; y: number; yaw: number; speed: number; crouching: boolean } | null) {
    const seen = new Set<string>();
    for (const p of v.players) {
      const mine = p.id === v.me.id;
      const pos = mine ? (self ? [self.x, self.z, self.y, self.yaw] : null) : p.pos;
      if (!pos || p.status === 'hidden') continue;
      seen.add(p.id);
      const [x, z, y, yaw] = pos;
      const key = p.role + (p.role === 'hunter' ? p.hunter : p.char) + p.name;
      let a = avatars.get(p.id);
      if (a && a.key !== key) { removeAvatar(p.id); a = undefined; }
      if (!a) {
        const rig = buildCharacter(p.role, p.role === 'hunter' ? p.hunter : p.char, p.cosmetics.outfit, p.cosmetics.effect);
        const charRole = p.role === 'hunter' ? 'HUNTER' : `${([...CHARS, ...SURVIVAL_CHARS].find(c => c.id === p.char)?.role ?? 'SURVIVOR').toUpperCase()} · SURVIVOR`;
        const tag = add(makeRoleTag(p.name, p.role, charRole));
        add(rig.root); rig.root.position.set(x, y, z); rig.root.rotation.y = yaw;
        avatars.set(p.id, a = { rig, key, to: new THREE.Vector3(), yaw, tag, until: 0 });
      }
      a.to.set(x, y, z); a.yaw = yaw;
      const root = a.rig.root, k = mine ? 1 : Math.min(1, dt * 12);
      const before = { x: root.position.x, z: root.position.z };
      root.position.lerp(a.to, k); // interpolate towards the latest server position
      root.rotation.y += Math.atan2(Math.sin(a.yaw - root.rotation.y), Math.cos(a.yaw - root.rotation.y)) * Math.min(1, dt * 12);
      const speed = mine ? self!.speed : Math.hypot(root.position.x - before.x, root.position.z - before.z) / Math.max(dt, 0.001);
      const crouching = mine ? self!.crouching : p.crouching;
      animate(a.rig, dt, speed, { down: p.status === 'captured', hit: p.hit, hunter: p.role === 'hunter', crouching });
      const headH = p.status === 'captured' ? 1.55 : p.role === 'hunter' ? 2.45 : crouching ? 1.65 : 2.15;
      a.tag.position.set(root.position.x, root.position.y + headH, root.position.z);
      const localX = self?.x ?? v.me.x, localZ = self?.z ?? v.me.z;
      a.tag.visible = root.visible && !mine && Math.hypot(x - localX, z - localZ) < 3.2;
      if (a.bubble) {
        if (performance.now() > a.until) dropBubble(a);
        else a.bubble.position.set(root.position.x, root.position.y + headH + 0.42, root.position.z);
      }
    }
    for (const id of [...avatars.keys()]) if (!seen.has(id)) removeAvatar(id);
    const seenThreats = new Set<string>();
    for (const enemy of v.enemies) {
      if (!enemy.alive) continue;
      seenThreats.add(enemy.id);
      let a = threats.get(enemy.id);
      if (!a) {
        const rig = buildCharacter('survivor', 'tracker');
        const tag = add(makeThreatTag(enemy.health));
        add(rig.root);
        rig.root.position.set(enemy.x, enemy.y, enemy.z);
        threats.set(enemy.id, a = { rig, key: 'bandit', to: new THREE.Vector3(), yaw: enemy.yaw, tag, until: 0, health: enemy.health });
      }
      const damaged = enemy.health < a.health;
      if (Math.ceil(enemy.health) !== Math.ceil(a.health)) {
        scene.remove(a.tag); a.tag.material.map?.dispose(); a.tag.material.dispose();
        a.tag = add(makeThreatTag(enemy.health));
      }
      a.health = enemy.health;
      a.to.set(enemy.x, enemy.y, enemy.z); a.yaw = enemy.yaw;
      const root = a.rig.root, before = { x: root.position.x, z: root.position.z };
      root.position.lerp(a.to, Math.min(1, dt * 12));
      root.rotation.y += Math.atan2(Math.sin(a.yaw - root.rotation.y), Math.cos(a.yaw - root.rotation.y)) * Math.min(1, dt * 12);
      const speed = Math.hypot(root.position.x - before.x, root.position.z - before.z) / Math.max(dt, 0.001);
      animate(a.rig, dt, speed, { hunter: true, hit: damaged });
      a.tag.position.set(root.position.x, root.position.y + 2.45, root.position.z);
      a.tag.visible = Math.hypot(enemy.x - v.me.x, enemy.z - v.me.z) < 4.5;
      if (a.bubble) {
        if (performance.now() > a.until) dropBubble(a);
        else a.bubble.position.set(root.position.x, root.position.y + 2.87, root.position.z);
      }
    }
    for (const id of [...threats.keys()]) if (!seenThreats.has(id)) removeThreat(id);
  }

  /** Third-person camera that stops in front of walls instead of passing through. */
  const eye = new THREE.Vector3(), want = new THREE.Vector3(), at = new THREE.Vector3();
  const blocked = (p: THREE.Vector3) => walls.some(b => p.y < b.h && Math.abs(p.x - b.x) < b.w / 2 + 0.2 && Math.abs(p.z - b.z) < b.d / 2 + 0.2);
  function follow(x: number, y: number, z: number) {
    const dist = camera.aspect < 1 ? 3.4 : 3, cp = Math.cos(controls.pitch);
    eye.set(x, y + 1.7, z);
    want.set(x + Math.sin(controls.yaw) * dist * cp, y + 2.3 - Math.sin(controls.pitch) * dist, z + Math.cos(controls.yaw) * dist * cp);
    want.y = Math.max(y + 0.3, Math.min(want.y, y + 3.6));
    let t = 1;
    for (let i = 1; i <= 16; i++) if (blocked(at.lerpVectors(eye, want, i / 16))) { t = (i - 1) / 16; break; }
    camera.position.lerpVectors(eye, want, t);
    camera.rotation.set(controls.pitch - 0.1, controls.yaw, 0);
    return t;
  }

  const me = { x: 0, z: 0, y: 0, vy: 0 };
  const history = new Map<number, { x: number; z: number }>();
  let facing = 0, canJump = false;
  let lastView: View | null = null, lastPhase = '', seq = 0, sendClock = 0;
  let scale = 0.78, preset: Quality | '' = '', frames = 0, fpsClock = 0, slow = 0;

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h || 1;
    camera.fov = w < h ? 82 : 68;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize); observer.observe(canvas);

  let raf = 0, last = performance.now();
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const q = quality(), cfg = PRESET[q];
    if (now - last < 1000 / cfg.cap - 4) return;
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (q !== preset) { preset = q; scale = cfg.scale; slow = 0; resize(); }

    frames++; fpsClock += dt;
    if (fpsClock >= 2) {
      const fps = frames / fpsClock; frames = 0; fpsClock = 0;
      if (fps < 27) {
        if (scale > 0.5) { scale = Math.max(0.5, scale - 0.08); resize(); }
        else if (++slow >= 2 && q === 'high') onDowngrade();
      } else if (fps > Math.min(cfg.cap, 45) - 2 && scale < cfg.scale) { scale = Math.min(cfg.scale, scale + 0.04); resize(); }
    }

    const v = getView();
    if (!v) return;
    if (controls.turn) controls.yaw += controls.turn * dt * 2.4;
    const m = v.me, spectating = m.status === 'out' || m.status === 'escaped';
    if (v.phase !== lastPhase) {
      if (v.phase === 'prep' || !lastPhase) {
        Object.assign(me, { x: m.x, z: m.z, y: 0, vy: 0 });
        controls.yaw = m.role === 'hunter' ? Math.PI / 2 : -Math.PI / 2; controls.pitch = -0.05; facing = controls.yaw; history.clear();
      }
      lastPhase = v.phase;
    }
    const fresh = v !== lastView; lastView = v;
    const rooted = m.rooted || (m.role === 'hunter' && v.phase === 'prep');
    canJump = m.status === 'active' && !rooted;
    if (m.status !== 'active') Object.assign(me, { x: m.x, z: m.z, y: 0, vy: 0 });
    else {
      if (fresh) {
        const h = history.get(m.seq) ?? me;
        const ex = m.x - h.x, ez = m.z - h.z;
        if (Math.hypot(ex, ez) > 2) { me.x = m.x; me.z = m.z; me.y = m.y; history.clear(); }
        else {
          me.x += ex * 0.15; me.z += ez * 0.15;
          if (Math.abs(m.y - me.y) > 1.2) me.y = m.y;
          for (const s of history.values()) { s.x += ex * 0.15; s.z += ez * 0.15; }
        }
      }
    }
    const from = { x: me.x, z: me.z };
    if (map.unbounded && floorMesh) {
      floorMesh.position.x = Math.floor(me.x / 48) * 48;
      floorMesh.position.z = Math.floor(me.z / 48) * 48;
      updateForest(me.x, me.z);
    }
    if (voxelMode && v.voxel) rebuildVoxelChunks(me.x, me.z, v.voxel);
    const c = Math.cos(controls.yaw), s = Math.sin(controls.yaw);
    const mx = c * controls.jx - s * controls.jy, mz = -s * controls.jx - c * controls.jy;
    const hunter = m.role === 'hunter';
    const myChar = v.players.find(p => p.id === m.id)?.char;
    const adrenaline = myChar === 'runner' && !hunter && m.ability;
    const crouching = controls.crouch && !hunter && !survivalMode && m.status === 'active';
    const sprint = !crouching && controls.sprint && (adrenaline || !m.tired);
    if (m.status === 'active' && !rooted) {
      const rescueHaste = !hunter && m.haste ? CFG.rescueHaste : 0;
      let speed = crouching ? CFG.crouch : sprint
        ? (hunter ? CFG.hunterSprint : CFG.sprint) + (adrenaline ? 1 : 0) + rescueHaste
        : (hunter ? CFG.hunterWalk : CFG.walk) + rescueHaste;
      if (hunter && (v.frenzy || v.event === 'hunter-rush')) speed += CFG.frenzyBoost;
      step(me, mx, mz, speed, dt, v.open, map, v.phase === 'prep');
    }
    sendClock += dt;
    if (sendClock >= 0.05) {
      sendClock = 0; seq++;
      send({ mx, mz, sprint: controls.sprint, crouch: controls.crouch, use: controls.use, yaw: controls.yaw, seq });
      history.set(seq, { x: me.x, z: me.z }); history.delete(seq - 60);
    }

    const moved = Math.hypot(me.x - from.x, me.z - from.z) / Math.max(dt, 0.001);
    if (Math.hypot(mx, mz) > 0.2) facing = Math.atan2(-mx, -mz);
    syncAvatars(v, dt, spectating || m.status === 'hidden' ? null : { x: me.x, z: me.z, y: me.y, yaw: facing, speed: moved, crouching });

    const repaired = v.gens.filter(g => g >= 1).length;
    hemi.intensity = survivalMode ? 1.25 : v.blackout ? 0.55 : 0.85 + repaired * 0.24;
    lantern.position.set(me.x - Math.sin(controls.yaw) * 0.5, 1.6 + me.y, me.z - Math.cos(controls.yaw) * 0.5);
    lantern.intensity = survivalMode ? 0 : v.blackout ? 2 : 5 + Math.sin(now / 90) * 0.5 + Math.sin(now / 37) * 0.3;
    lampMat.color.setHex(repaired === 0 && Math.sin(now / 130) + Math.sin(now / 47) > 1.3 ? 0x5a4020 : 0xffd9a0);
    motes.position.set(me.x, Math.sin(now / 2500) * 0.15, me.z);
    // blackout closes the view in; generators brighten range; frenzy turns the darkness red
    const worldFar = map.unbounded ? 110 : map.city ? 300 : PRESET[q].far + repaired * 1.5;
    const far = v.blackout ? 7 : worldFar;
    fog.far = THREE.MathUtils.lerp(fog.far, far, dt * (v.blackout ? 8 : 2));
    if (voxelMode && v.voxel) {
      const daylight = voxelDaylight(v.voxel.time);
      hemi.intensity = 0.18 + daylight * 1.15;
      const daySky = new THREE.Color(0x87b8d5);
      const nightSky = new THREE.Color(0x101b31);
      fog.color.copy(nightSky).lerp(daySky, daylight);
      fog.far = 82;
    } else {
      fog.color.setHex(v.frenzy ? 0x1c0408 : v.city?.rain ? 0x182634 : theme.sky);
    }
    (scene.background as THREE.Color).copy(fog.color);
    rain.visible = !!v.city?.rain;
    if (rain.visible) {
      rain.position.set(me.x, me.y, me.z);
      const drops = rain.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < drops.count; i++) {
        const y = drops.getY(i) - dt * 18;
        drops.setY(i, y < 0 ? 14 + Math.random() * 4 : y);
      }
      drops.needsUpdate = true;
    }
    for (const vehicle of cityTraffic) {
      const speed = vehicle.kind === 'scooter' ? 19000 : vehicle.kind === 'rickshaw' ? 33000 : 26000;
      const travel = Math.sin(now / speed + vehicle.phase) * 156;
      vehicle.group.position.x = vehicle.alongX ? travel : vehicle.anchorX;
      vehicle.group.position.z = vehicle.alongX ? vehicle.anchorZ : travel;
      vehicle.group.rotation.y = vehicle.alongX ? (Math.cos(now / 26000 + vehicle.phase) >= 0 ? 0 : Math.PI) : (Math.cos(now / 26000 + vehicle.phase) >= 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    door.position.y = THREE.MathUtils.lerp(door.position.y, v.open ? 3.2 : 0, dt * 2);
    prepBarrier.visible = !survivalMode && v.phase === 'prep';
    if (v.open !== lastOpenSign) { lastOpenSign = v.open; drawSign(v.open); }
    v.gens.forEach((g, i) => {
      gens[i].lightMat.color.setHex(g >= 1 ? 0x3ddc84 : g > 0 ? 0xffb020 : 0xff3b30);
      gens[i].beam.visible = g < 1;
      if (g > 0) gens[i].rotor.rotation.x += dt * (g >= 1 ? 9 : 4);
    });
    fuseLedMat.color.setHex(v.fuse >= 1 ? 0x3ddc84 : v.fuse > 0 ? 0xffb020 : 0xff3b30);
    fuseBeam.visible = v.fuse < 1;
    fuseTag.visible = v.fuse < 1;
    fuseHalo.visible = v.fuse < 1;
    fuseHalo.scale.setScalar(1 + Math.sin(now / 220) * 0.12);
    totemGroup.visible = !survivalMode && v.totem < 1;
    totemOrb.rotation.y = now / 450;
    evGroup.visible = !survivalMode && !v.evidence;
    evGroup.rotation.y = now / 600;
    evGroup.position.y = (map.evidence.y ?? 0) + 0.85 + Math.sin(now / 320) * 0.08;
    keys(v.keys, 0.9 + Math.sin(now / 300) * 0.1, o => { o.rotation.y = now / 500; });
    sticksPool(v.items.filter(it => it[2] === 0).map(it => [it[0], it[1]]), 0.55 + Math.sin(now / 340) * 0.08, o => { o.rotation.y = now / 700; });
    shieldsPool(v.items.filter(it => it[2] === 1).map(it => [it[0], it[1]]), 0.65 + Math.sin(now / 320) * 0.08, o => { o.rotation.y = -now / 600; });
    scrapPool(v.materials.filter(it => it[2] === 0).map(it => [it[0], it[1]]), 0.28 + Math.sin(now / 360) * 0.04, o => { o.rotation.y = now / 650; });
    clothPool(v.materials.filter(it => it[2] === 1).map(it => [it[0], it[1]]), 0.18 + Math.sin(now / 320) * 0.03, o => { o.rotation.y = -now / 600; });
    woodPool(v.survivalResources.filter(it => it[2] === 0).map(it => [it[0], it[1]]), 0.2, o => { o.rotation.y = now / 800; });
    stonePool(v.survivalResources.filter(it => it[2] === 1).map(it => [it[0], it[1]]), 0.25, o => { o.rotation.y = now / 650; });
    berryPool(v.survivalResources.filter(it => it[2] === 2).map(it => [it[0], it[1]]), 0.2, o => { o.rotation.y = now / 950; });
    wildlifePool(v.wildlife.map(animal => [animal[0], animal[1]]), 0, (o, i) => {
      if (o instanceof THREE.Group) o.traverse(child => {
        if (child instanceof THREE.Mesh && child.name === 'animalBody')
          child.material = v.wildlife[i][2] === 0 ? deerMat : boarMat;
      });
    });
    structurePool(v.structures.map(structure => [structure[0], structure[1]]), 0, (o, i) => {
      if (o instanceof THREE.Group) o.children.forEach((part, index) => { part.visible = index === v.structures[i][2]; });
    });
    rune.rotation.z = now / 900;
    v.bells?.forEach((b, i) => {
      if (!bellMeshes[i]) return;
      bellMeshes[i].cup.material = b[2] ? bellCdMat : bellMat;
      bellMeshes[i].pivot.rotation.z = b[2] ? Math.sin(now / 75) * 0.36 : Math.sin(now / 900 + i) * 0.03;
    });
    traps(v.traps, 0.06, (o, i) => { o.position.y = (v.traps[i]?.[2] ?? 0) + 0.06; });
    flashesPool(v.flashes ?? [], 0.35, (o, i) => {
      const age = (v.flashes?.[i]?.[2] ?? 0);
      o.scale.setScalar(1 + age * 4.2);
    });
    const pulseScale = 1 + Math.sin(now / 110) * 0.25;
    noises(v.noises, 2.2, o => { o.scale.setScalar(pulseScale); });
    const captured = !hunter || spectating ? v.players.filter(p => p.status === 'captured' && p.pos).map(p => [p.pos![0], p.pos![1]]) : [];
    rescueBeacons(captured, 2.5, o => { o.scale.set(1 + Math.sin(now / 180) * 0.15, 1, 1 + Math.sin(now / 180) * 0.15); });

    const baseFov = camera.aspect < 1 ? 82 : 68;
    const wantFov = baseFov + (adrenaline && sprint && moved > 0.5 ? 7 : 0);
    if (Math.abs(camera.fov - wantFov) > 0.05) { camera.fov = THREE.MathUtils.lerp(camera.fov, wantFov, dt * 6); camera.updateProjectionMatrix(); }

    const mineAvatar = avatars.get(m.id);
    if (spectating) {
      const alive = v.players.filter(p => p.pos && p.status !== 'hidden');
      const t = alive[getWatch() % (alive.length || 1)];
      if (t?.pos) camera.position.set(t.pos[0] + Math.sin(controls.yaw) * 1.8, (t.pos[2] ?? 0) + 2.8, t.pos[1] + Math.cos(controls.yaw) * 1.8);
      else camera.position.set(0, 12, 8);
      camera.rotation.set(-0.55, controls.yaw, 0);
    } else if (m.status === 'hidden') {
      camera.position.set(me.x, 1.5, me.z); camera.rotation.set(controls.pitch, controls.yaw, 0);
    } else {
      const t = follow(me.x, me.y, me.z);
      if (mineAvatar) mineAvatar.rig.root.visible = t > 0.08;
    }
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  return {
    jump: () => { if (canJump && me.vy === 0) me.vy = 5; },
    voxelTarget: getVoxelTarget,
    bubble: (id: string, line: LineId, lang: Lang = 'en') => {
      const a = avatars.get(id);
      if (!a) return;
      dropBubble(a); a.bubble = makeBubble(LINES_BY_LANG[lang][line]); a.until = performance.now() + 2600; add(a.bubble);
    },
    bubbleEnemy: (id: string, text: string) => {
      const a = threats.get(id);
      if (!a) return;
      dropBubble(a); a.bubble = makeBubble(text); a.until = performance.now() + 2600; add(a.bubble);
    },
    dispose() {
      cancelAnimationFrame(raf); observer.disconnect();
      for (const id of [...avatars.keys()]) removeAvatar(id);
      for (const id of [...threats.keys()]) removeThreat(id);
      owned.forEach(o => o.dispose()); renderer.dispose();
    },
  };
}
