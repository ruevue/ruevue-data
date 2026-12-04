# Diagnóstico temporal: posición de las 6 nuevas estaciones de los tranvías 6 y 7 de Nantes.
# 1) OpenStreetMap: paradas de tranvía (en servicio, en obras o proyectadas) y andenes cerca del nuevo trazado.
# 2) Geocodificador de la IGN (el mismo que usa ruevue.fr): lugares de referencia de cada estación.
import json, urllib.parse, urllib.request
UA = {'User-Agent': 'ruevue-diag (+https://ruevue.fr)'}
out = {}
b = '47.180,-1.590,47.215,-1.545'
q = f'''[out:json][timeout:120];
(
  node["railway"~"tram_stop|platform|construction|proposed|stop"]({b});
  node["public_transport"]({b});
  node["construction:railway"]({b});
  node["construction:public_transport"]({b});
  way["public_transport"="platform"]({b});
  way["construction:public_transport"]({b});
  way["railway"="platform"]({b});
);
out tags center;'''
try:
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', data=urllib.parse.urlencode({'data': q}).encode(), headers=UA)
    els = json.loads(urllib.request.urlopen(req, timeout=180).read())['elements']
    keep = []
    for e in els:
        t = e.get('tags', {})
        la = e.get('lat') or (e.get('center') or {}).get('lat'); lo = e.get('lon') or (e.get('center') or {}).get('lon')
        if not t.get('name') and not any(k.startswith('construction') for k in t):
            continue
        if t.get('bus') == 'yes' and not t.get('tram'):
            continue
        keep.append({'type': e['type'], 'id': e['id'], 'lat': la, 'lon': lo, 'tags': t})
    out['osm'] = keep
except Exception as ex:
    out['osm_error'] = str(ex)
places = ["Mémorial de l'abolition de l'esclavage Nantes", "Quai de la Fosse Nantes", "Parc des Chantiers Nantes", "Boulevard Léon Bureau Nantes",
          "Boulevard de l'Estuaire Nantes", "Rue de la République Nantes", "Boulevard Benoni Goullin Nantes", "Quai Wilson Nantes",
          "Basse-Île Rezé", "Rue de la Basse Île Rezé", "Hôtel de Ville Rezé", "Place Jean-Baptiste Daviais Rezé", "Boulevard du Général de Gaulle Rezé",
          "Pont des Trois Continents", "Pont Anne de Bretagne Nantes", "Atout Sud Rezé"]
out['ign'] = {}
for p in places:
    for idx in ('address', 'poi'):
        try:
            u = f'https://data.geopf.fr/geocodage/search?index={idx}&limit=3&q=' + urllib.parse.quote(p)
            j = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read())
            out['ign'][f'{idx}:{p}'] = [{'label': f['properties'].get('label') or f['properties'].get('name'), 'type': f['properties'].get('type') or f['properties'].get('category'), 'score': f['properties'].get('score'), 'lon': f['geometry']['coordinates'][0], 'lat': f['geometry']['coordinates'][1]} for f in j.get('features', [])]
        except Exception as ex:
            out['ign'][f'{idx}:{p}'] = str(ex)
# Nominatim (OSM) para los lugares que la IGN no tiene como punto de interés
out['nominatim'] = {}
import time
for p in ["Mémorial de l'abolition de l'esclavage, Nantes", "Parc des Chantiers, Nantes", "Hôtel de Ville, Rezé", "Basse-Île, Rezé", "Nouvel hôpital, Île de Nantes", "Pont des Trois-Continents"]:
    try:
        u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&q=' + urllib.parse.quote(p)
        j = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read())
        out['nominatim'][p] = [{'name': x.get('display_name', '')[:120], 'type': x.get('type'), 'lat': float(x['lat']), 'lon': float(x['lon'])} for x in j]
    except Exception as ex:
        out['nominatim'][p] = str(ex)
    time.sleep(1.2)
json.dump(out, open('diag/nantes-out.json', 'w'), ensure_ascii=False, indent=1)
print('osm', len(out.get('osm', [])), 'ign', len(out['ign']))
