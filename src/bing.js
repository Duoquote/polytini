// Bing Maps point compression, the format of the Elevations API's `points`
// parameter and of the Geodata API's polygon rings:
// https://learn.microsoft.com/en-us/bingmaps/rest-services/elevations/point-compression-algorithm
// https://learn.microsoft.com/en-us/bingmaps/spatial-data-services/geodata-api
//
// Each point is one value: latitude and longitude times 100000, rounded,
// as deltas from the last point, zigzag encoded (dy, dx), and combined into
// one number with the Cantor pairing ((dy + dx) * (dy + dx + 1) / 2 + dy).
// The number is written 5 bits per character, low bits first, with the
// 32 bit set on every character but the last, in a 64 character alphabet
// of its own: A-Z a-z 0-9 _ -.
//
// Microsoft's text and its samples differ in three places. polytini follows
// the text:
// - Step 7 writes a zero as "A". The JavaScript sample on the same page
//   loops `while (index > 0)` and writes nothing for it, so a point equal
//   to the one before it disappears.
// - Rounding: the JavaScript sample uses Math.round, which rounds -0.5 up to
//   0. polytini rounds half away from zero, like its other encoders. Only an
//   exact tie at the 5th decimal can differ.
// - Step 3 adds or subtracts 360 degrees from a longitude step past 180.
//   Neither sample does, and no decoder undoes it, so polytini doesn't
//   either: a line comes back with the longitudes it went in with.
//
// Errors are PolylineError with one of these codes:
//   'input'      decode got a non-string, or encode got no array of points
//   'char'       a character outside the alphabet (index = its position)
//   'truncated'  the string ends inside a value
//   'overflow'   a value of 2^53 or more, past exact Number math
//   'coordinate' encode got a missing or non-finite value (index = point)
/* @ts-self-types="../types/bing.d.ts" */
import { PolylineError, fail, issue } from './error.js';

export { PolylineError };

const E = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

// Character code to 6-bit value. 64 marks a character outside the alphabet,
// so OR-ing every value together and testing for > 63 finds them all.
// A pure call, so a bundle that only encodes drops it.
const T = /* @__PURE__ */ table();
function table() {
  const t = new Uint8Array(128).fill(64);
  for (let i = 0; i < 64; i++) t[E.charCodeAt(i)] = i;
  return t;
}

// The largest value decode reads exactly: every value below 2^53.
const MAX = 9007199254740991;

/**
 * Decodes to [lat, lng] points. With `strict: false` it skips invalid
 * characters and drops a cut-off last value, and passes each of those
 * errors to `onIssue`.
 */
export function decode(str, options) {
  if (typeof str != 'string') fail('input', 'Expected a string');
  return decodeLoop(str) || slowDecode(str, options, false);
}

/** Decodes to one Float64Array, [lat0, lng0, lat1, lng1, ...]. */
export function decodeFlat(str, options) {
  if (typeof str != 'string') fail('input', 'Expected a string');
  return slowDecode(str, options, true);
}

// The fast loop, or null when the input needs slowDecode: an invalid
// character, a cut-off value or one of 2^53 or more. A code above 127 keeps
// its high bits in c, which marks it bad. Past the end, NaN reads as T[0],
// also bad, and ends the value. Values use float math, exact below 2^53;
// the first point of a line takes 9 to 11 characters, past 32 bits.
function decodeLoop(str) {
  const len = str.length, out = [];
  let i = 0, n = 0, lat = 0, lng = 0, bad = 0, k, c, v, m, d, y;
  while (i < len) {
    k = str.charCodeAt(i++);
    bad |= c = T[k & 127] | (k & -128);
    for (v = c & 31, m = 32; c & 32; m *= 32) {
      k = str.charCodeAt(i++);
      bad |= c = T[k & 127] | (k & -128);
      v += (c & 31) * m;
    }
    if (!(v <= MAX)) bad = 64;
    // The diagonal d of the pairing and the point's place on it. The float
    // square root gives the right diagonal for every value below 2^53: it
    // was checked at both ends of every diagonal, and it can only grow
    // with the value.
    d = Math.floor((Math.sqrt(8 * v + 1) - 1) / 2);
    y = v - (d * (d + 1)) / 2;
    d -= y;
    lat += y % 2 ? -(y + 1) / 2 : y / 2;
    lng += d % 2 ? -(d + 1) / 2 : d / 2;
    out[n++] = [lat / 1e5, lng / 1e5];
  }
  return bad > 63 || i > len ? null : out;
}

/**
 * The decoder for any input, which also reports errors. Lenient mode skips
 * invalid characters, reads values of 2^53 or more inexactly, and drops a
 * cut-off last value.
 */
function slowDecode(str, o, flat) {
  const strict = !o || o.strict !== false, on = !strict && o.onIssue, out = [];
  let lat = 0, lng = 0, v = 0, m = 1, i = 0, k, c, d, y;
  for (; i < str.length; i++) {
    k = str.charCodeAt(i);
    c = k < 128 ? T[k] : 64;
    if (c > 63) {
      issue(strict, on, 'char', 'Invalid character ' + JSON.stringify(str[i]), i);
      continue;
    }
    // Where the value first reaches 2^53: it only grows until it ends.
    // After that it stays where it passed: an inexact value either way.
    if (v <= MAX && (v += (c & 31) * m) > MAX) issue(strict, on, 'overflow', 'Value too large', i);
    m *= 32;
    if (c & 32) continue;
    // Past 2^53 (lenient mode only) this is inexact anyway.
    d = Math.floor((Math.sqrt(8 * v + 1) - 1) / 2);
    y = v - (d * (d + 1)) / 2;
    d -= y;
    lat += y % 2 ? -(y + 1) / 2 : y / 2;
    lng += d % 2 ? -(d + 1) / 2 : d / 2;
    out.push(lat / 1e5, lng / 1e5);
    v = 0;
    m = 1;
  }
  if (m > 1) issue(strict, on, 'truncated', 'Polyline ends inside a value', i);
  if (flat) return new Float64Array(out);
  const pts = [];
  for (i = 0; i < out.length; i += 2) pts.push([out[i], out[i + 1]]);
  return pts;
}

/**
 * Encodes [lat, lng] points, or one flat array of numbers. Rounds half away
 * from zero, at 5 decimals, the only precision the format has.
 */
export const encode = (points) => encodeWith(points, typeof points?.[0] == 'number');

/** Encodes one flat array of numbers, [lat0, lng0, lat1, lng1, ...]. */
export const encodeFlat = (values) => encodeWith(values, true);

function encodeWith(points, flat) {
  if (points == null || typeof points != 'object' || !(points.length >= 0)) fail('input', 'Expected an array of points');
  if (flat && points.length % 2) fail('input', 'Flat array length is not a multiple of 2');
  return (!flat && encodeLoop(points)) || slowEncode(points, flat);
}

// Scaled values below this keep deltas and zigzag values in 32-bit math,
// as in the core: 5368 degrees at precision 5.
const LIMIT = 536870911;

// A zigzag sum below this keeps the pairing below 2^52, exact in floats.
const PAIR = 94906265;

// The fast loop for arrays of points, or undefined when the input needs
// slowEncode: a value that is missing, not finite or too large, or a step so
// long the pairing passes PAIR (half the world in one step).
function encodeLoop(pts) {
  const n = pts.length;
  let s = '', i = 0, la = 0, lb = 0, x, y, p, q, a, b, z, pt;
  try {
    for (; i < n; i++) {
      pt = pts[i];
      x = pt[0] * 1e5;
      y = pt[1] * 1e5;
      // Also false for NaN, so missing values go the slow way.
      if (!(x < LIMIT && x > -LIMIT && y < LIMIT && y > -LIMIT)) return;
      // Round half away from zero, exact below LIMIT (see the core's notes).
      p = (x < 0 ? x - 0.49999999999999994 : x + 0.49999999999999994) | 0;
      q = (y < 0 ? y - 0.49999999999999994 : y + 0.49999999999999994) | 0;
      a = p - la;
      b = q - lb;
      a = (a << 1) ^ (a >> 31);
      b = (b << 1) ^ (b >> 31);
      if ((z = a + b) >= PAIR) return;
      z = (z % 2 ? z * ((z + 1) / 2) : (z / 2) * (z + 1)) + a;
      for (; z > 2147483647; z = Math.floor(z / 32)) s += E[(z % 32) | 32];
      for (; z > 31; z >>>= 5) s += E[(z & 31) | 32];
      s += E[z];
      la = p;
      lb = q;
    }
  } catch {
    return;
  }
  return s;
}

/**
 * The encoder for any input, which also reports errors. Rounded values are
 * whole doubles, exact at any size; the pairing uses BigInt where it would
 * pass 2^53.
 */
function slowEncode(pts, flat) {
  const n = flat ? pts.length / 2 : pts.length;
  let s = '', la = 0, lb = 0;
  for (let i = 0; i < n; i++) {
    const pt = flat ? null : pts[i];
    if (!flat && pt == null) fail('coordinate', 'Invalid point', i);
    const x = (flat ? pts[2 * i] : pt[0]) * 1e5, y = (flat ? pts[2 * i + 1] : pt[1]) * 1e5;
    if (!(x - x == 0 && y - y == 0)) fail('coordinate', 'Invalid coordinate', i);
    const p = x < 0 ? -Math.round(-x) : Math.round(x), q = y < 0 ? -Math.round(-y) : Math.round(y);
    const a = zig(p - la, i), b = zig(q - lb, i), z = ((a + b) * (a + b + 1n)) / 2n + a;
    if (z > BigInt(MAX)) fail('overflow', 'Value too large', i);
    for (let w = Number(z); ; w = Math.floor(w / 32)) {
      if (w < 32) {
        s += E[w];
        break;
      }
      s += E[(w % 32) | 32];
    }
    la = p;
    lb = q;
  }
  return s;
}

// The zigzag value of a delta, as a BigInt. Deltas of values past 2^53 are
// inexact as Numbers, and then too large for the format anyway.
const zig = (d, i) => {
  if (!(d < 2 ** 53 && d > -(2 ** 53))) fail('overflow', 'Value too large', i);
  return d < 0 ? BigInt(-2 * d - 1) : BigInt(2 * d);
};
