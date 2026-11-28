import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { ChevronRightIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { FIX_PARAM, FIXES, fixDefault, runFix, type FixId, type FixParams, type FixResult } from "./fixes"
import { formatMeters } from "./geo"
import type { Collection } from "./model"

// The split gap's slider is logarithmic: 0 to 100 is 10 m to 1,000 km.
const gapToMeters = (v: number) => Math.round(10 * 10 ** (v / 20))
const metersToGap = (m: number) => Math.max(0, Math.min(100, 20 * Math.log10(m / 10)))

/** The control for a fix's one setting, if it has one. */
function Param({ id, value, onChange }: { id: FixId; value: number; onChange: (v: number) => void }) {
  const key = FIX_PARAM[id]
  if (key === "k")
    return (
      <div className="flex flex-col gap-1">
        <span id={`pg-fix-${id}`}>Multiply by</span>
        <ToggleGroup type="single" variant="outline" size="sm" value={String(value)} aria-labelledby={`pg-fix-${id}`} onValueChange={(v) => v && onChange(Number(v))} className="flex-wrap">
          {[-3, -2, -1, 1, 2, 3].map((k) => (
            <ToggleGroupItem key={k} value={String(k)} aria-label={`10 to the power ${k}`}>
              10<sup>{k}</sup>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    )
  const slider = (label: string, shown: string, min: number, max: number, v: number, set: (x: number) => void) => (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <Label htmlFor={`pg-fix-${id}`}>{label}</Label>
        <span className="font-mono tabular-nums">{shown}</span>
      </div>
      <Slider id={`pg-fix-${id}`} min={min} max={max} step={1} value={[v]} thumbLabel={label} onValueChange={([x]) => set(x)} />
    </div>
  )
  if (key === "factor") return slider("Jump, times the usual step", `${value}×`, 2, 100, value, onChange)
  if (key === "gap") return slider("Gap", formatMeters(value), 0, 100, metersToGap(value), (x) => onChange(gapToMeters(x)))
  if (key === "digits") return slider("Decimals", String(value), 0, 9, value, onChange)
  return null
}

export function FixPanel({
  collection,
  precision,
  pending,
  onPreview,
  onApply,
  onCancel,
}: {
  collection: Collection
  precision: number
  /** Whether the pending change is this panel's. */
  pending: boolean
  onPreview: (result: Collection | null, label?: string) => void
  onApply: () => void
  onCancel: () => void
}) {
  const [selected, setSelected] = useState<FixId | null>(null)
  const [value, setValue] = useState<number | undefined>(undefined)
  // The slider moves at once; the fix runs on the latest value React gets to,
  // so a drag over a big line skips the values in between.
  const deferred = useDeferredValue(value)

  // Every fix with its default setting, so each row can say what it would do.
  const results = useMemo(() => {
    const out = new Map<FixId, FixResult>()
    for (const f of FIXES) {
      try {
        out.set(f.id, runFix(f.id, collection, precision))
      } catch {
        // A fix that can't run on this geometry shows no count.
      }
    }
    return out
  }, [collection, precision])

  const live = useMemo(() => {
    if (!selected) return null
    const key = FIX_PARAM[selected]
    const params: FixParams = key && deferred !== undefined ? { [key]: deferred } : {}
    try {
      return runFix(selected, collection, precision, params)
    } catch {
      return null
    }
  }, [selected, deferred, collection, precision])

  // The selected fix is the preview, recomputed against the current
  // geometry whenever it changes.
  useEffect(() => {
    const f = FIXES.find((x) => x.id === selected)
    onPreview(live && live.changed ? live.result : null, f ? `${f.label}: ${live?.changed ?? 0} change${live?.changed === 1 ? "" : "s"}${live?.note ? `, ${live.note}` : ""}` : undefined)
  }, [live, selected, onPreview])
  useEffect(() => () => onPreview(null), [onPreview])

  const choose = (id: FixId) => {
    if (selected === id) {
      setSelected(null)
      onCancel()
      return
    }
    setSelected(id)
    setValue(fixDefault(id, collection, precision))
  }

  const count = (id: FixId) => results.get(id)?.changed ?? 0
  // Problems it found, then the changes that apply to this line. What would
  // change nothing stays folded away.
  const found = FIXES.filter((f) => f.kind === "repair" && count(f.id) > 0)
  const changes = FIXES.filter((f) => f.kind === "change" && count(f.id) > 0)
  const rest = FIXES.filter((f) => count(f.id) === 0)

  const row = (f: (typeof FIXES)[number]) => {
    const on = selected === f.id
    const r = on ? live : results.get(f.id)
    const n = r?.changed ?? 0
    return (
      <li key={f.id} className={on ? "bg-muted/60" : ""}>
        <button
          type="button"
          aria-expanded={on}
          disabled={!on && !n && !FIX_PARAM[f.id]}
          onClick={() => choose(f.id)}
          className="flex w-full items-center gap-2 px-2.5 py-2 text-left outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <ChevronRightIcon className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${on ? "rotate-90" : ""}`} aria-hidden />
          <span className="min-w-0 flex-1 font-medium">{f.label}</span>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {n ? `${n.toLocaleString("en")} change${n === 1 ? "" : "s"}` : "nothing to change"}
          </span>
        </button>
        {on ? (
          <div className="flex flex-col gap-3 px-2.5 pt-1 pb-3">
            <p className="text-muted-foreground">
              {f.explain}
              {r?.note && n ? ` Here: ${r.note}.` : ""}
            </p>
            {FIX_PARAM[f.id] && value !== undefined ? <Param id={f.id} value={value} onChange={setValue} /> : null}
            <div className="flex gap-2">
              <Button size="sm" disabled={!pending} onClick={onApply}>
                Apply
              </Button>
              <Button variant="outline" size="sm" title="Cancel (Esc)" onClick={onCancel}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </li>
    )
  }
  const list = (fixes: typeof FIXES) => <ul className="flex flex-col divide-y border">{fixes.map(row)}</ul>

  return (
    <div className="flex flex-col gap-4 text-xs">
      <p className="text-muted-foreground">Pick one to preview it on the map. Nothing changes until you apply it.</p>
      <div className="flex flex-col gap-1.5">
        <h4 className="font-medium">Problems found</h4>
        {found.length ? list(found) : <p className="text-muted-foreground">None. The line looks fine.</p>}
      </div>
      {changes.length ? (
        <div className="flex flex-col gap-1.5">
          <h4 className="font-medium">Other changes</h4>
          {list(changes)}
        </div>
      ) : null}
      {rest.length ? (
        <details open={rest.some((f) => f.id === selected) || undefined}>
          <summary className="cursor-pointer py-1 text-muted-foreground hover:text-foreground">
            {rest.length} more that change nothing here
          </summary>
          <div className="mt-1.5">{list(rest)}</div>
        </details>
      ) : null}
    </div>
  )
}
