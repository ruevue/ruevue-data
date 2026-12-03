'use strict';
// Futuras estaciones del Grand Paris Express: líneas y fecha de apertura prevista por tramo.
// Calendario confirmado por la Société des grands projets (consejo de supervisión del 24/09/2026).
// Fuentes: infra360.fr (28/09/2026) y constructionbtp.com (25/09/2026). Actualizar si cambia.
// Línea 18 (Massy‑Palaiseau – Christ de Saclay): «2027». El 23/11/2026 IDFM juzgó «très compromise» la apertura de diciembre;
// a 03/12/2026 no hay fecha nueva oficial. Comprobado el 03/12/2026.
// Las ubicaciones vienen del conjunto oficial «Point de localisation des gares du Grand Paris Express» (SGP, Licence Ouverte).
// El orden importa: gana la primera coincidencia (por eso «aeroport» va antes que «rer» en Le Bourget).
module.exports = [
  // Estaciones solo de la línea 14, ya en servicio: se ignoran.
  { re: /rungis|thiais|chevilly|bicetre|kremlin|maison blanche|saint ouen|hay les roses|pont cardinet|porte de clichy/, skip: true },
  // Ligne 18
  { re: /massy palaiseau/, lines: '18', open: '2027' },
  { re: /orsay|universite paris saclay/, lines: '18', open: '2027' },
  { re: /\bpalaiseau\b|polytechnique/, lines: '18', open: '2027' },
  { re: /cea|saint aubin|christ de saclay/, lines: '18', open: '2027' },
  { re: /massy opera/, lines: '18', open: 'automne 2027' },
  { re: /antonypole/, lines: '18', open: 'automne 2027' },
  { re: /aeroport d orly|orly aeroport/, lines: '18', open: 'automne 2027' },
  { re: /saint quentin est/, lines: '18', open: '2030' },
  { re: /satory/, lines: '18', open: '2030' },
  { re: /versailles/, lines: '18', open: '2030' },
  // Ligne 17
  { re: /bourget aeroport|aeroport du bourget/, lines: '17', open: 'automne 2028' },
  { re: /triangle de gonesse/, lines: '17', open: 'automne 2029' },
  { re: /parc des expositions/, lines: '17', open: 'automne 2029' },
  { re: /charles de gaulle|cdg|roissy/, lines: '17', open: '2030' },
  { re: /mesnil amelot/, lines: '17', open: '2030' },
  // Lignes 16 et 17
  { re: /saint denis pleyel|\bpleyel\b/, lines: '15 · 16 · 17', open: 'automne 2028' },
  { re: /bourget/, lines: '16 · 17', open: 'automne 2028' },
  // Ligne 16
  { re: /six routes|courneuve/, lines: '16', open: 'automne 2028' },
  { re: /blanc mesnil/, lines: '16', open: 'automne 2028' },
  { re: /aulnay/, lines: '16', open: 'automne 2029' },
  { re: /beaudottes/, lines: '16', open: 'automne 2029' },
  { re: /sevran livry/, lines: '16', open: 'automne 2029' },
  { re: /clichy montfermeil|montfermeil/, lines: '16', open: 'automne 2029' },
  { re: /chelles/, lines: '16', open: 'automne 2029' },
  // Ligne 15 Sud (automne 2027)
  { re: /noisy champs/, lines: '15 · 16', open: 'automne 2027' },
  { re: /champigny centre/, lines: '15', open: 'automne 2027' },
  { re: /pont de sevres/, lines: '15', open: 'automne 2027' },
  { re: /issy/, lines: '15', open: 'automne 2027' },
  { re: /fort d issy|vanves|clamart/, lines: '15', open: 'automne 2027' },
  { re: /chatillon|montrouge/, lines: '15', open: 'automne 2027' },
  { re: /bagneux/, lines: '15', open: 'automne 2027' },
  { re: /arcueil|cachan/, lines: '15', open: 'automne 2027' },
  { re: /gustave roussy|\bigr\b/, lines: '15', open: 'automne 2027' },
  { re: /louis aragon/, lines: '15', open: 'automne 2027' },
  { re: /vitry centre/, lines: '15', open: 'automne 2027' },
  { re: /ardoines/, lines: '15', open: 'automne 2027' },
  { re: /vert de maisons/, lines: '15', open: 'automne 2027' },
  { re: /echat/, lines: '15', open: 'automne 2027' },
  { re: /saint maur/, lines: '15', open: 'automne 2027' },
  { re: /bry villiers/, lines: '15', open: 'automne 2027' },
  // Ligne 15 Ouest (2031)
  { re: /saint cloud/, lines: '15', open: '2031' },
  { re: /rueil|suresnes|mont valerien/, lines: '15', open: '2031' },
  { re: /la defense/, lines: '15', open: '2031' },
  { re: /nanterre la folie/, lines: '15', open: '2031' },
  { re: /nanterre la boule/, lines: '15', open: '2031' },
  { re: /becon/, lines: '15', open: '2031' },
  { re: /bois colombes/, lines: '15', open: '2031' },
  { re: /agnettes/, lines: '15', open: '2031' },
  { re: /gresillons/, lines: '15', open: '2031' },
  // Ligne 15 Est (2031)
  { re: /stade de france/, lines: '15', open: '2031' },
  { re: /mairie d aubervilliers/, lines: '15', open: '2031' },
  { re: /fort d aubervilliers/, lines: '15', open: '2031' },
  { re: /drancy/, lines: '15', open: '2031' },
  { re: /pablo picasso/, lines: '15', open: '2031' },
  { re: /pont de bondy/, lines: '15', open: '2031' },
  { re: /\bbondy\b/, lines: '15', open: '2031' },
  { re: /bois perrier|rosny/, lines: '15', open: '2031' },
  { re: /val de fontenay/, lines: '15', open: '2031' },
  { re: /nogent|perreux/, lines: '15', open: '2031' },
];
