// Deltas at the top of the fast loops' 32-bit range, on every entry and
// every encoder that has a fast loop, against test/reference.js. Until
// 0.1.11 a delta of exactly +2^30 units (two rounded values at -2^29 and
// +2^29) passed the fast loops' range check, and its zigzag value 2^31
// overflowed 32-bit math: the string got "undefined" or "?" in place of the
// value. The cases here are the deltas +-(2^30 - 1), +-2^30, +-(2^30 + 1),
// +-(2^31 - 1) and +-2^31 at precisions 0, 5, 6 and 7, reached through
// exact values, halves and values that round to them, in lines short and
// long enough for every entry's code paths. Decoding the same strings is
// checked too.
import { test, eq, entries, freshWasm } from './lib.js';
import * as ref from './reference.js';
import * as localStream from '../src/stream.js';
import * as F from '../src/flexible.js';
import * as lite from '../src/lite.js';
import { encodePath } from '../src/google.js';
import { fromGeoJSON as turfFromGeoJSON } from '../src/turf.js';
import { install } from '../src/leaflet.js';
import OlPolyline from 'ol/format/Polyline.js';
import LineString from 'ol/geom/LineString.js';
import { createPolylineFormat } from '../src/openlayers.js';

const S = globalThis.__polytiniTest?.stream ?? localStream;
const all = await entries();

const f64 = new Float64Array(1), i64 = new BigInt64Array(f64.buffer);
// The double j steps away from x (toward larger magnitude for j > 0).
const step = (x, j) => {
  f64[0] = x;
  i64[0] += BigInt(j);
  return f64[0];
};

// Two scaled values a and b with b - a near d: exact integers, halves, a
// quarter off either way, and the doubles next to the halves, so rounding
// lands on both sides of every boundary.
function pairs(d) {
  const h = d / 2, out = [[-h, h]];
  for (const o of [0.25, -0.25, 0.5, -0.5]) out.push([-h + o, h + o], [-h - o, h - o]);
  if (d % 2) for (const j of [-1, 1]) out.push([-step(h, j), step(h, j)]);
  out.push([0, d], [-d, 0]);
  return out;
}
const DELTAS = [2 ** 30 - 1, 2 ** 30, 2 ** 30 + 1, 2 ** 31 - 1, 2 ** 31].flatMap((d) => [d, -d]);
// Lengths that reach every path: the core's string loop, the Buffer and
// TextDecoder loops (from 100 points, or 512 in some entries) and /wasm's
// module (from 32 points).
const LENGTHS = [2, 3, 40, 130, 600];

// [lat, lng] lines: the pair alternating on one axis, a small step on the
// other, and both axes swapped too.
function lines() {
  const out = [];
  for (const p of [0, 5, 6, 7]) {
    const f = 10 ** p;
    for (const d of DELTAS)
      for (const [a, b] of pairs(d))
        for (const n of LENGTHS) {
          const line = Array.from({ length: n }, (_, i) => [(i % 2 ? b : a) / f, i / f]);
          out.push({ p, d, line }, { p, d, line: line.map(([x, y]) => [y, x]) });
        }
  }
  return out;
}
const CASES = lines();
const label = (c, what) => `${what}, precision ${c.p}, delta ${c.d}, ${c.line.length} points, first ${c.line[0]}`;
const tryIt = (fn) => {
  try {
    return fn();
  } catch (e) {
    return 'threw ' + e;
  }
};

for (const { name, api } of all)
  test(`boundary: ${name}: encode, encodeFlat and fromGeoJSON match the reference`, () => {
    for (const c of CASES) {
      const want = ref.encode(c.line, c.p), flat = c.line.flat();
      eq(tryIt(() => api.encode(c.line, c.p)), want, label(c, 'encode'));
      eq(tryIt(() => api.encode(c.line, { precision: c.p })), want, label(c, 'encode, options object'));
      eq(tryIt(() => api.encode(c.line.map(([x, y]) => [y, x]), { precision: c.p, order: 'lnglat' })), want, label(c, 'encode lnglat'));
      eq(tryIt(() => api.encodeFlat(flat, c.p)), want, label(c, 'encodeFlat'));
      eq(tryIt(() => api.encodeFlat(new Float64Array(flat), c.p)), want, label(c, 'encodeFlat Float64Array'));
      eq(tryIt(() => api.fromGeoJSON({ type: 'LineString', coordinates: c.line.map(([x, y]) => [y, x]) }, c.p)), want, label(c, 'fromGeoJSON'));
    }
  });

test('boundary: factor options take the same fast loops', () => {
  for (const factor of [1, 3, 1e6]) {
    const line = [[-536870911.75 / factor, 0], [536870911.75 / factor, 0], [-536870911.5 / factor, 0]];
    const want = ref.encode(line.map(([x, y]) => [x * factor, y * factor]), 0);
    for (const { name, api } of all) eq(tryIt(() => api.encode(line, { factor })), want, `${name} encode, factor ${factor}`);
  }
});

test('boundary: wasm encodeMany matches the reference', () => {
  for (const { name, api } of all.filter((e) => e.api.encodeMany)) {
    for (const p of [0, 5, 6, 7]) {
      const group = CASES.filter((c) => c.p == p && c.line.length < 600);
      eq(tryIt(() => api.encodeMany(group.map((c) => c.line), p)), group.map((c) => ref.encode(c.line, p)), `${name} encodeMany, precision ${p}`);
      // One line at a time too, short and long, so both of its paths run.
      for (const c of group.filter((c) => c.line.length == 2 || c.line.length == 130)) eq(tryIt(() => api.encodeMany([c.line, c.line], p)), [ref.encode(c.line, p), ref.encode(c.line, p)], label(c, name + ' encodeMany'));
    }
  }
});

// The string-builtins module sized its buffer for 6 characters per value,
// but a zigzag value from 2^30 up (a delta from 2^29) takes 7. A buffer left
// by an earlier, shorter decode could then be too small, and encode threw a
// RuntimeError. A fresh copy of the module for each length, so no earlier
// call has grown the buffer already. Not in Workers, which can't import one.
if (!globalThis.__polytiniTest)
  test('boundary: wasm encode after a decode, with 7 characters per value', async () => {
    const big = (2 ** 29 + 5) / 2 / 1e5;
    for (const len of [520, 560, 596, 2000]) {
      const api = await freshWasm();
      await api.init();
      for (const n of [16, 31, 63, 127, 255]) {
        const line = Array.from({ length: n }, (_, i) => (i % 2 ? [big, -big] : [-big, big]));
        api.decodeFlat('?'.repeat(len));
        eq(tryIt(() => api.encode(line)), ref.encode(line), `encode of ${n} points after decoding ${len} characters`);
        api.decodeFlat('?'.repeat(len));
        eq(tryIt(() => api.encodeFlat(line.flat())), ref.encode(line), `encodeFlat of ${n} points after decoding ${len} characters`);
      }
    }
  });

test('boundary: the stream encoder matches the reference, in one write and point by point', () => {
  for (const c of CASES.filter((c) => c.line.length <= 130)) {
    const want = ref.encode(c.line, c.p);
    let e = new S.PolylineEncoder({ precision: c.p });
    eq(tryIt(() => e.write(c.line) + e.end()), want, label(c, 'stream'));
    e = new S.PolylineEncoder({ precision: c.p });
    eq(tryIt(() => c.line.map((pt) => e.write(pt)).join('') + e.end()), want, label(c, 'stream, point by point'));
    e = new S.PolylineEncoder({ precision: c.p, flat: true });
    eq(tryIt(() => e.write(c.line.flat()) + e.end()), want, label(c, 'stream flat'));
  }
});

const Poly = class {
  constructor(l) {
    this.l = l;
  }
  getLatLngs() {
    return this.l;
  }
};
const L = install({ Polyline: Poly, Polygon: class extends Poly {} });
const Ol = createPolylineFormat({ Polyline: OlPolyline, LineString });
const lnglat = (c) => c.line.map(([x, y]) => [y, x]);
const INTEGRATIONS = {
  'google tuples': (c) => encodePath(c.line, { precision: c.p }),
  'google LatLng': (c) => encodePath(c.line.map(([x, y]) => ({ lat: () => x, lng: () => y })), { precision: c.p }),
  turf: (c) => turfFromGeoJSON({ type: 'LineString', coordinates: lnglat(c) }, { precision: c.p })[0],
  leaflet: (c) => new L.Polyline(c.line.map(([lat, lng]) => ({ lat, lng }))).toEncoded(c.p),
  'leaflet PolylineUtil': (c) => L.PolylineUtil.encode(c.line, c.p),
};
for (const [name, fn] of Object.entries(INTEGRATIONS))
  test(`boundary: ${name} matches the reference`, () => {
    for (const c of CASES.filter((c) => c.line.length <= 130)) eq(tryIt(() => fn(c)), ref.encode(c.line, c.p), label(c, name));
  });

// ol rounds its own way (half up, -0.5 to 0), so this compares with ol itself.
test('boundary: openlayers matches ol', () => {
  for (const c of CASES.filter((c) => c.line.length <= 130)) {
    const geom = new LineString(lnglat(c)), factor = 10 ** c.p;
    eq(tryIt(() => new Ol({ factor }).writeGeometry(geom)), new OlPolyline({ factor }).writeGeometry(geom), label(c, 'openlayers'));
  }
});

test('boundary: /lite matches the reference wherever it encodes', () => {
  for (const c of CASES.filter((c) => c.p <= 6)) {
    let got;
    try {
      got = lite.encode(c.line, c.p);
    } catch {
      // Its range ends before 2^29, and it throws past it.
      continue;
    }
    eq(got, ref.encode(c.line, c.p), label(c, 'lite'));
  }
});

test('boundary: /flexible\'s fast loop matches its exact one', () => {
  for (const c of CASES.filter((c) => c.p <= 6 && c.line.length <= 130)) {
    // A flat array always takes the exact loop.
    const want = F.encode(c.line.flat(), { precision: c.p });
    eq(tryIt(() => F.encode(c.line, { precision: c.p })), want, label(c, 'flexible'));
    const three = c.line.map(([x, y], i) => [x, y, (i % 2 ? 1 : -1) * Math.abs(c.d / 2)]);
    eq(tryIt(() => F.encode(three, { precision: c.p, thirdDim: F.ALTITUDE })), F.encode(three.flat(), { precision: c.p, thirdDim: F.ALTITUDE }), label(c, 'flexible 3D'));
  }
});

// The decoders read at most 6 characters per value in their fast loops and
// leave the rest to the exact one, so these strings are mostly slow-path
// input. Long ones also check the sums past 2^31.
test('boundary: decoding the same strings matches the reference on every entry', () => {
  const strs = new Map();
  for (const c of CASES) if (c.line.length <= 130) strs.set(ref.encode(c.line, c.p) + '|' + c.p, c.p);
  for (const [key, p] of strs) {
    const s = key.slice(0, key.lastIndexOf('|')), want = ref.decode(s, p);
    for (const { name, api } of all) {
      eq(tryIt(() => api.decode(s, p)), want, `${name} decode ${s.slice(0, 30)} precision ${p}`);
      eq(tryIt(() => Array.from(api.decodeFlat(s, p))), want.flat(), `${name} decodeFlat ${s.slice(0, 30)} precision ${p}`);
      eq(tryIt(() => api.decodeLatLng(s, p)), want.map(([lat, lng]) => ({ lat, lng })), `${name} decodeLatLng ${s.slice(0, 30)}`);
      if (api.decodeMany) eq(tryIt(() => Array.from(api.decodeMany([s, s], p).coords)), [...want.flat(), ...want.flat()], `${name} decodeMany ${s.slice(0, 30)}`);
    }
    const d = new S.PolylineDecoder({ precision: p });
    eq(tryIt(() => [...d.write(s), ...d.end()]), want, `stream decode ${s.slice(0, 30)}`);
  }
});
