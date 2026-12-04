# Futuras líneas de metro y tranvía fuera de Île-de-France (proyectos verificados en scripts/futures.js).
# Para cada proyecto busca en OpenStreetMap (Overpass) el trazado en obras o proyectado y las estaciones que tenga,
# y escribe futuros/futures-osm.json, que usa la web de ruevue. Datos © les contributeurs OpenStreetMap (ODbL 1.0).
# Uso: python3 futuros/futures-osm.py   (necesita node para leer scripts/futures.js)
import json, math, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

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


WD_UA = {'User-Agent': 'ruevue-futures/1.0 (+https://ruevue.fr; contact@ruevue.fr)', 'Accept': 'application/sparql-results+json'}


def wikidata_stations(qid):
    # Estaciones de la línea (P81) con coordenadas, estado (P5817) y fecha de apertura (P1619). Licencia CC0.
    q = f'''SELECT ?st ?stLabel ?coord ?stateLabel ?open WHERE {{
  ?st wdt:P81 wd:{qid} ; wdt:P625 ?coord .
  OPTIONAL {{ ?st wdt:P5817 ?state }} OPTIONAL {{ ?st wdt:P1619 ?open }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "fr,en". }} }}'''
    url = 'https://query.wikidata.org/sparql?format=json&query=' + urllib.parse.quote(q)
    for attempt in range(6):
        try:
            rows = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=WD_UA), timeout=60).read())['results']['bindings']
            break
        except urllib.error.HTTPError as ex:
            wait = int(ex.headers.get('Retry-After') or 0) or 15 * (attempt + 1)
            print(f'  aviso Wikidata {qid}: {ex.code}, espera {wait} s', flush=True)
            time.sleep(min(wait, 90))
        except Exception as ex:
            print(f'  aviso Wikidata {qid}: {ex}', flush=True)
            time.sleep(15 * (attempt + 1))
    else:
        return None
    today = time.strftime('%Y-%m-%d')
    out = {}
    for r in rows:
        state = r.get('stateLabel', {}).get('value', '').lower()
        opened = r.get('open', {}).get('value', '')[:10]
        if re.search(r'fonctionnement|service|ferm|désaffect|démoli|abandon|in use|closed', state) or (opened and opened <= today):
            continue
        if not state and not opened:
            continue  # sin estado ni fecha no se puede saber si ya está abierta
        m = re.match(r'Point\(([-\d.]+) ([-\d.]+)\)', r['coord']['value'])
        if not m:
            continue
        name = re.sub(r'\s*\(.*?\)\s*$', '', r['stLabel']['value']).strip()
        out[r['st']['value']] = {'name': name[:60], 'lat': round(float(m.group(2)), 6), 'lon': round(float(m.group(1)), 6), 'src': 'wikidata'}
    return list(out.values())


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
  node["railway"~"^(stop|station|halt|tram_stop|proposed)$"]["proposed"~"station|stop|tram_stop|halt"]["name"]({b});
  node["proposed:railway"~"station|tram_stop|halt|stop"]["name"]({b});
  node["railway"~"^(stop|station|halt|tram_stop)$"]["construction"~"station|stop|tram_stop|halt|yes"]["name"]({b});
);
out tags;'''
    try:
        els = overpass(q)
    except Exception as ex:
        print(f'== {city}: sin respuesta ({ex}); se conservan los datos anteriores', flush=True)
        for p in projects:
            old = previous.get((p['city'], p['mode'], p['line']))
            keep = {**(old or {'stations': [], 'trace': []}), 'city': p['city'], 'mode': p['mode'], 'line': p['line'], 'open': p['open']}
            manual = [{'name': x['name'], 'lat': x['lat'], 'lon': x['lon'], 'src': 'officiel'} for x in p.get('stations', [])]
            if manual:
                keep['stations'] = manual + [s for s in keep.get('stations', []) if s.get('src') != 'officiel' and s['name'] not in {m['name'] for m in manual}]
            result.append(keep)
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
        stations = []
        def add_station(la, lo, name, src):
            name = (name or '').strip()
            if not name:
                return
            key = re.sub(r'[^a-z0-9]', '', name.lower())
            for st in stations:  # misma estación: mismo nombre o a menos de 120 m
                if re.sub(r'[^a-z0-9]', '', st['name'].lower()) == key or dist((st['lat'], st['lon']), (la, lo)) < 120:
                    return
            stations.append({'name': name[:60], 'lat': round(la, 6), 'lon': round(lo, 6), 'src': src})
        def node_mode(t):
            v = ' '.join(str(t.get(k, '')) for k in ('station', 'construction', 'proposed', 'construction:station', 'railway'))
            if t.get('subway') == 'yes' or 'subway' in v:
                return 'metro'
            if t.get('tram') == 'yes' or t.get('light_rail') == 'yes' or 'tram' in v or 'light_rail' in v:
                return 'tram'
            return None
        stext = lambda t: ' '.join(str(t.get(k, '')) for k in ('network', 'line', 'route_ref', 'construction:route_ref', 'ref')).lower()
        # Estaciones puestas a mano en scripts/futures.js (anuncio oficial, sin datos abiertos aún): van primero.
        for x in p.get('stations', []):
            add_station(x['lat'], x['lon'], x['name'], 'officiel')
        # Wikidata: estaciones de la línea marcadas «en construction» o «en projet», con su posición.
        if p.get('wd'):
            wd = wikidata_stations(p['wd'])
            if wd is None:
                old = previous.get((p['city'], p['mode'], p['line'])) or {}
                wd = [x for x in old.get('stations', []) if x.get('src') == 'wikidata']
                print(f"   {p['city']} {p['line']}: Wikidata no responde, se conservan {len(wd)} estaciones anteriores")
            for x in wd:
                add_station(x['lat'], x['lon'], x['name'], 'wikidata')
            time.sleep(3)
        # OpenStreetMap: miembros de la relación de la línea, nodos cuya red o línea es la del proyecto, o junto al trazado (≤ 150 m).
        for nid in member_nodes:
            nd = nodes.get(nid)
            if nd and 'lat' in nd:
                add_station(nd['lat'], nd['lon'], nd.get('tags', {}).get('name'), 'osm')
        for nd in nodes.values():
            t = nd.get('tags', {})
            if 'lat' not in nd or node_mode(t) not in (None, p['mode']):
                continue
            if rx.search(stext(t)) or (trace and min(dist((nd['lat'], nd['lon']), pt) for pt in trace) <= 150):
                add_station(nd['lat'], nd['lon'], t.get('name'), 'osm')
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
