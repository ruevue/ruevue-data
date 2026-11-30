# Diagnóstico temporal: lista lo que OpenStreetMap tiene «en obras» o «proyectado» en cada ciudad de futures.js.
import json, re, time, urllib.parse, urllib.request
BOXES = {'Toulouse': (43.45, 1.20, 43.75, 1.65), 'Lyon': (45.60, 4.70, 45.90, 5.10), 'Nantes': (47.10, -1.75, 47.35, -1.35),
         'Strasbourg': (48.45, 7.60, 48.70, 7.90), 'Marseille': (43.15, 5.25, 43.45, 5.60), 'Nice': (43.60, 7.05, 43.80, 7.40)}
KEYS = re.compile(r'railway|public_transport|construction|proposed|state|route|line|station|subway|tram|light_rail|name|ref|network|operator|opening')
for city, (s, w, n, e) in BOXES.items():
    b = f'{s},{w},{n},{e}'
    q = f'''[out:json][timeout:180];
(
  nwr["construction:railway"]({b}); nwr["railway"="construction"]["construction"~"station|tram_stop|halt|stop|platform"]({b});
  nwr["construction:public_transport"]({b}); nwr["public_transport"]["construction"]({b});
  nwr["railway"~"^(station|tram_stop|halt|stop|platform)$"]["construction"]({b}); nwr["railway"~"^(station|tram_stop|halt)$"]["state"]({b});
  nwr["proposed:railway"]({b}); nwr["railway"="proposed"]["proposed"~"station|tram_stop|halt"]({b});
  relation["route"~"^(tram|subway|light_rail)$"]["state"]({b}); relation["construction:route"]({b}); relation["proposed:route"]({b});
  relation["route"~"^(tram|subway|light_rail)$"]["ref"~"^T?(9|10|6|7|C|2|3|4|5)$"]({b});
  way["railway"="construction"]["construction"~"tram|subway|light_rail"]["name"]({b});
);
out tags center;'''
    for url in ('https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'ruevue-diag'}), timeout=240).read()
            els = json.loads(data)['elements']; break
        except Exception as ex:
            print('  error', url, ex); els = None; time.sleep(10)
    print(f'\n===== {city}: {len(els or [])} elementos')
    seen = set()
    for el in els or []:
        t = el.get('tags', {}); c = el.get('center') or {'lat': el.get('lat'), 'lon': el.get('lon')}
        tags = ' '.join(f'{k}={v}' for k, v in sorted(t.items()) if KEYS.search(k))[:330]
        key = (el['type'], tags)
        if key in seen: continue
        seen.add(key)
        print(f"{el['type'][0]}{el['id']} {c.get('lat') and round(c['lat'], 4)},{c.get('lon') and round(c['lon'], 4)} {tags}")
    time.sleep(5)
