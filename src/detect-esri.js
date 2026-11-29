// The Esri compressed geometry reader for /detect: detect(str, { formats:
// [esri] }). Its own module, so /detect alone doesn't carry /esri's decoder.
//
// Esri's strings start with a sign, which no other format can, so a valid
// header counts for a lot, and every Google reading loses points for the
// signs and digits. Its coordinates are in the service's spatial reference,
// so they're scored as geometry only in degree range.
/* @ts-self-types="../types/detect-esri.d.ts" */
import { decode, header } from './esri.js';

export const esri = {
  format: 'esri',
  read(str, plausibility) {
    const c0 = str.charCodeAt(0);
    if (c0 != 43 && c0 != 45) return null;
    let h;
    try {
      h = header(str);
    } catch {
      // Not a header.
      return null;
    }
    let first = null;
    const pts = decode(str, { strict: false, onIssue: (e) => (first ??= e) }).paths[0];
    const degrees = pts.every((p) => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);
    let [score, reasons] = degrees ? plausibility(pts.length, (k) => [pts[k][1], pts[k][0]], false) : [0, ['not degrees, so not scored as geometry']];
    score += 4;
    if (first) score -= 2;
    return { format: 'esri', precision: null, order: 'lnglat', dimensions: 2 + h.hasZ + h.hasM, factor: h.factor, hasZ: h.hasZ, hasM: h.hasM, presets: [], confidence: 0, score, valid: !first, issue: first, reasons, options: {} };
  },
  // [x, y] points, with z and m after them, as /esri gives them.
  decode: (str, o) => decode(str, o).paths[0],
};
