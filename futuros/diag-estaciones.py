# Diagnóstico: qué futuras estaciones hay en OpenStreetMap (todas las variantes de etiquetas) y en Wikidata
# para cada proyecto de scripts/futures.js. Escribe futuros/diag-estaciones.json. Temporal.
import json, subprocess, time, urllib.parse, urllib.request
PROJECTS = json.loads(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/futures.js")))']))
UA = {'User-Agent': 'ruevue-futures/1.0 (+https://ruevue.fr; contact@ruevue.fr)'}
def get(url, data=None, timeout=150, accept='application/json'):
    req = urllib.request.Request(url, data=data, headers={**UA, 'Accept': accept})
    return json.loads(urllib.request.urlopen(req, timeout=timeout).read())
def overpass(q):
    for attempt in range(6):
        for url in ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']:
            try:
                return get(url, urllib.parse.urlencode({'data': q}).encode())['elements']
            except Exception as ex:
                print('  aviso', url, ex, flush=True); time.sleep(10)
    return None
def sparql(q):
    return get('https://query.wikidata.org/sparql?format=json&query=' + urllib.parse.quote(q), accept='application/sparql-results+json')['results']['bindings']
out = {'osm': {}, 'wikidata': {}}
cities = {}
for p in PROJECTS: cities.setdefault(p['city'], p['bbox'])
for city, (s, w, n, e) in cities.items():
    b = f'{s},{w},{n},{e}'
    q = f'''[out:json][timeout:150];
(
 nwr["railway"~"^(construction|proposed)$"]["name"]({b});
 nwr["construction:railway"]["name"]({b});
 nwr["proposed:railway"]["name"]({b});
 nwr["construction:public_transport"]["name"]({b});
 nwr["proposed:public_transport"]["name"]({b});
 nwr["construction:station"]["name"]({b});
 nwr["railway"~"station|tram_stop|halt|stop|subway_entrance"]["construction"]["name"]({b});
 nwr["public_transport"~"station|stop_position|platform|stop_area"]["construction"]["name"]({b});
 nwr["public_transport"]["opening_date"]["name"]({b});
 nwr["railway"]["opening_date"]["name"]({b});
 nwr["railway"]["start_date"~"202[7-9]|203"]["name"]({b});
);
out tags center;'''
    els = overpass(q)
    print('==', city, 'OSM', None if els is None else len(els), flush=True)
    out['osm'][city] = [{'t': x['type'][0] + str(x['id']), 'c': x.get('center') or {'lat': x.get('lat'), 'lon': x.get('lon')}, 'tags': {k: v for k, v in x.get('tags', {}).items() if not k.startswith(('name:', 'wikimedia', 'source'))}} for x in (els or [])]
    time.sleep(5)
SEARCH = ['ligne C du métro de Toulouse', 'troisième ligne de métro de Toulouse', 'ligne 9 du tramway de Lyon', 'ligne 10 du tramway de Lyon', 'ligne 6 du tramway de Nantes', 'ligne 7 du tramway de Nantes',
          'ligne C du tramway de Strasbourg', 'ligne 3 du tramway de Marseille', 'ligne 2 du tramway de Marseille', 'ligne 4 du tramway de Nice', 'ligne 5 du tramway de Nice']
for term in SEARCH:
    try:
        r = get('https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=fr&limit=5&search=' + urllib.parse.quote(term))
        cands = [(x['id'], x.get('label'), x.get('description')) for x in r.get('search', [])]
    except Exception as ex:
        cands = [('error', str(ex), '')]
    res = {'candidates': cands, 'stations': {}}
    for qid, label, desc in cands[:3]:
        if qid == 'error': continue
        try:
            rows = sparql(f'''SELECT ?st ?stLabel ?coord ?stateLabel ?open ?inst WHERE {{
  ?st wdt:P81 wd:{qid} . OPTIONAL {{ ?st wdt:P625 ?coord }} OPTIONAL {{ ?st wdt:P5817 ?state }} OPTIONAL {{ ?st wdt:P1619 ?open }} OPTIONAL {{ ?st wdt:P31 ?inst }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "fr,en". }} }}''')
            res['stations'][qid] = [{k: v['value'] for k, v in row.items()} for row in rows]
        except Exception as ex:
            res['stations'][qid] = str(ex)
        time.sleep(2)
    out['wikidata'][term] = res
    print('== WD', term, cands[:2], {k: (len(v) if isinstance(v, list) else v) for k, v in res['stations'].items()}, flush=True)
with open('futuros/diag-estaciones.json', 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=0)
