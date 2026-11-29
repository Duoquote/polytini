// The Bing Maps point compression reader for /detect: detect(str, {
// formats: [bing] }). Its own module, so /detect alone doesn't carry /bing's
// decoder.
//
// Bing's alphabet is Flexible's, without a header, and a Bing string without
// digits or - is valid Google format too. So its points decide, with a prior
// below precision 5 Google, as Bing data is rarer. A digit or - counts for
// it, as it does for Flexible.
/* @ts-self-types="../types/detect-bing.d.ts" */
import { decode } from './bing.js';

export const bing = {
  format: 'bing',
  read(str, plausibility, prior) {
    if (!/^[\w-]+$/.test(str)) return null;
    let first = null;
    const pts = decode(str, { strict: false, onIssue: (e) => (first ??= e) });
    let [score, reasons] = plausibility(pts.length, (k) => pts[k], false);
    score += prior(5) - 1.5;
    if (/[\d-]/.test(str)) score += 1.5;
    if (first) score -= 2;
    return { format: 'bing', precision: 5, order: 'latlng', dimensions: 2, presets: [], confidence: 0, score, valid: !first, issue: first, reasons, options: {} };
  },
  decode,
};
