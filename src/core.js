// The portable codec. Every entry point builds on this file, and the web
// entry is only this file. It uses no Node, Bun or Deno globals.
//
// Each public function has a fast loop for the common case (2D points,
// precision up to 6, valid input) and falls back to the exact `slow*`
// functions for anything else: other dimensions, huge values, objects,
// and every kind of bad input. The slow functions do the same Number math
// as Google's algorithm description, so both paths give identical output.

import { PolylineError, fail, issue } from './error.js';

export { PolylineError, fail, issue };

// Options of the current call, set by opts() and read right after it, so the
// hot paths never allocate. A plain object on purpose: writing exported
// module-level `let` bindings cost about 30 ns per call on V8, this costs
// nothing measurable. `on` is onIssue. It's only read when strict is false,
// and only set together with it, so opts() doesn't have to reset it.
export const st = { swap: false, strict: true, dims: 2, zf: 1e5, on: null };

/**
 * Parses options, fills `st` and returns the factor. Kept tiny so V8 inlines
 * it into every caller; with the object branch in the same function it
 * wasn't inlined, and decoding 10 points got about 25% slower.
 */
export function opts(o) {
  st.swap = false;
  st.strict = true;
  st.dims = 2;
  return o && typeof o == 'object' ? objOpts(o) : (st.zf = o == null ? 1e5 : pow(o));
}

function objOpts(o) {
  const { order, dimensions: d } = o;
  if (order == 'lnglat') st.swap = true;
  else if (order != null && order != 'latlng') bad('order');
  if (o.strict === false) (st.strict = false), (st.on = o.onIssue);
  if (d != null) st.dims = d >= 1 && d <= 16 && d % 1 == 0 ? d : bad('dimensions');
  const f = o.factor != null ? num(o.factor) : pow(o.precision ?? 5);
  st.zf = o.zFactor != null ? num(o.zFactor) : f;
  return f;
}

const bad = (name) => fail('option', 'Invalid ' + name);
const num = (f) => (f > 0 && f < 1 / 0 ? f : bad('factor'));
// 10 ** p for every precision, computed once. `10 ** p` on every call that
// passes a precision or options cost about 18 ns on V8 13 and 14 and 58 ns
// on V8 12 (Node 22), which is 10 to 30% of decoding or encoding 10 points.
// JavaScriptCore didn't care. Anything that isn't an integer from 0 to 15
// misses the table.
const POW = /* @__PURE__ */ Array.from({ length: 16 }, (_, p) => 10 ** p);
const pow = (p) => (typeof p == 'number' ? POW[p] : 0) || bad('precision');

// Scaled values below this fit the 32-bit math of the fast loops, deltas and
// zigzag included. It covers every valid coordinate up to precision 6.
// 2 ** 29 - 1, written out: esbuild keeps an unused `2 ** 29` in bundles
// that never encode, and drops an unused number. Not 2 ** 29: a value just
// under it rounds to 2^29, and a delta from -2^29 to 2^29 is 2^30, whose
// zigzag value 2^31 overflows (0.1.10 and earlier wrote "undefined" or "?"
// for it). Below 2^29 - 1, values round to at most 2^29 - 1 and the zigzag
// stays under 2^31.
export const LIMIT = 536870911;

// Rounding in the fast encode loops (here, fast.js and text.js):
// (x < 0 ? x - 0.49999999999999994 : x + 0.49999999999999994) | 0. Adding the
// largest double below 0.5 with x's sign and truncating rounds half away from
// zero exactly for |x| < LIMIT: every x.5 still reaches the next integer,
// because the sum's last bit rounds up to it, and 0.49999999999999994 stays
// below 1, where x + 0.5 would round it up. test/rounding.test.js checks the
// boundaries, scripts/exact-round.js every one of them. It replaced adding
// 0.5 and setting |x| < 0.5 to 0 afterwards (see CHANGELOG 0.1.10 for the
// speed). Two forms that give the same numbers measured slower:
// - (x + (x < 0 ? -h : h)) | 0, /lite's: in Firefox 159 the string loop got
//   20% slower at 100 points and 30% at 500, where this form is 8% faster.
// - h as an exported constant: it's a load from the module on every use in
//   V8, and encoding 100 points in Chrome got 9% slower instead of faster.
// Math.round is exact too, but it was 10 to 40% slower on Node 24 and 40% on
// JavaScriptCore: it returns a double, and the deltas and zigzag then run on
// doubles.

/**
 * Exact decoder for any input. Returns points, or a flat Float64Array.
 * Strict mode throws on invalid characters, on a string that ends inside a
 * value or a point, and on values past 2^53. Otherwise it skips invalid
 * characters and drops an incomplete last point, and passes each of those
 * errors to onIssue: every invalid character, every value where it first
 * passes 2^53, and the cut-off end. The first one is what strict mode throws.
 */
export function slowDecode(str, f, flat) {
  if (typeof str != 'string') fail('input', 'Expected a string');
  const { dims: d, strict, zf, on } = st, sw = st.swap && d > 1, sum = Array(d).fill(0), out = [];
  let v = 0, scale = 1, a = 0, i = 0, c, p, w;
  for (; i < str.length; i++) {
    c = str.charCodeAt(i) - 63;
    // Outside 0..63 sets a bit above the low six.
    if (c & -64) {
      issue(strict, on, 'char', 'Invalid character', i);
      continue;
    }
    w = v;
    v += (c & 31) * scale;
    scale *= 32;
    // Where the value first passes 2^53: it only grows until it ends.
    if (v > 2 ** 53 && w <= 2 ** 53) issue(strict, on, 'overflow', 'Value too large', i);
    if (c < 32) {
      out.push((sum[a] += v % 2 ? -(v + 1) / 2 : v / 2) / (a < 2 ? f : zf));
      // lnglat: the two values just added change places.
      if (sw && a == 1) out.push(out.pop(), out.pop());
      a = (a + 1) % d;
      v = 0;
      scale = 1;
    }
  }
  // a is the number of values in an incomplete last point.
  if (scale > 1 || a) issue(strict, on, 'truncated', 'Truncated', i);
  out.length -= a;
  if (flat) return new Float64Array(out);
  const pts = [];
  for (i = 0; i < out.length; i++) (i % d ? p : (pts[pts.length] = p = [])).push(out[i]);
  return pts;
}

/**
 * Exact encoder for any input: [a, b] tuples (or any array-like), objects
 * with lat/latitude and lng/lon/longitude, or a flat array of numbers.
 * Rounds half away from zero, like Google's reference implementation.
 */
export function slowEncode(points, f, flat) {
  if (points == null || !(points.length >= 0)) fail('input', 'Expected an array');
  const { dims: d, strict, zf } = st, sw = st.swap && d > 1, last = Array(d).fill(0), n = flat ? points.length / d : points.length;
  if (n % 1 && strict) fail('input', 'Length not a multiple of ' + d);
  let s = '';
  for (let i = 0; i < (n | 0); i++) {
    const p = flat ? 0 : points[i];
    for (let a = 0; a < d; a++) {
      const b = sw && a < 2 ? 1 - a : a;
      let x = flat ? points[i * d + b] : p == null ? p : p.length >= 0 ? p[b] : a ? (a > 1 ? p.alt ?? p.altitude : p.lng ?? p.lon ?? p.longitude) : p.lat ?? p.latitude;
      // null and undefined are missing, not 0. Numeric strings are numbers.
      x = +(x ?? NaN) * (a < 2 ? f : zf);
      if (!(x - x == 0)) {
        if (strict) fail('coordinate', 'Invalid coordinate', i);
        x = 0;
      }
      x = x < 0 ? -Math.round(-x) : Math.round(x);
      let z = x - last[a];
      last[a] = x;
      z = z < 0 ? -z * 2 - 1 : z * 2;
      if (z > 2 ** 53 && strict) fail('overflow', 'Value too large', i);
      for (; z >= 32; z = Math.floor(z / 32)) s += String.fromCharCode((z % 32) + 95);
      s += String.fromCharCode(z + 63);
    }
  }
  return s;
}

// The fast loops always build [lat, lng]; lnglat output is flipped in place
// afterwards. A per-point `swap ? [b, a] : [a, b]` cost the default order
// about 5%, and the extra pass is small next to allocating the points.
export const flip = (out) => {
  for (const p of out) {
    const t = p[0];
    p[0] = p[1];
    p[1] = t;
  }
  return out;
};

// `loop` is the 2D fast loop: decodeLoop or flatLoop here, a byte loop in
// text.js and fast.js. It returns null when the input needs slowDecode.
export const decodeWith = (str, o, loop) => {
  const f = opts(o), out = st.dims == 2 && typeof str == 'string' && loop(str, f);
  return out ? (st.swap ? flip(out) : out) : slowDecode(str, f, 0);
};

// Written like decodeWith, so gzip finds most of it in that.
export const flatWith = (str, o, loop) => {
  const f = opts(o), out = st.dims == 2 && typeof str == 'string' && loop(str, f, st.swap);
  return out || slowDecode(str, f, 1);
};

/** Decodes to [lat, lng] tuples. */
export const decode = (str, o) => decodeWith(str, o, decodeLoop);

/** Decodes to a flat Float64Array: [lat0, lng0, lat1, lng1, ...]. */
export const decodeFlat = (str, o) => flatWith(str, o, flatLoop);

// The 2D fast loops, or null when the input needs slowDecode. Separate,
// self-contained functions because V8 optimized them better that way: with
// the option and type checks in the same function, 10 point lines decoded
// about 15% slower.
export function decodeLoop(str, f, sw) {
  const len = str.length, out = len < 64 ? [] : Array(len >> 1);
  let i = 0, n = 0, lat = 0, lng = 0, bad = 0, c, v, s;
  // One value is one or more 5-bit chunks. `bad` collects every character
  // code: anything outside 0..63 after the -63 shift sets a high bit, and
  // so does a 7th chunk in one value (25 - s < 0). NaN past the end of
  // a truncated string ends the value and leaves i past len.
  while (i < len) {
    c = str.charCodeAt(i++) - 63;
    bad |= c;
    v = c & 31;
    for (s = 5; c >= 32; s += 5) {
      c = str.charCodeAt(i++) - 63;
      bad |= c | (25 - s);
      v |= (c & 31) << s;
    }
    lat += (v >>> 1) ^ -(v & 1);
    c = str.charCodeAt(i++) - 63;
    bad |= c;
    v = c & 31;
    for (s = 5; c >= 32; s += 5) {
      c = str.charCodeAt(i++) - 63;
      bad |= c | (25 - s);
      v |= (c & 31) << s;
    }
    lng += (v >>> 1) ^ -(v & 1);
    out[n++] = [lat / f, lng / f];
  }
  if (bad & ~63 || i != len) return null;
  if (out.length != n) out.length = n;
  return out;
}

// Reused Float64Array scratch for flatLoop, up to 1 MB (131,072 floats), so
// flatLoop skips the first charCodeAt counting pass and copies the result
// out at the end. Pure, so decode-only bundles drop it.
let fbuf = /* @__PURE__ */ new Float64Array(1024);

// The same parameters, the same locals in the same order as decodeLoop, and
// no names from outside inside the loop, so esbuild and terser name the two
// loops alike and gzip finds the second one in the first.
export function flatLoop(str, f, sw) {
  const len = str.length, out = len + 2 <= fbuf.length ? fbuf : len + 2 <= 131072 ? (fbuf = new Float64Array(len + 2)) : new Float64Array(len + 2);
  let i = 0, n = 0, lat = 0, lng = 0, bad = 0, c, v, s, a = +sw;
  while (i < len) {
    c = str.charCodeAt(i++) - 63;
    bad |= c;
    v = c & 31;
    for (s = 5; c >= 32; s += 5) {
      c = str.charCodeAt(i++) - 63;
      bad |= c | (25 - s);
      v |= (c & 31) << s;
    }
    lat += (v >>> 1) ^ -(v & 1);
    c = str.charCodeAt(i++) - 63;
    bad |= c;
    v = c & 31;
    for (s = 5; c >= 32; s += 5) {
      c = str.charCodeAt(i++) - 63;
      bad |= c | (25 - s);
      v |= (c & 31) << s;
    }
    lng += (v >>> 1) ^ -(v & 1);
    out[n + a] = lat / f;
    out[n + 1 - a] = lng / f;
    n += 2;
  }
  if (bad & ~63 || i != len) return null;
  // The copy: a loop up to 127 points, set() from a subarray above that.
  // slice() has a fixed cost of about 180 ns in Firefox 159 and 10 ns in
  // WebKit 27, which made 10-point lines 2.2 and 1.13 times slower there
  // than 0.1.11's counting pass. set() was faster than slice() from 100
  // points in Firefox and within 3% of it in Chrome and WebKit.
  const r = new Float64Array(n);
  if (n > 255) r.set(out.subarray(0, n));
  else for (i = 0; i < n; i++) r[i] = out[i];
  return r;
}

// Encoded characters for every zigzag value below 1024, so one or two
// characters cost one string concatenation instead of a loop. Built by a
// pure call, so bundles that never encode can drop it.
const CHARS = /* @__PURE__ */ Array.from({ length: 1024 }, (_, z) => chars(z));

export function chars(z) {
  let s = '';
  for (; z >= 32; z >>>= 5) s += String.fromCharCode((z & 31) + 95);
  return s + String.fromCharCode(z + 63);
}

// encodeLoop called by name: terser then inlines both into encode and
// drops the flat branch of a bundle that never encodes flat arrays.
const encodeWith = (src, o, flat) => {
  const f = opts(o);
  return (st.dims == 2 && f <= 1e6 && (flat ? src != null && !(src.length % 2) : Array.isArray(src)) ? encodeLoop(src, f, +st.swap, flat) : null) ?? slowEncode(src, f, flat);
};

/** Encodes [lat, lng] tuples, or objects with lat and lng. */
export const encode = (points, o) => encodeWith(points, o, 0);

/** Encodes a flat array of numbers: [lat0, lng0, lat1, lng1, ...]. */
export const encodeFlat = (values, o) => encodeWith(values, o, 1);

// The 2D fast loop, or null when the input needs slowEncode.
function encodeLoop(src, f, a, flat) {
  const n = flat ? src.length >> 1 : src.length;
  let s = '', i = 0, la = 0, lb = 0, x, y, p, q, z, pt;
  try {
    for (; i < n; i++) {
      if (flat) {
        x = src[i * 2 + a];
        y = src[i * 2 + 1 - a];
      } else {
        pt = src[i];
        x = pt[a];
        y = pt[1 - a];
      }
      // Anything but numbers goes the slow way, which coerces numeric
      // strings and rejects null. The squared-norm check is false for NaN,
      // Infinity, and anything with |x| or |y| >= 2^29 - 1 (sqrt(2.88e17) < 2^29 - 1),
      // while collapsing 4 comparisons and 4 branches into 1.
      if (typeof x != 'number' || typeof y != 'number' || !((x *= f) * x + (y *= f) * y < 2.88e17)) return null;
      // Round half away from zero, exactly (see the note after LIMIT).
      p = (x < 0 ? x - 0.49999999999999994 : x + 0.49999999999999994) | 0;
      q = (y < 0 ? y - 0.49999999999999994 : y + 0.49999999999999994) | 0;
      z = p - la;
      z = (z << 1) ^ (z >> 31);
      s += z < 1024 ? CHARS[z] : chars(z);
      z = q - lb;
      z = (z << 1) ^ (z >> 31);
      s += z < 1024 ? CHARS[z] : chars(z);
      la = p;
      lb = q;
    }
  } catch {
    // A null point: let slowEncode report it.
    return null;
  }
  return s;
}

// Helpers built on top of an entry point's own decode and encode, so every
// entry uses its fastest paths. Entries call these with /* @__PURE__ */, so
// bundlers drop the ones nobody imports.
// The caller's options with the coordinate order these helpers need, whatever
// order a preset asked for (osrm6, valhalla and mapbox6 use 'lnglat').
export const withOrder = (o, order = 'lnglat') => ({ ...(typeof o == 'number' ? { precision: o } : o), order });

/** {lat, lng} objects, the shape Google Maps and Leaflet take. Forces
 * [lat, lng] order so a preset like osrm6 (order: 'lnglat') can't swap them. */
export const latLngs = (decode) => (str, o) => decode(str, withOrder(o, 'latlng')).map(([lat, lng]) => ({ lat, lng }));

// latLngs for the server entries: strings from `cut` characters build the
// objects from decodeFlat, which skips one array per point. Shorter ones go
// through the tuples, because on V8 a Float64Array over 64 bytes gets its
// own ArrayBuffer, about 0.3 us per call. JavaScriptCore has no such step,
// so the Bun entry passes 0. Other dimensions keep the tuples, so the
// objects are the same either way.
export const latLngsFlat = (decode, flat, cut = 256) => {
  const tuples = latLngs(decode);
  return (str, o) => {
    if (!(str?.length >= cut) || ((o = withOrder(o, 'latlng')).dimensions ?? 2) != 2) return tuples(str, o);
    const a = flat(str, o), r = Array(a.length >> 1);
    for (let i = 0; i < r.length; i++) r[i] = { lat: a[2 * i], lng: a[2 * i + 1] };
    return r;
  };
};

export const toGeo = (decode) => (str, o) => ({ type: 'LineString', coordinates: decode(str, withOrder(o)) });

export const fromGeo = (encode) => (g, o) => {
  if (g?.type == 'Feature') g = g.geometry;
  return g?.type == 'LineString' ? encode(g.coordinates, withOrder(o)) : fail('input', 'Expected a LineString');
};
