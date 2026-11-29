// Types for @duoquote/polytini/bing, Bing Maps point compression.
// Separate from the Google-format entry points.
/**
 * Bing Maps point compression: the format of the Bing Maps Elevations API's
 * `points` parameter and of the Geodata API's polygon rings. Latitude and
 * longitude at 5 decimals, one value per point, in an alphabet of its own.
 * Bing Maps for Enterprise is being retired in favor of Azure Maps, so this
 * is mostly for data you already have.
 *
 * ```js
 * import { decode, encode } from '@duoquote/polytini/bing';
 * decode('vx1vilihnM6hR7mEl2Q'); // [[35.89431, -110.72522], ...]
 * ```
 *
 * @module
 */

import type { ErrorCode } from './index.d.ts';

/** Codes of a PolylineError from this entry: the main entry's, without 'init'. */
export type BingErrorCode = Exclude<ErrorCode, 'init'>;

/** The same class as the main entry's PolylineError. */
export class PolylineError extends Error {
  /** Always "PolylineError". */
  readonly name: 'PolylineError';
  /** What went wrong. */
  readonly code: BingErrorCode;
  /** Character index (decode) or point index (encode), when there is one. */
  readonly index: number | undefined;
  /** Makes an error; the message gets " at <index>" appended when there's an index. */
  constructor(code: BingErrorCode, message: string, index?: number);
}

/** Options for decode and decodeFlat. */
export interface DecodeOptions {
  /**
   * Throw a PolylineError on malformed data. Default true. With false,
   * decode skips invalid characters and drops a cut-off last value, like
   * the Google-format decoders.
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

/** Decodes to [lat, lng] points. */
export function decode(str: string, options?: DecodeOptions): [number, number][];

/** Decodes to one Float64Array: [lat0, lng0, lat1, lng1, ...]. */
export function decodeFlat(str: string, options?: DecodeOptions): Float64Array;

/**
 * Encodes [lat, lng] points, or one flat array of numbers. Rounds half away
 * from zero at 5 decimals, the format's only precision.
 */
export function encode(points: ArrayLike<ArrayLike<number>> | ArrayLike<number>): string;

/** Encodes one flat array of numbers: [lat0, lng0, lat1, lng1, ...]. */
export function encodeFlat(values: ArrayLike<number>): string;
