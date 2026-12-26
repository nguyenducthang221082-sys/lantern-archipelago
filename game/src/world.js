// Lantern Archipelago — world data and seeded generation.
// Five islands on one big sea: a floating market, a bamboo forest, a snow
// peak, a sand isle and the lantern island that only truly wakes at night.
// Everything is generated from a fixed seed so every visit (and every
// screenshot) shows the same archipelago.

export const WORLD = { w: 3600, h: 2400 };

export const ISLANDS = [
  { id: 'market',  name: 'Floating Market', x: 620,  y: 1500, rx: 430, ry: 300, biome: 'market',
    sand: '#f2d492', land: '#7ec850', deep: '#57a83e', accent: '#e2543e' },
  { id: 'bamboo',  name: 'Bamboo Forest',   x: 1250, y: 620,  rx: 470, ry: 330, biome: 'bamboo',
    sand: '#eed9a0', land: '#4fae5f', deep: '#2f7d46', accent: '#1d5c38' },
  { id: 'snow',    name: 'Snowpeak Isle',   x: 2450, y: 560,  rx: 500, ry: 340, biome: 'snow',
    sand: '#e8eef2', land: '#cfe3ee', deep: '#9fc3d8', accent: '#3e6e8e' },
  { id: 'sand',    name: 'Amber Sand Isle', x: 2950, y: 1550, rx: 460, ry: 320, biome: 'sand',
    sand: '#f6cf8b', land: '#eebd72', deep: '#dda34e', accent: '#b06a2c' },
  { id: 'lantern', name: 'Lantern Island',  x: 1750, y: 1750, rx: 520, ry: 350, biome: 'lantern',
    sand: '#f0d9a8', land: '#5f9e6e', deep: '#3c7350', accent: '#ffb03a' },
];

// The golden route the ferry cats sail, drawn as a dotted line on the sea
// and on the minimap: market -> bamboo -> snow -> sand -> lantern -> home.
export const ROUTE = [
  [620, 1500], [900, 1080], [1250, 620], [1850, 520], [2450, 560],
  [2850, 1050], [2950, 1550], [2350, 1800], [1750, 1750], [1150, 1680], [620, 1500],
];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function islandAt(x, y) {
  for (const isl of ISLANDS) {
    const dx = (x - isl.x) / isl.rx, dy = (y - isl.y) / isl.ry;
    if (dx * dx + dy * dy < 0.86) return isl;
  }
  return null;
}

export function shoreDist(x, y) {
  let best = 1e9;
  for (const isl of ISLANDS) {
    const dx = (x - isl.x) / isl.rx, dy = (y - isl.y) / isl.ry;
    best = Math.min(best, Math.sqrt(dx * dx + dy * dy));
  }
  return best;
}

function scatterOnIsland(rng, isl, count, margin = 0.78) {
  const pts = [];
  let guard = 0;
  while (pts.length < count && guard++ < count * 40) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * margin;
    const x = isl.x + Math.cos(a) * isl.rx * r;
    const y = isl.y + Math.sin(a) * isl.ry * r;
    if (pts.every(p => (p.x - x) ** 2 + (p.y - y) ** 2 > 52 * 52)) pts.push({ x, y, s: 0.75 + rng() * 0.7, v: rng() });
  }
  return pts;
}

// Build every prop once: trees per biome, houses, market stalls, lantern
// poles, rocks, flowers, docks, the great beacon and the collectables.
export function buildWorld() {
  const rng = mulberry32(20261226);
  const props = [];
  for (const isl of ISLANDS) {
    const treeKind = { market: 'palm', bamboo: 'bamboo', snow: 'pine', sand: 'palm', lantern: 'willow' }[isl.biome];
    const treeCount = { market: 16, bamboo: 36, snow: 34, sand: 12, lantern: 26 }[isl.biome];
    for (const p of scatterOnIsland(rng, isl, treeCount)) props.push({ kind: treeKind, ...p, isl: isl.id });
    for (const p of scatterOnIsland(rng, isl, isl.biome === 'snow' ? 14 : 9)) props.push({ kind: 'rock', ...p, isl: isl.id });
    if (isl.biome !== 'snow' && isl.biome !== 'sand')
      for (const p of scatterOnIsland(rng, isl, 26)) props.push({ kind: 'flower', ...p, isl: isl.id });
    if (isl.biome === 'sand')
      for (const p of scatterOnIsland(rng, isl, 16)) props.push({ kind: 'cactus', ...p, isl: isl.id });
    if (isl.biome === 'snow')
      for (const p of scatterOnIsland(rng, isl, 10, 0.5)) props.push({ kind: 'snowman', ...p, isl: isl.id });
  }
  // Houses: a village on the market island, cabins on snow, homes on lantern.
  const houseSpots = [
    ['market', -180, -90, '#e2543e'], ['market', -60, -140, '#2e8b9a'], ['market', 90, -110, '#e8a13a'],
    ['market', 190, -40, '#7a4fa3'], ['market', -140, 60, '#3e9e5f'], ['market', 40, 90, '#d96c9e'],
    ['snow', -160, 60, '#8a5a3b'], ['snow', 150, 90, '#5b7d99'], ['snow', 30, 150, '#a34a3e'],
    ['lantern', -220, -60, '#c94f38'], ['lantern', 230, -80, '#2e8b9a'], ['lantern', -90, 130, '#e8a13a'],
    ['bamboo', -40, 120, '#4a7d4f'], ['sand', -120, -40, '#c98a4b'],
  ];
  for (const [id, dx, dy, roof] of houseSpots) {
    const isl = ISLANDS.find(i => i.id === id);
    props.push({ kind: 'house', x: isl.x + dx, y: isl.y + dy, s: 1, v: rng(), roof, isl: id });
  }
  // Market stalls with striped awnings around the market plaza.
  const market = ISLANDS[0];
  const awnings = ['#e2543e', '#2e8b9a', '#e8a13a', '#7a4fa3', '#3e9e5f', '#d96c9e', '#e2543e', '#2e8b9a'];
  awnings.forEach((c, i) => {
    const a = (i / awnings.length) * Math.PI * 2 + 0.4;
    props.push({ kind: 'stall', x: market.x + Math.cos(a) * 150, y: market.y + Math.sin(a) * 105, s: 1, v: rng(), roof: c, isl: 'market' });
  });
  // Lantern poles: a ring on Lantern Island, a path on every other island.
  const lanternIsl = ISLANDS[4];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    props.push({ kind: 'lanternPole', x: lanternIsl.x + Math.cos(a) * 360, y: lanternIsl.y + Math.sin(a) * 235, s: 1, v: rng(), isl: 'lantern' });
  }
  for (const isl of ISLANDS.slice(0, 4))
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + isl.x;
      props.push({ kind: 'lanternPole', x: isl.x + Math.cos(a) * isl.rx * 0.62, y: isl.y + Math.sin(a) * isl.ry * 0.62, s: 0.9, v: rng(), isl: isl.id });
    }
  // Docks pointing out to sea, one per island, and the great beacon.
  for (const isl of ISLANDS) {
    const a = Math.atan2(1200 - isl.y, 1800 - isl.x);
    props.push({ kind: 'dock', x: isl.x + Math.cos(a) * isl.rx * 0.95, y: isl.y + Math.sin(a) * isl.ry * 0.95, s: 1, v: a, isl: isl.id });
  }
  props.push({ kind: 'beacon', x: lanternIsl.x, y: lanternIsl.y - 40, s: 1, v: 0, isl: 'lantern' });
  props.push({ kind: 'peak', x: 2450, y: 470, s: 1, v: 0, isl: 'snow' });
  props.push({ kind: 'dune', x: 3050, y: 1450, s: 1, v: 0, isl: 'sand' });
  props.push({ kind: 'dune', x: 2820, y: 1680, s: 0.7, v: 0, isl: 'sand' });
  props.sort((a, b) => a.y - b.y);

  // Twelve lost lanterns to gather, spread over all five islands and sea.
  const lanternSpots = [
    [430, 1330], [820, 1620], [1030, 520], [1420, 760], [1250, 420], [2200, 430],
    [2680, 700], [2450, 800], [2780, 1400], [3120, 1700], [1500, 1600], [1980, 1900],
  ];
  const lanterns = lanternSpots.map(([x, y], i) => ({ id: i, x, y, taken: false, bob: rng() * 6.28 }));

  // Fishing ripples on open water between the islands.
  const fishSpots = [
    [950, 1150], [1550, 900], [2100, 1150], [2600, 1150], [1200, 1900], [2250, 2050], [700, 900], [3200, 1000],
  ].map(([x, y], i) => ({ id: i, x, y, phase: rng() * 6.28, cooldown: 0 }));

  // Cat villagers with names, home islands and coat colours.
  const villagers = [
    { name: 'Miso',   isl: 'market',  coat: '#f2a541', x: 560, y: 1430 },
    { name: 'Pepper', isl: 'market',  coat: '#4a4a55', x: 700, y: 1560 },
    { name: 'Bamboo', isl: 'bamboo',  coat: '#e8e3d8', x: 1180, y: 680 },
    { name: 'Yuki',   isl: 'snow',    coat: '#ffffff', x: 2380, y: 640 },
    { name: 'Sahara', isl: 'sand',    coat: '#d98e4a', x: 2900, y: 1500 },
    { name: 'Ember',  isl: 'lantern', coat: '#b5542c', x: 1660, y: 1820 },
    { name: 'Noodle', isl: 'lantern', coat: '#8a8fa3', x: 1860, y: 1660 },
  ].map(v => ({ ...v, tx: v.x, ty: v.y, wait: rng() * 3, dir: 1, walk: rng() * 6.28 }));

  return { props, lanterns, fishSpots, villagers };
}

export const QUESTS = [
  { title: 'Quest 1 · The Lost Lanterns', goal: 5,
    text: 'Gather 5 lost lanterns scattered over the islands. Follow the golden route!' },
  { title: 'Quest 2 · Supper for the Festival', goal: 3,
    text: 'Catch 3 fish at the rippling spots on open water. Sail close, press E.' },
  { title: 'Quest 3 · Home Before the Storm', goal: 1,
    text: 'Bring Pip the mouse to the great beacon on Lantern Island before the storm!' },
];
