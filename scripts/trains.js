'use strict';
// Trenes de todos los días (TER, cercanías, tram-train, Léman Express…) a partir de las relaciones route=train de OpenStreetMap.
// Decisión del 03/12/2026: el informe solo muestra estaciones donde se puede coger un tren para ir a trabajar a diario.
// Las líneas TGV, Intercités, internacionales, nocturnas o turísticas no cuentan.
//
// Uso como script: node scripts/trains.js trainrels.opl > trainstop-ids.txt
// (escribe, una por línea, las paradas «nNNN» de las líneas regionales, para extraerlas con «osmium getid»).

const fs = require('fs');

// Servicio declarado en la relación (etiqueta service=*).
const SERVICE_REGIONAL = /^(regional|commuter|suburban|local)$/;
const SERVICE_EXCLUDED = /^(high_speed|long_distance|night|tourism|car_shuttle|international|car)$/;
// Nombres comerciales de larga distancia: nunca cuentan, aunque falte service=*.
// (Sin abreviaturas cortas como «EC» o «EN»: chocarían con nombres como «Saint-Germain-en-Laye».)
const LONG_DISTANCE = /\b(tgv|inoui|ouigo|intercit[ée]s?|eurostar|thalys|lyria|ice|frecciarossa|trenitalia|renfe|nightjet|euronight|eurocity)\b/i;
// Redes regionales francesas y vecinas (marcas TER de cada región, cercanías, tram-train).
const REGIONAL_NAME = /\bter\b|transilien|l[ée]man express|r[ée]mi\b|\blio\b|\bzou\b|nomad|\bfluo\b|breizhgo|al[ée]op|mobigo|chemins de fer de (la )?(corse|provence)|\bcfc\b|train des pignes|tram[- ]?train|\brer\b|r[ée]gional/i;
// Marcas TER de la SNCF: la estación se etiqueta «TER». Las demás (Léman Express, CFC…) se muestran sin etiqueta.
const SNCF_TER = /\bter\b|r[ée]mi\b|\blio\b|\bzou\b|nomad|\bfluo\b|breizhgo|al[ée]op|mobigo/i;

const dec = v => v.replace(/%([0-9a-fA-F]+)%/g, (m, h) => String.fromCodePoint(parseInt(h, 16)));

// Relaciones en formato OPL: «rID … Tclave=valor,… Mn1@rol,w2@rol,…».
function parseRelations(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (line[0] !== 'r') continue;
    const T = / T([^ ]*)/.exec(line), M = / M([^ ]*)/.exec(line);
    if (!T || !M) continue;
    const tags = {};
    for (const kv of T[1].split(',')) { const i = kv.indexOf('='); if (i > 0) tags[dec(kv.slice(0, i))] = dec(kv.slice(i + 1)); }
    const members = [];
    for (const m of M[1].split(',')) {
      const at = m.indexOf('@'); if (at < 2) continue;
      members.push({ type: m[0], id: +m.slice(1, at), role: dec(m.slice(at + 1)) });
    }
    out.push({ id: +line.slice(1, line.indexOf(' ')), tags, members });
  }
  return out;
}

// ¿Es una línea que se puede coger a diario para ir a trabajar?
function isRegional(tags) {
  if (tags.route !== 'train') return false;
  if (/^(disused|abandoned|proposed|construction|razed)/.test(tags.state || '')) return false;
  if (tags.tourism === 'yes') return false;
  const svc = String(tags.service || '').toLowerCase();
  if (SERVICE_EXCLUDED.test(svc)) return false;
  const txt = [tags.network, tags.name, tags.operator, tags.brand, tags.ref].filter(Boolean).join(' ');
  if (LONG_DISTANCE.test(txt)) return false;
  if (SERVICE_REGIONAL.test(svc)) return true;
  return REGIONAL_NAME.test(txt);
}
const isSncfTer = tags => SNCF_TER.test([tags.network, tags.name, tags.operator, tags.brand].filter(Boolean).join(' '));
// Chemins de fer de Provence (Nice–Digne): van en la red «Zou !» de la Región, pero no son TER de la SNCF (billete y
// horarios propios). En Niza salían como «Train Gambetta (TER)»; ahora como «Train Gambetta (ligne Nice–Digne)».
const PROVENCE = /chemins de fer de provence|train des pignes/i;
const stopLabel = tags => { const txt = [tags.network, tags.name, tags.operator, tags.brand].filter(Boolean).join(' ');
  return PROVENCE.test(txt) ? 'Nice–Digne' : SNCF_TER.test(txt) ? 'TER' : ''; };

// Nodos miembro de las líneas regionales (paradas y andenes): id → etiqueta de la estación («TER», «Nice–Digne» o '').
function regionalStopIds(relations) {
  const ids = new Map();
  for (const r of relations) {
    if (!isRegional(r.tags)) continue;
    const label = stopLabel(r.tags);
    for (const m of r.members) if (m.type === 'n') ids.set(m.id, ids.get(m.id) || label);
  }
  return ids;
}

module.exports = { parseRelations, isRegional, isSncfTer, stopLabel, regionalStopIds };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error('Uso: node scripts/trains.js trainrels.opl > trainstop-ids.txt'); process.exit(1); }
  const rels = parseRelations(fs.readFileSync(file, 'utf8'));
  const ids = regionalStopIds(rels);
  const regional = rels.filter(r => isRegional(r.tags)).length;
  console.error(`Líneas de tren: ${rels.length} relaciones, ${regional} de todos los días, ${ids.size} paradas`);
  process.stdout.write([...ids.keys()].map(id => 'n' + id).join('\n') + '\n');
}
