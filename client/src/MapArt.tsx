import { MAPS, MapId, exitDoor } from '../../shared/map';
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export default function MapArt({ id }: { id: MapId }) {
  const m = MAPS[id];
  return (
    <svg viewBox="-19 -15 38 30" className="mapart" style={{ background: hex(m.theme.sky) }}>
      <rect x="-18" y="-14" width="36" height="28" fill={m.theme.floor[1]} />
      {m.lamps.map((l, i) => <circle key={i} cx={l.x} cy={l.z} r="4" fill={`rgb(${m.theme.light.map(v => v * 255).join()})`} opacity=".13" />)}
      {[...m.furniture, ...m.walls].map((b, i) => <rect key={i} x={b.x - b.w / 2} y={b.z - b.d / 2} width={b.w} height={b.d} fill={b.low ? m.theme.prop[0] : id === 'forest' && b.w < 1 && b.d < 1 ? '#3f6b3a' : m.theme.wall[0]} />)}
      {m.generators.map((g, i) => <circle key={'g' + i} cx={g.x} cy={g.z} r="0.65" fill="#f0b35a" opacity=".8" />)}
      <rect x={exitDoor.x - 0.4} y={-2} width="0.8" height="4" fill="#ff4d5a" />
    </svg>
  );
}
