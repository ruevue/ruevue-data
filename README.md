# ruevue-data

Datos de mapas utilizados por ruevue: paradas de bus, metro, RER y tram, futuras estaciones del Grand Paris Express, comercios, vélo, aparcamientos y vías principales en Francia.

**Licencia:** © les contributeurs OpenStreetMap. Esta base derivada se publica bajo la [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/). Fuente: extracto de Francia de Geofabrik, generado a partir de openstreetmap.org.

Otras fuentes incluidas: *Gares et stations du réseau ferré d'Île-de-France* (Île-de-France Mobilités, Licence Ouverte 2.0) y *Point de localisation des gares du Grand Paris Express* (Société des grands projets, Licence Ouverte). Calendario de apertura en `scripts/gpe.js`.

El fichero se genera solo cada mes con GitHub Actions (`.github/workflows/osm.yml`) y se publica en *Releases* con el nombre `ruevue-osm.bin`.

Riesgos por municipio: `risques/gaspar.json`, a partir de la base GASPAR de Géorisques (fichero DDRM, Licence Ouverte), con `.github/workflows/gaspar.yml` cada mes. ruevue lo usa solo cuando Géorisques no responde para la dirección exacta.
