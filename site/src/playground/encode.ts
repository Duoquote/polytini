// The polyline side of the output: Google format at any precision, HERE
// Flexible Polyline, Esri compressed geometry and Bing Maps point
// compression. File formats are in formats/.
import { encode } from "@duoquote/polytini"
import * as flexible from "@duoquote/polytini/flexible"
import * as esri from "@duoquote/polytini/esri"
import * as bing from "@duoquote/polytini/bing"
import { allLines, type Collection, type Line } from "./model"
import { lengthOf, steps, median, bbox } from "./geo"

export type PolylineOut =
  | { kind: "google"; precision: number; dims: 2 | 3; zFactor?: number }
  | { kind: "flexible"; precision: number; thirdDim: 0 | 1 | 2 | 3 | 6 | 7; thirdDimPrecision: number }
  | { kind: "esri"; hasZ: boolean }
  | { kind: "bing" }

/**
 * The same output with the third value of each point kept or left out.
 * Google format writes it GraphHopper's way, times 100 unless the input
 * said otherwise; Flexible Polyline writes it as elevation, and Esri's
 * format as z-values. Bing's format has no third value.
 */
export function withElevation(out: PolylineOut, on: boolean): PolylineOut {
  if (out.kind === "flexible") return { ...out, thirdDim: on ? 3 : 0, thirdDimPrecision: on ? out.thirdDimPrecision || 1 : 0 }
  if (out.kind === "esri") return { kind: "esri", hasZ: on }
  if (out.kind === "bing") return out
  return { ...out, dims: on ? 3 : 2, zFactor: on ? (out.zFactor ?? 100) : out.zFactor }
}

/**
 * Decimal places the output keeps. Bing's format is always 5. Esri's factor
 * for degrees is around 1e7 (the largest that fits 32 bits), so about 7.
 */
export const precisionOf = (out: PolylineOut): number => (out.kind === "esri" ? 7 : out.kind === "bing" ? 5 : out.precision)

/** Whether the output keeps a third value per point. */
export const keepsElevation = (out: PolylineOut): boolean =>
  out.kind === "flexible" ? out.thirdDim !== 0 : out.kind === "esri" ? out.hasZ : out.kind === "google" ? out.dims === 3 : false

export function encodeLine(line: Line, out: PolylineOut): string {
  // Esri's points are x, y: longitude first. The factor is the one ArcGIS
  // services pick.
  if (out.kind === "esri") return esri.encode(line.pts.map((p) => (out.hasZ ? [p[1], p[0], p[2] ?? 0] : [p[1], p[0]])), { hasZ: out.hasZ })
  if (out.kind === "bing") return bing.encode(line.pts.map((p) => [p[0], p[1]]))
  if (out.kind === "flexible") {
    const third = out.thirdDim !== 0
    return flexible.encode({
      polyline: line.pts.map((p) => (third ? [p[0], p[1], p[2] ?? 0] : [p[0], p[1]])),
      precision: out.precision,
      thirdDim: out.thirdDim,
      thirdDimPrecision: out.thirdDimPrecision,
    })
  }
  const pts = out.dims === 3 ? line.pts.map((p) => [p[0], p[1], p[2] ?? 0]) : line.pts.map((p) => [p[0], p[1]])
  return encode(pts, { precision: out.precision, dimensions: out.dims, zFactor: out.dims === 3 ? out.zFactor : undefined })
}

/** One encoded string per line, one per row of text. */
export const encodeCollection = (c: Collection, out: PolylineOut): string =>
  allLines(c)
    .map((l) => encodeLine(l.line, out))
    .join("\n")

export type Stats = {
  lines: number
  points: number
  length: number
  bbox: [number, number, number, number] | null
  chars: number
  charsPerPoint: number
  segment: { min: number; median: number; max: number }
}

export function stats(c: Collection, encoded: string): Stats {
  const lines = allLines(c).map((l) => l.line.pts)
  const pts = lines.flat()
  const segs = lines.flatMap(steps)
  return {
    lines: lines.length,
    points: pts.length,
    length: lines.reduce((s, l) => s + lengthOf(l), 0),
    bbox: bbox(pts),
    chars: encoded.length,
    charsPerPoint: pts.length ? encoded.replace(/\n/g, "").length / pts.length : 0,
    segment: segs.length
      ? { min: Math.min(...segs), median: median(segs), max: Math.max(...segs) }
      : { min: 0, median: 0, max: 0 },
  }
}

/** Gzipped size in bytes, with the browser's own CompressionStream. */
export async function gzipSize(text: string): Promise<number | null> {
  if (typeof CompressionStream === "undefined") return null
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))
  return (await new Response(stream).arrayBuffer()).byteLength
}
