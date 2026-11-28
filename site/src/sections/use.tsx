import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CodeBlock } from "@/components/code-block"
import { CommandLine } from "@/components/copy-button"
import { Section } from "@/components/section"
import { REPO } from "@/sections/hero"
import { BASICS, CLI, INSTALL, INSTALL_JSR, INTEGRATIONS } from "@/snippets"

const DOCS = `${REPO}/blob/main/docs`
const link = "underline underline-offset-4 hover:text-foreground"

export function Use() {
  return (
    <Section id="install" title="Install and use">
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <CommandLine command={INSTALL} />
            <CommandLine command={INSTALL_JSR} />
          </div>
          <p className="text-xs text-muted-foreground">
            ESM and CommonJS, with TypeScript types. Node 22 or newer, Bun, Deno, browsers and Cloudflare Workers.
          </p>
          <CodeBlock code={BASICS} lang="js" />
          <p className="max-w-2xl text-sm">
            It's strict by default. A cut-off or damaged string throws a <code>PolylineError</code> with the position,
            where <code>@mapbox/polyline</code> returns a point anyway. Try the "Cut off" example in the playground.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="text-sm font-medium">With a map library, or from a terminal</h3>
          <Tabs defaultValue="maplibre">
            <TabsList className="h-auto flex-wrap justify-start">
              {INTEGRATIONS.map((s) => (
                <TabsTrigger key={s.id} value={s.id} className="flex-none">
                  {s.label}
                </TabsTrigger>
              ))}
              <TabsTrigger value="cli" className="flex-none">
                CLI
              </TabsTrigger>
            </TabsList>
            {INTEGRATIONS.map((s) => (
              <TabsContent key={s.id} value={s.id} className="mt-3 flex flex-col gap-2">
                <CodeBlock code={s.code} lang="js" />
                <p className="text-xs text-muted-foreground">{s.note}</p>
              </TabsContent>
            ))}
            <TabsContent value="cli" className="mt-3 flex flex-col gap-2">
              {CLI.map((c) => (
                <CommandLine key={c} command={c} />
              ))}
              <p className="text-xs text-muted-foreground">
                The same with <code>pnpm dlx</code>, <code>bunx</code> and <code>yarn dlx</code>. Files, GeoJSON output
                and quoting are in{" "}
                <a className={link} href={`${DOCS}/cli.md`}>
                  docs/cli.md
                </a>
                .
              </p>
            </TabsContent>
          </Tabs>
          <p className="max-w-2xl text-sm text-muted-foreground">
            The docs have the rest: the{" "}
            <a className={link} href={`${DOCS}/api.md`}>
              API
            </a>{" "}
            with GeoJSON, <code>{"{ lat, lng }"}</code> objects, typed arrays and detection,{" "}
            <a className={link} href={`${DOCS}/integrations.md`}>
              integrations
            </a>{" "}
            for Turf, OpenLayers, deck.gl, routing engine presets and HERE's Flexible Polyline,{" "}
            <a className={link} href={`${DOCS}/streaming.md`}>
              streaming
            </a>{" "}
            and the{" "}
            <a className={link} href={`${DOCS}/platforms.md#wasm`}>
              WASM build
            </a>
            .
          </p>
        </div>
      </div>
    </Section>
  )
}
