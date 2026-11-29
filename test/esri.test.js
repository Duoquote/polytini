// Tests for Esri's compressed geometry (src/esri.js): real responses from
// Esri's public sample server, checked against the full route geometry in
// the same responses, Esri's documented "+1lmo -> 55000", agreement with
// @esri/arcgis-rest-routing's decompressGeometry, and an independent BigInt
// version of the format. Sources and licenses: test/fixtures/esri/NOTES.md.
import { test, eq, throws, ok, json } from './lib.js';
import { decompressGeometry } from '@esri/arcgis-rest-routing';
import * as E from '../src/esri.js';
import { PolylineError } from '../src/core.js';

const sample = json('fixtures/esri/sandiego.json');

// Expects a PolylineError with this code and index.
const fails = (fn, code, index) => eq([throws(fn, code).index], [index], code);

// mulberry32, the same PRNG the benchmark fixtures use.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The format, written to be easy to check: BigInt values, a tokenizer that
// splits on signs and "|", and rounding half away from zero.
const int = (t) => (t[0] == '-' ? -1n : 1n) * [...t.slice(1)].reduce((v, c) => v * 32n + BigInt(parseInt(c, 32)), 0n);
const str = (v) => (v < 0n ? '-' : '+') + (v < 0n ? -v : v).toString(32);
function specDecode(s) {
  const parts = s.split('|').map((p) => p.match(/[+-][0-9a-v]+/g) ?? []);
  let xy = parts[0].map(int), flags = 0n, f;
  if (xy[0] == 0n) {
    ok(xy[1] == 1n);
    flags = xy[2];
    f = xy[3];
    xy = xy.slice(4);
  } else {
    f = xy[0];
    xy = xy.slice(1);
  }
  const sums = (vals, d) => {
    const sum = [0n, 0n];
    return vals.map((v, i) => (sum[i % d] += v));
  };
  const x = sums(xy, 2), pts = [];
  for (let i = 0; i < x.length; i += 2) pts.push([Number(x[i]) / Number(f), Number(x[i + 1]) / Number(f)]);
  let k = 1;
  for (const bit of [1n, 2n]) {
    if (!(flags & bit)) continue;
    const [zf, ...zs] = parts[k++].map(int), z = sums(zs, 1);
    eq(z.length, pts.length);
    pts.forEach((p, i) => p.push(Number(z[i]) / Number(zf)));
  }
  return pts;
}
const round = (x) => BigInt(Math.sign(x) * Math.round(Math.abs(x)));
function specEncode(pts, f, zf, mf) {
  const deltas = (vals) => {
    let last = 0n;
    return vals.map((v) => {
      const d = v - last;
      last = v;
      return str(d);
    }).join('');
  };
  const col = (j, g) => pts.map((p) => round(p[j] * g));
  const xs = col(0, f), ys = col(1, f);
  let last = [0n, 0n], s = '';
  for (let i = 0; i < pts.length; i++) {
    s += str(xs[i] - last[0]) + str(ys[i] - last[1]);
    last = [xs[i], ys[i]];
  }
  if (!zf && !mf) return str(BigInt(f)) + s;
  s = '+0+1' + str(BigInt((zf ? 1 : 0) + (mf ? 2 : 0))) + str(BigInt(f)) + s;
  if (zf) s += '|' + str(BigInt(zf)) + deltas(col(2, zf));
  if (mf) s += '|' + str(BigInt(mf)) + deltas(col(zf ? 3 : 2, mf));
  return s;
}

// Random lines in degrees or in Web Mercator meters, sometimes with z and m.
function randomLine(r, n, mercator) {
  const span = mercator ? 2e7 : 180, step = mercator ? 5000 : 0.05;
  let x = (r() - 0.5) * span, y = (r() - 0.5) * span * 0.9, z = r() * 3000 - 100, m = 0;
  const pts = [];
  for (let i = 0; i < n; i++) {
    x += (r() - 0.5) * step;
    y += (r() - 0.5) * step;
    z += (r() - 0.5) * 20;
    m += r() * 0.01;
    pts.push([x, y, z, m]);
  }
  return pts;
}

test("Esri's documented sample: +1lmo is 55000", () => {
  eq(E.header('+1lmo'), { factor: 55000, hasZ: false, hasM: false });
  eq(E.decode('+1lmo'), { factor: 55000, hasZ: false, hasM: false, paths: [[]] });
  eq(E.encode([], { factor: 55000 }), '+1lmo');
});

test('the sample server responses: every direction decodes onto the route', async () => {
  const { responses } = await sample;
  let strings = 0;
  for (const r of responses) {
    const route = r.routePath;
    let at = 0;
    for (const g of r.compressedGeometry) {
      const d = E.decode(g), h = E.header(g), pts = d.paths[0];
      eq(h, { factor: d.factor, hasZ: d.hasZ, hasM: d.hasM, ...(d.hasM && { mFactor: d.mFactor }) });
      eq(d.hasM, r.hasM);
      eq(d.hasZ, false);
      // The first direction is the start, a single point twice.
      ok(pts.length >= 2);
      // Each vertex is a route vertex, in order. The service rounds its own
      // coordinates, not the route's as printed: they're up to 1.5 units
      // of the factor apart (8e-8 degrees, 9 mm). The m-values measure
      // each direction on its own, so they aren't the route's.
      for (const p of pts) {
        let j = at;
        while (j < route.length && !(Math.abs(route[j][0] - p[0]) <= 1.5 / d.factor && Math.abs(route[j][1] - p[1]) <= 1.5 / d.factor)) j++;
        ok(j < route.length, `vertex of ${g.slice(0, 20)} on the route`);
        at = j;
      }
      eq(pts, specDecode(g));
      strings++;
    }
    eq(at, route.length - 1, 'the directions reach the end of the route');
  }
  eq(strings, 36);
});

test('the sample server responses encode back to themselves', async () => {
  const { responses } = await sample;
  let auto = 0, autoM = 0, withM = 0;
  for (const r of responses) {
    for (const g of r.compressedGeometry) {
      const d = E.decode(g);
      eq(E.encode(d), g);
      eq(E.encode(d.paths[0], { factor: d.factor, hasM: d.hasM, mFactor: d.mFactor }), g);
      eq(specEncode(d.paths[0], d.factor, 0, d.mFactor), g);
      // Without factors, encode picks Esri's: the xy factor matched every
      // time; the m factor three times out of four, as the decoded
      // m-values are a little smaller than the ones the service had.
      const a = E.header(E.encode(d.paths[0], { hasM: d.hasM }));
      if (a.factor == d.factor) auto++;
      if (d.hasM) {
        withM++;
        if (a.mFactor == d.mFactor) autoM++;
        else eq(a.mFactor, d.mFactor + 1);
      }
    }
  }
  eq(auto, 36);
  eq(withM, 12);
  eq(autoM, 8);
});

test('decode agrees with @esri/arcgis-rest-routing on real and random strings', async () => {
  const { responses } = await sample;
  for (const r of responses.filter((r) => !r.hasM)) for (const g of r.compressedGeometry) eq(E.decode(g).paths, decompressGeometry(g).paths);
  const r = rng(1);
  for (let k = 0; k < 3000; k++) {
    const pts = randomLine(r, 1 + Math.floor(r() * 80), k % 2), g = E.encode(pts.map((p) => p.slice(0, 2)), k % 3 ? {} : { factor: 1 + Math.floor(r() * 1e6) });
    eq(E.decode(g).paths, decompressGeometry(g).paths, `line ${k}`);
  }
});

test('encode and decode agree with the spec, with z and m, at many factors', () => {
  const r = rng(2);
  for (let k = 0; k < 3000; k++) {
    const pts = randomLine(r, 1 + Math.floor(r() * 60), k % 2), hasZ = k % 4 > 1, hasM = k % 2 == 1;
    const f = k % 5 ? undefined : 1 + Math.floor(r() * 1e7), zf = k % 7 ? undefined : 100, mf = k % 3 ? undefined : 1e6;
    const input = pts.map((p) => (hasZ ? (hasM ? p : p.slice(0, 3)) : hasM ? [p[0], p[1], p[3]] : p.slice(0, 2)));
    const g = E.encode(input, { factor: f, hasZ, hasM, zFactor: zf, mFactor: mf }), h = E.header(g);
    eq(g, specEncode(input, h.factor, h.zFactor, h.mFactor), `line ${k}`);
    const d = E.decode(g);
    eq(d.paths[0], specDecode(g), `line ${k}`);
    eq([d.hasZ, d.hasM], [hasZ, hasM]);
    eq(E.encode(d), g, `line ${k}`);
    // Within half a unit of each factor, plus what scaling in floats loses.
    const fs = [h.factor, h.factor, ...(hasZ ? [h.zFactor] : []), ...(hasM ? [h.mFactor] : [])];
    ok(d.paths[0].every((p, i) => p.every((v, j) => Math.abs(v - input[i][j]) <= 0.5 / fs[j] + Math.abs(input[i][j]) * 1e-15)), `line ${k}`);
    // Automatic factors keep every value within 32 bits.
    if (f == null) ok(Math.max(...input.flatMap((p) => [Math.abs(p[0]), Math.abs(p[1])])) * h.factor <= 2147483647.5);
  }
});

test('round trips are exact at the factor', () => {
  const r = rng(3);
  for (let k = 0; k < 500; k++) {
    const f = [1, 10, 100, 1000, 1e5, 55000, 2 ** 20][k % 7];
    const pts = randomLine(r, 40, k % 2).map((p) => [Math.round(p[0] * f) / f, Math.round(p[1] * f) / f]);
    eq(E.decode(E.encode(pts, { factor: f })).paths[0], pts);
  }
});

test('the automatic factors', () => {
  // Esri's rule: the largest whole number that keeps |value| * factor
  // within 2^31 - 1, and 2^31 - 1 when every value is 0 or below 1.
  eq(E.header(E.encode([[-117.195859109798, 32.7]])).factor, 18323886);
  eq(E.header(E.encode([[-13046183.359756097, 3860308.1]])).factor, 164);
  eq(E.header(E.encode([[0, 0]])).factor, 2147483647);
  eq(E.header(E.encode([[0.5, -0.25]])).factor, 2147483647);
  eq(E.header(E.encode([[1e12, 0]])).factor, 1);
  eq(E.header(E.encode([[1, 2, 0]], { hasM: true })).mFactor, 2147483647);
  eq(E.header(E.encode([[1, 2, 300, 7]], { hasZ: true, hasM: true })), { factor: 1073741823, hasZ: true, hasM: true, zFactor: 7158278, mFactor: 306783378 });
  eq(E.encode([]), '+1vvvvvv');
  // An empty path with z and m.
  eq(E.decode(E.encode([], { hasZ: true, hasM: true })), { factor: 2147483647, hasZ: true, hasM: true, zFactor: 2147483647, mFactor: 2147483647, paths: [[]] });
});

test('the newer form: z only, m only, both, and no flags', () => {
  eq(E.encode([[1, 2, 3]], { factor: 1, hasZ: true, zFactor: 1 }), '+0+1+1+1+1+2|+1+3');
  eq(E.encode([[1, 2, 3]], { factor: 1, hasM: true, mFactor: 1 }), '+0+1+2+1+1+2|+1+3');
  eq(E.encode([[1, 2, 3, 4]], { factor: 1, hasZ: true, hasM: true, zFactor: 1, mFactor: 1 }), '+0+1+3+1+1+2|+1+3|+1+4');
  eq(E.decode('+0+1+1+1+1+2|+1+3').paths, [[[1, 2, 3]]]);
  eq(E.decode('+0+1+2+1+1+2|+1+3'), { factor: 1, hasZ: false, hasM: true, mFactor: 1, paths: [[[1, 2, 3]]] });
  eq(E.decode('+0+1+3+a+a+k-a+a|+2+4-2|+4+8+4').paths, [[[1, 2, 2, 2], [0, 3, 1, 3]]]);
  // Flags 0: the newer header, no parts.
  eq(E.decode('+0+1+0+a+a+k'), { factor: 10, hasZ: false, hasM: false, paths: [[[1, 2]]] });
  // -0 starts the newer form too, as in Esri's decoder.
  eq(E.decode('-0+1+0+1+1+2').paths, [[[1, 2]]]);
  // A z or m factor that isn't a power of ten, and negative values.
  eq(E.decode('+0+1+1+2-2-4|+3-9').paths, [[[-1, -2, -3]]]);
  // Without flags encode writes the classic form, and ignores a third value.
  eq(E.encode([[1, 2, 3]], { factor: 1 }), '+1+1+2');
  eq(E.encode({ paths: [[[1, 2, 3]]], hasZ: true, factor: 1, zFactor: 1 }), '+0+1+1+1+1+2|+1+3');
  // Options win over the polyline's fields.
  eq(E.encode({ paths: [[[1, 2, 3]]], hasZ: true, factor: 1, zFactor: 1 }, { hasZ: false }), '+1+1+2');
});

test('large values, negative values and the 2^53 limit', () => {
  // Values past 32 bits decode exactly, where Esri's C# sample would wrap.
  eq(E.decode('+1+' + (2 ** 40).toString(32) + '-' + (2 ** 52).toString(32)).paths, [[[2 ** 40, -(2 ** 52)]]]);
  eq(E.decode('+1+' + (2 ** 53 - 1).toString(32) + '+0').paths, [[[2 ** 53 - 1, 0]]]);
  fails(() => E.decode('+1+' + (2 ** 53).toString(32) + '+0'), 'overflow', 13);
  // A sum past 2^53, from values below it.
  const half = (2 ** 52).toString(32);
  fails(() => E.decode(`+1+${half}+0+${half}+0`), 'overflow', 28);
  eq(E.decode(`+1+${half}+0-${half}+0`).paths, [[[2 ** 52, 0], [0, 0]]]);
  fails(() => E.decode('+' + (2 ** 53).toString(32)), 'overflow', 12);
  // Encode keeps rounded values below 2^52, so deltas are exact.
  eq(E.encode([[2 ** 51, -(2 ** 51)], [-(2 ** 51), 2 ** 51]], { factor: 1 }), specEncode([[2 ** 51, -(2 ** 51)], [-(2 ** 51), 2 ** 51]], 1));
  fails(() => E.encode([[0, 0], [2 ** 52, 0]], { factor: 1 }), 'overflow', 1);
  fails(() => E.encode([[1e300, 0]]), 'overflow', 0);
  // Factors up to 2^53.
  eq(E.decode(E.encode([[0.5, 0]], { factor: 2 ** 53 - 1 })).factor, 2 ** 53 - 1);
});

test('rounds half away from zero', () => {
  eq(E.encode([[0.5, -0.5], [1.5, -1.5], [2.5, -2.5]], { factor: 1 }), '+1+1-1+1-1+1-1');
  eq(E.encode([[0.49999999999999994, -0.49999999999999994]], { factor: 1 }), '+1+0+0');
  eq(E.encode([[-0, -0.2]], { factor: 1 }), '+1+0+0');
});

test('decode errors, with the index', () => {
  const e = (fn) => {
    try {
      fn();
    } catch (err) {
      return err;
    }
  };
  const err = e(() => E.decode('+1m91-6fkfr+202gx+0+0'));
  ok(err instanceof PolylineError);
  eq([err.code, err.index], ['char', 16]);
  fails(() => E.decode(''), 'truncated', 0);
  fails(() => E.decode('+'), 'truncated', 1);
  fails(() => E.decode('1m91'), 'char', 0);
  fails(() => E.decode('++1'), 'char', 1);
  fails(() => E.decode('+1m91+1'), 'truncated', 7);
  fails(() => E.decode('+1m91+1+'), 'truncated', 8);
  fails(() => E.decode('+1m91+1++2'), 'char', 8);
  fails(() => E.decode('+1m91+1+2 '), 'char', 9);
  fails(() => E.decode('+1m91+1+2|+1'), 'char', 9);
  fails(() => E.decode('+1M91'), 'char', 2);
  fails(() => E.decode('+1m91+1w'), 'char', 7);
  fails(() => E.decode('+1+1+é'), 'char', 5);
  // The header.
  fails(() => E.decode('-5+1+2'), 'version', 0);
  fails(() => E.decode('+0'), 'truncated', 2);
  fails(() => E.decode('+0+2+0+1'), 'version', 2);
  fails(() => E.decode('+0+1+4+1'), 'version', 4);
  fails(() => E.decode('+0+1-1+1'), 'version', 4);
  fails(() => E.decode('+0+1+0+0'), 'version', 6);
  fails(() => E.decode('+0+1+0-a'), 'version', 6);
  fails(() => E.decode('+0+1+1+1+1+2'), 'truncated', 12);
  fails(() => E.decode('+0+1+2+1+1+2'), 'truncated', 12);
  fails(() => E.decode('é+1'), 'char', 0);
  fails(() => E.decode('+0+1+3+1+1+2|+1+3'), 'truncated', 17);
  fails(() => E.decode('+0+1+1+1+1+2|'), 'truncated', 13);
  fails(() => E.decode('+0+1+1+1+1+2|+0+3'), 'version', 13);
  fails(() => E.decode('+0+1+2+1+1+2|x'), 'char', 13);
  // The parts have to have one value per point.
  fails(() => E.decode('+0+1+1+1+1+2|+1'), 'truncated', 15);
  fails(() => E.decode('+0+1+1+1+1+2|+1+3+4'), 'truncated', 12);
  fails(() => E.decode('+0+1+3+1+1+2|+1+3|+1'), 'truncated', 20);
  fails(() => E.decode('+0+1+3+1+1+2|+1|+1+4'), 'truncated', 15);
  fails(() => E.decode('+0+1+3+1+1+2|+1+3|+1+4+5'), 'truncated', 12);
  fails(() => E.decode('+0+1+1+1+1+2|+1+3|+1'), 'char', 17);
  throws(() => E.decode(null), 'input');
  throws(() => E.header(5), 'input');
});

test('lenient decode and onIssue', () => {
  const issues = [];
  const on = (x) => issues.push([x.code, x.index]);
  eq(E.decode('+1+1+2 +3+4x+5', { strict: false, onIssue: on }).paths, [[[1, 2], [4, 6]]]);
  eq(issues, [['char', 6], ['char', 11], ['truncated', 14]]);
  fails(() => E.decode('+1+1+2 +3+4x+5'), 'char', 6);
  issues.length = 0;
  // A sign without digits is skipped.
  eq(E.decode('+1+1+-2+3', { strict: false, onIssue: on }).paths, [[[1, -2]]]);
  eq(issues, [['char', 5], ['truncated', 9]]);
  issues.length = 0;
  eq(E.decode('+1+1+2+', { strict: false, onIssue: on }).paths, [[[1, 2]]]);
  eq(issues, [['truncated', 7]]);
  issues.length = 0;
  // Parts of different lengths: the shortest wins.
  eq(E.decode('+0+1+3+1+1+2+3+4|+1+5|+1+6+7', { strict: false, onIssue: on }).paths, [[[1, 2, 5, 6]]]);
  eq(issues, [['truncated', 21]]);
  issues.length = 0;
  eq(E.decode('+0+1+1+1+1+2+3+4|+1+5+6+7', { strict: false, onIssue: on }).paths, [[[1, 2, 5], [4, 6, 11]]]);
  eq(issues, [['truncated', 16]]);
  // Values past 2^53 are reported once and read inexactly.
  issues.length = 0;
  E.decode('+1+' + (2 ** 60).toString(32) + '+1', { strict: false, onIssue: on });
  eq(issues, [['overflow', 14]]);
  // Without onIssue, and the header is still strict.
  eq(E.decode('+1+1+2!', { strict: false }).paths, [[[1, 2]]]);
  throws(() => E.decode('+0+9', { strict: false }), 'version');
  throws(() => E.decode('+1+1!', { strict: false, onIssue: () => E.decode(null) }), 'input');
});

test('encode errors', () => {
  throws(() => E.encode(null), 'input');
  throws(() => E.encode('+1'), 'input');
  throws(() => E.encode({}), 'input');
  throws(() => E.encode({ paths: [] }), 'input');
  throws(() => E.encode({ paths: [[], []] }), 'input');
  throws(() => E.encode({ paths: [5] }), 'input');
  for (const factor of [0, -1, 1.5, NaN, Infinity, '10', 2 ** 53]) throws(() => E.encode([[1, 2]], { factor }), 'option', String(factor));
  throws(() => E.encode([[1, 2, 3]], { hasZ: true, zFactor: 0 }), 'option');
  throws(() => E.encode([[1, 2, 3]], { hasM: true, mFactor: 0.5 }), 'option');
  fails(() => E.encode([[0, 0], null]), 'coordinate', 1);
  fails(() => E.encode([[0, 0], [0, NaN]]), 'coordinate', 1);
  fails(() => E.encode([[0, 0], [0]], { factor: 1 }), 'coordinate', 1);
  fails(() => E.encode([[0, 0, 1], [0, 0]], { hasZ: true }), 'coordinate', 1);
  fails(() => E.encode([[0, 0, 1], [0, 0, Infinity]], { hasM: true }), 'coordinate', 1);
  // A zFactor or mFactor without hasZ or hasM is ignored.
  eq(E.encode([[1, 2]], { factor: 1, zFactor: 0 }), '+1+1+2');
});

test('onIssue: the first issue is what strict mode throws, on random broken strings', () => {
  const r = rng(9), junk = ['!', ' ', 'w', 'Z', '|', '+', '-', 'é'];
  let broken = 0;
  for (let k = 0; k < 3000; k++) {
    const pts = randomLine(r, 1 + Math.floor(r() * 20), k % 2), hasZ = k % 3 == 0, hasM = k % 5 == 0;
    let s = E.encode(pts.map((p) => (hasZ && hasM ? p : hasZ ? p.slice(0, 3) : hasM ? [p[0], p[1], p[3]] : p.slice(0, 2))), { hasZ, hasM });
    const start = ((hasZ || hasM ? '+0+1+' + (hasZ + 2 * hasM) : '') + '+' + E.header(s).factor.toString(32)).length;
    // Break it after the header: a character in, or the end cut off.
    const at = start + Math.floor(r() * (s.length - start));
    s = r() < 0.6 ? s.slice(0, at) + junk[Math.floor(r() * junk.length)] + s.slice(at) : s.slice(0, Math.max(start, at));
    let strict = null;
    try {
      E.decode(s);
    } catch (e) {
      strict = e;
    }
    const issues = [];
    let lenient;
    try {
      lenient = E.decode(s, { strict: false, onIssue: (e) => issues.push(e) });
    } catch (e) {
      // Only the header throws in lenient mode, and then strict mode did too.
      eq([e.code, e.index, e.message], [strict.code, strict.index, strict.message]);
      continue;
    }
    if (!strict) {
      eq(issues.length, 0);
      continue;
    }
    broken++;
    ok(issues.length > 0, s);
    eq([issues[0].code, issues[0].index, issues[0].message], [strict.code, strict.index, strict.message], s);
    eq(E.decode(s, { strict: false }), lenient);
  }
  ok(broken > 1500, broken + ' broken');
});
