// Types for @duoquote/polytini/detect/bing.
/**
 * The Bing Maps point compression reader for `@duoquote/polytini/detect`.
 * Plain `/detect` doesn't suggest Bing readings; pass this one to make it.
 *
 * ```js
 * import { detect } from '@duoquote/polytini/detect';
 * import { bing } from '@duoquote/polytini/detect/bing';
 *
 * detect('vx1vilihnM6hR7mEl2Q', { formats: [bing] })[0].format; // 'bing'
 * ```
 *
 * @module
 */
import type { FormatReader } from './detect.d.ts';

/** Reads Bing Maps point compression for detect and decodeAuto. */
export const bing: FormatReader;
