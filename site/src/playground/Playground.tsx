// The playground: one input that works out what it was given, the map, and
// one output. Everything else (fixes, simplifying, the points table, the
// numbers) is a tool that takes over the panel while it's open, so there's
// only ever the map and one panel on screen.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowLeftIcon, ChevronDownIcon, FileUpIcon, Link2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { MAP_BOX, PANEL_BOX } from "@/lib/layout"
import { analyze, type Analysis } from "./analyze"
import { decodeWith, type Interp } from "./detect"
import { precisionOf, withElevation, type PolylineOut } from "./encode"
import { EXAMPLES, EXAMPLE_GROUPS, loadLong, type Example } from "./examples"
import { formatMeters, lengthOf } from "./geo"
import { allLines, dimsOf, emptyCollection, fromLines, type Collection } from "./model"
import { useGeometry } from "./state"
import { fromHash, toHash } from "./share"
import type { Hover } from "./MapEditor"
import { Output, type OutFormat } from "./Output"
import { Reading } from "./Reading"

// The map and the tools load when they're needed, not with the page.
const MapEditor = lazy(() => import("./MapEditor"))
const FixPanel = lazy(() => import("./FixPanel").then((m) => ({ default: m.FixPanel })))
const SimplifyPanel = lazy(() => import("./SimplifyPanel").then((m) => ({ default: m.SimplifyPanel })))
const PointsPanel = lazy(() => import("./PointsPanel").then((m) => ({ default: m.PointsPanel })))
const DetailsPanel = lazy(() => import("./DetailsPanel").then((m) => ({ default: m.DetailsPanel })))

type Tool = "fix" | "simplify" | "points" | "details"

const TOOLS: { id: Tool; title: string; about: string }[] = [
  { id: "fix", title: "Fix problems", about: "Swapped coordinates, a wrong precision, spikes, duplicates" },
  { id: "simplify", title: "Simplify", about: "Fewer points and a shorter string" },
  { id: "points", title: "Edit points", about: "The coordinates as a table" },
  { id: "details", title: "Details", about: "Length, size and bounding box" },
]

const DEFAULT_OUT: PolylineOut = { kind: "google", precision: 5, dims: 2 }
// The page opens on the Berlin route.
const START = EXAMPLES.find((e) => e.id === "osrm6")!
const about = (e: Example) => `${e.note} ${e.credit}`

/** The output that matches a polyline reading, so an edit comes back out in the format it came in. */
const outFor = (i: Interp | undefined, c: Collection): PolylineOut | null =>
  !i
    ? null
    : i.format === "google"
      ? { kind: "google", precision: i.precision, dims: i.dims, zFactor: i.zFactor }
      : i.format === "esri"
        ? { kind: "esri", hasZ: dimsOf(c) === 3 }
        : i.format === "bing"
          ? { kind: "bing" }
          : withElevation({ kind: "flexible", precision: 5, thirdDim: 0, thirdDimPrecision: 0 }, dimsOf(c) === 3)

export function Playground() {
  const geo = useGeometry()
  // Stable callbacks: depending on the whole geo object would rerun the input
  // analysis after every edit and throw the edit away.
  const { set: setGeom, undo, redo, preview: setPreview, apply: commitPreview, cancel: dropPreview } = geo
  // Bumped when a preview is applied or cancelled, or new input arrives: the
  // open tool remounts with its settings back at the start.
  const [epoch, setEpoch] = useState(0)
  // A shared link (#s=...) starts empty and fills in below.
  const shared = /^#s=/.test(location.hash)
  const [text, setText] = useState(() => (shared ? "" : START.text()))
  const [fileName, setFileName] = useState<string | null>(null)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [choice, setChoice] = useState<string | null>(null)
  const [override, setOverride] = useState<Interp | null>(null)
  const [out, setOut] = useState<PolylineOut>(DEFAULT_OUT)
  const [format, setFormat] = useState<OutFormat>("polyline")
  const [selected, setSelected] = useState(0)
  const [hover, setHover] = useState<Hover>(null)
  const [fitKey, setFitKey] = useState(0)
  const [note, setNote] = useState<string | null>(() => (shared ? null : about(START)))
  const [tool, setTool] = useState<Tool | null>(null)
  const [shareState, setShareState] = useState<"idle" | "copied" | "error">("idle")
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const toolsButton = useRef<HTMLButtonElement>(null)
  const run = useRef(0)
  // Set once someone types, picks an example or opens a file. Until then an
  // empty input (a shared link loading) leaves the geometry alone.
  const touched = useRef(false)
  // True while the input still holds an example nobody edited: focusing it
  // selects all of it, so a paste replaces it in one step.
  const pristine = useRef(!shared)

  const apply = useCallback(
    (c: Collection) => {
      setGeom(c, "input")
      setSelected(0)
      setHover(null)
      setEpoch((e) => e + 1)
      setFitKey((k) => k + 1)
    },
    [setGeom]
  )

  // Analysis runs a moment after typing stops, and only the latest result counts.
  const runAnalysis = useCallback(
    async (value: string | Uint8Array, name?: string) => {
      const id = ++run.current
      const a = await analyze(value, name)
      if (id !== run.current) return
      setAnalysis(a)
      setOverride(null)
      const first = a.choices[0]
      setChoice(first?.id ?? null)
      if (first) apply(first.collection)
      // Clearing the input clears the map, as an undo step, so drawing starts fresh.
      else if (typeof value === "string" && !value.trim() && touched.current) apply(emptyCollection())
      const o = first && outFor(first.interp, first.collection)
      if (o) setOut(o)
    },
    [apply]
  )

  useEffect(() => {
    if (fileName) return
    const t = setTimeout(() => runAnalysis(text), 250)
    return () => clearTimeout(t)
  }, [text, fileName, runAnalysis])

  // A shared link: #s=... restores the geometry and the polyline format.
  useEffect(() => {
    const m = location.hash.match(/^#s=(.+)$/)
    if (!m) return
    fromHash(m[1]).then((s) => {
      if (!s) return setNote("That shared link didn't open. It may have been cut off.")
      run.current++
      setAnalysis(null)
      setText("")
      setNote("Opened from a shared link.")
      setOut(s.out)
      apply(s.collection)
    })
  }, [apply])

  const closeTool = useCallback(() => {
    dropPreview()
    setTool(null)
  }, [dropPreview])

  // Undo and redo from the keyboard, outside text fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest("input, textarea, select, [contenteditable=true]")) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [undo, redo])

  const applyPending = () => {
    commitPreview()
    setHover(null)
    setEpoch((e) => e + 1)
  }
  const cancelPending = () => {
    dropPreview()
    setEpoch((e) => e + 1)
  }

  // Escape drops a pending change, unless it's closing a menu.
  const escape = useRef({ pending: false, cancel: cancelPending })
  useLayoutEffect(() => {
    escape.current = { pending: !!geo.pending, cancel: cancelPending }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !escape.current.pending || e.defaultPrevented) return
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return
      escape.current.cancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // Opening or closing a tool swaps the whole panel: keep it under the map
  // on a phone, and move the keyboard focus to where the panel now starts.
  const shown = useRef(tool)
  useEffect(() => {
    if (shown.current === tool) return
    shown.current = tool
    if (matchMedia("(max-width: 1023px)").matches) panel.current?.scrollIntoView({ block: "start" })
    ;(tool ? back.current : toolsButton.current)?.focus({ preventScroll: true })
  }, [tool])

  const current = analysis?.choices.find((c) => c.id === choice) ?? null
  const overridden = useMemo(() => (override && text ? decodeWith(text, override) : null), [override, text])
  const issues = overridden ? overridden.issues : (current?.issues ?? [])

  // Another reading of the same input replaces the geometry, like new input does.
  const pickChoice = (id: string) => {
    const c = analysis?.choices.find((x) => x.id === id)
    if (!c) return
    setChoice(id)
    setOverride(null)
    apply(c.collection)
    const o = outFor(c.interp, c.collection)
    if (o) setOut(o)
  }
  const pickOverride = (i: Interp) => {
    const c = fromLines(decodeWith(text, i).lines.map((pts) => ({ pts, ring: false })))
    setOverride(i)
    apply(c)
    const o = outFor(i, c)
    if (o) setOut(o)
  }

  const lines = useMemo(() => allLines(geo.collection), [geo.collection])
  const facts = useMemo(() => {
    const points = lines.reduce((n, l) => n + l.line.pts.length, 0)
    const length = lines.reduce((m, l) => m + lengthOf(l.line.pts), 0)
    return `${lines.length > 1 ? `${lines.length} lines, ` : ""}${points.toLocaleString("en")} point${points === 1 ? "" : "s"}${points > 1 ? ` · ${formatMeters(length)}` : ""}`
  }, [lines])

  const loadFile = async (file: File) => {
    touched.current = true
    pristine.current = false
    setFileName(file.name)
    setNote(null)
    const bytes = new Uint8Array(await file.arrayBuffer())
    setText("")
    await runAnalysis(bytes, file.name)
  }

  const loadExample = async (id: string) => {
    const ex = EXAMPLES.find((e) => e.id === id)
    if (!ex) return
    touched.current = true
    pristine.current = true
    setFileName(null)
    setNote(about(ex))
    setText(id === "long" ? await loadLong() : ex.text())
  }

  const share = async () => {
    try {
      const hash = await toHash({ collection: geo.collection, out })
      history.replaceState(null, "", `#s=${hash}`)
      await navigator.clipboard.writeText(`${location.origin}${location.pathname}#s=${hash}`)
      setShareState("copied")
    } catch {
      setShareState("error")
    }
    setTimeout(() => setShareState("idle"), 2000)
  }

  const open = TOOLS.find((t) => t.id === tool)
  const previewFix = useCallback((r: Collection | null, label?: string) => setPreview("fix", r, label), [setPreview])
  const previewSimplify = useCallback((r: Collection | null, label?: string) => setPreview("simplify", r, label), [setPreview])

  return (
    <>
      <h2 className="sr-only">Playground</h2>
      <div className={MAP_BOX}>
        <Suspense fallback={<div className="flex h-full items-center justify-center border bg-muted text-xs text-muted-foreground">Loading the map</div>}>
          <MapEditor
            className="h-full"
            collection={geo.collection}
            version={geo.version}
            origin={geo.origin}
            fitKey={fitKey}
            preview={geo.pending?.result ?? null}
            previewLabel={geo.pending?.label ?? ""}
            hover={hover}
            selectedLine={selected}
            onChange={(c, commit) => geo.set(c, "map", commit)}
            onHover={setHover}
            onSelectLine={setSelected}
            undo={geo.undo}
            redo={geo.redo}
            canUndo={geo.canUndo}
            canRedo={geo.canRedo}
          />
        </Suspense>
      </div>

      <div ref={panel} className={PANEL_BOX}>
        {open ? (
          <section aria-labelledby="pg-tool-title" className="flex flex-col gap-3">
            <div className="flex items-center gap-3 border-b pb-3">
              <Button ref={back} variant="outline" size="sm" onClick={closeTool}>
                <ArrowLeftIcon /> Back
              </Button>
              <div className="min-w-0">
                <h3 id="pg-tool-title" className="text-sm font-medium">
                  {open.title}
                </h3>
              </div>
            </div>
            <Suspense fallback={<p className="text-xs text-muted-foreground">Loading</p>}>
              {tool === "fix" ? (
                <FixPanel key={`fix-${epoch}`} collection={geo.collection} precision={precisionOf(out)} pending={geo.pending?.source === "fix"} onPreview={previewFix} onApply={applyPending} onCancel={cancelPending} />
              ) : tool === "simplify" ? (
                <SimplifyPanel key={`simplify-${epoch}`} collection={geo.collection} out={out} pending={geo.pending?.source === "simplify"} onPreview={previewSimplify} onApply={applyPending} onCancel={cancelPending} />
              ) : tool === "points" ? (
                <PointsPanel collection={geo.collection} selected={selected} onSelect={setSelected} hover={hover} onHover={setHover} onChange={(c) => geo.set(c, "table")} />
              ) : (
                <DetailsPanel collection={geo.collection} out={out} />
              )}
            </Suspense>
          </section>
        ) : (
          <>
            <div
              className={`flex flex-col gap-1.5 ${dragging ? "outline-2 outline-offset-4 outline-primary outline-dashed" : ""}`}
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(false)
                const f = e.dataTransfer.files[0]
                if (f) loadFile(f)
              }}
            >
              <div className="flex items-center gap-1.5">
                <Label htmlFor="pg-input" className="mr-auto">
                  Input
                </Label>
                <Select value="" onValueChange={loadExample}>
                  <SelectTrigger size="sm" className="w-28" aria-label="Load an example">
                    <SelectValue placeholder="Examples" />
                  </SelectTrigger>
                  <SelectContent>
                    {EXAMPLE_GROUPS.map((g) => (
                      <SelectGroup key={g}>
                        <SelectLabel>{g}</SelectLabel>
                        {EXAMPLES.filter((e) => e.group === g).map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.title}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                <label className="inline-flex h-7 cursor-pointer items-center gap-1 border bg-background px-2.5 text-xs font-medium focus-within:ring-1 focus-within:ring-ring hover:bg-muted dark:border-input dark:bg-input/30">
                  <FileUpIcon className="size-3.5" aria-hidden />
                  Open a file
                  <input
                    type="file"
                    className="sr-only"
                    accept=".geojson,.json,.geojsonl,.geojsons,.ndjson,.kml,.kmz,.gpx,.wkt,.wkb,.csv,.txt,.zip,.shp,.topojson,.fgb,.gpkg"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) loadFile(f)
                      e.target.value = ""
                    }}
                  />
                </label>
              </div>
              <Textarea
                id="pg-input"
                ref={input}
                value={fileName ? `File: ${fileName}` : text}
                readOnly={!!fileName}
                spellCheck={false}
                autoComplete="off"
                placeholder="Paste a polyline, GeoJSON, WKT, GPX, KML, CSV or coordinates, or drop a file here. Or draw on the map."
                className="field-sizing-fixed h-24 max-h-72 font-mono text-xs break-all"
                aria-describedby="pg-detected"
                onFocus={(e) => {
                  if (fileName) {
                    setFileName(null)
                    setText("")
                  } else if (pristine.current) {
                    // After the click that focused it has placed its caret.
                    const el = e.currentTarget
                    requestAnimationFrame(() => el.select())
                  }
                }}
                onChange={(e) => {
                  touched.current = true
                  pristine.current = false
                  setFileName(null)
                  setNote(null)
                  setText(e.target.value)
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Reading
                analysis={analysis}
                current={current}
                override={override}
                facts={facts}
                empty={lines.length ? facts : "Nothing here yet. Paste something above, or click the map to draw a line."}
                issues={issues}
                text={text}
                onChoice={pickChoice}
                onOverride={pickOverride}
                onShow={(i) => {
                  pristine.current = false
                  input.current?.focus()
                  input.current?.setSelectionRange(i, Math.min(text.length, i + 1))
                  input.current?.scrollIntoView({ block: "nearest" })
                }}
              />
              {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
              {analysis?.message && analysis.choices.length ? <p className="text-xs text-muted-foreground">{analysis.message}</p> : null}
            </div>

            <Output collection={geo.collection} lines={lines} selected={selected} out={out} onOut={setOut} format={format} onFormat={setFormat} />

            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button ref={toolsButton} variant="outline" disabled={!lines.length}>
                    Tools <ChevronDownIcon data-icon="inline-end" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-72">
                  {TOOLS.map((t) => (
                    <DropdownMenuItem key={t.id} className="flex-col items-start gap-0.5 py-2" onSelect={() => setTool(t.id)}>
                      <span className="font-medium">{t.title}</span>
                      <span className="opacity-70">{t.about}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="outline" onClick={share} disabled={!lines.length}>
                <Link2Icon /> {shareState === "copied" ? "Link copied" : shareState === "error" ? "Couldn't copy" : "Share"}
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
