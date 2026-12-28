import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildCharacter, animate } from './characters';

export type Figure = {
  role: 'survivor' | 'hunter';
  id: string;
  outfit?: string;
  effect?: string;
  pose?: string;
  victory?: boolean;
};

/** Interactive 3D character showcase stage with pedestal and studio horror lighting. */
export default function Preview({ figures, height = 240, interactive = false }: { figures: Figure[]; height?: number; interactive?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const list = useRef(figures);
  list.current = figures;
  const spin = useRef({ drag: false, x: 0, angle: 0 });

  useEffect(() => {
    const canvas = ref.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
    camera.position.set(0, 1.45, -5.2);
    camera.lookAt(0, 1.02, 0);

    const key = new THREE.DirectionalLight(0xffd2a0, 2.4);
    key.position.set(2.5, 4, -3.5);
    const rim = new THREE.DirectionalLight(0xff2a3a, 2.8);
    rim.position.set(-3, 2.5, 3);
    const fill = new THREE.DirectionalLight(0x7898e8, 1.1);
    fill.position.set(-2, 1.5, -2.5);
    scene.add(key, rim, fill, new THREE.HemisphereLight(0x9aa4d4, 0x1e1018, 1.15));

    // Glowing dark pedestal discs under the characters
    const discGeo = new THREE.CylinderGeometry(1.75, 1.9, 0.08, 32);
    const discMat = new THREE.MeshStandardMaterial({ color: 0x181324, roughness: 0.45, metalness: 0.55 });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.04;
    const ringGeo = new THREE.RingGeometry(1.66, 1.74, 40).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf0b35a, transparent: true, opacity: 0.45 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.005;
    scene.add(disc, ring);

    let shown = '';
    let rigs: ReturnType<typeof buildCharacter>[] = [];
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 28) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const sig = JSON.stringify(list.current);
      if (sig !== shown) {
        shown = sig;
        rigs.forEach(r => scene.remove(r.root));
        rigs = list.current.map((f, i, all) => {
          const r = buildCharacter(f.role, f.id, f.outfit, f.effect);
          const spread = all.length > 1 ? 1.08 : 0;
          r.root.position.set((i - (all.length - 1) / 2) * -spread, 0, f.role === 'hunter' && all.length > 1 ? 0.55 : 0);
          scene.add(r.root);
          return r;
        });
        const hasHunter = list.current.some(f => f.role === 'hunter');
        ringMat.color.setHex(hasHunter && list.current.length === 1 ? 0xff4d5a : 0xf0b35a);
      }

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 0 && h > 0 && (canvas.width !== Math.round(w * 1.5) || canvas.height !== Math.round(h * 1.5))) {
        renderer.setPixelRatio(1.5);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }

      rigs.forEach((r, i) => {
        const figure = list.current[i];
        animate(r, dt, 0, { hunter: figure?.role === 'hunter', pose: figure?.victory ? figure.pose : undefined });
        r.root.rotation.y = spin.current.angle + Math.sin(now / 1500 + i) * 0.35;
      });
      renderer.render(scene, camera);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      discGeo.dispose();
      discMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      style={{ width: '100%', height, cursor: interactive ? 'grab' : 'default', touchAction: interactive ? 'none' : 'auto' }}
      onPointerDown={e => {
        if (!interactive) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        spin.current = { ...spin.current, drag: true, x: e.clientX };
      }}
      onPointerMove={e => {
        if (!interactive || !spin.current.drag) return;
        spin.current.angle -= (e.clientX - spin.current.x) * 0.012;
        spin.current.x = e.clientX;
      }}
      onPointerUp={() => { spin.current.drag = false; }}
      onPointerCancel={() => { spin.current.drag = false; }}
    />
  );
}
