'use strict';
// Fechas de apertura anunciadas para las líneas de metro y tranvía en obras fuera de Île-de-France.
// Se usan para las estaciones «en construcción» de OpenStreetMap. Revisar cuando cambie un calendario.
// Fuentes (noviembre de 2026): Toulouse Métropole, SYTRAL Mobilités, Nantes Métropole, Eurométropole de Strasbourg,
// Métropole Aix-Marseille-Provence y Métropole Nice Côte d'Azur (vía transbus.org, actualizado el 24/10/2026).
// bbox: [latMin, lonMin, latMax, lonMax]. line: número de línea tal como suele figurar en OSM (sin la «T»).
module.exports = [
  { city: 'Toulouse', bbox: [43.45, 1.20, 43.75, 1.65], mode: 'metro', line: 'C', open: 'fin 2028' },
  { city: 'Lyon', bbox: [45.60, 4.70, 45.90, 5.10], mode: 'tram', line: '9', open: '2027' },
  { city: 'Lyon', bbox: [45.60, 4.70, 45.90, 5.10], mode: 'tram', line: '10', open: 'été 2027' },
  { city: 'Nantes', bbox: [47.10, -1.75, 47.35, -1.35], mode: 'tram', line: '6', open: 'fin 2027' },
  { city: 'Nantes', bbox: [47.10, -1.75, 47.35, -1.35], mode: 'tram', line: '7', open: 'fin 2027' },
  { city: 'Strasbourg', bbox: [48.45, 7.60, 48.70, 7.90], mode: 'tram', line: 'C', open: '2027' },
  { city: 'Marseille', bbox: [43.15, 5.25, 43.45, 5.60], mode: 'tram', line: '3', open: '2029' },
  { city: 'Marseille', bbox: [43.15, 5.25, 43.45, 5.60], mode: 'tram', line: '2', open: 'fin 2030' },
  { city: 'Nice', bbox: [43.60, 7.05, 43.80, 7.40], mode: 'tram', line: '4', open: '2030' },
  { city: 'Nice', bbox: [43.60, 7.05, 43.80, 7.40], mode: 'tram', line: '5', open: 'de 2028 à 2031' },
];
