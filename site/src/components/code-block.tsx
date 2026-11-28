import { CopyButton } from "@/components/copy-button"
import { highlight } from "@/lib/highlight"
import type { Lang } from "@/snippets"

export function CodeBlock({ code, lang = "js" }: { code: string; lang?: Lang }) {
  return (
    <div className="relative border bg-muted/40">
      <CopyButton text={code} label="Copy the code" className="absolute top-1 right-1 bg-background/80" />
      <pre className="code overflow-auto p-3 pr-10 font-mono text-xs leading-relaxed" tabIndex={0}>
        <code dangerouslySetInnerHTML={{ __html: highlight(code, lang) }} />
      </pre>
    </div>
  )
}
