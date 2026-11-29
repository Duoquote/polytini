// Types for @duoquote/polytini/detect/all.
/**
 * `@duoquote/polytini/detect` with every format: Google, HERE Flexible
 * Polyline, Esri compressed geometry and Bing Maps point compression. The
 * same `detect` and `decodeAuto`, with the Esri and Bing readers in
 * `formats` unless you pass your own.
 *
 * ```js
 * import { detect, decodeAuto } from '@duoquote/polytini/detect/all';
 *
 * detect('vx1vilihnM6hR7mEl2Q')[0].format;      // 'bing'
 * decodeAuto('+1lmo+2j3uk+1bk8h').format;        // 'esri'
 * ```
 *
 * @module
 */
import type { Candidate, Decoded, DetectOptions, FormatReader } from './detect.d.ts';

export type { Candidate, Decoded, DetectOptions, FormatReader } from './detect.d.ts';

/** The Esri compressed geometry reader, as in `/detect/esri`. */
export const esri: FormatReader;

/** The Bing Maps point compression reader, as in `/detect/bing`. */
export const bing: FormatReader;

/** Every reading of a polyline string in any of the four formats, best first. */
export function detect(str: string, options?: DetectOptions): Candidate[];

/** Detects the encoding among the four formats, then decodes the string leniently with the best reading. */
export function decodeAuto(str: string, options?: DetectOptions): Decoded;
