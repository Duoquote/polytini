// The playground's map: MapLibre with terra-draw for drawing and editing.
// Loaded with React.lazy, and MapLibre and terra-draw are dynamic imports
// inside it, so none of this is in the main bundle.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { Map as MapLibreMap, GeoJSONSource } from "maplibre-gl"
import type { TerraDraw as TD, GeoJSONStoreFeatures } from "terra-draw"
import { SplineIcon, PentagonIcon, Undo2Icon, Redo2Icon, Trash2Icon, ScanIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { useDark } from "@/lib/use-dark"
import { allLines, type Collection, type Line, type Pt } from "./model"
import { inRange } from "./geo"
import type { Origin } from "./state"
import { MAP_COLORS } from "./colors"

const STYLE = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
}
const COLORS = MAP_COLORS
const PADDING = { top: 48, right: 48, bottom: 64, left: 48 }

export type Hover = { line: number; index: number } | null
/** "select" is editing: the mode whenever nothing is being drawn. */
type Mode = "select" | "linestring" | "polygon"

type Props = {
  collection: Collection
  version: number
  /** Where the last change came from; the map skips redrawing its own. */
  origin: Origin
  /** Fit the view when this changes. */
  fitKey: number
  /** A pending change. While there is one, the map shows it over the current geometry and editing on the map pauses. */
  preview: Collection | null
  /** What the pending change is, for the legend. */
  previewLabel: string
  hover: Hover
  selectedLine: number
  onChange: (c: Collection, commit: boolean) => void
  onHover: (h: Hover) => void
  onSelectLine: (n: number) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  className?: string
}

const r9 = (x: number) => Math.round(x * 1e9) / 1e9
const lngLat = (pts: Pt[]) => pts.map((p) => [r9(p[1]), r9(p[0])])

/** Keeps the third value of each point through an edit, by position, or from the nearest original point. */
function carryZ(before: Pt[], coords: number[][]): Pt[] {
  const z = before.some((p) => p.length > 2)
  return coords.map((c, i) => {
    const pt: Pt = [c[1], c[0]]
    if (!z) return pt
    const same = before[i] && before[i][0] === c[1] && before[i][1] === c[0] ? before[i] : null
    const near = same ?? before.reduce((best, p) => ((p[0] - c[1]) ** 2 + (p[1] - c[0]) ** 2 < (best[0] - c[1]) ** 2 + (best[1] - c[0]) ** 2 ? p : best), before[0])
    return [c[1], c[0], near?.[2] ?? 0]
  })
}

/**
 * The points a preview removes (in the current geometry only) and adds or
 * moves (in the preview only), compared at 1e-7 degrees.
 */
function marks(c: Collection, p: Collection) {
  const key = (q: Pt) => Math.round(q[0] * 1e7) * 4e9 + Math.round(q[1] * 1e7)
  const inC = new Set<number>()
  const inP = new Set<number>()
  for (const { line } of allLines(c)) for (const q of line.pts) inC.add(key(q))
  for (const { line } of allLines(p)) for (const q of line.pts) inP.add(key(q))
  const features: { type: "Feature"; properties: { kind: string }; geometry: { type: "Point"; coordinates: number[] } }[] = []
  const add = (from: Collection, other: Set<number>, kind: string) => {
    const seen = new Set<number>()
    for (const { line } of allLines(from))
      for (const q of line.pts) {
        const k = key(q)
        if (other.has(k) || seen.has(k) || !inRange(q) || features.length > 50000) continue
        seen.add(k)
        features.push({ type: "Feature", properties: { kind }, geometry: { type: "Point", coordinates: [r9(q[1]), r9(q[0])] } })
      }
  }
  add(c, inP, "removed")
  add(p, inC, "added")
  return { type: "FeatureCollection" as const, features }
}

function geojsonOf(c: Collection | null, filter?: (l: Line) => boolean) {
  return {
    type: "FeatureCollection" as const,
    features: (c ? allLines(c) : [])
      .filter((l) => l.line.pts.length > 0 && l.line.pts.every(inRange) && (!filter || filter(l.line)))
      // A line with one point (a cut-off polyline often decodes to one) is a dot.
      .map((l) =>
        l.line.pts.length === 1
          ? { type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: lngLat(l.line.pts)[0] } }
          : { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: lngLat(l.line.pts) } }
      ),
  }
}

/**
 * The lines on a plain background, in Web Mercator like the map: what the
 * map's box shows until MapLibre is there.
 */
function Sketch({ collection, color }: { collection: Collection; color: string }) {
  const drawn = useMemo(() => {
    const y = (lat: number) => (-180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360))
    let w = Infinity, n = Infinity, e = -Infinity, s = -Infinity
    const paths = allLines(collection).map(({ line }) =>
      line.pts
        .filter(inRange)
        .map((p, i) => {
          const px = p[1], py = y(p[0])
          w = Math.min(w, px); e = Math.max(e, px); n = Math.min(n, py); s = Math.max(s, py)
          return `${i ? "L" : "M"}${r9(px)} ${r9(py)}`
        })
        .join("")
    )
    if (w > e) return null
    // A single point or a straight line along an axis still needs a box.
    const pad = Math.max(e - w, s - n, 1e-4) * 0.02
    return { d: paths.join(""), box: `${w - pad} ${n - pad} ${e - w + 2 * pad} ${s - n + 2 * pad}` }
  }, [collection])
  if (!drawn) return null
  return (
    <svg viewBox={drawn.box} className="absolute inset-0 size-full p-12 pb-16" aria-hidden>
      <path d={drawn.d} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export default function MapEditor(props: Props) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const drawRef = useRef<TD | null>(null)
  // terra-draw feature id -> position of the line in the collection.
  const ids = useRef(new Map<string, { feature: number; index: number }>())
  const latest = useRef(props)
  const [ready, setReady] = useState(false)
  // A finger taps and has no right button, so the hints say so.
  const [touch] = useState(() => matchMedia("(pointer: coarse)").matches)
  // MapLibre is 300 KB gzipped and about a second of main-thread work on a
  // phone. From lg up the map is half the first screen, so it loads at once.
  // Below that it waits for the first touch, key or scroll, or six seconds,
  // and the box shows a sketch of the line until then.
  const [wanted, setWanted] = useState(() => matchMedia("(min-width: 64rem)").matches)
  useEffect(() => {
    if (wanted) return
    const go = () => setWanted(true)
    const events = ["pointerdown", "pointermove", "touchstart", "keydown", "scroll", "wheel"] as const
    for (const e of events) window.addEventListener(e, go, { passive: true })
    const timer = setTimeout(go, 6000)
    return () => {
      for (const e of events) window.removeEventListener(e, go)
      clearTimeout(timer)
    }
  }, [wanted])
  const [mode, setModeState] = useState<Mode>("select")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const dark = useDark()
  const loaded = useRef<{ dark: boolean } | null>(null)
  // Each load gets new ids, so terra-draw never sees an id twice.
  const loads = useRef(0)
  // True while load() fills terra-draw: its clear and add fire change
  // events that aren't edits.
  const loading = useRef(false)
  // True while the map shows a pending change instead of terra-draw.
  const previewing = useRef(false)
  const previewFrame = useRef(0)

  useLayoutEffect(() => {
    latest.current = props
  })

  const colors = dark ? COLORS.dark : COLORS.light

  // Puts the collection into terra-draw. Lines it refuses (out of range, a
  // single point) are drawn read-only in our own layer.
  const load = (c: Collection) => {
    const draw = drawRef.current
    const map = mapRef.current
    if (!draw || !map) return
    loading.current = true
    draw.clear()
    ids.current = new Map()
    const feats: GeoJSONStoreFeatures[] = []
    allLines(c).forEach(({ line, feature, index }, n) => {
      if (line.pts.length < 2 || !line.pts.every(inRange)) return
      const id = `L${n}-${(loads.current++).toString(36)}`
      const coords = lngLat(line.pts)
      const polygon = line.ring && coords.length >= 4
      ids.current.set(id, { feature, index })
      feats.push({
        id,
        type: "Feature",
        geometry: polygon ? { type: "Polygon", coordinates: [coords] } : { type: "LineString", coordinates: coords },
        properties: { mode: polygon ? "polygon" : "linestring" },
      } as GeoJSONStoreFeatures)
    })
    const results = feats.length ? draw.addFeatures(feats) : []
    loading.current = false
    const refused = new Set(results.filter((r) => !r.valid).map((r) => String(r.id)))
    for (const id of refused) ids.current.delete(id)
    const kept = new Set([...ids.current.values()].map((v) => `${v.feature}/${v.index}`))
    const rest = allLines(c).filter((l) => !kept.has(`${l.feature}/${l.index}`))
    ;(map.getSource("pg-static") as GeoJSONSource | undefined)?.setData(geojsonOf({ features: rest.map((l) => ({ lines: [l.line], props: {} })) }))
  }

  // Reads terra-draw back into a collection, keeping features, properties
  // and the third value of each point.
  const read = (): Collection | null => {
    const draw = drawRef.current
    if (!draw) return null
    const prev = latest.current.collection
    const snap = draw.getSnapshot().filter((f) => (f.geometry.type === "LineString" || f.geometry.type === "Polygon") && (f.properties.mode === "linestring" || f.properties.mode === "polygon"))
    const byId = new Map(snap.map((f) => [String(f.id), f]))
    const where = new Map([...ids.current].map(([id, pos]) => [`${pos.feature}/${pos.index}`, id]))
    const nextIds = new Map<string, { feature: number; index: number }>()
    const features: Collection["features"] = []
    prev.features.forEach((f, fi) => {
      const lines: Line[] = []
      f.lines.forEach((l, li) => {
        const id = where.get(`${fi}/${li}`)
        if (!id) return void lines.push(l) // never in terra-draw: unchanged
        const sf = byId.get(id)
        if (!sf) return // deleted on the map
        const coords = (sf.geometry.type === "Polygon" ? sf.geometry.coordinates[0] : sf.geometry.coordinates) as number[][]
        nextIds.set(id, { feature: features.length, index: lines.length })
        lines.push({ ...l, pts: carryZ(l.pts, coords) })
      })
      if (lines.length) features.push({ ...f, lines })
    })
    for (const sf of snap) {
      const id = String(sf.id)
      if (ids.current.has(id)) continue
      const polygon = sf.geometry.type === "Polygon"
      const coords = (polygon ? sf.geometry.coordinates[0] : sf.geometry.coordinates) as number[][]
      if (coords.length < 2) continue
      nextIds.set(id, { feature: features.length, index: 0 })
      features.push({ lines: [{ pts: coords.map((c) => [c[1], c[0]]), ring: polygon, ...(polygon ? { part: 0 } : {}) }], props: {} })
    }
    ids.current = nextIds
    return { features }
  }

  const setSource = (id: string, data: Parameters<GeoJSONSource["setData"]>[0]) => (mapRef.current?.getSource(id) as GeoJSONSource | undefined)?.setData(data)

  // Shows the pending change over the current geometry, or goes back to
  // editing when there's none. terra-draw is emptied while a preview shows,
  // so nothing can be edited on the map against a geometry that's about to change.
  const showPreview = () => {
    const { preview, collection } = latest.current
    const empty = { type: "FeatureCollection" as const, features: [] }
    if (preview) {
      if (!previewing.current) {
        previewing.current = true
        // Bring the change into view when it's somewhere else, like a
        // precision fix moving a line from latitude 525 to Berlin.
        const map = mapRef.current
        if (map) {
          const bounds = map.getBounds()
          const outside = allLines(preview).some(({ line }) => line.pts.some((p) => inRange(p) && !bounds.contains([p[1], p[0]])))
          if (outside) fit({ features: [...collection.features, ...preview.features] })
        }
        loading.current = true
        drawRef.current?.setMode("select")
        drawRef.current?.clear()
        loading.current = false
        ids.current = new Map()
        setModeState("select")
        setSelectedId(null)
        setSource("pg-static", empty)
      }
      setSource("pg-current", geojsonOf(collection))
      setSource("pg-preview", geojsonOf(preview))
      setSource("pg-marks", marks(collection, preview))
    } else if (previewing.current) {
      previewing.current = false
      for (const id of ["pg-current", "pg-preview", "pg-marks"]) setSource(id, empty)
      load(collection)
    }
  }

  const fit = (c: Collection) => {
    const map = mapRef.current
    if (!map) return
    let w = 180, s = 90, e = -180, n = -90
    for (const { line } of allLines(c))
      for (const p of line.pts)
        if (inRange(p)) {
          w = Math.min(w, p[1]); e = Math.max(e, p[1]); s = Math.min(s, p[0]); n = Math.max(n, p[0])
        }
    if (w <= e) map.fitBounds([[w, s], [e, n]], { padding: PADDING, maxZoom: 16, duration: 0 })
  }

  // Our own layers, under terra-draw's.
  const addLayers = (map: MapLibreMap) => {
    const c = loaded.current?.dark ? COLORS.dark : COLORS.light
    const empty = { type: "FeatureCollection" as const, features: [] }
    const lines: ["==", ["geometry-type"], string] = ["==", ["geometry-type"], "LineString"]
    for (const id of ["pg-current", "pg-preview", "pg-marks"]) map.addSource(id, { type: "geojson", data: empty })
    map.addSource("pg-static", { type: "geojson", data: empty })
    map.addSource("pg-hover", { type: "geojson", data: empty })
    // Current: dashed and muted, underneath. Preview: solid accent on top.
    map.addLayer({ id: "pg-current", type: "line", source: "pg-current", filter: lines, paint: { "line-color": c.current, "line-width": 2.5, "line-dasharray": [2, 1.5] } })
    // Removed points: small hollow rings under the preview line, so thousands of them can't hide it; they fade in from zoom 9. Added or moved: filled accent dots on top.
    map.addLayer({ id: "pg-removed", type: "circle", source: "pg-marks", filter: ["==", ["get", "kind"], "removed"], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 1.5, 14, 3.5], "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 12, 1], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": c.current, "circle-stroke-width": 1.25 } })
    map.addLayer({ id: "pg-preview", type: "line", source: "pg-preview", filter: lines, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.line, "line-width": 3 } })
    map.addLayer({ id: "pg-added", type: "circle", source: "pg-marks", filter: ["==", ["get", "kind"], "added"], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 2, 14, 4], "circle-color": c.line, "circle-stroke-color": c.halo, "circle-stroke-width": 1 } })
    map.addLayer({ id: "pg-static", type: "line", source: "pg-static", paint: { "line-color": c.static, "line-width": 2 } })
    map.addLayer({ id: "pg-static-dots", type: "circle", source: "pg-static", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 5, "circle-color": c.static, "circle-stroke-color": c.halo, "circle-stroke-width": 2 } })
    map.addLayer({ id: "pg-hover", type: "circle", source: "pg-hover", paint: { "circle-radius": 7, "circle-color": c.hover, "circle-stroke-color": c.halo, "circle-stroke-width": 2 } })
  }

  const startDraw = async (map: MapLibreMap) => {
    const [{ TerraDraw, TerraDrawSelectMode, TerraDrawLineStringMode, TerraDrawPolygonMode }, { TerraDrawMapLibreGLAdapter }] = await Promise.all([
      import("terra-draw"),
      import("terra-draw-maplibre-gl-adapter"),
    ])
    const c = loaded.current?.dark ? COLORS.dark : COLORS.light
    const editable = {
      feature: {
        draggable: true,
        coordinates: { midpoints: true, draggable: true, deletable: true },
      },
    }
    // Our own ids: the default strategy accepts only UUIDs, and ours say
    // which line of the collection a feature is.
    let next = 0
    const draw = new TerraDraw({
      idStrategy: { isValidId: (id) => typeof id === "string" && id.length > 0, getId: () => `D${Date.now().toString(36)}-${next++}` },
      adapter: new TerraDrawMapLibreGLAdapter({ map, coordinatePrecision: 9 }),
      modes: [
        new TerraDrawSelectMode({
          flags: { linestring: editable, polygon: editable },
          styles: { selectedLineStringColor: c.hover as `#${string}`, selectedPolygonOutlineColor: c.hover as `#${string}`, selectionPointColor: c.hover as `#${string}`, midPointColor: c.line as `#${string}` },
        }),
        new TerraDrawLineStringMode({ styles: { lineStringColor: c.line as `#${string}`, lineStringWidth: 3 } }),
        new TerraDrawPolygonMode({ styles: { outlineColor: c.line as `#${string}`, fillColor: c.line as `#${string}`, fillOpacity: 0.12 } }),
      ],
    })
    draw.start()
    draw.setMode("select")
    drawRef.current = draw
    let frame = 0
    draw.on("change", (_ids, type) => {
      if (type === "styling" || loading.current) return
      // Many changes per drag; read once per frame, without an undo step.
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const c = read()
        if (c) latest.current.onChange(c, type === "delete")
      })
    })
    draw.on("finish", () => {
      cancelAnimationFrame(frame)
      const c = read()
      if (c) latest.current.onChange(c, true)
      if (draw.getMode() !== "select") {
        draw.setMode("select")
        setModeState("select")
      }
    })
    draw.on("select", (id) => {
      setSelectedId(String(id))
      let n = 0
      const pos = ids.current.get(String(id))
      if (pos) {
        for (const l of allLines(latest.current.collection)) {
          if (l.feature === pos.feature && l.index === pos.index) break
          n++
        }
        latest.current.onSelectLine(n)
      }
    })
    draw.on("deselect", () => setSelectedId(null))
  }

  // Create the map once it's wanted.
  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    Promise.all([
      import("maplibre-gl"),
      import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
      import("maplibre-gl/dist/maplibre-gl.css"),
    ]).then(([maplibregl, worker]) => {
      if (cancelled || !box.current) return
      maplibregl.setWorkerUrl(worker.default)
      loaded.current = { dark }
      const map = new maplibregl.Map({
        container: box.current,
        style: dark ? STYLE.dark : STYLE.light,
        center: [0, 20],
        zoom: 1,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      })
      map.touchZoomRotate.disableRotation()
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right")
      // On a phone the open attribution covers a third of the map; start it
      // folded to its (i) button there.
      map.once("load", () => {
        if (box.current && box.current.clientWidth < 640) box.current.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show")
      })
      map.getCanvas().setAttribute("aria-label", "Map. Use the toolbar above it to draw a line or a polygon, or click a line to edit its points.")
      mapRef.current = map
      map.once("style.load", async () => {
        addLayers(map)
        await startDraw(map)
        load(latest.current.collection)
        fit(latest.current.collection)
        setReady(true)
      })
      // Hover: the nearest point of the selected line within 10 pixels.
      let frame = 0
      map.on("mousemove", (e) => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          const lines = allLines(latest.current.collection)
          const sel = lines[latest.current.selectedLine]
          if (!sel || sel.line.pts.length > 20000) return
          let best = -1
          let bestD = 100
          sel.line.pts.forEach((p, i) => {
            if (!inRange(p)) return
            const q = map.project([p[1], p[0]])
            const d = (q.x - e.point.x) ** 2 + (q.y - e.point.y) ** 2
            if (d < bestD) [bestD, best] = [d, i]
          })
          const cur = latest.current.hover
          const next = best >= 0 ? { line: latest.current.selectedLine, index: best } : null
          if (cur?.index !== next?.index || cur?.line !== next?.line) latest.current.onHover(next)
        })
      })
    })
    return () => {
      cancelled = true
      drawRef.current?.stop()
      mapRef.current?.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])

  // The geometry changed somewhere other than the map: redraw it, unless a
  // preview is showing (showPreview draws that).
  useEffect(() => {
    if (!ready) return
    if (props.version !== 0 && latest.current.origin !== "map" && !latest.current.preview) load(props.collection)
    // An empty map is ready to draw on: the first click starts a line.
    // Geometry arriving from the input or the history ends that.
    if (latest.current.origin === "map" || latest.current.preview) return
    setMode(allLines(props.collection).length ? "select" : "linestring")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.version, ready])

  useEffect(() => {
    if (ready) fit(latest.current.collection)
  }, [props.fitKey, ready])

  // A pending change: once per frame, so dragging a slider over a big line
  // draws the latest result and skips the ones in between.
  useEffect(() => {
    if (!ready) return
    cancelAnimationFrame(previewFrame.current)
    previewFrame.current = requestAnimationFrame(showPreview)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.preview, props.collection, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const l = props.hover ? allLines(props.collection)[props.hover.line]?.line.pts[props.hover.index] : null
    ;(map.getSource("pg-hover") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: l && inRange(l) ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [l[1], l[0]] } }] : [],
    })
  }, [props.hover, props.collection, ready])

  // A different basemap for dark mode. terra-draw's layers go with the old
  // style, so it's started again on the new one.
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || loaded.current?.dark === dark) return
    loaded.current = { dark }
    drawRef.current?.stop()
    drawRef.current = null
    map.setStyle(dark ? STYLE.dark : STYLE.light, { diff: false })
    map.once("style.load", async () => {
      addLayers(map)
      await startDraw(map)
      previewing.current = false
      if (latest.current.preview) showPreview()
      else load(latest.current.collection)
      setMode(latest.current.preview || allLines(latest.current.collection).length ? "select" : "linestring")
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark, ready])

  const setMode = (m: Mode) => {
    if (drawRef.current && drawRef.current.getMode() !== m) drawRef.current.setMode(m)
    setModeState(m)
  }

  // A draw button starts its mode; pressing it again goes back to editing.
  const tool = (m: Mode, label: string, Icon: typeof SplineIcon, text?: string) => (
    <Button
      type="button"
      size={text ? "sm" : "icon-sm"}
      variant={mode === m ? "default" : "outline"}
      aria-pressed={mode === m}
      aria-label={label}
      title={label}
      disabled={!ready || !!props.preview}
      onClick={() => setMode(mode === m ? "select" : m)}
    >
      <Icon /> {text}
    </Button>
  )

  const empty = !allLines(props.collection).length
  // One short line about what a click does right now, or nothing.
  const click = touch ? "Tap" : "Click"
  const hint = props.preview
    ? null
    : mode === "linestring"
      ? empty
        ? `${click} the map to start a line. ${click} the last point again to finish.`
        : `${click} to add points. ${click} the last one again to finish.`
      : mode === "polygon"
        ? `${click} to add corners. ${click} the first one to close it.`
        : selectedId
          ? `Drag a point to move it, or a midpoint to add one.${touch ? "" : " Right-click a point to delete it."}`
          : empty
            ? null
            : `${click} the line to edit it.`

  const key = (children: ReactNode, label: string) => (
    <li className="flex items-center gap-1.5">
      {children}
      {label}
    </li>
  )

  return (
    <div className={cn("relative flex flex-col overflow-hidden border bg-muted", props.className)}>
      <div role="toolbar" aria-label="Map tools" className="flex items-center gap-1 border-b bg-background p-1.5">
        {tool("linestring", "Draw a line", SplineIcon, "Draw a line")}
        {tool("polygon", "Draw a polygon", PentagonIcon)}
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <Button type="button" size="icon-sm" variant="outline" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!props.canUndo} onClick={props.undo}>
          <Undo2Icon />
        </Button>
        <Button type="button" size="icon-sm" variant="outline" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!props.canRedo} onClick={props.redo}>
          <Redo2Icon />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label="Delete the selected line"
          title="Delete the selected line"
          disabled={!selectedId || !!props.preview}
          onClick={() => {
            if (!selectedId || !drawRef.current) return
            drawRef.current.removeFeatures([selectedId])
            setSelectedId(null)
            const c = read()
            if (!c) return
            props.onChange(c, true)
            // Nothing left: back to drawing, like any empty map.
            if (!allLines(c).length) setMode("linestring")
          }}
        >
          <Trash2Icon />
        </Button>
        <Button type="button" size="icon-sm" variant="outline" className="ml-auto" aria-label="Zoom to the line" title="Zoom to the line" disabled={!ready || empty} onClick={() => fit(props.collection)}>
          <ScanIcon />
        </Button>
      </div>
      <div ref={box} className="relative min-h-0 flex-1" style={{ ["--line" as string]: colors.line }}>
        {!ready ? (
          <div className="pointer-events-none absolute inset-0 z-10">
            <Sketch collection={props.collection} color={colors.line} />
            {wanted ? <p className="absolute right-2 bottom-2 text-xs text-muted-foreground">Loading the map</p> : null}
          </div>
        ) : null}
      </div>
      {/* Over the map's bottom left corner, clear of the attribution on the right. */}
      {props.preview ? (
        <div role="status" className="absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-3.5rem)] flex-col gap-1.5 border bg-background/95 p-2 text-xs shadow-sm">
          <p className="font-medium">{props.previewLabel || "Previewing a change"}</p>
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground" aria-label="Legend">
            {key(
              <svg width="28" height="8" aria-hidden>
                <line x1="0" y1="4" x2="28" y2="4" stroke={colors.current} strokeWidth="2.5" strokeDasharray="5 3.75" />
              </svg>,
              "now"
            )}
            {key(
              <svg width="28" height="8" aria-hidden>
                <line x1="2" y1="4" x2="26" y2="4" stroke={colors.line} strokeWidth="3" strokeLinecap="round" />
              </svg>,
              "after"
            )}
            {key(
              <svg width="10" height="10" aria-hidden>
                <circle cx="5" cy="5" r="3.5" fill="none" stroke={colors.current} strokeWidth="1.25" />
              </svg>,
              "removed"
            )}
            {key(
              <svg width="10" height="10" aria-hidden>
                <circle cx="5" cy="5" r="4" fill={colors.line} stroke={colors.halo} strokeWidth="1" />
              </svg>,
              "added or moved"
            )}
          </ul>
        </div>
      ) : hint && ready ? (
        <p className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[calc(100%-3.5rem)] border bg-background/95 px-2 py-1 text-xs text-muted-foreground shadow-sm">{hint}</p>
      ) : null}
    </div>
  )
}
