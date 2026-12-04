// Data layer: PokéAPI access, caching (memory + IndexedDB), names, type chart.

export const API = 'https://pokeapi.co/api/v2/';
export const SPR = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';
export const FALLBACK_MAX = 1025;

export const GENS = [
  { label: 'I', lo: 1, hi: 151 },
  { label: 'II', lo: 152, hi: 251 },
  { label: 'III', lo: 252, hi: 386 },
  { label: 'IV', lo: 387, hi: 493 },
  { label: 'V', lo: 494, hi: 649 },
  { label: 'VI', lo: 650, hi: 721 },
  { label: 'VII', lo: 722, hi: 809 },
  { label: 'VIII', lo: 810, hi: 905 },
  { label: 'IX', lo: 906, hi: Infinity },
];

export const TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground',
  'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];

export const TYPE_COLORS = {
  normal: '#a8a77a', fire: '#ee8130', water: '#6390f0', electric: '#e8bf1a', grass: '#62b83c',
  ice: '#6fc9c5', fighting: '#c22e28', poison: '#a33ea1', ground: '#d4ad4f', flying: '#8f7ce0',
  psychic: '#f95587', bug: '#93a815', rock: '#b6a136', ghost: '#735797', dragon: '#6f35fc',
  dark: '#705746', steel: '#9a9ab8', fairy: '#d685ad',
};

// attacking type -> defending type -> multiplier (only non-1× entries)
const CHART = {
  normal: { rock: .5, ghost: 0, steel: .5 },
  fire: { fire: .5, water: .5, grass: 2, ice: 2, bug: 2, rock: .5, dragon: .5, steel: 2 },
  water: { fire: 2, water: .5, grass: .5, ground: 2, rock: 2, dragon: .5 },
  electric: { water: 2, electric: .5, grass: .5, ground: 0, flying: 2, dragon: .5 },
  grass: { fire: .5, water: 2, grass: .5, poison: .5, ground: 2, flying: .5, bug: .5, rock: 2, dragon: .5, steel: .5 },
  ice: { fire: .5, water: .5, grass: 2, ice: .5, ground: 2, flying: 2, dragon: 2, steel: .5 },
  fighting: { normal: 2, ice: 2, poison: .5, flying: .5, psychic: .5, bug: .5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: .5 },
  poison: { grass: 2, poison: .5, ground: .5, rock: .5, ghost: .5, steel: 0, fairy: 2 },
  ground: { fire: 2, electric: 2, grass: .5, poison: 2, flying: 0, bug: .5, rock: 2, steel: 2 },
  flying: { electric: .5, grass: 2, fighting: 2, bug: 2, rock: .5, steel: .5 },
  psychic: { fighting: 2, poison: 2, psychic: .5, dark: 0, steel: .5 },
  bug: { fire: .5, grass: 2, fighting: .5, poison: .5, flying: .5, psychic: 2, ghost: .5, dark: 2, steel: .5, fairy: .5 },
  rock: { fire: 2, ice: 2, fighting: .5, ground: .5, flying: 2, bug: 2, steel: .5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: .5 },
  dragon: { dragon: 2, steel: .5, fairy: 0 },
  dark: { fighting: .5, psychic: 2, ghost: 2, dark: .5, fairy: .5 },
  steel: { fire: .5, water: .5, electric: .5, ice: 2, rock: 2, steel: .5, fairy: 2 },
  fairy: { fire: .5, fighting: 2, poison: .5, dragon: 2, dark: 2, steel: .5 },
};

/** Damage multiplier of every attacking type against a defending type combo. */
export function defenses(defTypes) {
  const out = {};
  for (const atk of TYPES) out[atk] = defTypes.reduce((m, d) => m * (CHART[atk][d] ?? 1), 1);
  return out;
}

// ---------- names ----------
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
export const pretty = (slug = '') => slug.split('-').map(cap).join(' ');

const SPECIAL = {
  'nidoran-f': 'Nidoran♀', 'nidoran-m': 'Nidoran♂', 'mr-mime': 'Mr. Mime', 'mime-jr': 'Mime Jr.',
  'mr-rime': 'Mr. Rime', farfetchd: "Farfetch'd", sirfetchd: "Sirfetch'd", 'type-null': 'Type: Null',
  flabebe: 'Flabébé', 'ho-oh': 'Ho-Oh', 'porygon-z': 'Porygon-Z', 'jangmo-o': 'Jangmo-o',
  'hakamo-o': 'Hakamo-o', 'kommo-o': 'Kommo-o', 'wo-chien': 'Wo-Chien', 'chien-pao': 'Chien-Pao',
  'ting-lu': 'Ting-Lu', 'chi-yu': 'Chi-Yu',
};
export const displayName = (slug) => SPECIAL[slug] || pretty(slug);

export const idFromUrl = (u) => +u.split('/').filter(Boolean).pop();

// ---------- tiny IndexedDB key/value store ----------
const idb = (() => {
  let dbp;
  const open = () => dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('pokedex', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => res(req?.result);
      tx.onerror = () => rej(tx.error);
    });
  };
  return {
    get: (k) => run('readonly', (s) => s.get(k)).catch(() => undefined),
    set: (k, v) => run('readwrite', (s) => s.put(v, k)).catch(() => {}),
    clear: () => run('readwrite', (s) => s.clear()).catch(() => {}),
  };
})();

async function api(path) {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// ---------- species index ----------
export async function loadIndex() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem('dex-index') || 'null'); } catch {}
  if (cached && Date.now() - cached.t < 7 * 864e5) return cached.list;
  try {
    const d = await api('pokemon-species?limit=2000');
    const list = d.results.map((r) => ({ id: idFromUrl(r.url), slug: r.name })).sort((a, b) => a.id - b.id);
    try { localStorage.setItem('dex-index', JSON.stringify({ t: Date.now(), list })); } catch {}
    return list;
  } catch (e) {
    if (cached) return cached.list;
    // Offline on first run: number-only list, names fill in as entries load.
    return Array.from({ length: FALLBACK_MAX }, (_, i) => ({ id: i + 1, slug: '' }));
  }
}

// ---------- entries ----------
const ENTRY_V = 2;
const mem = new Map();
const inflight = new Map();

const cleanText = (t) => t
  .replace(/­\s*/g, '')
  .replace(/[\f\n\r\u000c]/g, ' ')
  .replace(/\s+/g, ' ')
  .replace(/POKéMON/g, 'Pokémon')
  .replace(/POKé BALL/g, 'Poké Ball')
  .trim();

function flavors(species) {
  const byText = new Map();
  for (const f of species.flavor_text_entries) {
    if (f.language.name !== 'en') continue;
    const text = cleanText(f.flavor_text);
    const key = text.toLowerCase();
    const ver = pretty(f.version.name);
    if (byText.has(key)) byText.get(key).versions.push(ver);
    else byText.set(key, { text, versions: [ver] });
  }
  return [...byText.values()].map((v) => ({ text: v.text, version: v.versions.join(' / ') }));
}

function evoCond(details) {
  if (!details?.length) return '';
  const d = details.find((x) => x.item) || details.find((x) => x.min_level) || details[0];
  const t = d.trigger?.name;
  const p = [];
  if (t === 'level-up') {
    if (d.min_level) p.push(`Lv. ${d.min_level}`);
    else if (d.min_happiness) p.push('Friendship');
    else if (d.min_affection) p.push('Affection');
    else if (d.known_move_type) p.push(`${pretty(d.known_move_type.name)} move`);
    else if (d.known_move) p.push(`Knows ${pretty(d.known_move.name)}`);
    else if (d.location) p.push('Special place');
    else if (d.min_beauty) p.push('Beauty');
    else p.push('Level up');
    if (d.held_item) p.push(`+ ${pretty(d.held_item.name)}`);
    if (d.time_of_day) p.push(`(${d.time_of_day})`);
    if (d.gender === 1) p.push('♀');
    if (d.gender === 2) p.push('♂');
  } else if (t === 'use-item' && d.item) {
    p.push(pretty(d.item.name));
  } else if (t === 'trade') {
    p.push('Trade');
    if (d.held_item) p.push(`+ ${pretty(d.held_item.name)}`);
  } else {
    p.push(pretty(t || 'special'));
  }
  return p.join(' ');
}

async function getChain(chainId) {
  const k = 'c' + chainId;
  if (mem.has(k)) return mem.get(k);
  let c = await idb.get(k);
  if (!c) {
    const d = await api(`evolution-chain/${chainId}`);
    const walk = (n) => ({ id: idFromUrl(n.species.url), slug: n.species.name, cond: evoCond(n.evolution_details), to: n.evolves_to.map(walk) });
    c = walk(d.chain);
    idb.set(k, c);
  }
  mem.set(k, c);
  return c;
}

async function buildEntry(id) {
  const [p, s] = await Promise.all([api(`pokemon/${id}`), api(`pokemon-species/${id}`)]);
  let evo = null;
  if (s.evolution_chain?.url) {
    try { evo = await getChain(idFromUrl(s.evolution_chain.url)); } catch {}
  }
  const en = (arr) => arr?.find((x) => x.language.name === 'en');
  return {
    v: ENTRY_V,
    id,
    slug: s.name,
    name: en(s.names)?.name || displayName(s.name),
    genus: en(s.genera)?.genus || '',
    types: [...p.types].sort((a, b) => a.slot - b.slot).map((t) => t.type.name),
    height: p.height,
    weight: p.weight,
    abilities: p.abilities.map((a) => ({ name: pretty(a.ability.name), hidden: a.is_hidden })),
    stats: p.stats.map((x) => ({ key: x.stat.name, base: x.base_stat })),
    flavors: flavors(s),
    genderRate: s.gender_rate,
    captureRate: s.capture_rate,
    eggGroups: s.egg_groups.map((e) => pretty(e.name)),
    generation: (s.generation?.name || '').split('-')[1]?.toUpperCase() || '?',
    habitat: s.habitat ? pretty(s.habitat.name) : '',
    legendary: s.is_legendary,
    mythical: s.is_mythical,
    cry: p.cries?.latest || p.cries?.legacy || '',
    evo,
  };
}

/** Full entry for a species id, cached in memory and IndexedDB. */
export function getEntry(id) {
  if (mem.has(id)) return Promise.resolve(mem.get(id));
  if (inflight.has(id)) return inflight.get(id);
  const p = (async () => {
    const cached = await idb.get('e' + id);
    if (cached?.v === ENTRY_V) { mem.set(id, cached); return cached; }
    const e = await buildEntry(id);
    mem.set(id, e);
    idb.set('e' + id, e);
    return e;
  })().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

export async function clearCache() {
  mem.clear();
  await idb.clear();
  try { localStorage.removeItem('dex-index'); } catch {}
  if (self.caches) {
    for (const k of await caches.keys()) if (k.startsWith('dex-media')) await caches.delete(k);
  }
}
