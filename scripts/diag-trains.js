'use strict';
// Diagnóstico temporal: por qué estas estaciones con TER no se reconocen. Consulta Overpass.
const TRAINS = require('./trains');
const ST = `43.2975,6.1864 Carnoules|47.2275,4.9990 Gevrey-Chambertin|46.9486,1.9855 Issoudun|44.8972,-0.3169 Vayres|48.7025,0.2832 Le Merlerault|47.3430,-1.5303 Sucé-sur-Erdre|47.1306,4.9562 Nuits-Saint-Georges|48.2959,4.0646 Troyes|43.5135,6.9368 Théoule-sur-Mer|48.4979,3.4940 Nogent-sur-Seine|47.2747,5.9948 École-Valentin|50.6227,3.1153 Hellemmes|47.2069,-1.5110 Saint-Sébastien Pas Enchantés|48.8595,2.9059 Crécy-la-Chapelle|49.5043,4.3697 Rethel|50.6228,3.1471 Annappes`.split('|').map(s => { const [ll, ...n] = s.split(' '); const [la, lo] = ll.split(',').map(Number); return { la, lo, name: n.join(' ') }; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dist = (a, b, c, d) => Math.round(Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos(a * Math.PI / 180)));
async function op(q) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': 'ruevue-diag (+https://ruevue.fr)' } });
      if (r.ok) return (await r.json()).elements;
      console.log('  overpass', r.status);
    } catch (e) { console.log('  overpass error', e.message); }
    await sleep(15000 * (i + 1));
  }
  return [];
}
(async () => {
  for (const s of ST) {
    const q = `[out:json][timeout:90];(nwr(around:500,${s.la},${s.lo})["railway"~"^(stop|station|halt|platform)$"];nwr(around:500,${s.la},${s.lo})["public_transport"~"^(stop_position|platform|station)$"];)->.s;(rel(bn.s)["route"~"^(train|light_rail|tram)$"];rel(bw.s)["route"~"^(train|light_rail|tram)$"];rel(br.s)["route"~"^(train|light_rail|tram)$"];)->.r;.r out body;.s out tags center;`;
    const els = await op(q);
    const near = new Map(els.filter(e => e.type !== 'relation').map(e => [e.type[0] + e.id, e]));
    const rels = els.filter(e => e.type === 'relation');
    console.log(`\n=== ${s.name} (${s.la},${s.lo}) · ${near.size} objetos de parada cerca · ${rels.length} líneas`);
    for (const e of near.values()) { const c = e.center || e; if (/station|halt/.test(e.tags?.railway || '') || e.tags?.public_transport === 'station') console.log(`  estación ${e.type}${e.id} a ${dist(s.la, s.lo, c.lat, c.lon)} m: ${Object.entries(e.tags || {}).filter(([k]) => /railway|public_transport|name$|train|station|usage|network|operator|disused/.test(k)).map(([k, v]) => k + '=' + v).join(' ')}`); }
    for (const r of rels) {
      const t = r.tags || {}, mem = r.members.filter(m => near.has(m.type[0] + m.ref));
      console.log(`  r${r.id} route=${t.route} service=${t.service || '-'} regional=${TRAINS.isRegional(t)} | ${t.network || '-'} | ${t.name || '-'} | op=${t.operator || '-'} | miembros cerca: ${mem.map(m => m.type[0] + '@' + (m.role || '∅')).join(',') || 'ninguno'}`);
    }
    await sleep(3000);
  }
})();
