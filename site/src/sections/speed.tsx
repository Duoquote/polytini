import { useRef, useState } from "react"
import { PlayIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Section } from "@/components/section"
import { useDark } from "@/lib/use-dark"
import { CASES, LIBS, type BenchMessage, type CaseId, type LibId } from "@/bench/cases"

const RAW = "https://raw.githubusercontent.com/Duoquote/polyline-benchmark/main/docs/charts/"
const REPO = "https://github.com/Duoquote/polyline-benchmark"

// From the "Best at what" table in polytini's README: the 28 November 2026
// run with 0.1.10, geometric mean over runtimes and line lengths.
const BEST: [string, string, string][] = [
  ["Encode, any length", "2.18x", "google-polyline"],
  ["Decode real-world lines (median 82 points)", "1.26x", "@googlemaps/polyline-codec"],
  ["Decode long lines (10,000 and 100,000 points)", "1.13x", "@googlemaps/polyline-codec"],
  ["Decode short lines (10 and 100 points)", "1.04x", "@placemarkio/polyline"],
]

type Result = { ops: number; ok: boolean }
type Results = Partial<Record<CaseId, Partial<Record<LibId, Result>>>>

const versions: Record<string, string> = { ...__LIB_VERSIONS__, "@duoquote/polytini": __POLYTINI_VERSION__ }

const fmtOps = (ops: number) =>
  ops >= 1e6 ? `${(ops / 1e6).toFixed(2)}M ops/s` : ops >= 1e3 ? `${(ops / 1e3).toFixed(1)}k ops/s` : `${ops.toFixed(0)} ops/s`

function browserName(): string {
  const m = navigator.userAgent.match(/(Edg|OPR|Firefox|Chrome|Version)\/(\d+)/) ?? ([] as string[])
  const name = { Edg: "Edge", OPR: "Opera", Firefox: "Firefox", Chrome: "Chrome", Version: "Safari" }[m[1] ?? ""]
  return name ? `${name} ${m[2]}` : "this browser"
}

function CaseBars({ id, label, results }: { id: CaseId; label: string; results: Partial<Record<LibId, Result>> }) {
  const base = results.mapbox?.ops
  if (!base) return null
  const ratios = LIBS.map((lib) => ({ lib, r: results[lib.id] })).filter((x) => x.r)
  const max = Math.max(...ratios.map((x) => x.r!.ops / base), 1)
  const titleId = `bench-${id}`
  return (
    <figure className="flex min-w-0 flex-col gap-2" aria-labelledby={titleId}>
      <figcaption id={titleId} className="text-xs font-medium">
        {label}
      </figcaption>
      <div className="flex flex-col gap-1.5">
        {ratios.map(({ lib, r }) => {
          const ratio = r!.ops / base
          const ours = lib.id.startsWith("polytini")
          return (
            <div
              key={lib.id}
              className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-center gap-2 text-xs sm:grid-cols-[13rem_minmax(0,1fr)]"
              title={`${lib.name}: ${fmtOps(r!.ops)}`}
            >
              <span className={`truncate font-mono ${ours ? "text-foreground" : "text-muted-foreground"}`}>{lib.name}</span>
              <div className="relative flex h-4 items-center">
                {/* 1.0x, the @mapbox/polyline baseline */}
                <span aria-hidden className="absolute top-0 bottom-0 w-px bg-border" style={{ left: `${(1 / max) * 80}%` }} />
                <span
                  aria-hidden
                  className={`h-2.5 ${ours ? "bg-primary" : "bg-muted-foreground/40"}`}
                  style={{ width: `${(ratio / max) * 80}%` }}
                />
                <span className="relative ml-1 bg-background px-0.5 font-mono tabular-nums">
                  {r!.ok ? `${ratio.toFixed(2)}x` : "wrong output"}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </figure>
  )
}

/** Times polytini and three other libraries in a Web Worker, on the reader's machine. */
function RunHere() {
  const [state, setState] = useState<"idle" | "running" | "done" | "error">("idle")
  const [progress, setProgress] = useState(0)
  const [results, setResults] = useState<Results>({})
  const [message, setMessage] = useState("")
  const worker = useRef<Worker | null>(null)

  function run() {
    worker.current?.terminate()
    setResults({})
    setProgress(0)
    setState("running")
    const w = new Worker(new URL("../bench/worker.ts", import.meta.url), { type: "module" })
    worker.current = w
    w.onmessage = (e: MessageEvent<BenchMessage>) => {
      const m = e.data
      if (m.type === "progress") setProgress((m.done / m.total) * 100)
      else if (m.type === "result") setResults((prev) => ({ ...prev, [m.case]: { ...prev[m.case], [m.lib]: { ops: m.ops, ok: m.ok } } }))
      else if (m.type === "done") {
        setState("done")
        w.terminate()
      } else if (m.type === "error") {
        setMessage(m.message)
        setState("error")
        w.terminate()
      }
    }
    w.onerror = () => {
      setMessage("The worker didn't start.")
      setState("error")
    }
    w.postMessage("run")
  }

  const rows = CASES.filter((c) => results[c.id]?.mapbox)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-sm font-medium">Run it on your machine</h3>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
          About 7 seconds, in a Web Worker. Every library's output is checked against polytini's first. Bars are
          relative to <code>@mapbox/polyline</code> at 1.00x, and longer is faster.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} disabled={state === "running"}>
          <PlayIcon /> {state === "idle" ? "Run the benchmark" : state === "running" ? "Running" : "Run again"}
        </Button>
        {state === "running" || state === "done" ? (
          <div className="flex min-w-48 flex-1 items-center gap-2">
            <Progress value={progress} aria-label="Benchmark progress" className="max-w-sm" />
            <span className="font-mono text-xs text-muted-foreground tabular-nums" aria-live="polite">
              {state === "done" ? `done, in ${browserName()}` : `${progress.toFixed(0)}%`}
            </span>
          </div>
        ) : null}
      </div>
      {state === "error" ? (
        <p role="alert" className="text-xs text-destructive">
          It stopped: {message}
        </p>
      ) : null}
      {rows.length ? (
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {rows.map((c) => (
            <CaseBars key={c.id} id={c.id} label={c.label} results={results[c.id]!} />
          ))}
        </div>
      ) : null}
      {state === "done" ? (
        <p className="max-w-3xl text-xs text-muted-foreground">
          One run in a busy tab moves a lot more than the published benchmark does, so take it as a rough picture.
          Versions:{" "}
          {Object.entries(versions)
            .map(([n, v]) => `${n} ${v}`)
            .join(", ")}
          .
        </p>
      ) : null}
    </div>
  )
}

export function Speed() {
  const mode = useDark() ? "dark" : "light"
  return (
    <Section
      id="benchmark"
      title="Benchmark"
      intro={
        <>
          From{" "}
          <a className="underline underline-offset-4" href={REPO}>
            polyline-benchmark
          </a>
          's 28 November 2026 run with polytini 0.1.10, on Bun, Node 22 to 26, Deno and Chrome. I wrote both, so read
          polytini's rows knowing that.
        </>
      }
    >
      <div className="flex flex-col gap-10">
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="flex min-w-0 flex-col gap-3 text-sm">
            <p>
              Encoding is about twice as fast as the next library. Decoding is ahead on long and real-world lines on
              most runtimes. It's behind at 10 points per line on every runtime, by 3 to 17%, and behind in Chrome at
              most lengths.
            </p>
            <table className="w-full text-left text-xs">
              <caption className="sr-only">polytini against the next fastest library, across every runtime</caption>
              <thead className="border-b text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Case
                  </th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Faster by
                  </th>
                  <th scope="col" className="py-1.5 font-medium">
                    Next fastest
                  </th>
                </tr>
              </thead>
              <tbody>
                {BEST.map(([situation, margin, next]) => (
                  <tr key={situation} className="border-b">
                    <th scope="row" className="py-1.5 pr-3 font-normal">
                      {situation}
                    </th>
                    <td className="py-1.5 pr-3 font-mono tabular-nums">{margin}</td>
                    <td className="py-1.5 font-mono break-all text-muted-foreground">{next}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-muted-foreground">
              It's also bigger: 2,010 bytes gzipped for <code>decode</code> and <code>encode</code>, against 424 for{" "}
              <code>@placemarkio/polyline</code>. The difference is strict mode, an exact path for precision 7 and up,
              and the options. <code>@duoquote/polytini/lite</code> is 503 bytes when that matters more.
            </p>
            <p>
              <a className="underline underline-offset-4" href={`${REPO}#readme`}>
                The full results
              </a>{" "}
              have every table and chart per runtime, memory use and how each library handles bad input.
            </p>
          </div>
          <figure className="flex min-w-0 flex-col gap-2">
            <picture>
              <source media="(max-width: 640px)" srcSet={`${RAW}overview-narrow-${mode}.svg`} width={614} height={1104} />
              <img
                src={`${RAW}overview-${mode}.svg`}
                alt="Heatmap of polytini against the fastest other polyline library: a row per runtime (Bun, Node 22 to 26, Deno, Chrome) and a column per case (decode and encode at 10 to 100,000 points and on real-world lines). Each cell gives the ratio and names the fastest other library; hatched cells are within the noise."
                width={1108}
                height={573}
                loading="lazy"
                decoding="async"
                className="h-auto w-full border bg-background"
              />
            </picture>
            <figcaption className="text-xs text-muted-foreground">
              polytini divided by the fastest other library in each cell. Hatched cells are inside the noise.
            </figcaption>
          </figure>
        </div>
        <RunHere />
      </div>
    </Section>
  )
}
