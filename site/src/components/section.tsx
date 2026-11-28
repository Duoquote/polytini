import type { ReactNode } from "react"
import { CONTAINER } from "@/lib/layout"

export function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-12 border-t py-10 sm:py-14">
      <div className={CONTAINER}>
        <h2 id={`${id}-title`} className="font-heading text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </h2>
        {intro ? <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{intro}</p> : null}
        <div className="mt-6">{children}</div>
      </div>
    </section>
  )
}
