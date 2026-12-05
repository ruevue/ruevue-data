#!/usr/bin/env bash
# Genera ruevue-osm.bin:
#  - OpenStreetMap (extracto de Francia de Geofabrik, ODbL)
#  - Gares et stations du réseau ferré d'Île-de-France (Île-de-France Mobilités, Licence Ouverte 2.0)
#  - Gares du Grand Paris Express (Société des grands projets, Licence Ouverte)
#  - Horaires SNCF (SNCF Voyageurs, ODbL): gares avec des trains régionaux tous les jours ouvrables
set -euo pipefail
# Extracto de Francia (OpenStreetMap, ODbL). Desde el 01/12/2026 Geofabrik entrega a solo ~550 KB/s a los servidores de GitHub
# (2 h 30 solo para descargar): si una fuente baja de 2 MB/s durante 2 minutos, se prueba la siguiente.
download_france() {
  for url in \
    https://download.geofabrik.de/europe/france-latest.osm.pbf \
    https://download.openstreetmap.fr/extracts/europe/france-latest.osm.pbf \
    https://download.openstreetmap.fr/extracts/merge/france_metro_dom_com_nc-latest.osm.pbf; do
    echo "Descargando $url"
    if curl -L --fail --retry 3 --retry-delay 20 --speed-limit 2000000 --speed-time 120 -s -S -o france.osm.pbf "$url"; then
      echo "Extracto descargado desde $url ($(du -h france.osm.pbf | cut -f1))"; return 0
    fi
    echo "AVISO: descarga lenta o fallida desde $url; se prueba otra fuente"
  done
  echo "AVISO: todas las fuentes van lentas; se descarga de Geofabrik sin límite de velocidad"
  curl -L --fail --retry 6 --retry-all-errors --retry-delay 30 -s -S -o france.osm.pbf https://download.geofabrik.de/europe/france-latest.osm.pbf
}
download_france
curl -L --fail --retry 3 --compressed -o gares-idf.raw "https://www.data.gouv.fr/api/1/datasets/r/e2679f65-0321-403a-8fe6-e51dbcbce309" || echo "AVISO: no se pudo descargar el fichero IDFM"
# El fichero puede llegar como texto, comprimido en gzip o dentro de un zip: se normaliza a gares-idf.geojson.
if [ -f gares-idf.raw ]; then
  if unzip -l gares-idf.raw >/dev/null 2>&1; then
    mkdir -p idf && unzip -o -q gares-idf.raw -d idf
    J=$(find idf -iname '*.geojson' -o -iname '*.json' | head -1)
    [ -n "$J" ] && cp "$J" gares-idf.geojson
  elif gzip -t gares-idf.raw 2>/dev/null; then
    gunzip -c gares-idf.raw > gares-idf.geojson
  else
    cp gares-idf.raw gares-idf.geojson
  fi
  echo "Fichero IDFM: $(head -c 80 gares-idf.geojson 2>/dev/null | tr -cd '[:print:]')"
fi
curl -L --fail --retry 3 -o gpe.zip "https://www.data.gouv.fr/api/1/datasets/r/0b4c886d-a3a6-486d-8500-477d67d710cd" || echo "AVISO: no se pudo descargar el fichero GPE"
if [ -f gpe.zip ]; then
  mkdir -p gpe && unzip -o -q gpe.zip -d gpe
  SHP=$(find gpe -iname '*.shp' | head -1)
  if [ -n "$SHP" ]; then ogr2ogr -f GeoJSON -t_srs EPSG:4326 gares-gpe.geojson "$SHP"; fi
fi
# Conectividad: fibra por commune (ANCT/ARCEP) y antenas móviles (ARCEP). Licence Ouverte.
curl -L --fail --retry 3 -o fibre.csv "https://www.data.gouv.fr/api/1/datasets/r/35dc0362-960f-4353-8a9b-0cdcf5a1a270" || echo "AVISO: no se pudo descargar la fibra"
SITES_FILE=$(curl -sL https://data.arcep.fr/mobile/sites/last/ | grep -oE '[0-9]{4}_T[0-9]_sites_Metropole\.csv' | head -1 || true)
if [ -n "$SITES_FILE" ]; then curl -sL --fail --retry 3 "https://data.arcep.fr/mobile/sites/last/$SITES_FILE" | iconv -f latin1 -t utf-8 > sites.csv || echo "AVISO: antenas"; fi
osmium tags-filter france.osm.pbf \
  n/highway=bus_stop \
  nwr/railway=station,halt,subway_entrance,tram_stop \
  nwr/amenity=parking,bicycle_parking,bicycle_rental,pharmacy,doctors,clinic,dentist,hospital,restaurant,cafe,fast_food,school,kindergarten,post_office,bank,marketplace \
  nwr/shop \
  nwr/leisure=fitness_centre,sports_centre \
  w/highway=motorway,trunk,primary,secondary,tertiary \
  w/highway=busway \
  w/was:highway=motorway,trunk,primary,secondary,tertiary \
  w/psv=yes,designated w/bus=designated w/cycleway=on_street \
  w/busway w/busway:right w/busway:left w/busway:both \
  nwr/construction:railway=station,halt,tram_stop,stop n/railway=construction nwr/construction:public_transport=station,stop_position,platform \
  -o filtered.osm.pbf --overwrite
# Líneas de autobús: relaciones route=bus (solo la relación, sin sus miembros) en texto OPL, para saber qué líneas paran en cada parada.
osmium tags-filter france.osm.pbf r/route=bus -R -o busroutes.osm.pbf --overwrite || echo "AVISO: líneas de bus"
if [ -f busroutes.osm.pbf ]; then osmium cat busroutes.osm.pbf -f opl -o busroutes.opl --overwrite || true; rm -f busroutes.osm.pbf; fi
# Líneas de metro, tranvía y funicular fuera de Île-de-France: relaciones con sus paradas (y coordenadas) en OPL.
osmium tags-filter france.osm.pbf r/route=subway,tram,light_rail,funicular -o railroutes.osm.pbf --overwrite || echo "AVISO: líneas de metro, tranvía y funicular"
if [ -f railroutes.osm.pbf ]; then osmium cat railroutes.osm.pbf -f opl -o railroutes.opl --overwrite || true; rm -f railroutes.osm.pbf; fi
# Trenes de todos los días (TER, cercanías, tram-train; nunca solo TGV o Intercités): relaciones route=train sin sus miembros,
# las paradas de las líneas regionales (scripts/trains.js) y después solo esos nodos, con sus coordenadas.
osmium tags-filter france.osm.pbf r/route=train -R -o trainrels.osm.pbf --overwrite || echo "AVISO: líneas de tren"
if [ -f trainrels.osm.pbf ]; then
  osmium cat trainrels.osm.pbf -f opl -o trainrels.opl --overwrite || true
  rm -f trainrels.osm.pbf
  node scripts/trains.js trainrels.opl > trainstop-ids.txt || echo "AVISO: paradas de tren"
  if [ -s trainstop-ids.txt ]; then
    # getid termina con código 1 si falta algún nodo (líneas que salen de Francia): no es un error.
    osmium getid france.osm.pbf -i trainstop-ids.txt -o trainstops.osm.pbf --overwrite || true
    if [ -f trainstops.osm.pbf ]; then osmium cat trainstops.osm.pbf -f opl -o trainstops.opl --overwrite || echo "AVISO: coordenadas de las paradas de tren"; fi
    rm -f trainstops.osm.pbf
  fi
fi
rm -f france.osm.pbf
# Horarios teóricos SNCF (TER, Intercités, TGV; « Horaires SNCF », SNCF Voyageurs, ODbL): qué estaciones tienen trenes regionales
# cada día laborable y cuántos (scripts/ter-gtfs.js). Si falla, se sigue solo con OpenStreetMap.
if curl -L --fail --retry 3 --retry-delay 20 -s -S -A 'ruevue-data (+https://ruevue.fr)' -o sncf-gtfs.zip https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip; then
  rm -rf sncf-gtfs && mkdir sncf-gtfs && unzip -o -q sncf-gtfs.zip -d sncf-gtfs \
    && node scripts/ter-gtfs.js sncf-gtfs > gares-sncf.tsv || { echo "AVISO: horarios SNCF ilegibles"; rm -f gares-sncf.tsv; }
  rm -rf sncf-gtfs sncf-gtfs.zip
else
  echo "AVISO: no se pudieron descargar los horarios SNCF"
fi
osmium export filtered.osm.pbf -f geojsonseq -a type,id -x print_record_separator=false -o filtered.geojsonseq --overwrite
rm -f filtered.osm.pbf
SITES_Q="${SITES_FILE%%_sites*}" STRICT=1 node --max-old-space-size=12000 scripts/index-osm.js filtered.geojsonseq ruevue-osm.bin gares-idf.geojson gares-gpe.geojson fibre.csv sites.csv busroutes.opl railroutes.opl trainrels.opl trainstops.opl gares-sncf.tsv
rm -f filtered.geojsonseq
ls -lh ruevue-osm.bin
