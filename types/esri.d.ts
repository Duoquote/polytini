// Types for @duoquote/polytini/esri, Esri's compressed geometry.
// Separate from the Google-format entry points.
/**
 * Esri's compressed geometry: the `compressedGeometry` strings of ArcGIS
 * network analysis results, such as route directions. Both forms: the
 * classic one (`+1m91-6fkfr+202gc...`) and the newer one with z- and
 * m-values (`+0+1+2+...|+...`). Coordinates are in the service's spatial
 * reference, and nothing is reprojected.
 *
 * ```js
 * import { decode, encode } from '@duoquote/polytini/esri';
 * // A route direction from Esri's San Diego sample server, in WGS84.
 * const line = decode('+hf6de-1vvvvta+hs1url+mmo-5ie+2rk-be+1jh+5n+sk+183');
 * line.paths[0]; // [[-117.195859109798, 32.73595158799831], ...] ([x, y], so [lng, lat])
 * encode(line); // the same string
 * ```
 *
 * @module
 */

import type { ErrorCode } from './index.d.ts';

/**
 * Codes of a PolylineError from this entry: the main entry's, plus
 * 'version' for a newer-form header with a version other than 1 or flags it
 * doesn't define, or a factor of 0 or less.
 */
export type EsriErrorCode = Exclude<ErrorCode, 'init'> | 'version';

/** The same class as the main entry's PolylineError. */
export class PolylineError extends Error {
  /** Always "PolylineError". */
  readonly name: 'PolylineError';
  /** What went wrong. */
  readonly code: EsriErrorCode;
  /** Character index (decode) or point index (encode), when there is one. */
  readonly index: number | undefined;
  /** Makes an error; the message gets " at <index>" appended when there's an index. */
  constructor(code: EsriErrorCode, message: string, index?: number);
}

/** The header of a compressed geometry string. */
export interface Header {
  /** What x and y are multiplied by. */
  factor: number;
  /** Whether the points have a z-value. */
  hasZ: boolean;
  /** Whether the points have an m-value (a measure). */
  hasM: boolean;
  /** What z is multiplied by, when hasZ. */
  zFactor?: number;
  /** What m is multiplied by, when hasM. */
  mFactor?: number;
}

/**
 * What decode returns: an Esri JSON polyline with one path, so
 * `Polyline.fromJSON()` in the ArcGIS Maps SDK takes it, plus the factors,
 * so encode gives the same string back.
 */
export interface DecodedResult extends Header {
  /** One path of [x, y] points, with z and then m after them when the string has them. */
  paths: [number[][]];
}

/** Options for decode. */
export interface DecodeOptions {
  /**
   * Throw a PolylineError on malformed data. Default true. With false,
   * decode skips invalid characters and values without digits, and drops
   * what doesn't make a whole point. A bad header always throws.
   */
  strict?: boolean;
  /**
   * With `strict: false`, called with each problem decoding skips over, as
   * the PolylineError strict mode would throw for it (not thrown). The first
   * one is exactly what strict mode throws. Decoding goes on after it
   * returns; an error thrown from it stops decoding.
   */
  onIssue?(issue: PolylineError): void;
}

/** Options for encode. They win over the fields of a polyline passed in. */
export interface EncodeOptions {
  /**
   * What x and y are multiplied by, a whole number from 1 to 2^53. By
   * default the one ArcGIS services pick: the largest that keeps every
   * value within 32 bits.
   */
  factor?: number;
  /** Write a z-value per point, the third value of each. Default false. */
  hasZ?: boolean;
  /** Write an m-value per point, the value after z (or after y without z). Default false. */
  hasM?: boolean;
  /** What z is multiplied by. Picked the same way as factor by default. */
  zFactor?: number;
  /** What m is multiplied by. Picked the same way as factor by default. */
  mFactor?: number;
}

/** An Esri JSON polyline with one path, like decode returns. */
export interface EncodeInput extends EncodeOptions {
  /** One path. */
  paths: ArrayLike<ArrayLike<ArrayLike<number>>>;
}

/** Decodes a compressed geometry string. */
export function decode(str: string, options?: DecodeOptions): DecodedResult;

/** Reads only the header: the factors and whether there are z- and m-values. */
export function header(str: string): Header;

/**
 * Encodes one line: [x, y] points, or an Esri JSON polyline with one path.
 * Writes the classic form without z- and m-values, the newer one with them.
 * Rounds half away from zero.
 */
export function encode(input: EncodeInput | ArrayLike<ArrayLike<number>>, options?: EncodeOptions): string;
