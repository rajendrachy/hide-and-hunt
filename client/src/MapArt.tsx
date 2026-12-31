import { MAPS, MapId, exitDoor, worldTreesNear } from '../../shared/map';
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export default function MapArt({ id }: { id: MapId }) {
  const m = MAPS[id];
  const bounds = m.bounds ?? { minX: -37, maxX: 32, minZ: -25, maxZ: 25 };
  const pad = m.bounds ? 6 : 0;
  const viewBox = `${bounds.minX - pad} ${bounds.minZ - pad} ${bounds.maxX - bounds.minX + pad * 2} ${bounds.maxZ - bounds.minZ + pad * 2}`;
  const trees = m.unbounded && m.survival ? worldTreesNear(m.survival.spawn.x, m.survival.spawn.z, m) : [];
  return (
    <svg viewBox={viewBox} className="mapart" style={{ background: hex(m.theme.sky) }}>
      <rect x={bounds.minX} y={bounds.minZ} width={bounds.maxX - bounds.minX} height={bounds.maxZ - bounds.minZ} fill={m.theme.floor[1]} />
      {m.city?.roads.map((road, i) => <rect key={`road-${i}`} x={road.x - road.w / 2} y={road.z - road.d / 2} width={road.w} height={road.d} fill={id === 'ghodsuwa_gaun' ? '#8b6d46' : '#505655'} />)}
      {m.lamps.map((l, i) => <circle key={i} cx={l.x} cy={l.z} r="5" fill={`rgb(${m.theme.light.map(v => v * 255).join()})`} opacity=".13" />)}
      {[...m.furniture, ...m.walls].map((b, i) => <rect key={i} x={b.x - b.w / 2} y={b.z - b.d / 2} width={b.w} height={b.d} fill={b.low ? m.theme.prop[0] : (id === 'forest' || m.mode === 'survival') && b.w < 1.1 && b.d < 1.1 ? '#3f6b3a' : m.theme.wall[0]} />)}
      <circle cx={m.workshop.station.x} cy={m.workshop.station.z} r="1" fill="#7ddf8a" stroke="#eaffed" strokeWidth=".35" />
      {m.generators.map((g, i) => <circle key={'g' + i} cx={g.x} cy={g.z} r="0.9" fill="#f0b35a" opacity=".85" />)}
      {m.mode === 'survival'
        ? m.survival?.buildSites.map((site, i) => <circle key={'b' + i} cx={site.x} cy={site.z} r="0.7" fill="#7ddf8a" />)
        : <rect x={exitDoor.x - 0.5} y="-3" width="1" height="6" fill="#ff4d5a" />}
      {m.city?.districts.map((district, i) => (
        <g key={`district-${i}`}>
          <circle cx={district.x} cy={district.z} r={district.radius} fill="none" stroke="#f0c77a" strokeWidth=".18" strokeDasharray=".6 .45" opacity=".58" />
          <text x={district.x} y={district.z - district.radius + 1} textAnchor="middle" fill="#fff1ce" fontSize="1.25" paintOrder="stroke" stroke="#29231d" strokeWidth=".16">{district.name}</text>
        </g>
      ))}
      {m.city?.landmarks.map((landmark, i) => (
        <g key={`landmark-${i}`}>
          <circle cx={landmark.x} cy={landmark.z} r="2.2" fill={landmark.kind === 'market' ? '#ffd34d' : '#f29b62'} stroke="#fff1ce" strokeWidth=".7" />
          <text x={landmark.x} y={landmark.z - 3} textAnchor="middle" fill="#fff1ce" fontSize="2.2" paintOrder="stroke" stroke="#29231d" strokeWidth=".4">{landmark.name}</text>
        </g>
      ))}
      {trees.map((tree, i) => <circle key={`tree-${i}`} cx={tree.x} cy={tree.z} r=".65" fill="#315c37" stroke="#71924c" strokeWidth=".18" />)}
    </svg>
  );
}
