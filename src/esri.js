// Esri's compressed geometry, the `compressedGeometry` of ArcGIS Server's
// network analysis results (route directions, among others). Esri documents
// it through decoder samples: the C# one in the ArcGIS Server SOAP API
// reference (CompactStreetDirection), and the one in the ArcGIS Maps SDK for
// JavaScript (esri/rest/support/DirectionsFeature), which also reads the
// newer form with z- and m-values.
//
// A string is signed base-32 integers, each a sign (+ or -) and digits from
// 0-9 and a-v, most significant first: "+1lmo" is 55000.
// - The classic form, from before ArcGIS 9.3: the factor, then x and y of
//   each point as deltas from the last one. A coordinate is the sum divided
//   by the factor.
// - The newer form starts with 0: then the version (1), flags (1 for
//   z-values, 2 for m-values), the xy factor and the deltas. With flags, a
//   "|" ends the xy part, and each of the z part and then the m part is
//   its factor followed by one delta per point, after its own "|".
//
// The numbers are whatever the service's spatial reference has (degrees for
// 4326, meters for Web Mercator). The codec doesn't reproject.
//
// Errors are PolylineError with one of these codes:
//   'input'      decode got a non-string, or encode got no line
//   'option'     a factor that isn't a whole number from 1 to 2^53
//   'char'       a character outside the format, or a digit missing where
//                one has to be (index = its position)
//   'truncated'  the string ends inside the header, after a sign or inside
//                a point, a z or m part is missing, or the parts have
//                different numbers of points (index = end of the shorter)
//   'version'    a newer form whose version isn't 1 or whose flags have
//                bits other than 1 and 2, or a factor of 0 or less
//   'overflow'   a value or a sum of 2^53 or more, past exact Number math
//   'coordinate' encode got a missing or non-finite value (index = point)
/* @ts-self-types="../types/esri.d.ts" */
import { PolylineError, fail, issue } from './error.js';

export { PolylineError };

const D = '0123456789abcdefghijklmnopqrstuv';

// Character code to value: 0 to 31 for a digit, 32 for +, 33 for -, 64 for
// anything else, "|" included. A pure call, so a bundle that only encodes
// drops it.
const T = /* @__PURE__ */ table();
function table() {
  const t = new Uint8Array(128).fill(64);
  for (let i = 0; i < 32; i++) t[D.charCodeAt(i)] = i;
  t[43] = 32;
  t[45] = 33;
  return t;
}

const MAX = 9007199254740991;

// The index after the last value int() read.
let at = 0;

/** One signed value of the header at i. Always strict. */
function int(str, i) {
  const len = str.length;
  if (i >= len) fail('truncated', 'Polyline ends inside the header', i);
  let k = str.charCodeAt(i), c = k < 128 ? T[k] : 64, v = 0;
  if (c != 32 && c != 33) fail('char', 'Expected + or - at the start of a value', i);
  const neg = c == 33;
  if (++i >= len) fail('truncated', 'Polyline ends after a sign', i);
  for (k = i; i < len && (c = str.charCodeAt(i)) < 128 && T[c] < 32; i++) v = v * 32 + T[c];
  if (i == k) fail('char', 'Expected a digit', i);
  if (v > MAX) fail('overflow', 'Value too large', i);
  at = i;
  return neg ? -v : v;
}

const positive = (v, i) => (v > 0 ? v : fail('version', 'Invalid factor ' + v, i));

/**
 * Reads the header and finds the parts. Returns [factor, zFactor, mFactor,
 * start, end, zStart, zEnd, mStart], with 0 for a part that isn't there.
 */
function head(str) {
  if (typeof str != 'string') fail('input', 'Expected a string');
  const len = str.length;
  let v = int(str, 0), f = 0, zf = 0, mf = 0, flags = 0, end = len, zs = 0, ze = 0, ms = 0, i;
  if (v == 0) {
    i = at;
    if ((v = int(str, at)) != 1) fail('version', 'Unsupported format version ' + v, i);
    i = at;
    flags = int(str, at);
    if (flags < 0 || flags > 3) fail('version', 'Invalid flags ' + flags, i);
    i = at;
    f = positive(int(str, at), i);
  } else f = positive(v, 0);
  const start = at;
  if (flags) {
    // Each part after its own "|": z first, then m.
    if ((end = str.indexOf('|', start)) < 0) fail('truncated', 'Polyline ends before its ' + (flags & 1 ? 'z' : 'm') + '-values', len);
    i = end + 1;
    if (flags & 1) {
      zf = positive(int(str, i), i);
      zs = at;
      ze = len;
      if (flags & 2 && (ze = str.indexOf('|', zs)) < 0) fail('truncated', 'Polyline ends before its m-values', len);
      i = ze + 1;
    }
    if (flags & 2) {
      mf = positive(int(str, i), i);
      ms = at;
    }
  }
  return [f, zf, mf, start, end, zs, ze, ms];
}

/** Reads the header: the factors and which values the points have. */
export function header(str) {
  const [factor, zFactor, mFactor] = head(str);
  return info(factor, zFactor, mFactor);
}

const info = (factor, zFactor, mFactor) => ({
  factor,
  hasZ: zFactor > 0,
  hasM: mFactor > 0,
  ...(zFactor && { zFactor }),
  ...(mFactor && { mFactor }),
});

/**
 * Decodes to { factor, hasZ, hasM, zFactor, mFactor, paths: [points] }:
 * an Esri JSON polyline with one path, plus the factors, so encode() gives
 * the same string back. Points are [x, y], with z and then m when the
 * string has them. With `strict: false` it skips invalid characters and
 * values without digits, and drops what doesn't make a whole point, and
 * passes each of those errors to `onIssue`. The header is always strict.
 */
export function decode(str, options) {
  const [f, zf, mf, start, end, zs, ze, ms] = head(str), len = str.length;
  let pts = null;
  if (!zf && !mf) pts = decodeLoop(str, start, end, f, null, 0, null, 0);
  else {
    const z = zf ? valuesLoop(str, zs, ze) : null, m = mf ? valuesLoop(str, ms, len) : null;
    if ((z || !zf) && (m || !mf)) pts = decodeLoop(str, start, end, f, z, zf, m, mf);
  }
  if (!pts) pts = slowDecode(str, options, f, zf, mf, start, end, zs, ze, ms);
  const r = info(f, zf, mf);
  r.paths = [pts];
  return r;
}

// The fast loop for the xy part, from i to end, or null when the input needs
// slowDecode: an invalid character, a missing digit or value, a value or sum
// past 2^53, or another number of z- or m-values than points. Values use
// float math, exact below 2^53; w bounds what they add up to. A code above
// 127 keeps its high bits, which marks it bad. Past the end, NaN reads as
// T[0], which is 64, also bad.
// The value reader is written out twice, as in the other decoders: a shared
// helper measured slower there.
function decodeLoop(str, i, end, f, z, zf, m, mf) {
  const out = [];
  let n = 0, x = 0, y = 0, w = 0, bad = 0, k, c, v, s;
  while (i < end) {
    k = str.charCodeAt(i++);
    s = T[k & 127] | (k & -128);
    k = str.charCodeAt(i++);
    bad |= (s ^ 32) | (v = T[k & 127] | (k & -128));
    for (; i < end && (k = str.charCodeAt(i)) < 128 && (c = T[k]) < 32; i++) v = v * 32 + c;
    w += v;
    x += s & 1 ? -v : v;
    k = str.charCodeAt(i++);
    s = T[k & 127] | (k & -128);
    k = str.charCodeAt(i++);
    bad |= (s ^ 32) | (v = T[k & 127] | (k & -128));
    for (; i < end && (k = str.charCodeAt(i)) < 128 && (c = T[k]) < 32; i++) v = v * 32 + c;
    w += v;
    y += s & 1 ? -v : v;
    out[n] = z ? (m ? [x / f, y / f, z[n] / zf, m[n] / mf] : [x / f, y / f, z[n] / zf]) : m ? [x / f, y / f, m[n] / mf] : [x / f, y / f];
    n++;
  }
  // s ^ 32 is 0 for +, 1 for -, more for anything else; v above 31 is no
  // digit. Both set a bit above 31 that way, except a - with a digit.
  return bad > 31 || i > end || !(w <= MAX) || (z && z.length != n) || (m && m.length != n) ? null : out;
}

// The sums of the values from i to end, for a z or m part, or null for the
// same reasons as decodeLoop.
function valuesLoop(str, i, end) {
  const out = [];
  let n = 0, x = 0, w = 0, bad = 0, k, c, v, s;
  while (i < end) {
    k = str.charCodeAt(i++);
    s = T[k & 127] | (k & -128);
    k = str.charCodeAt(i++);
    bad |= (s ^ 32) | (v = T[k & 127] | (k & -128));
    for (; i < end && (k = str.charCodeAt(i)) < 128 && (c = T[k]) < 32; i++) v = v * 32 + c;
    w += v;
    out[n++] = x += s & 1 ? -v : v;
  }
  return bad > 31 || i > end || !(w <= MAX) ? null : out;
}

/**
 * The decoder for any input, which also reports errors: invalid characters,
 * a value without digits, values and sums past 2^53, a cut-off point and
 * parts of different lengths, each in the order strict mode finds them.
 */
function slowDecode(str, o, f, zf, mf, start, end, zs, ze, ms) {
  const strict = !o || o.strict !== false, on = !strict && o.onIssue;
  const xy = slowValues(str, start, end, 2, strict, on), n = xy.length >> 1;
  const z = zf ? slowValues(str, zs, ze, 1, strict, on) : null, m = mf ? slowValues(str, ms, str.length, 1, strict, on) : null;
  // A part with fewer points than another is the one that was cut off.
  const most = Math.max(n, z ? z.length : 0, m ? m.length : 0);
  let count = most;
  for (const [name, c, e] of [['xy', n, end], ['z', z && z.length, ze], ['m', m && m.length, str.length]]) {
    if (c == null || c == most) continue;
    issue(strict, on, 'truncated', 'The ' + name + '-values end after ' + c + ' points, where another part has ' + most, e);
    count = Math.min(count, c);
  }
  const out = [];
  for (let k = 0; k < count; k++) {
    const p = [xy[2 * k] / f, xy[2 * k + 1] / f];
    if (z) p.push(z[k] / zf);
    if (m) p.push(m[k] / mf);
    out.push(p);
  }
  return out;
}

/**
 * The sums of the values from i to end, d axes interleaved, without an
 * incomplete last group. Strict mode throws at the first problem; lenient
 * mode reports each one and goes on.
 */
function slowValues(str, i, end, d, strict, on) {
  const out = [], sum = [0, 0];
  // sign: 0 before a value, 1 for +, -1 for -. digits: how many so far.
  let sign = 0, digits = 0, v = 0, a = 0, k, c;
  const done = (j) => {
    if (!sign) return;
    if (!digits) issue(strict, on, j < end ? 'char' : 'truncated', j < end ? 'Expected a digit' : 'Polyline ends after a sign', j);
    else {
      const p = sum[a], t = (sum[a] = p + sign * v);
      // Where the sum first passes 2^53, unless the value itself did.
      if (v <= MAX && p <= MAX && p >= -MAX && !(t <= MAX && t >= -MAX)) issue(strict, on, 'overflow', 'Value too large', j);
      out.push(t);
      a = (a + 1) % d;
    }
    sign = digits = v = 0;
  };
  for (; i < end; i++) {
    k = str.charCodeAt(i);
    c = k < 128 ? T[k] : 64;
    if (c == 32 || c == 33) {
      done(i);
      sign = c == 32 ? 1 : -1;
    } else if (c < 32) {
      // sign is set: each part starts right after a header value's digits.
      digits++;
      // Where the value first passes 2^53: it only grows until it ends.
      if ((v = v * 32 + c) > MAX && v - c <= MAX * 32) issue(strict, on, 'overflow', 'Value too large', i);
    } else issue(strict, on, 'char', 'Invalid character ' + JSON.stringify(str[i]), i);
  }
  done(end);
  if (a) {
    issue(strict, on, 'truncated', 'Polyline ends inside a point', end);
    out.length -= a;
  }
  return out;
}

// The factor Esri's services pick: the largest whole number that keeps
// every value within 32 bits, so a decoder with 32-bit integers (like
// Esri's C# sample) reads it. 2^31 - 1 when every value is 0.
const INT = 2147483647;
const auto = (max) => (max > 1 ? Math.max(1, Math.floor(INT / max)) : INT);

const check = (f, name) => (typeof f == 'number' && f >= 1 && f <= MAX && f % 1 == 0 ? f : fail('option', name + ' must be a whole number from 1 to 2^53'));

/**
 * Encodes one line. Takes [x, y] points (with z and m after them when
 * hasZ or hasM is set), or an Esri JSON polyline with one path, like
 * decode returns. Options win over the polyline's fields. Without a factor
 * it picks the one Esri's services do. Rounds half away from zero.
 */
export function encode(input, options) {
  const obj = input != null && typeof input == 'object' && !(input.length >= 0), a = obj ? input : {}, o = options || {};
  let pts = input;
  if (obj) {
    const p = input.paths;
    if (p == null || !(p.length >= 0)) fail('input', 'Expected paths');
    if (p.length != 1) fail('input', 'Compressed geometry holds one path, got ' + p.length);
    pts = p[0];
  }
  if (pts == null || typeof pts != 'object' || !(pts.length >= 0)) fail('input', 'Expected an array of points');
  const hasZ = !!(o.hasZ ?? a.hasZ), hasM = !!(o.hasM ?? a.hasM), n = pts.length;
  let f = o.factor ?? a.factor, zf = hasZ ? (o.zFactor ?? a.zFactor) : 1, mf = hasM ? (o.mFactor ?? a.mFactor) : 1;
  if (f == null || zf == null || mf == null) {
    // The largest value of each kind, for the factors not given. Points
    // that aren't arrays are left to the encoder's checks.
    let mx = 0, mz = 0, mm = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (p == null) continue;
      mx = Math.max(mx, Math.abs(p[0]) || 0, Math.abs(p[1]) || 0);
      if (hasZ) mz = Math.max(mz, Math.abs(p[2]) || 0);
      if (hasM) mm = Math.max(mm, Math.abs(p[hasZ ? 3 : 2]) || 0);
    }
    f ??= auto(mx);
    zf ??= auto(mz);
    mf ??= auto(mm);
  }
  check(f, 'factor');
  check(zf, 'zFactor');
  check(mf, 'mFactor');
  let s = hasZ || hasM ? '+0+1+' + (hasZ + 2 * hasM) + '+' + digits(f) : '+' + digits(f);
  s += part(pts, n, 0, 2, f);
  if (hasZ) s += '|+' + digits(zf) + part(pts, n, 2, 1, zf);
  if (hasM) s += '|+' + digits(mf) + part(pts, n, 2 + hasZ, 1, mf);
  return s;
}

// The digits of every value below 1024, two of them always (Q) or without
// a leading zero (P). Pure calls, so a bundle that only decodes drops them.
const Q = /* @__PURE__ */ Array.from({ length: 1024 }, (_, z) => D[z >> 5] + D[z & 31]);
const P = /* @__PURE__ */ Array.from({ length: 1024 }, (_, z) => (z < 32 ? D[z] : Q[z]));

// The digits of a whole number from 0 to 2^53. Ten bits at a time from the
// tables took 20 to 33% less time per value than toString(32) on Node 25,
// Bun 1.4 and Deno 2.5 (values up to 10000). toString(32) writes the same digits, exactly, for
// the rest.
const digits = (z) => (z < 1024 ? P[z] : z < 1048576 ? P[z >> 10] + Q[z & 1023] : z < 1073741824 ? P[z >> 20] + Q[(z >> 10) & 1023] + Q[z & 1023] : z.toString(32));

// Values j to j + k - 1 of every point, scaled, rounded and written as
// deltas. Rounded values stay below 2^52, so the deltas are exact.
function part(pts, n, j, k, f) {
  const last = [0, 0];
  let s = '';
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (p == null) fail('coordinate', 'Invalid point', i);
    for (let a = 0; a < k; a++) {
      const x = p[j + a] * f;
      if (!(x - x == 0)) fail('coordinate', 'Invalid coordinate', i);
      if (!(x < 2 ** 52 && x > -(2 ** 52))) fail('overflow', 'Value too large', i);
      const r = x < 0 ? -Math.round(-x) : Math.round(x), z = r - last[a];
      last[a] = r;
      s += z < 0 ? '-' + digits(-z) : '+' + digits(z);
    }
  }
  return s;
}
