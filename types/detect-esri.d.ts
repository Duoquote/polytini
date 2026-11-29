// Types for @duoquote/polytini/detect/esri.
/**
 * The Esri compressed geometry reader for `@duoquote/polytini/detect`.
 * Plain `/detect` doesn't suggest Esri readings; pass this one to make it.
 *
 * ```js
 * import { detect } from '@duoquote/polytini/detect';
 * import { esri } from '@duoquote/polytini/detect/esri';
 *
 * detect('+hf6de-1vvvvta+hs1url+mmo-5ie', { formats: [esri] })[0].format; // 'esri'
 * ```
 *
 * @module
 */
import type { FormatReader } from './detect.d.ts';

/** Reads Esri's compressed geometry for detect and decodeAuto. */
export const esri: FormatReader;
