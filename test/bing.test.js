// Tests for Bing Maps point compression (src/bing.js): Microsoft's worked
// example and sample strings, Microsoft's own sample code (MIT, from
// MicrosoftDocs/bingmaps-docs), an independent BigInt version of the steps,
// and agreement with the bing-point-encoder package. Sources and licenses:
// test/fixtures/bing/NOTES.md.
import { test, eq, throws, ok, json } from './lib.js';
import bpe from 'bing-point-encoder';
import * as B from '../src/bing.js';
import { PolylineError } from '../src/core.js';

const ms = json('fixtures/bing/microsoft.json');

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

// The steps of Microsoft's description, written to be easy to check: BigInt
// values, rounding half away from zero, and step 7's "if you start at zero,
// just record a zero".
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const round = (x) => BigInt(Math.sign(x) * Math.round(Math.abs(x)));
const zig = (v) => (v < 0n ? -2n * v - 1n : 2n * v);
function specValues(points) {
  let la = 0n, lo = 0n;
  return points.map(([lat, lng]) => {
    const a = round(lat * 1e5), b = round(lng * 1e5), y = zig(a - la), x = zig(b - lo);
    la = a;
    lo = b;
    return ((y + x) * (y + x + 1n)) / 2n + y;
  });
}
function specChars(v) {
  let s = '';
  for (; v > 31n; v >>= 5n) s += ALPHABET[Number((v & 31n) | 32n)];
  return s + ALPHABET[Number(v)];
}
const specEncode = (points) => specValues(points).map(specChars).join('');
// Decodes to integer sums (units of 1e-5 degrees), with an exact integer
// square root.
function specDecode(str) {
  const out = [];
  let la = 0n, lo = 0n, v = 0n, s = 0n;
  for (const ch of str) {
    const c = BigInt(ALPHABET.indexOf(ch));
    v |= (c & 31n) << s;
    if (c & 32n) {
      s += 5n;
      continue;
    }
    let d = BigInt(Math.floor((Math.sqrt(Number(8n * v + 1n)) - 1) / 2));
    while ((d * (d + 1n)) / 2n > v) d--;
    while (((d + 1n) * (d + 2n)) / 2n <= v) d++;
    const y = v - (d * (d + 1n)) / 2n, x = d - y;
    la += y & 1n ? -(y + 1n) / 2n : y / 2n;
    lo += x & 1n ? -(x + 1n) / 2n : x / 2n;
    out.push([la, lo]);
    v = s = 0n;
  }
  return out;
}

// Microsoft's JavaScript sample from the Point Compression Algorithm page,
// as published. It writes nothing for a value of 0 (see NOTES.md).
function msEncode(points) {
  var latitude = 0;
  var longitude = 0;
  var result = [];
  for (var point in points) {
    var newLatitude = Math.round(points[point][0] * 100000);
    var newLongitude = Math.round(points[point][1] * 100000);
    var dy = newLatitude - latitude;
    var dx = newLongitude - longitude;
    latitude = newLatitude;
    longitude = newLongitude;
    dy = (dy << 1) ^ (dy >> 31);
    dx = (dx << 1) ^ (dx >> 31);
    var index = ((dy + dx) * (dy + dx + 1)) / 2 + dy;
    while (index > 0) {
      var rem = index & 31;
      index = (index - rem) / 32;
      if (index > 0) rem += 32;
      result.push('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'[rem]);
    }
  }
  return result.join('');
}

// Microsoft's C# decoder from the Geodata API page (TryParseEncodedValue),
// in JavaScript. BigInt stands in for C#'s long, and it returns the integer
// sums, where the C# multiplies them by 0.00001. null where it returns false.
function msDecode(value) {
  const safeCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const list = [];
  let index = 0, xsum = 0, ysum = 0;
  while (index < value.length) {
    let n = 0n, k = 0n;
    while (true) {
      if (index >= value.length) return null;
      const b = safeCharacters.indexOf(value[index++]);
      if (b == -1) return null;
      n |= (BigInt(b) & 31n) << k;
      k += 5n;
      if (b < 32) break;
    }
    const diagonal = BigInt(Math.trunc((Math.sqrt(Number(8n * n + 5n)) - 1) / 2));
    n -= (diagonal * (diagonal + 1n)) / 2n;
    let ny = Number(n), nx = Number(diagonal) - ny;
    nx = (nx >> 1) ^ -(nx & 1);
    ny = (ny >> 1) ^ -(ny & 1);
    xsum += nx;
    ysum += ny;
    list.push([ysum, xsum]);
  }
  return list;
}

// Random lines: a start anywhere, then steps from 1 m to about 50 km, with
// some repeated points. Every value exact at 5 decimals or not, as asked.
function randomLine(r, n, exact) {
  let lat = r() * 170 - 85, lng = r() * 358 - 179;
  const pts = [];
  for (let i = 0; i < n; i++) {
    if (r() > 0.05) {
      const step = 10 ** (r() * 4.7 - 5);
      lat = Math.max(-90, Math.min(90, lat + (r() - 0.5) * step));
      lng = Math.max(-180, Math.min(180, lng + (r() - 0.5) * step));
    }
    pts.push(exact ? [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5] : [lat, lng]);
  }
  return pts;
}

const ints = (pts) => pts.map(([a, b]) => [Math.round(a * 1e5), Math.round(b * 1e5)]);
const exact5 = (pts) => pts.map((p) => p.map((v) => Number(round(v * 1e5)) / 1e5));

test("Microsoft's worked example, every step", async () => {
  const { elevations: x } = await ms;
  eq(ints(x.points), x.rounded);
  eq(specValues(x.points).map(Number), x.values);
  eq(x.values.map((v) => specChars(BigInt(v))), x.chunks);
  eq(x.chunks.join(''), x.encoded);
  eq(B.encode(x.points), 'vx1vilihnM6hR7mEl2Q');
  eq(B.decode(x.encoded), x.rounded.map(([a, b]) => [a / 1e5, b / 1e5]));
  eq(msEncode(x.points), x.encoded);
  eq(msDecode(x.encoded), x.rounded);
});

test("the Bing Maps V8 example string encodes back to itself", async () => {
  const { v8 } = await ms;
  const pts = B.decode(v8.encoded);
  eq(pts.length, 13);
  // SR 520 in Bellevue.
  ok(pts.every(([lat, lng]) => lat > 47.6 && lat < 47.7 && lng > -122.3 && lng < -122.1));
  eq(B.encode(pts), v8.encoded);
  eq(ints(pts), msDecode(v8.encoded));
});

test('the Geodata API example ring decodes inside its BestMapViewBox', async () => {
  const { geodata } = await ms;
  const [version, ring] = geodata.shape.split(',');
  eq(version, '1');
  const pts = B.decode(ring), [[w, s], [e, n]] = geodata.bestMapViewBox;
  eq(pts.length, 1642);
  // The box is rounded to 5 decimals on its own; allow one unit.
  ok(pts.every(([lat, lng]) => lat >= s - 1e-5 && lat <= n + 1e-5 && lng >= w - 1e-5 && lng <= e + 1e-5));
  eq(pts[0], pts[pts.length - 1], 'a closed ring');
  eq(B.encode(pts), ring);
  eq(ints(pts), msDecode(ring));
  eq(pts, specDecode(ring).map(([a, b]) => [Number(a) / 1e5, Number(b) / 1e5]));
});

test("encode agrees with Microsoft's sample and bing-point-encoder on random lines", () => {
  const r = rng(1);
  let lines = 0;
  for (let k = 0; k < 2000; k++) {
    // Both write nothing for a repeated point, so give them none, and ties
    // at the 5th decimal round differently.
    const pts = randomLine(r, 1 + Math.floor(r() * 60), false).filter((p, i, a) => !i || ints([p])[0] + '' != ints([a[i - 1]])[0] + '');
    const s = B.encode(pts);
    eq(s, specEncode(pts), `line ${k}`);
    eq(s, msEncode(pts), `line ${k}`);
    eq(s, bpe.encode(pts.map(([a, b]) => [b, a])), `line ${k}`);
    lines++;
  }
  eq(lines, 2000);
});

test("decode agrees with Microsoft's decoder, bing-point-encoder and the spec on random lines", () => {
  const r = rng(2);
  for (let k = 0; k < 2000; k++) {
    const s = B.encode(randomLine(r, 1 + Math.floor(r() * 60), false)), pts = B.decode(s);
    const sums = msDecode(s);
    eq(ints(pts), sums, `line ${k}`);
    eq(pts, sums.map(([a, b]) => [a / 1e5, b / 1e5]), `line ${k}`);
    eq(pts, specDecode(s).map(([a, b]) => [Number(a) / 1e5, Number(b) / 1e5]), `line ${k}`);
    // [lng, lat], and it multiplies where polytini divides.
    eq(ints(bpe.decode(s).map(([a, b]) => [b, a])), sums, `line ${k}`);
  }
});

test('round trips: exact at 5 decimals, within half a unit otherwise', () => {
  const r = rng(3);
  for (let k = 0; k < 1000; k++) {
    const exact = randomLine(r, 50, true), any = randomLine(r, 50, false);
    eq(B.decode(B.encode(exact)), exact);
    const back = B.decode(B.encode(any));
    eq(back, exact5(any));
    ok(back.every((p, i) => Math.abs(p[0] - any[i][0]) <= 5e-6 + 1e-12 && Math.abs(p[1] - any[i][1]) <= 5e-6 + 1e-12));
    const s = B.encode(any);
    eq(B.encode(B.decode(s)), s);
  }
});

test('flat arrays and the flat decoder', () => {
  const r = rng(4);
  for (let k = 0; k < 200; k++) {
    const pts = randomLine(r, 30, false), s = B.encode(pts);
    eq(B.encode(pts.flat()), s);
    eq(B.encodeFlat(new Float64Array(pts.flat())), s);
    eq(Array.from(B.decodeFlat(s)), B.decode(s).flat());
  }
  eq(B.encodeFlat([]), '');
  eq(B.decodeFlat('') instanceof Float64Array, true);
  throws(() => B.encode([1, 2, 3]), 'input');
  throws(() => B.encodeFlat([1]), 'input');
});

test('zero, repeated points and the ends of the range', () => {
  eq(B.encode([[0, 0]]), 'A');
  eq(B.encode([[1, 1], [1, 1]]), B.encode([[1, 1]]) + 'A');
  eq(B.decode('AAA'), [[0, 0], [0, 0], [0, 0]]);
  eq(B.encode([]), '');
  eq(B.decode(''), []);
  // -0 is 0.
  eq(B.encode([[-0, -0.000001]]), 'A');
  for (const pts of [
    [[90, 180]],
    [[-90, -180]],
    [[90, 180], [-90, -180], [90, 180]],
    [[-89.99999, 179.99999], [89.99999, -179.99999]],
    [[45, 179], [45, -179], [-45, 179]],
  ]) {
    const s = B.encode(pts);
    eq(s, specEncode(pts));
    eq(B.decode(s), pts);
    eq(ints(B.decode(s)), msDecode(s));
  }
  // A whole-world step needs the exact path: the pairing passes 2^52.
  const far = [[-90, -180], [90, 180]];
  eq(B.encode(far), specEncode(far));
  eq(B.decode(B.encode(far)), far);
});

test('rounds half away from zero, where Math.round rounds -x.5 up', () => {
  let ties = 0;
  for (let k = 0; k < 2000; k++) {
    const v = (k + 0.5) / 1e5;
    // Only values that are an exact tie once scaled.
    if (v * 1e5 != k + 0.5) continue;
    ties++;
    eq(B.decode(B.encode([[v, -v]])), [[(k + 1) / 1e5, -(k + 1) / 1e5]], 'tie ' + v);
    eq(B.encode([[v, -v]]), specEncode([[v, -v]]));
    // Microsoft's sample rounds the negative one toward zero.
    eq(msDecode(msEncode([[v, -v]])), [[k + 1, -k]]);
  }
  ok(ties > 100, ties + ' ties');
  eq(B.encode([[0.49999999999999994e-5, 0]]), 'A');
});

test('values past 32 bits and up to the limit', () => {
  // Coordinates outside the globe encode, exact, until the value passes
  // 2^53: about 300 degrees.
  for (const pts of [[[200, -300]], [[-300, 0]], [[0, 450]], [[300, -300]], [[-300, 300], [300, -300]].slice(0, 1)]) {
    const s = B.encode(pts);
    eq(s, specEncode(pts));
    eq(B.decode(s), pts);
  }
  fails(() => B.encode([[400, 400]]), 'overflow', 0);
  fails(() => B.encode([[0, 0], [1e9, 0]]), 'overflow', 1);
  fails(() => B.encode([[0, 0], [1e300, 0]]), 'overflow', 1);
  fails(() => B.encode([[0, 0], [-300, 300], [300, -300]]), 'overflow', 2);
  // The largest value is 2^53 - 1, eleven characters.
  const top = specChars(2n ** 53n - 1n);
  eq(top.length, 11);
  eq(B.decode(top).length, 1);
  eq(B.decode(top), specDecode(top).map(([a, b]) => [Number(a) / 1e5, Number(b) / 1e5]));
  throws(() => B.decode(specChars(2n ** 53n)), 'overflow');
  throws(() => B.decode('A' + specChars(2n ** 60n)), 'overflow');
});

test('decode errors, with the index', () => {
  const e = (fn) => {
    try {
      fn();
    } catch (err) {
      return err;
    }
  };
  let err = e(() => B.decode('vx1vil!hnM'));
  ok(err instanceof PolylineError);
  eq([err.code, err.index], ['char', 6]);
  err = e(() => B.decode('vx1vilihnM6hR7mEl2'));
  eq([err.code, err.index], ['truncated', 18]);
  err = e(() => B.decode('AAé'));
  eq([err.code, err.index], ['char', 2]);
  err = e(() => B.decode('A A'));
  eq([err.code, err.index], ['char', 1]);
  // Google format's characters that aren't in this alphabet.
  for (const c of '?@[\\]^`{|}~=') eq(e(() => B.decode('A' + c)).code, 'char', c);
  throws(() => B.decode(null), 'input');
  throws(() => B.decode(1), 'input');
  throws(() => B.decodeFlat({}), 'input');
  fails(() => B.decodeFlat('A!'), 'char', 1);
  // Overflow at the character where the value passes 2^53.
  err = e(() => B.decode('A' + specChars(2n ** 55n)));
  eq([err.code, err.index], ['overflow', 12]);
});

test('lenient decode and onIssue', () => {
  const issues = [];
  const pts = B.decode('vx1vil ihnM6hR7mEl2', { strict: false, onIssue: (x) => issues.push([x.code, x.index]) });
  eq(pts, B.decode('vx1vilihnM6hR7mE'));
  eq(issues, [['char', 6], ['truncated', 19]]);
  // The first issue is what strict mode throws.
  fails(() => B.decode('vx1vil ihnM6hR7mEl2'), 'char', 6);
  // No onIssue is fine, and the flat decoder is lenient the same way.
  eq(Array.from(B.decodeFlat('A!A', { strict: false })), [0, 0, 0, 0]);
  eq(B.decode('A' + specChars(2n ** 60n), { strict: false }).length, 2);
  // Throwing from onIssue stops decoding.
  throws(() => B.decode('A!', { strict: false, onIssue: () => B.decode(null) }), 'input');
});

test('encode errors, with the point index', () => {
  throws(() => B.encode(null), 'input');
  throws(() => B.encode('ab'), 'input');
  fails(() => B.encode([[0, 0], null]), 'coordinate', 1);
  fails(() => B.encode([[0, 0], [NaN, 0]]), 'coordinate', 1);
  fails(() => B.encode([[0, 0], [0, 0], [0, Infinity]]), 'coordinate', 2);
  fails(() => B.encode([[0, 0], []]), 'coordinate', 1);
  fails(() => B.encode([0, NaN]), 'coordinate', 0);
  // Typed arrays of points work.
  eq(B.encode([new Float64Array([1, 2])]), B.encode([[1, 2]]));
});

test('onIssue: the first issue is what strict mode throws, on random broken strings', () => {
  const r = rng(9), junk = ['!', ' ', '?', '~', '|', '+', 'é', specChars(2n ** 60n)];
  let broken = 0;
  for (let k = 0; k < 3000; k++) {
    let s = B.encode(randomLine(r, 1 + Math.floor(r() * 30), false));
    const at = Math.floor(r() * (s.length + 1));
    s = r() < 0.6 ? s.slice(0, at) + junk[Math.floor(r() * junk.length)] + s.slice(at) : s.slice(0, at);
    let strict = null;
    try {
      B.decode(s);
    } catch (e) {
      strict = e;
    }
    const issues = [], lenient = B.decode(s, { strict: false, onIssue: (e) => issues.push(e) });
    eq(B.decode(s, { strict: false }), lenient);
    eq(Array.from(B.decodeFlat(s, { strict: false })), lenient.flat());
    if (!strict) {
      eq(issues.length, 0);
      continue;
    }
    broken++;
    eq([issues[0].code, issues[0].index, issues[0].message], [strict.code, strict.index, strict.message], s);
  }
  ok(broken > 1000, broken + ' broken');
});
