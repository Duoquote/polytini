import { lazy, Suspense } from "react"
import { MoonIcon, SunIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useTheme } from "@/components/theme-provider"
import { BERLIN } from "@/lib/examples"
import { CONTAINER, MAP_BOX, PANEL_BOX } from "@/lib/layout"
import { useDark } from "@/lib/use-dark"
import light from "@/assets/logo/light.webp"
import darkLogo from "@/assets/logo/dark.webp"
import { Hero, LINKS, REPO } from "@/sections/hero"
import { Use } from "@/sections/use"
import { Speed } from "@/sections/speed"

// The playground is its own chunk, fetched next to the main one, so its
// first render doesn't add to the page's first long task.
const Playground = lazy(() => import("@/playground/Playground").then((m) => ({ default: m.Playground })))

const NAV = [
  ["playground", "Playground"],
  ["install", "Install"],
  ["benchmark", "Benchmark"],
] as const

function ThemeToggle() {
  const { setTheme } = useTheme()
  const dark = useDark()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode (d)" : "Dark mode (d)"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}

export function App() {
  const dark = useDark()
  return (
    <>
      <a href="#pg-input" className="sr-only z-50 bg-background p-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to the input
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <div className={`${CONTAINER} flex h-12 items-center gap-5`}>
          <a href="#" className="flex shrink-0 items-center gap-2 font-heading text-sm font-semibold">
            <img src={dark ? darkLogo : light} alt="" width={24} height={24} className="size-6" />
            polytini
          </a>
          <nav aria-label="Sections" className="min-w-0 flex-1">
            <ul className="flex gap-4 text-xs text-muted-foreground">
              {NAV.map(([id, label]) => (
                <li key={id} className={id === "playground" ? "hidden sm:block" : ""}>
                  <a href={`#${id}`} className="inline-block py-2 hover:text-foreground">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <a href={REPO} className="py-2 text-xs text-muted-foreground hover:text-foreground">
            GitHub
          </a>
          <ThemeToggle />
        </div>
      </header>
      <main>
        {/* One grid for the first screen: what polytini is, the map, and the
            panel that works on it. On a phone they stack in that order. */}
        <section
          id="playground"
          aria-labelledby="hero-title"
          className={`${CONTAINER} grid scroll-mt-12 gap-4 py-4 [grid-template-areas:'intro'_'map'_'panel'] lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-6 lg:py-5 lg:[grid-template-areas:'intro_map'_'panel_map']`}
        >
          <Hero />
          <Suspense
            fallback={
              <>
                <div className={`${MAP_BOX} border bg-muted`} />
                {/* The panel's first rows as they'll be, with the example the
                    playground opens on, so the page doesn't wait for the
                    playground's chunk to show its biggest block of text. */}
                <div className={`${PANEL_BOX} min-h-96`} aria-hidden>
                  <div className="flex flex-col gap-1.5">
                    <p className="flex h-7 items-center text-xs">Input</p>
                    <p className="h-24 overflow-hidden border border-input px-2.5 py-2 font-mono text-xs break-all dark:bg-input/30">
                      {location.hash.startsWith("#s=") ? "" : BERLIN}
                    </p>
                  </div>
                </div>
              </>
            }
          >
            <Playground />
          </Suspense>
        </section>
        <Use />
        <Speed />
      </main>
      <footer className="border-t py-10 text-xs text-muted-foreground">
        <div className={`${CONTAINER} flex flex-col gap-3`}>
          <p>
            polytini is MIT licensed, by Güven Değirmenci. This page is in the repo under{" "}
            <a className="underline" href={`${REPO}/tree/main/site`}>
              site/
            </a>
            .
          </p>
          <p className="max-w-4xl">
            Maps: <a className="underline" href="https://openfreemap.org">OpenFreeMap</a>, ©{" "}
            <a className="underline" href="https://www.openmaptiles.org/">OpenMapTiles</a>, data from{" "}
            <a className="underline" href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors. The
            Berlin route is from the <a className="underline" href="https://project-osrm.org/">OSRM</a> demo server,
            route data © OpenStreetMap contributors (ODbL). Google's example line is from its{" "}
            <a className="underline" href="https://developers.google.com/maps/documentation/utilities/polylinealgorithm">
              Encoded Polyline Algorithm Format
            </a>{" "}
            page, CC BY 4.0.
          </p>
          <nav aria-label="Project links" className="flex flex-wrap gap-x-4 gap-y-1">
            {LINKS.map(([label, href]) => (
              <a key={label} href={href} className="py-1 underline">
                {label}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </>
  )
}

export default App
