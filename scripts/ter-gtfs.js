'use strict';
// Gares desservies par des trains régionaux (TER) en semaine, d'après les horaires théoriques SNCF
// (GTFS national « Horaires SNCF », licence ODbL). Compte les trains qui s'y arrêtent un jour ouvrable
// (maximum sur les mardis et jeudis des deux mois à venir, pour ne pas tomber sur une période de travaux).
// Uso: node scripts/ter-gtfs.js <dossier gtfs dézippé> [--diag] > ter-gares.tsv
// Sortie: une ligne par gare ferroviaire SNCF (au moins un arrêt de train, quel qu'il soit):
// uic \t lat \t lon \t trains régionaux par jour ouvrable (0 si aucun) \t autres trains (TGV, Intercités…) \t nom
const fs = require('fs'), path = require('path'), readline = require('readline');

function splitCsv(s) {
  const out = []; let f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(f); f = ''; } else f += c;
  }
  out.push(f); return out;
}
async function readCsv(file, onRow) {
  if (!fs.existsSync(file)) return false;
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let idx = null;
  for await (let line of rl) {
    if (!idx) { line = line.replace(/^﻿/, ''); idx = {}; splitCsv(line).forEach((h, i) => idx[h.trim()] = i); continue; }
    if (!line) continue;
    const a = splitCsv(line); onRow(k => a[idx[k]] ?? '');
  }
  return true;
}
// Mode commercial d'après l'identifiant d'arrêt SNCF: « StopPoint:OCETrain TER-87xxxxxx » → « Train TER ».
const modeOf = id => (/^StopPoint:OCE(.*?)-\d+$/.exec(id) || [])[1] || '';
const uicOf = id => (/(\d{7,9})$/.exec(id) || [])[1] || '';
// Trains régionaux: TER et tram-train. Tout le reste (TGV INOUI, OUIGO, Intercités, ICE, Lyria…) n'est pas compté.
const REGIONAL = /^(Train TER|TramTrain|Tram-train|Tram train|TramTrain TER|Tram-train TER|Train)$/i;
const ROAD = /car|bus|navette|autocar|taxi/i;
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');

async function main() {
  const dir = process.argv[2], diag = process.argv.includes('--diag');
  const stops = new Map(); // id → {name, la, lo, parent}
  await readCsv(path.join(dir, 'stops.txt'), g => stops.set(g('stop_id'), { name: g('stop_name'), la: +g('stop_lat'), lo: +g('stop_lon'), parent: g('parent_station') }));
  const routes = new Map();
  await readCsv(path.join(dir, 'routes.txt'), g => routes.set(g('route_id'), { type: g('route_type'), agency: g('agency_id'), short: g('route_short_name'), long: g('route_long_name') }));
  const trips = new Map(); // trip_id → {service, route}
  await readCsv(path.join(dir, 'trips.txt'), g => trips.set(g('trip_id'), { service: g('service_id'), route: g('route_id') }));

  // Jours de référence: mardis et jeudis sur deux mois (de J+8 à J+70). On garde le jour le mieux desservi:
  // des travaux de quelques semaines (souvent pendant les vacances, avec des cars) ne font pas disparaître une gare.
  const days = [], now = new Date();
  for (let k = 8; k <= 70; k++) { const d = new Date(now.getTime() + k * 864e5); if (d.getUTCDay() === 2 || d.getUTCDay() === 4) days.push(ymd(d)); }
  const active = new Map(days.map(d => [d, new Set()]));
  const WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  await readCsv(path.join(dir, 'calendar.txt'), g => {
    for (const d of days) {
      const dt = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)));
      if (d >= g('start_date') && d <= g('end_date') && g(WD[dt.getUTCDay()]) === '1') active.get(d).add(g('service_id'));
    }
  });
  await readCsv(path.join(dir, 'calendar_dates.txt'), g => {
    const s = active.get(g('date')); if (!s) return;
    if (g('exception_type') === '1') s.add(g('service_id')); else s.delete(g('service_id'));
  });

  // Comptage: par jour, par gare (UIC), nombre de trains régionaux distincts qui y prennent des voyageurs.
  const count = new Map(days.map(d => [d, new Map()])), other = new Map();
  const modes = new Map(), rtypes = new Map();
  const tripDays = new Map();
  for (const [id, t] of trips) { const ds = days.filter(d => active.get(d).has(t.service)); if (ds.length) tripDays.set(id, ds); }
  await readCsv(path.join(dir, 'stop_times.txt'), g => {
    const ds = tripDays.get(g('trip_id')); if (!ds) return;
    const sid = g('stop_id'), m = modeOf(sid), uic = uicOf(sid); if (!uic) return;
    const rt = routes.get(trips.get(g('trip_id')).route)?.type || '?';
    modes.set(m + ' · route_type ' + rt, (modes.get(m + ' · route_type ' + rt) || 0) + 1);
    if (g('pickup_type') === '1' && g('drop_off_type') === '1') return;
    if (rt === '3' || ROAD.test(m)) return;           // cars TER et navettes: non
    if (REGIONAL.test(m)) for (const d of ds) { const c = count.get(d); c.set(uic, (c.get(uic) || 0) + 1); }
    else other.set(uic, (other.get(uic) || 0) + 1);
  });
  // Gare: position et nom de la zone d'arrêt (parent) quand elle existe.
  const where = new Map(), rail = new Set(), stopModes = new Map();
  for (const [id, s] of stops) {
    const uic = uicOf(id); if (!uic) continue;
    if (/^StopPoint/.test(id)) { const m = modeOf(id); stopModes.set(m, (stopModes.get(m) || 0) + 1); if (m && !ROAD.test(m)) rail.add(uic); }
    if (where.has(uic) && !/StopArea/.test(id)) continue;
    where.set(uic, s);
  }
  const best = new Map();
  for (const c of count.values()) for (const [u, n] of c) best.set(u, Math.max(best.get(u) || 0, n));
  let n = 0, nTer = 0;
  for (const u of new Set([...rail, ...best.keys()])) {
    const s = where.get(u), k = best.get(u) || 0; if (!s || !s.la) continue;
    n++; if (k) nTer++;
    process.stdout.write(`${u}\t${s.la.toFixed(6)}\t${s.lo.toFixed(6)}\t${k}\t${other.get(u) || 0}\t${s.name.replace(/\s+/g, ' ').trim()}\n`);
  }
  const per = days.map(d => d + ':' + active.get(d).size + ' services/' + count.get(d).size + ' gares').join(' ');
  console.error(`TER GTFS: ${stops.size} arrêts, ${routes.size} lignes, ${trips.size} trajets · jours ${per} · ${n} gares ferroviaires, dont ${nTer} avec trains régionaux`);
  if (diag) {
    console.error('Modes (stops.txt):', JSON.stringify(Object.fromEntries(stopModes)));
    console.error('Modes (stop_times à venir):'); for (const [m, k] of [...modes].sort((a, b) => b[1] - a[1])) console.error('  ' + k + '\t' + m);
    const h = [0, 1, 2, 4, 6, 8, 10, 15, 20, 30, 50, 100, 1e9]; const hist = h.slice(0, -1).map(() => 0);
    for (const k of best.values()) for (let i = 0; i < h.length - 1; i++) if (k >= h[i] && k < h[i + 1]) hist[i]++;
    console.error('Trains/jour par gare: ' + h.slice(0, -1).map((x, i) => `${x}-${h[i + 1] - 1}:${hist[i]}`).join('  '));
    const CHECK = (process.env.CHECK || '').split('|').filter(Boolean);
    for (const c of CHECK) {
      const [ll, ...nm] = c.split(' '), [la, lo] = ll.split(',').map(Number);
      const near = [...best].map(([u, k]) => ({ u, k, s: where.get(u) })).filter(x => x.s && x.s.la).map(x => ({ ...x, d: Math.round(Math.hypot((x.s.la - la) * 111320, (x.s.lo - lo) * 111320 * Math.cos(la * Math.PI / 180))) })).filter(x => x.d < 1500).sort((a, b) => a.d - b.d).slice(0, 3);
      console.error(`  ${nm.join(' ')}: ${near.map(x => `${x.s.name} ${x.k} trains/j (+${other.get(x.u) || 0} TGV/IC) à ${x.d} m`).join(' | ') || '— aucune gare TER à 1,5 km'}`);
    }
  }
}
main().catch(e => { console.error(e); process.exit(1); });
