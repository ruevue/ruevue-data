'use strict';
// Fechas de apertura anunciadas para las líneas de metro y tranvía en obras fuera de Île-de-France.
// Se usan para las estaciones «en construcción» de OpenStreetMap. Revisar cuando cambie un calendario.
// Fuentes: Toulouse Métropole, SYTRAL Mobilités, Nantes Métropole, Métropole Aix-Marseille-Provence y Métropole Nice
// Côte d'Azur. Revisado el 03/12/2026: T9 de Lyon en junio de 2027 (retraso anunciado en octubre de 2026); T3 norte y T2
// de Marsella en 2030; el tranvía norte de Estrasburgo sale de la lista (proyecto replanteado tras la encuesta pública
// desfavorable, sin fecha); el TEOL de Lyon nunca estuvo aquí (abandonado el 30/09/2026).
// bbox: [latMin, lonMin, latMax, lonMax]. line: número de línea tal como suele figurar en OSM (sin la «T»).
// wd: elemento Wikidata de la línea (sus estaciones «en construction» o «en projet» se toman de Wikidata, licencia CC0).
// osm: expresión (sin mayúsculas) que reconoce el nombre o la referencia de la línea en obras o proyectada en OSM (futuros/futures-osm.py).
// stations: estaciones puestas a mano cuando ni Wikidata ni OpenStreetMap las tienen todavía (se usan primero).
// Nantes, tranvías 6 y 7 (fin de 2027): las 6 estaciones nuevas que anuncia Nantes Métropole («Mémorial sur le quai de
// la Fosse, Parc des Chantiers, Estuaire (quartier République), CHU, Basse-Île et Hôtel de Ville», terminus «devant le
// centre commercial Atout Sud», entrada del CHU por el boulevard Simone-Veil). Posición: sobre el trazado de OSM, junto al
// lugar de referencia geocodificado con la IGN y Nominatim (precisión de unos 100 m). Revisado el 05/12/2026.
const NANTES_6_7 = [
  { name: 'Mémorial', lat: 47.2096, lon: -1.5647 },
  { name: 'Parc des Chantiers', lat: 47.2061, lon: -1.5640 },
  { name: 'Estuaire', lat: 47.2040, lon: -1.5621 },
  { name: 'CHU', lat: 47.2006, lon: -1.5616 },
  { name: 'Basse-Île', lat: 47.1960, lon: -1.5623 },
  { name: 'Hôtel de Ville Rezé', lat: 47.1930, lon: -1.5665 },
];
module.exports = [
  { city: 'Toulouse', bbox: [43.45, 1.20, 43.75, 1.65], mode: 'metro', line: 'C', open: 'fin 2028', wd: 'Q110876443', osm: 'ligne c|m[ée]tro c' },
  { city: 'Lyon', bbox: [45.60, 4.70, 45.90, 5.10], mode: 'tram', line: '9', open: 'juin 2027', wd: 'Q116487249', osm: '\\bt ?9\\b|tram(way)? 9\\b' },
  { city: 'Lyon', bbox: [45.60, 4.70, 45.90, 5.10], mode: 'tram', line: '10', open: 'été 2027', wd: 'Q116706191', osm: '\\bt ?10\\b|tram(way)? 10\\b' },
  { city: 'Nantes', bbox: [47.10, -1.75, 47.35, -1.35], mode: 'tram', line: '6', open: 'fin 2027', wd: 'Q65129114', stations: NANTES_6_7, osm: '\\b(ligne|tram(way)?|l|t)( t)? ?6\\b' },
  { city: 'Nantes', bbox: [47.10, -1.75, 47.35, -1.35], mode: 'tram', line: '7', open: 'fin 2027', wd: 'Q65129096', stations: NANTES_6_7, osm: '\\b(ligne|tram(way)?|l|t)( t)? ?7\\b' },
  { city: 'Marseille', bbox: [43.15, 5.25, 43.45, 5.60], mode: 'tram', line: '3', open: '2030', wd: 'Q3238910', osm: '\\bt ?3\\b|tram(way)? 3\\b' },
  { city: 'Marseille', bbox: [43.15, 5.25, 43.45, 5.60], mode: 'tram', line: '2', open: '2030', wd: 'Q3238811', osm: '\\bt ?2\\b|tram(way)? 2\\b' },
  { city: 'Nice', bbox: [43.60, 7.05, 43.80, 7.40], mode: 'tram', line: '4', open: '2030', wd: 'Q114863245', osm: '\\bt ?4\\b|tram(way)? 4\\b' },
  { city: 'Nice', bbox: [43.60, 7.05, 43.80, 7.40], mode: 'tram', line: '5', open: 'de 2028 à 2031', osm: '\\bt ?5\\b|tram(way)? 5\\b' },
];
