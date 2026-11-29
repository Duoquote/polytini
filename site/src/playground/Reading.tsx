// What the input was read as, in one line. The other readings and the
// by-hand settings stay folded behind "Change", and a string strict mode
// would reject gets a warning with the exact position.
import { useState } from "react"
import { TriangleAlertIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { Analysis, Choice } from "./analyze"
import type { Interp, StrictIssue } from "./detect"

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** A reading in a few words: "Polyline, precision 6". */
export function shortLabel(c: Choice, override: Interp | null): string {
  const i = override ?? c.interp
  if (c.kind !== "polyline" || !i) return cap(c.label)
  if (i.format === "flexible") return "HERE Flexible Polyline"
  if (i.format === "esri") return "Esri compressed geometry"
  if (i.format === "bing") return "Bing Maps point compression"
  return `Polyline, precision ${i.precision}${i.dims === 3 ? ", with elevation" : ""}${i.order === "lnglat" ? ", longitude first" : ""}`
}

export function Reading({
  analysis,
  current,
  override,
  facts,
  empty,
  issues,
  text,
  onChoice,
  onOverride,
  onShow,
}: {
  analysis: Analysis | null
  current: Choice | null
  override: Interp | null
  /** "319 points · 4.31 km", for whatever is on the map now. */
  facts: string
  /** What to say when nothing was read from the input. */
  empty: string
  issues: StrictIssue[]
  text: string
  onChoice: (id: string) => void
  onOverride: (i: Interp) => void
  /** Selects a position in the input box. */
  onShow: (index: number) => void
}) {
  const [open, setOpen] = useState(false)
  const reading = override ?? current?.interp ?? null
  const g = current?.kind === "polyline" && reading?.format === "google" ? reading : null
  const others = analysis?.choices.filter((c) => c.prob >= 0.005).slice(0, 5) ?? []
  const canChange = !!current && (others.length > 1 || !!g)

  return (
    <div id="pg-detected" className="flex flex-col gap-2 text-xs" aria-live="polite">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 leading-6">
          {current && analysis ? (
            <>
              {override || analysis.confidence !== "high" ? <span className="text-muted-foreground">{override ? "Read as " : "Best guess: "}</span> : null}
              <strong className="font-medium">{shortLabel(current, override)}</strong>
              <span className="text-muted-foreground"> · {facts}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{analysis?.message ?? empty}</span>
          )}
        </p>
        {canChange ? (
          <Button variant="outline" size="xs" aria-expanded={open} aria-controls="pg-readings" onClick={() => setOpen(!open)}>
            {open ? "Done" : "Change"}
          </Button>
        ) : null}
      </div>

      {open && canChange && current ? (
        <div id="pg-readings" className="flex flex-col gap-3 border p-3">
          {others.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <p id="pg-readings-title" className="text-muted-foreground">
                Read it as
              </p>
              <div role="group" aria-labelledby="pg-readings-title" className="flex flex-col items-start gap-1">
                {others.map((c) => {
                  const on = c.id === current.id && !override
                  return (
                    <Button
                      key={c.id}
                      variant={on ? "default" : "outline"}
                      size="xs"
                      aria-pressed={on}
                      className="h-auto max-w-full py-1 text-left whitespace-normal"
                      onClick={() => onChoice(c.id)}
                    >
                      {cap(c.label)}
                    </Button>
                  )
                })}
              </div>
            </div>
          ) : null}
          {g ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="pg-prec">Precision</Label>
                <Select value={String(g.precision)} onValueChange={(v) => onOverride({ ...g, precision: Number(v) })}>
                  <SelectTrigger id="pg-prec" className="w-full" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 11 }, (_, i) => i + 1).map((p) => (
                      <SelectItem key={p} value={String(p)}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="pg-order">Order</Label>
                <Select value={g.order} onValueChange={(v) => onOverride({ ...g, order: v as "latlng" | "lnglat" })}>
                  <SelectTrigger id="pg-order" className="w-full" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="latlng">lat, lng</SelectItem>
                    <SelectItem value="lnglat">lng, lat</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="pg-dims">Elevation</Label>
                <Select
                  value={g.dims === 3 ? `3-${g.zFactor ?? 100}` : "2"}
                  onValueChange={(v) => onOverride(v === "2" ? { ...g, dims: 2, zFactor: undefined } : { ...g, dims: 3, zFactor: Number(v.slice(2)) })}
                >
                  <SelectTrigger id="pg-dims" className="w-full" size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2">None</SelectItem>
                    <SelectItem value="3-100">Third value, ×100</SelectItem>
                    <SelectItem value={`3-${10 ** g.precision}`}>Third value, same factor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {issues.length ? (
        <div role="alert" className="flex gap-2 border border-amber-600/40 bg-amber-500/10 p-2.5">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          <div className="min-w-0 space-y-2">
            <p>
              <strong className="font-medium">This string is cut off or damaged.</strong> <code>decode()</code> throws on
              it. The map shows what <code>{"{ strict: false }"}</code> returns: bad characters skipped, and a last point
              that isn't complete dropped.
            </p>
            {issues.slice(0, 3).map((i) => (
              <div key={`${i.part}-${i.index}`} className="font-mono">
                <p>
                  PolylineError: {i.message}, code <span className="text-foreground">'{i.code}'</span>, index{" "}
                  <span className="text-foreground">{i.index}</span>
                </p>
                <p className="mt-0.5 break-all text-muted-foreground">
                  {text.slice(Math.max(0, i.index - 16), i.index)}
                  <mark className="bg-amber-400 px-px text-black">{text[i.index] ?? "∎"}</mark>
                  {text.slice(i.index + 1, i.index + 8)}
                </p>
                <Button variant="link" size="xs" className="h-auto px-0 font-sans" onClick={() => onShow(i.index)}>
                  Show it in the input
                </Button>
              </div>
            ))}
            {issues.length > 3 ? <p className="text-muted-foreground">And {issues.length - 3} more lines like this.</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
