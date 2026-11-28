import { useEffect, useState } from "react"
import { encodeCollection, gzipSize, stats, type PolylineOut } from "./encode"
import { formatMeters } from "./geo"
import type { Collection } from "./model"

export function DetailsPanel({ collection, out }: { collection: Collection; out: PolylineOut }) {
  const encoded = encodeCollection(collection, out)
  const s = stats(collection, encoded)
  const [gz, setGz] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    gzipSize(encoded).then((v) => live && setGz(v))
    return () => {
      live = false
    }
  }, [encoded])
  const f = (x: number, d = 5) => x.toFixed(d)
  const rows: [string, string][] = [
    ["Lines", s.lines.toLocaleString("en")],
    ["Points", s.points.toLocaleString("en")],
    ["Length", formatMeters(s.length)],
    ["Bounding box", s.bbox ? `${f(s.bbox[0])}, ${f(s.bbox[1])} to ${f(s.bbox[2])}, ${f(s.bbox[3])}` : "n/a"],
    ["Encoded size", `${s.chars.toLocaleString("en")} B${gz !== null ? `, ${gz.toLocaleString("en")} B gzipped` : ""}`],
    ["Characters per point", s.charsPerPoint.toFixed(2)],
    ["Shortest segment", formatMeters(s.segment.min)],
    ["Median segment", formatMeters(s.segment.median)],
    ["Longest segment", formatMeters(s.segment.max)],
  ]
  return (
    <div className="flex flex-col gap-2 text-xs">
      <table className="w-full">
        <caption className="sr-only">Numbers for the line on the map</caption>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted-foreground">
                {k}
              </th>
              <td className="py-1.5 font-mono tabular-nums">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted-foreground">
        Lengths are great-circle distances. Sizes are for the encoded polyline at the precision picked in Output, one byte per character.
      </p>
    </div>
  )
}
