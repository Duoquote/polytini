import built from "virtual:highlighted"
import { snippetKey, type Lang } from "@/snippets"

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * HTML for one of the static snippets: Shiki's, made at build time, so the
 * page ships no highlighter. Anything else comes back as plain text.
 */
export function highlight(code: string, lang: Lang): string {
  const html = built[snippetKey(code, lang)]
  if (html) return html
  if (import.meta.env.DEV) console.warn("Not highlighted at build time:", code)
  return escape(code)
}
