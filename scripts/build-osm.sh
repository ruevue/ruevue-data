#!/usr/bin/env bash
# Genera ruevue-osm.bin:
#  - OpenStreetMap (extracto de Francia de Geofabrik, ODbL)
#  - Gares et stations du réseau ferré d'Île-de-France (Île-de-France Mobilités, Licence Ouverte 2.0)
#  - Gares du Grand Paris Express (Société des grands projets, Licence Ouverte)
set -euo pipefail
curl -L --fail --retry 3 -o france.osm.pbf https://download.geofabrik.de/europe/france-latest.osm.pbf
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
osmium tags-filter france.osm.pbf \
  n/highway=bus_stop \
  nwr/railway=station,halt,subway_entrance,tram_stop \
  nwr/amenity=parking,bicycle_parking,bicycle_rental,pharmacy,doctors,clinic,dentist,hospital,restaurant,cafe,fast_food,school,kindergarten,post_office,bank,marketplace \
  nwr/shop \
  nwr/leisure=fitness_centre,sports_centre \
  w/highway=motorway,trunk,primary,secondary,tertiary \
  w/highway=busway \
  w/was:highway=motorway,trunk,primary,secondary,tertiary \
  -o filtered.osm.pbf --overwrite
rm -f france.osm.pbf
osmium export filtered.osm.pbf -f geojsonseq -x print_record_separator=false -o filtered.geojsonseq --overwrite
rm -f filtered.osm.pbf
node --max-old-space-size=12000 scripts/index-osm.js filtered.geojsonseq ruevue-osm.bin gares-idf.geojson gares-gpe.geojson
rm -f filtered.geojsonseq
ls -lh ruevue-osm.bin
