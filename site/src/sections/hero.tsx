import { CommandLine } from "@/components/copy-button"
import { useDark } from "@/lib/use-dark"
import { INSTALL } from "@/snippets"
import light from "@/assets/logo/light.webp"
import dark from "@/assets/logo/dark.webp"

export const REPO = "https://github.com/Duoquote/polytini"

export const LINKS = [
  ["GitHub", REPO],
  ["npm", "https://www.npmjs.com/package/@duoquote/polytini"],
  ["JSR", "https://jsr.io/@duoquote/polytini"],
  ["Benchmark", "https://github.com/Duoquote/polyline-benchmark"],
  ["Blog post", "https://blog.dq.ms/polytini"],
  ["llms.txt", "llms.txt"],
] as const

/** What polytini is, in the first cell of the playground's grid. */
export function Hero() {
  const isDark = useDark()
  return (
    <div className="flex min-w-0 flex-col gap-3 [grid-area:intro]">
      <div className="flex items-center gap-3">
        <img
          src={isDark ? dark : light}
          alt="polytini logo: a small bird sitting on a line"
          width={96}
          height={96}
          className="size-12 sm:size-14"
          fetchPriority="high"
        />
        {/* An explicit leading keeps the descenders of p and y inside the line box. */}
        <div className="flex min-w-0 flex-col">
          <h1 id="hero-title" className="font-heading text-3xl leading-[1.2] font-semibold tracking-tight">
            polytini
          </h1>
          <p className="font-mono text-xs leading-normal text-muted-foreground">
            v{__POLYTINI_VERSION__} · MIT · 0 dependencies
          </p>
        </div>
      </div>
      <p className="text-sm sm:text-base">
        Encode and decode Google encoded polylines, the short strings Google Maps, OSRM and Valhalla return for
        routes.{" "}
        <span className="text-muted-foreground">
          Paste one to see it on the map, or draw a line to get one. It runs in your browser.
        </span>
      </p>
      <div className="hidden sm:block">
        <CommandLine command={INSTALL} />
      </div>
    </div>
  )
}
