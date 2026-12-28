import { MAPS, MapId, exitDoor } from '../../shared/map';
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export default function MapArt({ id }: { id: MapId }) {
  const m = MAPS[id];
  return (
    <svg viewBox="-37 -25 69 50" className="mapart" style={{ background: hex(m.theme.sky) }}>
      <rect x="-36" y="-24" width="66" height="48" fill={m.theme.floor[1]} />
      {m.lamps.map((l, i) => <circle key={i} cx={l.x} cy={l.z} r="5" fill={`rgb(${m.theme.light.map(v => v * 255).join()})`} opacity=".13" />)}
      {[...m.furniture, ...m.walls].map((b, i) => <rect key={i} x={b.x - b.w / 2} y={b.z - b.d / 2} width={b.w} height={b.d} fill={b.low ? m.theme.prop[0] : (id === 'forest' || m.mode === 'survival') && b.w < 1.1 && b.d < 1.1 ? '#3f6b3a' : m.theme.wall[0]} />)}
      <circle cx={m.workshop.station.x} cy={m.workshop.station.z} r="1" fill="#7ddf8a" stroke="#eaffed" strokeWidth=".35" />
      {m.generators.map((g, i) => <circle key={'g' + i} cx={g.x} cy={g.z} r="0.9" fill="#f0b35a" opacity=".85" />)}
      {m.mode === 'survival'
        ? m.survival?.buildSites.map((site, i) => <circle key={'b' + i} cx={site.x} cy={site.z} r="0.7" fill="#7ddf8a" />)
        : <rect x={exitDoor.x - 0.5} y="-3" width="1" height="6" fill="#ff4d5a" />}
    </svg>
  );
}
