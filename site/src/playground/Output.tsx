// The output: the current geometry in one format at a time. Polylines are
// encoded as you go, the text formats are written by their lazy converters,
// and the binary ones are built when you download them.
import { useEffect, useMemo, useState } from "react"
import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { encodeCollection, keepsElevation, withElevation, type PolylineOut } from "./encode"
import { formatInfo, loadFormat, type FormatId } from "./formats"
import type { Collection, Line } from "./model"

/** "polyline" follows the PolylineOut next to it; the rest are file formats. */
export type OutFormat = "polyline" | FormatId | "csv-lnglat"

const TEXT: OutFormat[] = ["geojson", "wkt", "csv", "csv-lnglat", "gpx", "kml", "geojsonl", "geojsons", "topojson", "ewkt", "wkb", "ewkb"]
const FILES: OutFormat[] = ["shapefile", "kmz", "flatgeobuf", "gpkg"]

const idOf = (f: OutFormat): FormatId => (f === "csv-lnglat" ? "csv" : (f as FormatId))
const labelOf = (f: OutFormat) => (f === "csv" ? "CSV, lat then lng" : f === "csv-lnglat" ? "CSV, lng then lat" : formatInfo(idOf(f)).label)

/** What the box shows of a long text. Copy and download take all of it. */
const SHOWN = 20000
const MB = 1024 * 1024
const size = (n: number) => (n < 1024 ? `${n} B` : n < MB ? `${(n / 1024).toFixed(1)} KB` : `${(n / MB).toFixed(1)} MB`)

function save(data: string | Uint8Array, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Output({
  collection,
  lines,
  selected,
  out,
  onOut,
  format,
  onFormat,
}: {
  collection: Collection
  lines: { line: Line; feature: number }[]
  selected: number
  out: PolylineOut
  onOut: (o: PolylineOut) => void
  format: OutFormat
  onFormat: (f: OutFormat) => void
}) {
  const [scope, setScope] = useState<"all" | "selected">("all")
  const [written, setWritten] = useState<{ format: OutFormat; text: string; error?: boolean } | null>(null)
  const [status, setStatus] = useState<{ kind: "copied" | "saved" | "error"; note: string } | null>(null)

  const many = lines.length > 1
  const hasZ = useMemo(() => lines.some((l) => l.line.pts.some((p) => p.length > 2)), [lines])
  const elevation = keepsElevation(out)

  // Only the selected line, with its feature's properties.
  const subject = useMemo<Collection>(() => {
    const l = many && scope === "selected" ? lines[selected] : null
    return l ? { features: [{ lines: [l.line], props: collection.features[l.feature].props }] } : collection
  }, [collection, lines, many, scope, selected])

  const isPolyline = format === "polyline"
  const info = isPolyline ? null : formatInfo(idOf(format))
  const binary = !!info?.binary

  const polyline = useMemo(() => {
    if (!isPolyline) return { text: "", error: false }
    try {
      return { text: encodeCollection(subject, out), error: false }
    } catch (e) {
      return { text: `Can't encode this: ${e instanceof Error ? e.message : String(e)}`, error: true }
    }
  }, [isPolyline, subject, out])

  const write = async () => (await loadFormat(idOf(format))).write(subject, { order: format === "csv-lnglat" ? "lnglat" : "latlng", name: "polytini" })

  // Text formats: written a moment after the geometry stops changing.
  useEffect(() => {
    if (isPolyline || binary) return
    let live = true
    const t = setTimeout(async () => {
      try {
        const text = (await write()) as string
        if (live) setWritten({ format, text })
      } catch (e) {
        if (live) setWritten({ format, text: `Can't write this: ${e instanceof Error ? e.message : String(e)}`, error: true })
      }
    }, 120)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, subject, isPolyline, binary])

  const current = isPolyline ? polyline : written?.format === format ? written : null
  const text = current?.text ?? ""
  const usable = !!text && !current?.error && lines.length > 0

  const say = (kind: "copied" | "saved" | "error", note: string) => {
    setStatus({ kind, note })
    if (kind !== "error") setTimeout(() => setStatus((s) => (s?.note === note ? null : s)), 2500)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      say("copied", text.length > MB ? `Copied ${size(text.length)}. That's a lot for a clipboard, so some apps get slow with it.` : "Copied.")
    } catch {
      say("error", "The browser blocked the clipboard. Select the text and copy it by hand.")
    }
  }

  const download = async () => {
    try {
      const data = binary ? await write() : text
      const n = typeof data === "string" ? new TextEncoder().encode(data).length : data.byteLength
      save(data, `polytini.${info ? info.ext[0] : "txt"}`, info ? info.mime : "text/plain")
      say("saved", `Downloaded ${size(n)}.`)
    } catch (e) {
      say("error", e instanceof Error ? e.message : String(e))
    }
  }

  const value = isPolyline ? (out.kind === "flexible" ? "p:flex" : out.kind === "esri" ? "p:esri" : out.kind === "bing" ? "p:bing" : `p:${out.precision}`) : format
  const pick = (v: string) => {
    setStatus(null)
    if (!v.startsWith("p:")) return onFormat(v as OutFormat)
    onFormat("polyline")
    const zFactor = out.kind === "google" ? out.zFactor : undefined
    const next: PolylineOut =
      v === "p:flex"
        ? { kind: "flexible", precision: 5, thirdDim: 0, thirdDimPrecision: 0 }
        : v === "p:esri"
          ? { kind: "esri", hasZ: false }
          : v === "p:bing"
            ? { kind: "bing" }
            : { kind: "google", precision: Number(v.slice(2)), dims: 2, zFactor }
    onOut(withElevation(next, elevation && hasZ))
  }
  // The input's own precision when it isn't one of the usual three.
  const precisions = [5, 6, 7, ...(out.kind === "google" && ![5, 6, 7].includes(out.precision) ? [out.precision] : [])]

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <Label htmlFor="pg-out" className="mr-0.5 shrink-0">
          Output
        </Label>
        <Select value={value} onValueChange={pick}>
          <SelectTrigger id="pg-out" size="sm" className="min-w-0 flex-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Encoded polyline</SelectLabel>
              {precisions.map((p) => (
                <SelectItem key={p} value={`p:${p}`}>
                  Polyline, precision {p}
                </SelectItem>
              ))}
              <SelectItem value="p:flex">HERE Flexible Polyline</SelectItem>
              <SelectItem value="p:esri">Esri compressed geometry</SelectItem>
              <SelectItem value="p:bing">Bing Maps point compression</SelectItem>
            </SelectGroup>
            <SelectGroup>
              <SelectLabel>Text</SelectLabel>
              {TEXT.map((f) => (
                <SelectItem key={f} value={f}>
                  {labelOf(f)}
                </SelectItem>
              ))}
            </SelectGroup>
            <SelectGroup>
              <SelectLabel>Files, download only</SelectLabel>
              {FILES.map((f) => (
                <SelectItem key={f} value={f}>
                  {labelOf(f)}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {binary ? null : (
          <Button variant="outline" size="sm" disabled={!usable} onClick={copy}>
            {status?.kind === "copied" ? <CheckIcon /> : <CopyIcon />} Copy
          </Button>
        )}
        <Button variant="outline" size={binary ? "sm" : "icon-sm"} aria-label="Download as a file" title="Download as a file" disabled={binary ? !lines.length : !usable} onClick={download}>
          <DownloadIcon /> {binary ? "Download" : null}
        </Button>
      </div>

      {binary ? (
        <p className="border bg-muted/40 p-3 text-xs text-muted-foreground">
          {labelOf(format)} is a binary format, so it downloads as a file.
          {format === "gpkg" ? " It loads SQLite first, about 1 MB." : ""}
        </p>
      ) : (
        <pre
          className={`h-24 resize-y overflow-auto border bg-muted/40 p-3 font-mono text-xs break-all whitespace-pre-wrap ${current?.error ? "text-destructive" : ""}`}
          tabIndex={0}
          role="textbox"
          aria-readonly="true"
          aria-multiline="true"
          aria-label="Output text"
        >
          {text.length > SHOWN ? text.slice(0, SHOWN) : text || " "}
        </pre>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <p role="status" className={`min-w-0 flex-1 ${status?.kind === "error" ? "text-destructive" : ""}`}>
          {status
            ? status.note
            : binary
              ? ""
              : `${text.length.toLocaleString("en")} characters${text.length > SHOWN ? `, the first ${SHOWN.toLocaleString("en")} shown` : isPolyline && many && scope === "all" ? ", one line per row" : ""}`}
        </p>
        {isPolyline && hasZ ? (
          <span className="flex items-center gap-1.5">
            <Switch id="pg-elev" size="sm" checked={elevation} onCheckedChange={(on) => onOut(withElevation(out, on))} />
            <Label htmlFor="pg-elev" className="font-normal">
              Elevation
            </Label>
          </span>
        ) : null}
        {many ? (
          <ToggleGroup type="single" variant="outline" size="sm" value={scope} onValueChange={(v) => v && setScope(v as "all" | "selected")} aria-label="Which lines to output">
            <ToggleGroupItem value="all">All {lines.length} lines</ToggleGroupItem>
            <ToggleGroupItem value="selected">Line {selected + 1}</ToggleGroupItem>
          </ToggleGroup>
        ) : null}
      </div>
    </div>
  )
}
