// Every static code snippet on the page. vite.config.ts highlights these
// with Shiki at build time, so the page ships HTML and no highlighter.
// Keep this file free of browser code: the config imports it in Node.

export type Lang = "bash" | "js"
export type Snippet = { code: string; lang: Lang }

export const INSTALL = "npm i @duoquote/polytini"
export const INSTALL_JSR = "deno add jsr:@duoquote/polytini"

// Checked against src/: the outputs and the error are what these calls give.
export const BASICS = `import { decode, encode } from '@duoquote/polytini';

decode('_p~iF~ps|U_ulLnnqC_mqNvxq\`@');
// [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]

encode([[38.5, -120.2], [40.7, -120.95]]);
// '_p~iF~ps|U_ulLnnqC'

// OSRM polyline6, as [lng, lat]
decode(osrmGeometry, { precision: 6, order: 'lnglat' });

// A cut-off string throws: PolylineError, code 'truncated', index 17
decode('_p~iF~ps|U_ulLnnq');
decode('_p~iF~ps|U_ulLnnq', { strict: false }); // [[38.5, -120.2]]`

// The examples from docs/cli.md: Westminster, Buckingham Palace and
// Trafalgar Square, one way and back. The string has no backtick,
// backslash, | or ^, and polylines never contain ' " $ % or !, so double
// quotes keep it intact in every shell; the coordinates need no quotes.
export const CLI = [
  'npx @duoquote/polytini decode "kviyHviWkCbkBsg@guA"',
  "npx @duoquote/polytini encode 51.5007,-0.1246 51.5014,-0.1419 51.5079,-0.1281",
]

export const INTEGRATIONS: { id: string; label: string; code: string; note: string }[] = [
  {
    id: "maplibre",
    label: "MapLibre / Mapbox GL",
    code: `import { addPolylineLayer, setPolylineData } from '@duoquote/polytini/maplibre'; // or /mapbox
import { osrm6 } from '@duoquote/polytini/presets';

map.on('load', () => {
  addPolylineLayer(map, 'route', route.geometry, {
    ...osrm6,
    layer: { paint: { 'line-width': 4 } },
  });
});

// Later, other lines in the same source
setPolylineData(map, 'route', [a.geometry, b.geometry], osrm6);`,
    note: "It adds a GeoJSON source and a line layer. polylineSource() and polylineData() build the source and the FeatureCollection without touching a map.",
  },
  {
    id: "leaflet",
    label: "Leaflet",
    code: `import L from 'leaflet';
import { install } from '@duoquote/polytini/leaflet';
install(L); // or: import '@duoquote/polytini/leaflet/auto' when Leaflet is the global L

const line = L.Polyline.fromEncoded(str, { color: 'red', precision: 6 }).addTo(map);
line.toEncoded();                                  // '...'
L.Polygon.fromEncoded([outer, hole]).toEncoded();  // ['...', '...']`,
    note: "Leaflet 1.9 and the Leaflet 2 betas. Leaflet 2's namespace is frozen, so there install skips the lower-case factories.",
  },
  {
    id: "google",
    label: "Google Maps",
    code: `import { decodePath, encodePath } from '@duoquote/polytini/google';

const path = decodePath(route.polyline.encodedPolyline); // LatLng[] once Maps has loaded
new google.maps.Polyline({ path, map });
encodePath(polyline.getPath());                           // MVCArray<LatLng> to string`,
    note: "A drop-in for google.maps.geometry.encoding.decodePath and encodePath, strict by default too.",
  },
]

/** Everything to highlight at build time. */
export const SNIPPETS: Snippet[] = [
  ...[INSTALL, INSTALL_JSR, ...CLI].map((code) => ({ code, lang: "bash" as const })),
  ...[BASICS, ...INTEGRATIONS.map((i) => i.code)].map((code) => ({ code, lang: "js" as const })),
]

export const snippetKey = (code: string, lang: string) => `${lang}\n${code}`
