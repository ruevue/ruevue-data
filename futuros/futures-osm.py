# Futuras líneas de metro y tranvía fuera de Île-de-France (proyectos verificados en scripts/futures.js).
# Para cada proyecto busca en OpenStreetMap (Overpass) el trazado en obras o proyectado y las estaciones que tenga,
# y escribe futuros/futures-osm.json, que usa la web de ruevue. Datos © les contributeurs OpenStreetMap (ODbL 1.0).
# Uso: python3 futuros/futures-osm.py   (necesita node para leer scripts/futures.js)
import json, math, re, subprocess, sys, time, urllib.parse, urllib.request

PROJECTS = json.loads(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/futures.js")))']))
SERVERS = ['https://overpass-api.de/api/interpreter']  # los espejos probados no respondían a tiempo
STEP = 100  # un punto del trazado cada 100 m


def overpass(q):
    last = None
    for attempt in range(6):
        for url in SERVERS:
            t0 = time.time()
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'ruevue-futures (+https://ruevue.fr)'})
                els = json.loads(urllib.request.urlopen(req, timeout=150).read())['elements']
                print(f'  {url} respondió en {time.time() - t0:.0f} s', flush=True)
                return els
            except Exception as ex:
                last = ex
                print(f'  aviso {url} ({time.time() - t0:.0f} s): {ex}', flush=True)
                time.sleep(20 + 10 * attempt)
    raise RuntimeError(f'Overpass no responde: {last}')


def dist(a, b):
    dy = (a[0] - b[0]) * 110540
    dx = (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def sample(coords):
    out = [coords[0]]
    since = 0.0
    for p, q in zip(coords, coords[1:]):
        d = dist(p, q)
        if not d:
            continue
        pos = STEP - since
        while pos <= d:
            f = pos / d
            out.append((p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
            pos += STEP
        since = d - (pos - STEP)
    out.append(coords[-1])
    return out


MODE_RE = {'tram': 'tram|light_rail', 'metro': 'subway|light_rail'}
result = []
try:
    with open('futuros/futures-osm.json', encoding='utf-8') as f:
        previous = {(x['city'], x['mode'], x['line']): x for x in json.load(f)['projects']}
except Exception:
    previous = {}
by_city = {}
for p in PROJECTS:
    by_city.setdefault(p['city'], []).append(p)

for city, projects in by_city.items():
    s, w, n, e = projects[0]['bbox']
    b = f'{s},{w},{n},{e}'
    q = f'''[out:json][timeout:120];
(
  way["railway"~"^(construction|proposed)$"]["construction"~"tram|subway|light_rail"]({b});
  way["railway"~"^(construction|proposed)$"]["proposed"~"tram|subway|light_rail"]({b});
  way["construction:railway"~"tram|subway|light_rail"]({b});
  way["proposed:railway"~"tram|subway|light_rail"]({b});
)->.w;
(
  relation["construction:route"~"tram|subway|light_rail"]({b});
  relation["proposed:route"~"tram|subway|light_rail"]({b});
  relation["route"~"^(tram|subway|light_rail)$"]["state"~"construction|proposed"]({b});
)->.r;
.w out tags geom;
.r out body;
node(r.r)->.n;
.n out tags;
way(r.r)->.rw;
.rw out tags geom;
(
  node["construction:railway"~"station|tram_stop|halt|stop"]["name"]({b});
  node["railway"="construction"]["construction"~"station|tram_stop|halt|stop"]["name"]({b});
  node["construction:public_transport"~"station|stop_position|platform"]["name"]({b});
);
out tags;'''
    try:
        els = overpass(q)
    except Exception as ex:
        print(f'== {city}: sin respuesta ({ex}); se conservan los datos anteriores', flush=True)
        for p in projects:
            old = previous.get((p['city'], p['mode'], p['line']))
            result.append({**(old or {'stations': [], 'trace': []}), 'city': p['city'], 'mode': p['mode'], 'line': p['line'], 'open': p['open']})
        continue
    nodes = {x['id']: x for x in els if x['type'] == 'node'}
    ways = {x['id']: x for x in els if x['type'] == 'way' and x.get('geometry')}
    rels = [x for x in els if x['type'] == 'relation']
    print(f'== {city}: {len(ways)} tramos, {len(rels)} relaciones, {len(nodes)} nodos', flush=True)
    for p in projects:
        rx = re.compile(p['osm'], re.I)
        mode_rx = re.compile(MODE_RE[p['mode']])
        text = lambda t: ' '.join(str(t.get(k, '')) for k in ('name', 'ref', 'official_name', 'description')).lower()
        kind = lambda t: ' '.join(str(t.get(k, '')) for k in ('construction', 'proposed', 'construction:railway', 'proposed:railway', 'construction:route', 'proposed:route', 'route'))
        my_rels = [r for r in rels if rx.search(text(r['tags'])) and mode_rx.search(kind(r['tags']))]
        member_ways = {m['ref'] for r in my_rels for m in r.get('members', []) if m['type'] == 'way'}
        member_nodes = [m['ref'] for r in my_rels for m in r.get('members', []) if m['type'] == 'node']
        my_ways = [wy for wid, wy in ways.items() if wid in member_ways or (rx.search(text(wy.get('tags', {}))) and mode_rx.search(kind(wy.get('tags', {}))))]
        trace = []
        for wy in my_ways:
            trace += sample([(g['lat'], g['lon']) for g in wy['geometry']])
        # Estaciones: miembros con nombre de las relaciones del proyecto y nodos «en obras» con nombre junto al trazado (≤ 150 m).
        stations, seen = [], set()
        def add_station(nd):
            t = nd.get('tags', {})
            name = (t.get('name') or '').strip()
            if not name or name.lower() in seen or 'lat' not in nd:
                return
            seen.add(name.lower())
            stations.append({'name': name[:60], 'lat': round(nd['lat'], 6), 'lon': round(nd['lon'], 6)})
        for nid in member_nodes:
            if nid in nodes:
                add_station(nodes[nid])
        for nd in nodes.values():
            if trace and 'lat' in nd and min(dist((nd['lat'], nd['lon']), pt) for pt in trace) <= 150:
                add_station(nd)
        # Trazado reducido a 5 decimales y sin puntos repetidos.
        seen_pts, pts = set(), []
        for la, lo in trace:
            k = (round(la, 5), round(lo, 5))
            if k not in seen_pts:
                seen_pts.add(k)
                pts.append(list(k))
        print(f"   {p['city']} {p['mode']} {p['line']}: {len(my_rels)} relaciones, {len(my_ways)} tramos, {len(pts)} puntos de trazado, {len(stations)} estaciones"
              + (': ' + ', '.join(s['name'] for s in stations[:30]) if stations else ''))
        result.append({'city': p['city'], 'mode': p['mode'], 'line': p['line'], 'open': p['open'], 'stations': stations, 'trace': pts})
    time.sleep(5)

out = {'built': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'licence': 'ODbL 1.0 — © les contributeurs OpenStreetMap', 'projects': result}
with open('futuros/futures-osm.json', 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print('Escrito futuros/futures-osm.json')
