# Riesgos por municipio (base GASPAR de Géorisques, fichero DDRM; Licence Ouverte).
# Para cada municipio, los códigos de riesgo que la prefectura recensa en el dossier départemental des risques majeurs.
# ruevue lo usa como reserva cuando Géorisques no responde para la dirección exacta (y lo dice: «dans la commune»).
# Uso: python3 risques/gaspar.py gaspar.zip   → escribe risques/gaspar.json
# Si el fichero llega raro o incompleto, se detiene con error y se conserva el gaspar.json anterior.
import collections, csv, io, json, re, sys, zipfile

z = zipfile.ZipFile(sys.argv[1])
names = [n for n in z.namelist() if re.search(r'risq', n, re.I) and n.lower().endswith('.csv')]
if len(names) != 1:
    sys.exit(f'ERROR: no hay un único fichero de riesgos en el archivo: {z.namelist()}')
raw = z.read(names[0])
for enc in ('utf-8-sig', 'cp1252'):
    try:
        txt = raw.decode(enc)
        break
    except UnicodeDecodeError:
        pass
first = txt.split('\n', 1)[0]
sep = ';' if first.count(';') >= first.count(',') else ','
rows = csv.reader(io.StringIO(txt), delimiter=sep)
# Los nombres de columna han cambiado ya alguna vez («cod_commune» / «CODE INSEE COMMUNE»): se buscan por su sentido.
head = [re.sub(r'\s+', '_', c.strip().lower()) for c in next(rows)]
ci = next((i for i, c in enumerate(head) if 'commune' in c and ('cod' in c or 'insee' in c)), None)
ki = next((i for i, c in enumerate(head) if 'num_risque' in c or ('cod' in c and 'risque' in c)), None)
if ci is None or ki is None:
    sys.exit(f'ERROR: columnas no reconocidas: {head}')
per, total = collections.defaultdict(set), 0
for r in rows:
    if len(r) <= max(ci, ki):
        continue
    c, k = r[ci].strip(), r[ki].strip()
    if re.fullmatch(r'\d[\dAB]\d{3}', c) and re.fullmatch(r'\d{2,3}', k):
        per[c].add(k)
        total += 1
print(f'{names[0]}: {len(per)} municipios, {total} riesgos')
# Control: el fichero de noviembre de 2026 trae 31 733 municipios y 176 152 líneas.
if len(per) < 25000 or total < 100000:
    sys.exit('ERROR: fichero incompleto, se conserva el anterior')
date = (re.search(r'(\d{4}-\d{2}-\d{2})', names[0]) or [None, None])[1]
out = {
    'source': 'Géorisques, base GASPAR (DDRM), Licence Ouverte',
    'file': names[0].split('/')[-1],
    'date': date,
    'communes': {c: ' '.join(sorted(per[c], key=int)) for c in sorted(per)},
}
with open('risques/gaspar.json', 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
