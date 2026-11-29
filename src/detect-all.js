// /detect with every format: Google, HERE Flexible, Esri compressed geometry
// and Bing Maps point compression. The same detect and decodeAuto, with the
// Esri and Bing readers in options.formats unless the caller passes its own.
/* @ts-self-types="../types/detect-all.d.ts" */
import { detect as detectWith, decodeAuto as decodeAutoWith } from './detect.js';
import { esri } from './detect-esri.js';
import { bing } from './detect-bing.js';

export { esri, bing };

const ALL = [esri, bing];
const all = (o) => (o?.formats ? o : { ...o, formats: ALL });

/** Every reading of a polyline string in any of the four formats, best first. */
export const detect = (str, options) => detectWith(str, all(options));

/** Detects the encoding among the four formats and decodes the string with the best reading. */
export const decodeAuto = (str, options) => decodeAutoWith(str, all(options));
