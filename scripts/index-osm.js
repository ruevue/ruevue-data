'use strict';
// Convierte el extracto OSM (GeoJSON por líneas, salida de osmium) en el fichero compacto que lee ruevue.
// Uso: node scripts/index-osm.js filtered.geojsonseq ruevue-osm.bin [gares-idf.geojson] [gares-gpe.geojson] [fibre.csv] [sites.csv] [busroutes.opl] [railroutes.opl] [trainrels.opl] [trainstops.opl] [gares-sncf.tsv]
// Categorías: 0 bus, 1 metro, 2 tram, 3 RER, 4 aparcamiento, 5 aparcabicis, 6 alquiler bici, 7 futura estación, 8 antena móvil,
// 9 estación de tren de todos los días (Transilien en Île-de-France; TER y cercanías en el resto, nunca solo TGV o Intercités),
// 10-16 comercios y servicios, 17 funicular de una red de transporte (Lyon F1 y F2, Montmartre…), 20-26 vías. En los nombres de estaciones y paradas: "Nombre\tlíneas\tapertura".
// Formato: "RVOSM1" + uint32 longitud de cabecera + cabecera JSON {built, tiles:{clave:[offset,len,n]}} + teselas gzip.
// Cada tesela (0,5° x 0,5°): uint32 n, uint32 lenNombres, nombres JSON, relleno a 4, float32 lat[n], float32 lon[n], uint32 nombre[n], uint8 cat[n], uint8 extra[n].
const fs = require('fs');
const readline = require('readline');
const zlib = require('zlib');

const [, , IN, OUT, IDFM, GPE, FIBRE, SITES, BUSROUTES, RAILROUTES, TRAINRELS, TRAINSTOPS, SNCF] = process.argv;
const TRAINS = require('./trains');
const busLines = new Map(); // id de nodo de parada → Set de números de línea
const communes = {};
const GPE_TABLE = require('./gpe');
const FUTURES = require('./futures');
const STATS = {}; // recuentos por fuente, para validar el extracto antes de publicarlo
let futureCount = 0, skippedFutures = 0; const futureLog = [], skippedLog = [], futureCities = {}, funicularLog = [];
if (!IN || !OUT) { console.error('Uso: node index-osm.js entrada.geojsonseq salida.bin'); process.exit(1); }

const ROAD = { motorway: 20, trunk: 21, primary: 22, secondary: 23, tertiary: 24 };
const WAS_MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const MINOR = new Set(['residential', 'unclassified', 'service', 'living_street', 'pedestrian']);
const BUSWAY_KEYS = ['busway', 'busway:right', 'busway:left', 'busway:both'];
// 25: voie réservée aux bus. 26: ancien axe principal transformé pour bus et vélos (ex. Rue de Rivoli).
function roadCat(t) {
  if (/^(yes|avalanche_protector)$/.test(t.tunnel || '') || t.covered === 'yes') return 0;
  if (ROAD[t.highway]) return ROAD[t.highway];
  if (t.highway === 'busway') return 25;
  const psv = /designated|yes/.test(t.bus || '') || /designated|yes/.test(t.psv || '');
  if (WAS_MAJOR.has(t['was:highway']) && (t.highway === 'cycleway' || psv)) return 26;
  // Calles de barrio cerradas a los coches pero con bus y bici (ej. Rue de Rivoli en el 4e, Rue Saint-Antoine).
  if (!t.name || t.service === 'parking_aisle' || t.service === 'driveway') return 0;
  const lane = BUSWAY_KEYS.some(k => /^(lane|opposite_lane)$/.test(t[k] || ''));
  const closed = ['access', 'vehicle', 'motor_vehicle', 'motorcar'].some(k => /no|destination|permit|private|delivery/.test(t[k] || ''));
  if (MINOR.has(t.highway) && (lane || ((psv || t.bus === 'designated') && closed))) return 26;
  if (t.highway === 'cycleway' && t.cycleway === 'on_street') return 26;
  return 0;
}
const FOOD = new Set(['supermarket', 'convenience', 'bakery', 'greengrocer', 'butcher', 'deli', 'cheese', 'seafood', 'pastry', 'frozen_food', 'organic']);
const AMENITY = { pharmacy: 12, doctors: 12, clinic: 12, dentist: 12, hospital: 12, restaurant: 13, cafe: 13, fast_food: 13, school: 14, kindergarten: 14, post_office: 15, bank: 15, marketplace: 10 };
const PRIVATE = /^(private|no|customers|permit|delivery|residents)$/;
const tiles = new Map();

function tile(lat, lon) {
  const k = Math.floor(lat * 2) + '_' + Math.floor(lon * 2);
  let t = tiles.get(k);
  if (!t) { t = { lat: [], lon: [], cat: [], ex: [], nm: [], names: new Map([['', 0]]) }; tiles.set(k, t); }
  return t;
}
function cut(s, n) {
  s = String(s || '').trim();
  if (s.length <= n) return s;
  const c = s.slice(0, n - 1), i = c.lastIndexOf(' ');
  return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[\s,;:·–-]+$/, '') + '…';
}
function cutFields(name) {
  const f = String(name || '').split('\t');
  f[0] = cut(f[0], 80);
  if (f[1] && f[1].length > 160) { const L = f[1].split(' · '); while (L.length > 1 && L.join(' · ').length > 160) L.pop(); f[1] = L.join(' · '); }
  return f.join('\t');
}
function add(lat, lon, cat, ex, name) {
  if (!(lat > -90 && lat < 90 && lon > -180 && lon < 180)) return;
  const t = tile(lat, lon);
  name = cutFields(name);
  let i = t.names.get(name);
  if (i === undefined) { i = t.names.size; t.names.set(name, i); }
  t.lat.push(lat); t.lon.push(lon); t.cat.push(cat); t.ex.push(Math.max(0, Math.min(255, ex | 0))); t.nm.push(i);
}
function rings(g) {
  switch (g.type) {
    case 'Point': return [[g.coordinates]];
    case 'LineString': return [g.coordinates];
    case 'MultiLineString': return g.coordinates;
    case 'Polygon': return [g.coordinates[0]];
    case 'MultiPolygon': return g.coordinates.map(p => p[0]);
    default: return [];
  }
}
function centroid(g) {
  const pts = rings(g)[0]; if (!pts || !pts.length) return null;
  let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; }
  return [y / pts.length, x / pts.length];
}
const STEP = 60; // un punto cada 60 m a lo largo de las vías principales
function sampleLine(line, cat, ex, name) {
  if (!line.length) return;
  add(line[0][1], line[0][0], cat, ex, name);
  let since = 0;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1], [x1, y1] = line[i];
    const d = Math.hypot((x1 - x0) * 111320 * Math.cos(y0 * Math.PI / 180), (y1 - y0) * 110540);
    if (!d) continue;
    let pos = STEP - since;
    if (pos > d) { since += d; continue; }
    while (pos <= d) { const f = pos / d; add(y0 + (y1 - y0) * f, x0 + (x1 - x0) * f, cat, ex, name); pos += STEP; }
    since = d - (pos - STEP);
  }
}
function classify(t) {
  const name = t.name || '';
  // Estaciones de metro o tranvía en obras: categoría 7 con «Nombre\tlínea\tapertura\tmodo».
  const cr = t['construction:railway'] || (t.railway === 'construction' && t.construction) || '';
  const cpt = t['construction:public_transport'] || '';
  if (name && (/^(station|halt|tram_stop|stop)$/.test(cr) || /^(station|stop_position|platform)$/.test(cpt))) {
    const tram = /tram/.test(cr) || t.tram === 'yes' || t['construction:tram'] === 'yes' || t.light_rail === 'yes' || t.station === 'light_rail' || t['construction:station'] === 'light_rail';
    const metro = !tram && (t.subway === 'yes' || t.station === 'subway' || t['construction:station'] === 'subway' || t['construction:subway'] === 'yes');
    // Si la etiqueta no dice si es metro o tranvía, el modo se deduce después del proyecto de futures.js.
    const mode = tram ? 'tram' : metro ? 'metro' : '';
    const line = ['line', 'construction:line', 'route_ref', 'construction:route_ref', 'route_ref:tram', 'route_ref:subway']
      .map(k => String(t[k] || '').split(/[;,]/)[0].trim()).find(Boolean) || '';
    return [7, 0, [name, line.replace(/^(T|L|ligne )/i, ''), t.opening_date || '', mode].join('\t'), true];
  }
  if (t.highway === 'bus_stop') {
    const refs = new Set(busLines.get(+t['@id']) || []);
    for (const r of String(t.route_ref || t['route_ref:bus'] || '').split(/[;,]/)) { const x = r.trim(); if (x && x.length <= 6) refs.add(x); }
    const clean = new Set([...refs].map(x => String(x).replace(/:(A|R|AR|ALLER|RETOUR)$/i, '').trim()).filter(Boolean));
    const lines = [...clean].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })).join(' · ');
    return [0, 0, lines ? name + '\t' + lines : name];
  }
  // Funiculares de una red de transporte (Lyon F1 y F2 de TCL, Montmartre de la RATP…): categoría 17, con su línea si la tiene.
  // Los turísticos o históricos, fuera. Antes se descartaban con los trenes y faltaban en el informe (pruebas del 05/12/2026).
  if ((t.railway === 'station' || t.railway === 'halt') && t.station === 'funicular' && name && (t.network || t.operator)
    && t.usage !== 'tourism' && t['railway:preserved'] !== 'yes') return [17, 0, name];
  if ((t.railway === 'station' && (t.station === 'subway' || t.subway === 'yes')) || (t.railway === 'subway_entrance' && name)) return [1, 0, name];
  if ((t.railway === 'station' || t.railway === 'halt') && /\bRER\b/.test(t.network || '')) return [3, 0, name];
  if (t.railway === 'tram_stop' || (t.railway === 'station' && t.station === 'light_rail')) return [2, 0, name];
  // Estaciones de tren: candidatas. En el bucle principal solo se guardan las que tienen una línea de todos los días cerca.
  if ((t.railway === 'station' || t.railway === 'halt') && name && !/^(subway|light_rail|monorail|funicular|miniature)$/.test(t.station || '')
    && t.usage !== 'tourism' && t['railway:preserved'] !== 'yes' && t.tram !== 'yes') return [9, 0, name];
  const priv = PRIVATE.test(t.access || '');
  if (t.amenity === 'parking' && !priv) {
    const kind = { underground: 1, 'multi-storey': 2, street_side: 3, lane: 3, on_kerb: 3, half_on_kerb: 3 }[t.parking] || 0;
    const fee = { yes: 1, no: 2 }[t.fee] || 0;
    return [4, kind | (fee << 2), cut(t.name, 50)];
  }
  if (t.amenity === 'bicycle_parking' && !priv) return [5, parseInt(t.capacity, 10) || 0, ''];
  if (t.amenity === 'bicycle_rental') return [6, 0, name || t.network || t.operator || ''];
  // Lugares del día a día con nombre o marca (Carrefour, Lidl, pharmacie, collège…). El «extra» indica el tipo.
  const label = cut(t.brand || t.name, 60);
  if (t.shop && !/^(vacant|no|disused)$/.test(t.shop) && !t['disused:shop']) {
    const sub = { supermarket: 1, convenience: 2, bakery: 3 }[t.shop] || 0;
    return [FOOD.has(t.shop) ? 10 : 11, sub, sub ? label : ''];
  }
  if (t.amenity === 'marketplace') return [10, 4, label];
  const health = { pharmacy: 1, doctors: 2, hospital: 3, dentist: 4, clinic: 5 }[t.amenity];
  if (health) return [12, health, label];
  if (t.amenity === 'school' || t.amenity === 'kindergarten') {
    const fr = (t['school:FR'] || '').toLowerCase();
    const lvl = t.amenity === 'kindergarten' || /maternelle/.test(fr) ? 1 : /l[eé]mentaire|primaire/.test(fr) ? 2 : /coll[eè]ge/.test(fr) ? 3 : /lyc[eé]e/.test(fr) ? 4 : 5;
    return [14, lvl, cut(t.name, 60)];
  }
  if (t.leisure === 'fitness_centre') return [16, 1, label];
  if (t.leisure === 'sports_centre' && !PRIVATE.test(t.access || '')) return [16, /swimming/.test(t.sport || '') ? 3 : 2, label];
  if (AMENITY[t.amenity] != null) return [AMENITY[t.amenity], 0, ''];
  return null;
}

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const inIdf = (lat, lon) => lat > 48.1 && lat < 49.25 && lon > 1.44 && lon < 3.56;
let idfmLoaded = false;
// Estaciones de RER y tren de IDFM, por celdas de 0,01°: una estación de tren de OpenStreetMap a menos de 400 m de una de ellas
// ya viene de IDFM y se descarta. No se usa un rectángulo de Île-de-France: dejaría fuera Chartres, Dreux o Château-Thierry.
const idfmRail = new Map();
function nearIdfmRail(la, lo, r = 400) {
  const cla = Math.floor(la * 100), clo = Math.floor(lo * 100), R = Math.ceil(r / 700);
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const s of idfmRail.get((cla + i) + ',' + (clo + j)) || []) {
    const dy = (s.lat - la) * 111320, dx = (s.lon - lo) * 111320 * Math.cos(la * Math.PI / 180);
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}
function readGeo(file) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(j) ? j : (j.features || []); }
const pick = (p, keys) => { for (const k of keys) if (p[k] != null && p[k] !== '') return String(p[k]); return ''; };

// Gares et stations du réseau ferré d'Île-de-France (Île-de-France Mobilités, Licence Ouverte 2.0)
function loadIdfm(file) {
  const stations = new Map(), modes = {};
  for (const f of readGeo(file)) {
    const p = f.properties || f.fields || f;
    const g = f.geometry || p.geo_point_2d && { type: 'Point', coordinates: [p.geo_point_2d.lon, p.geo_point_2d.lat] };
    if (!g || g.type !== 'Point') continue;
    const [lon, lat] = g.coordinates;
    const res = pick(p, ['res_com', 'ligne', 'line']).toUpperCase();
    const mode = (pick(p, ['mode']) || res).toUpperCase();
    const cat = /METRO/.test(mode) ? 1 : /RER/.test(mode) ? 3 : /TRAM/.test(mode) ? 2 : /TRAIN|^TER\b/.test(mode) ? 9 : null;
    modes[mode] = (modes[mode] || 0) + 1;
    if (cat == null) continue;
    const name = pick(p, ['nom_gares', 'nom_long', 'nom_zdc', 'nom_iv', 'nom', 'name']);
    const line = (pick(p, ['indice_lig', 'indice']) || res.replace(/^(METRO|RER|TRAMWAY|TRAM|TRAIN|TER|T)\s*/i, '')).replace(/^T(?=\d)/, '').trim();
    if (!name) continue;
    const k = cat + '|' + norm(name);
    const s = stations.get(k) || { cat, name, lat, lon, lines: new Set() };
    if (line) s.lines.add(line);
    stations.set(k, s);
  }
  for (const s of stations.values()) if (s.cat === 3 || s.cat === 9) {
    const k = Math.floor(s.lat * 100) + ',' + Math.floor(s.lon * 100);
    if (!idfmRail.has(k)) idfmRail.set(k, []);
    idfmRail.get(k).push(s);
  }
  for (const s of stations.values()) add(s.lat, s.lon, s.cat, 0, s.name + '\t' + [...s.lines].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })).join(' · '));
  idfmLoaded = stations.size > 50;
  STATS.idfm = stations.size;
  STATS.idfmTrain = [...stations.values()].filter(s => s.cat === 9).length;
  console.log('IDFM:', stations.size, 'estaciones metro/RER/tram/tren; de ellas tren (Transilien):', STATS.idfmTrain, '· modos en el fichero:', JSON.stringify(modes));
  console.log('IDFM, ejemplos de tren:', [...stations.values()].filter(s => s.cat === 9).slice(0, 8).map(s => s.name + ' [' + [...s.lines].join(' · ') + ']').join(' | '));
  if (!idfmLoaded) console.warn('AVISO: el fichero IDFM no tiene el formato esperado; se usa OpenStreetMap para metro, RER y tram en Île-de-France.');
}

// Futuras estaciones del Grand Paris Express (Société des grands projets, Licence Ouverte)
function loadGpe(file) {
  let ok = 0; const missing = [];
  for (const f of readGeo(file)) {
    const p = f.properties || {}, g = f.geometry;
    if (!g || g.type !== 'Point') continue;
    const nameKeys = Object.keys(p).filter(k => /nom|name|gare|libel/i.test(k) && typeof p[k] === 'string');
    const text = norm((nameKeys.length ? nameKeys : Object.keys(p)).map(k => typeof p[k] === 'string' ? p[k] : '').join(' '));
    const hit = GPE_TABLE.find(e => e.re.test(text));
    if (!hit) { missing.push(text); continue; }
    if (hit.skip) continue;
    const display = p[nameKeys[0]] || text;
    add(g.coordinates[1], g.coordinates[0], 7, 0, cut(display, 60) + '\t' + hit.lines + '\t' + hit.open);
    ok++;
  }
  STATS.gpe = ok;
  console.log('GPE:', ok, 'futuras estaciones; sin correspondencia:', missing.length ? missing.join(' | ') : 'ninguna');
}

// Antenas móviles (ARCEP «Mon réseau mobile», Licence Ouverte). extra: bits 0-2 operador, bit 3 4G, bit 4 5G, bit 5 5G 3,5 GHz.
function loadSites(file) {
  const OP = { orange: 1, sfr: 2, bouygues: 3, free: 4 };
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const H = lines[0].split(';'), ix = n => H.indexOf(n);
  const I = { op: ix('nom_op'), la: ix('latitude'), lo: ix('longitude'), g4: ix('site_4g'), g5: ix('site_5g'), g35: ix('site_5g_3500_m_hz') };
  if (I.op < 0 || I.la < 0) throw new Error('cabeceras de antenas inesperadas: ' + lines[0].slice(0, 120));
  let n = 0;
  for (let k = 1; k < lines.length; k++) {
    const c = lines[k].split(';'); if (c.length < H.length - 2) continue;
    const op = OP[(c[I.op] || '').toLowerCase().split(' ')[0]]; if (!op) continue;
    const la = parseFloat((c[I.la] || '').replace(',', '.')), lo = parseFloat((c[I.lo] || '').replace(',', '.'));
    if (!(la > 41 && la < 52)) continue;
    const ex = op | (c[I.g4] === '1' ? 8 : 0) | (c[I.g5] === '1' ? 16 : 0) | (c[I.g35] === '1' ? 32 : 0);
    if (!(ex & 24)) continue;
    add(la, lo, 8, ex, ''); n++;
  }
  STATS.antennas = n;
  console.log('Antenas móviles:', n);
}
// Líneas de metro, tranvía y funicular fuera de Île-de-France (relaciones route=subway/tram/light_rail/funicular en OPL, con sus nodos):
// cada estación toma los números de las líneas cuyas paradas están a pocos metros.
const railStops = new Map(); // celda → [{la, lo, mode, ref}]
const railById = new Map();  // id de nodo → Set de líneas (paradas que son miembros directos)
// Líneas en obras (relaciones con state=construction): sirven para saber a qué línea pertenece cada futura estación.
const futById = new Map();   // id de nodo → Set de líneas en obras
const futStops = new Map();  // celda → [{la, lo, mode, ref}]
const cellKey = (la, lo) => Math.floor(la * 100) + ',' + Math.floor(lo * 100);
let futRels = 0;
// Línea en obras de una futura estación: por pertenencia directa a la relación o por la parada en obras más cercana (≤ 150 m).
function futureLines(la, lo, id) {
  const refs = new Set(futById.get(id) || []);
  if (!refs.size) {
    const cla = Math.floor(la * 100), clo = Math.floor(lo * 100);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of futStops.get((cla + i) + ',' + (clo + j)) || []) {
      const dy = (s.la - la) * 111320, dx = (s.lo - lo) * 111320 * Math.cos(la * Math.PI / 180);
      if (dx * dx + dy * dy <= 150 * 150) refs.add(s.ref);
    }
  }
  return [...refs].map(r => r.replace(/^(T|L|ligne )/i, ''));
}
function loadRailRoutes(file) {
  const dec = v => v.replace(/%([0-9a-fA-F]+)%/g, (m, h) => String.fromCodePoint(parseInt(h, 16)));
  const nodes = new Map(); let rels = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line[0] === 'n') {
      const T = / T(\S+)/.exec(line); if (!T) continue; // solo nodos con etiquetas (paradas, andenes)
      const x = / x(-?[\d.]+)/.exec(line), y = / y(-?[\d.]+)/.exec(line);
      if (x && y) nodes.set(+line.slice(1, line.indexOf(' ')), [+y[1], +x[1]]);
    } else if (line[0] === 'r') {
      const T = / T([^ ]*)/.exec(line), M = / M([^ ]*)/.exec(line); if (!T || !M) continue;
      const tags = {};
      for (const kv of T[1].split(',')) { const i = kv.indexOf('='); if (i > 0) tags[dec(kv.slice(0, i))] = dec(kv.slice(i + 1)); }
      const ref = (tags.ref || '').trim(), mode = tags.route === 'subway' ? 1 : (tags.route === 'tram' || tags.route === 'light_rail') ? 2 : tags.route === 'funicular' ? 17 : 0;
      if (!ref || ref.length > 5 || !mode || /^(disused|abandoned|proposed)/.test(tags.state || '')) continue;
      const building = /^construction/.test(tags.state || '');
      const byId = building ? futById : railById, byCell = building ? futStops : railStops;
      for (const m of M[1].split(',')) {
        if (m[0] !== 'n') continue;
        const id = +m.slice(1, m.indexOf('@')), c = nodes.get(id); if (!c) continue;
        if (!byId.has(id)) byId.set(id, new Set());
        byId.get(id).add(ref);
        const k = cellKey(c[0], c[1]);
        if (!byCell.has(k)) byCell.set(k, []);
        byCell.get(k).push({ la: c[0], lo: c[1], mode, ref });
      }
      if (building) futRels++; else rels++;
    }
  }
  STATS.railRoutes = rels;
  console.log('Líneas de metro y tranvía:', rels, 'relaciones,', railById.size, 'paradas; en obras:', futRels, 'relaciones,', futById.size, 'paradas');
}
function railLines(la, lo, cat, id) {
  const refs = new Set(railById.get(id) || []);
  const R = cat === 2 ? 100 : 150, cla = Math.floor(la * 100), clo = Math.floor(lo * 100);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of railStops.get((cla + i) + ',' + (clo + j)) || []) {
    if (s.mode !== cat) continue;
    const dy = (s.la - la) * 111320, dx = (s.lo - lo) * 111320 * Math.cos(la * Math.PI / 180);
    if (dx * dx + dy * dy <= R * R) refs.add(s.ref);
  }
  return [...refs].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })).join(' · ');
}
// Líneas de bus (relaciones route=bus de OpenStreetMap en formato OPL): «ref» de la línea y nodos miembros (paradas y andenes).
function loadBusRoutes(file) {
  const dec = v => v.replace(/%([0-9a-fA-F]+)%/g, (m, h) => String.fromCodePoint(parseInt(h, 16)));
  let n = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line[0] !== 'r') continue;
    const T = / T([^ ]*)/.exec(line), M = / M([^ ]*)/.exec(line);
    if (!T || !M) continue;
    const tags = {};
    for (const kv of T[1].split(',')) { const i = kv.indexOf('='); if (i > 0) tags[dec(kv.slice(0, i))] = dec(kv.slice(i + 1)); }
    const ref = (tags.ref || '').trim();
    if (!ref || ref.length > 6 || tags.route !== 'bus' || /^(disused|abandoned|proposed)/.test(tags.state || '')) continue;
    for (const m of M[1].split(',')) {
      if (m[0] !== 'n') continue;
      const id = +m.slice(1, m.indexOf('@'));
      if (!busLines.has(id)) busLines.set(id, new Set());
      busLines.get(id).add(ref);
    }
    n++;
  }
  STATS.busRoutes = n;
  console.log('Líneas de bus:', n, 'relaciones,', busLines.size, 'paradas');
}
// Trenes de todos los días (ver scripts/trains.js): paradas de las líneas regionales con sus coordenadas.
// Una estación se guarda si es miembro de una de esas líneas o si tiene una de sus paradas a menos de 400 m
// (las paradas suelen estar en el andén, a unos metros del punto de la estación).
const trainStopById = new Map(); // id de nodo → true si alguna línea es TER de la SNCF
const trainStops = new Map();    // celda → [{la, lo, ter}]
let trainDropped = 0; const trainDroppedLog = [], trainKeptLog = [];
function loadTrains(relsFile, stopsFile) {
  const rels = TRAINS.parseRelations(fs.readFileSync(relsFile, 'utf8'));
  const ids = TRAINS.regionalStopIds(rels);
  for (const [id, ter] of ids) trainStopById.set(id, ter);
  let n = 0;
  if (stopsFile && fs.existsSync(stopsFile)) {
    for (const line of fs.readFileSync(stopsFile, 'utf8').split('\n')) {
      if (line[0] !== 'n') continue;
      const id = +line.slice(1, line.indexOf(' ')), x = / x(-?[\d.]+)/.exec(line), y = / y(-?[\d.]+)/.exec(line);
      if (!x || !y || !ids.has(id)) continue;
      const la = +y[1], lo = +x[1], k = cellKey(la, lo);
      if (!trainStops.has(k)) trainStops.set(k, []);
      trainStops.get(k).push({ la, lo, ter: ids.get(id) });
      n++;
    }
  }
  STATS.trainRels = rels.filter(r => TRAINS.isRegional(r.tags)).length;
  STATS.trainStopsWithCoords = n;
  console.log('Trenes de todos los días:', rels.length, 'relaciones route=train,', STATS.trainRels, 'regionales,', ids.size, 'paradas,', n, 'con coordenadas');
}
// null = ninguna línea de todos los días cerca (estación solo TGV, Intercités, turística o cerrada).
function trainLabel(la, lo, id) {
  if (trainStopById.has(id)) return trainStopById.get(id) ? 'TER' : '';
  const cla = Math.floor(la * 100), clo = Math.floor(lo * 100);
  let found = false, ter = false;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of trainStops.get((cla + i) + ',' + (clo + j)) || []) {
    const dy = (s.la - la) * 111320, dx = (s.lo - lo) * 111320 * Math.cos(la * Math.PI / 180);
    if (dx * dx + dy * dy <= 400 * 400) { found = true; ter = ter || s.ter; }
  }
  return found ? (ter ? 'TER' : '') : null;
}
// Gares SNCF (« Horaires SNCF », SNCF Voyageurs, ODbL; ver scripts/ter-gtfs.js): fuente principal de los trenes de todos
// los días fuera de Île-de-France. OpenStreetMap no tiene las líneas TER de muchas estaciones (Troyes, Carnoules, Gevrey…);
// el horario oficial dice cuántos trenes regionales paran cada día laborable.
// Una estación de OpenStreetMap a menos de 400 m de una estación SNCF (o a menos de 1,5 km con el mismo nombre) la decide
// la SNCF; las demás (Corse, Nice–Digne, que no son de la SNCF) siguen la regla de las líneas de OpenStreetMap.
const TER_MIN = 4; // trenes regionales por día laborable (unos 2 por sentido): por debajo no sirve para ir a trabajar
const sncfCells = new Map(), sncfList = [], sncfNoServiceLog = [];
let sncfLoaded = false;
function loadSncf(file) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const [uic, la, lo, n, other, name] = line.split('\t');
    if (!name || !(+la > -90 && +la < 90 && +lo > -180 && +lo < 180)) continue;
    const s = { uic, la: +la, lo: +lo, n: +n || 0, other: +other || 0, name, osmName: null, osmD: Infinity };
    // Sin ningún tren SNCF (solo autocar): no decide nada; la línea puede ser de otra compañía (Digne, Chemins de fer de Provence).
    if (!s.n && !s.other) continue;
    sncfList.push(s);
    const k = cellKey(s.la, s.lo);
    if (!sncfCells.has(k)) sncfCells.set(k, []);
    sncfCells.get(k).push(s);
  }
  const ter = sncfList.filter(s => s.n >= TER_MIN).length;
  sncfLoaded = ter > (+process.env.SNCF_MIN || 1500); // unas 2400 en diciembre de 2026: si llega casi vacío, se usa solo OpenStreetMap
  STATS.sncfRail = sncfList.length; STATS.sncfTer = ter;
  console.log('Horarios SNCF:', sncfList.length, 'estaciones de tren,', ter, `con ${TER_MIN} trenes regionales o más por día laborable`, sncfLoaded ? '' : '· AVISO: se ignora (demasiado pocas)');
}
// Estación SNCF que corresponde a una estación de OpenStreetMap: la más cercana a menos de 400 m, o una del mismo nombre a menos de 1,5 km.
function sncfMatch(la, lo, name) {
  const cla = Math.floor(la * 100), clo = Math.floor(lo * 100), nm = norm(name);
  let near = null, same = null;
  for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) for (const s of sncfCells.get((cla + i) + ',' + (clo + j)) || []) {
    const dy = (s.la - la) * 111320, dx = (s.lo - lo) * 111320 * Math.cos(la * Math.PI / 180), d = Math.sqrt(dx * dx + dy * dy);
    if (nm && d <= 1500 && norm(s.name) === nm && (!same || d < same.d)) same = { s, d };
    if (d <= 400 && (!near || d < near.d)) near = { s, d };
  }
  return same || near;
}
// Nombre: el de OpenStreetMap si es el mismo con acentos y mayúsculas (« École-Valentin », « Pont-de-Bois »); si no, el de la SNCF.
const prettyName = s => s.osmName || (s.name === s.name.toUpperCase() ? s.name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, m => m.toUpperCase()) : s.name);

// Fibra y cierre del cobre por commune (ANCT «Indicateur France Très Haut Débit», Licence Ouverte 2.0).
function loadFibre(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  const H = lines[0].split(','), ix = n => H.indexOf(n);
  const I = { insee: ix('insee_com'), loc: ix('locaux_arcep'), ftth: ix('locaux_ftth'), tri: ix('trimestre') };
  if (I.insee < 0 || I.loc < 0 || I.ftth < 0) throw new Error('cabeceras de fibra inesperadas: ' + lines[0].slice(0, 120));
  const years = H.map((h, i) => [h, i]).filter(([h]) => /^ferm_cu\d\d$/.test(h)).map(([h, i]) => [2000 + +h.slice(7), i]);
  let quarter = '';
  for (let k = 1; k < lines.length; k++) {
    if (!lines[k]) continue;
    // El nombre de la commune puede llevar comas entre comillas.
    const c = lines[k].match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, ''));
    const insee = c[I.insee]; if (!/^[0-9][0-9AB][0-9]{3}$/.test(insee || '')) continue;
    const e = communes[insee] ||= { l: 0, f: 0, cu: years.map(() => 0) };
    e.l += +c[I.loc] || 0; e.f += +c[I.ftth] || 0;
    years.forEach(([, i], j) => { e.cu[j] += +c[i] || 0; });
    quarter = c[I.tri] || quarter;
  }
  for (const e of Object.values(communes)) {
    const start = years.find((y, j) => e.cu[j] > 0.5)?.[0] || null;
    const end = years.find((y, j) => e.l > 0 && e.cu[j] >= e.l * 0.98)?.[0] || null;
    e.l = Math.round(e.l); e.f = Math.round(e.f); e.cs = start; e.ce = end; delete e.cu;
  }
  communes._q = quarter;
  STATS.communes = Object.keys(communes).length - 1;
  console.log('Fibra:', Object.keys(communes).length - 1, 'communes,', quarter);
}

(async () => {
  // Las fuentes complementarias nunca bloquean la generación: si fallan, se avisa y se continúa.
  if (RAILROUTES && fs.existsSync(RAILROUTES)) { try { loadRailRoutes(RAILROUTES); } catch (e) { console.warn('AVISO líneas de metro y tranvía:', e.message); } }
  if (TRAINRELS && fs.existsSync(TRAINRELS)) { try { loadTrains(TRAINRELS, TRAINSTOPS); } catch (e) { console.warn('AVISO trenes:', e.message); } }
  if (SNCF && fs.existsSync(SNCF)) { try { loadSncf(SNCF); } catch (e) { console.warn('AVISO horarios SNCF:', e.message); } }
  if (BUSROUTES && fs.existsSync(BUSROUTES)) { try { loadBusRoutes(BUSROUTES); } catch (e) { console.warn('AVISO líneas de bus:', e.message); } }
  if (FIBRE && fs.existsSync(FIBRE)) { try { loadFibre(FIBRE); } catch (e) { console.warn('AVISO fibra:', e.message); } }
  if (SITES && fs.existsSync(SITES)) { try { loadSites(SITES); } catch (e) { console.warn('AVISO antenas:', e.message); } }
  if (IDFM && fs.existsSync(IDFM)) { try { loadIdfm(IDFM); } catch (e) { console.warn('AVISO IDFM:', e.message); } }
  if (GPE && fs.existsSync(GPE)) { try { loadGpe(GPE); } catch (e) { console.warn('AVISO GPE:', e.message); } }
  let n = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(IN), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.replace(/^\x1e/, '').trim();
    if (!line) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const t = f.properties || {}, g = f.geometry; if (!g) continue;
    const rc = roadCat(t);
    if (rc && g.type !== 'Point') {
      for (const l of rings(g)) sampleLine(l, rc, parseInt(t.maxspeed, 10) || 0, t.name || t.ref || '');
    } else {
      const c = classify(t); if (!c) continue;
      const p = centroid(g); if (!p) continue;
      if (idfmLoaded && (c[0] === 1 || c[0] === 2) && inIdf(p[0], p[1])) continue;
      if (c[0] === 9 && idfmLoaded && nearIdfmRail(p[0], p[1])) { STATS.trainFromIdfm = (STATS.trainFromIdfm || 0) + 1; continue; }
      if (c[0] === 9 && sncfLoaded) { // la decide el horario SNCF; se guarda su nombre si es el mismo, para escribirlo bien
        const m = sncfMatch(p[0], p[1], c[2]);
        if (m) {
          if (norm(c[2]) === norm(m.s.name) && m.d < m.s.osmD) { m.s.osmName = c[2]; m.s.osmD = m.d; }
          STATS.trainFromSncf = (STATS.trainFromSncf || 0) + 1; continue;
        }
        // Estación de la SNCF sin ningún tren en su horario (línea solo de verano, como Auray–Quiberon, o sin servicio):
        // no tiene trenes de todos los días aunque OpenStreetMap le ponga una línea TER.
        if (/sncf/i.test(t.operator || '')) {
          STATS.sncfNoService = (STATS.sncfNoService || 0) + 1;
          if (sncfNoServiceLog.length < 200) sncfNoServiceLog.push(c[2]);
          continue;
        }
      }
      if (c[0] === 9) { // estación de tren: solo si tiene una línea de todos los días
        const L = trainStops.size || trainStopById.size ? trainLabel(p[0], p[1], t['@type'] === 'node' ? +t['@id'] : -1) : null;
        if (L === null) { trainDropped++; if (trainDroppedLog.length < 300) trainDroppedLog.push(`${p[0].toFixed(4)},${p[1].toFixed(4)} ${c[2]}`); continue; }
        c[2] = L ? c[2] + '\t' + L : c[2];
        STATS.trainStations = (STATS.trainStations || 0) + 1;
        if (inIdf(p[0], p[1])) STATS.trainOsmInIdfBox = (STATS.trainOsmInIdfBox || 0) + 1; // control: deberían ser pocas (Chartres, Dreux…)
        if (trainKeptLog.length < 60) trainKeptLog.push(`${c[2].replace('\t', ' [')}${L ? ']' : ''}`);
      }
      if (c[3]) { // estación en obras
        if (inIdf(p[0], p[1])) continue;
        let [nm, line, od, mode] = c[2].split('\t');
        const inBox = FUTURES.filter(f => p[0] >= f.bbox[0] && p[0] <= f.bbox[2] && p[1] >= f.bbox[1] && p[1] <= f.bbox[3]);
        const cands = mode ? inBox.filter(f => f.mode === mode) : inBox;
        const lines = line ? [line] : futureLines(p[0], p[1], t['@type'] === 'node' ? +t['@id'] : -1);
        const hit = cands.find(f => lines.some(l => l.toLowerCase() === f.line.toLowerCase())) || (!lines.length && cands.length === 1 ? cands[0] : null);
        // Solo proyectos verificados en futures.js: en OSM quedan a veces estaciones ya abiertas marcadas «en obras».
        if (!hit) {
          skippedFutures++;
          if (inBox.length && skippedLog.length < 400) skippedLog.push(`${p[0].toFixed(4)},${p[1].toFixed(4)} ${inBox[0].city} · «${nm}» modo=${mode || '?'} línea=${lines.join('/') || '?'} · ${Object.entries(t).filter(([k]) => /railway|public_transport|line|route|station|subway|tram|construction|ref|operator|network/.test(k)).map(([k, v]) => k + '=' + v).join(' ').slice(0, 300)}`);
          continue;
        }
        mode = hit.mode;
        const oy = /^\d{4}/.test(od) ? +od.slice(0, 4) : 0; // una fecha ya pasada en OSM no se tiene en cuenta
        const open = oy >= new Date().getFullYear() ? String(oy) : hit.open;
        c[2] = [cut(nm, 60), hit.line, open, mode].join('\t');
        futureCount++; futureCities[hit.city + ' ' + hit.mode + ' ' + hit.line] = (futureCities[hit.city + ' ' + hit.mode + ' ' + hit.line] || 0) + 1;
        if (futureLog.length < 300) futureLog.push(`${p[0].toFixed(3)},${p[1].toFixed(3)} ${c[2].replace(/\t/g, ' | ')}`);
      }
      if ((c[0] === 1 || c[0] === 2 || c[0] === 17) && railStops.size && !c[2].includes('\t')) { const L = railLines(p[0], p[1], c[0], +t['@id']); if (L) c[2] = (c[2] || (c[0] === 1 ? 'Station de métro' : 'Arrêt de tram')) + '\t' + L; }
      if (c[0] === 17) { STATS.funicular = (STATS.funicular || 0) + 1; if (funicularLog.length < 80) funicularLog.push(c[2].replace('\t', ' [') + (c[2].includes('\t') ? ']' : '')); }
      add(p[0], p[1], c[0], c[1], c[2]);
    }
    if (++n % 1e6 === 0) console.log(n, 'objetos');
  }
  // Estaciones SNCF con trenes regionales todos los días laborables. En Île-de-France y alrededores (a menos de 1,5 km de una
  // estación de RER o Transilien) manda IDFM: así no aparece « Paris Bercy » ni una gare parisienne como tren de cercanías.
  const sncfFewLog = [];
  if (sncfLoaded) for (const s of sncfList) {
    if (s.n < TER_MIN) { if (s.n > 0) { STATS.sncfFew = (STATS.sncfFew || 0) + 1; if (sncfFewLog.length < 120) sncfFewLog.push(`${s.name} (${s.n})`); } continue; }
    if (idfmLoaded && nearIdfmRail(s.la, s.lo, 1500)) { STATS.sncfNearIdfm = (STATS.sncfNearIdfm || 0) + 1; continue; }
    add(s.la, s.lo, 9, 0, prettyName(s) + '\tTER');
    STATS.trainStations = (STATS.trainStations || 0) + 1;
    STATS.trainSncf = (STATS.trainSncf || 0) + 1;
    if (trainKeptLog.length < 60) trainKeptLog.push(`${prettyName(s)} [TER ${s.n}/j]`);
  }
  const blobs = [], index = {}; let off = 0, total = 0;
  for (const [k, t] of tiles) {
    const N = t.lat.length; total += N;
    const nb = Buffer.from(JSON.stringify([...t.names.keys()]), 'utf8');
    let p = 8 + nb.length; p += (4 - (p % 4)) % 4;
    const buf = Buffer.alloc(p + 14 * N);
    buf.writeUInt32LE(N, 0); buf.writeUInt32LE(nb.length, 4); nb.copy(buf, 8);
    for (let i = 0; i < N; i++) {
      buf.writeFloatLE(t.lat[i], p + 4 * i);
      buf.writeFloatLE(t.lon[i], p + 4 * N + 4 * i);
      buf.writeUInt32LE(t.nm[i], p + 8 * N + 4 * i);
      buf[p + 12 * N + i] = t.cat[i];
      buf[p + 13 * N + i] = t.ex[i];
    }
    const gz = zlib.gzipSync(buf, { level: 9 });
    index[k] = [off, gz.length, N]; off += gz.length; blobs.push(gz);
  }
  STATS.points = total; STATS.tiles = tiles.size; STATS.futures = futureCount;
  // Control de calidad: si una fuente falla o llega casi vacía, no se publica nada y se conserva el extracto anterior.
  const MIN = { points: 9.5e6, tiles: 300, idfm: 700, gpe: 50, communes: 34000, antennas: 100000, busRoutes: 20000, railRoutes: 250 };
  const bad = Object.entries(MIN).filter(([k, v]) => !((STATS[k] || 0) >= v)).map(([k, v]) => `${k}=${STATS[k] || 0} (mínimo ${v})`);
  console.log('Recuentos:', JSON.stringify(STATS));
  if (process.env.STRICT && bad.length) { console.error('ERROR: extracto incompleto, no se publica. ' + bad.join(', ')); process.exit(1); }
  const meta = { sitesQuarter: (process.env.SITES_Q || '').replace('_', ' ') || null, fibreQuarter: communes._q || null, healthV: 2, stats: STATS };
  const header = Buffer.from(JSON.stringify({ v: 1, built: new Date().toISOString(), licence: 'ODbL 1.0 — © les contributeurs OpenStreetMap; horaires SNCF Voyageurs (ODbL)', tiles: index, communes, meta }), 'utf8');
  const pre = Buffer.alloc(10); pre.write('RVOSM1', 0, 'latin1'); pre.writeUInt32LE(header.length, 6);
  fs.writeFileSync(OUT, Buffer.concat([pre, header, ...blobs]));
  console.log('Estaciones de tren guardadas fuera de Île-de-France:', STATS.trainStations || 0, `(SNCF ${STATS.trainSncf || 0}, OpenStreetMap ${(STATS.trainStations || 0) - (STATS.trainSncf || 0)})`, '· OpenStreetMap descartadas (sin línea de todos los días):', trainDropped);
  console.log(`  SNCF con menos de ${TER_MIN} trenes regionales al día (no se guardan):`, sncfFewLog.join(' | '));
  console.log('  SNCF según OpenStreetMap pero sin trenes en el horario (no se guardan):', sncfNoServiceLog.join(' | '));
  console.log('  ejemplos guardadas:', trainKeptLog.join(' | '));
  for (const l of trainDroppedLog) console.log('  tren descartada:', l);
  console.log('Funiculares:', STATS.funicular || 0, '·', funicularLog.join(' | '));
  console.log('Estaciones en obras fuera de Île-de-France:', futureCount, '· descartadas por no corresponder a un proyecto verificado:', skippedFutures);
  for (const l of [...new Set(futureLog)].sort()) console.log('  obra:', l);
  console.log('Estaciones en obras por proyecto:', JSON.stringify(futureCities));
  // Descartadas dentro de una ciudad con proyecto: sirven para ajustar futures.js si una línea no aparece.
  for (const l of [...new Set(skippedLog)].sort()) console.log('  descartada:', l);
  fs.writeFileSync(OUT + '.stats.json', JSON.stringify({ built: new Date().toISOString(), ...meta }, null, 1));
  console.log(`Listo: ${total} puntos en ${tiles.size} teselas, ${(off / 1e6).toFixed(1)} MB`);
})();
