// Class names the page shell and the lazily loaded playground share, so
// the loading placeholders have the size of what replaces them.

/** The width and side padding every part of the page shares. */
export const CONTAINER = "mx-auto max-w-[88rem] px-4 sm:px-6"

/**
 * The map's box: under the intro on a phone, the whole right side from lg
 * up. It stays in view while the panel next to it scrolls, on screens tall
 * enough to leave room for that panel.
 */
export const MAP_BOX =
  "z-20 h-[42svh] min-h-64 min-w-0 scroll-mt-12 bg-background [grid-area:map] lg:h-[calc(100svh-5.25rem)] lg:min-h-[30rem] [@media(min-height:600px)]:sticky [@media(min-height:600px)]:top-12 lg:[@media(min-height:600px)]:top-16"

/** The panel next to the map. index.css keeps what's focused in it clear of the map (.pg-panel). */
export const PANEL_BOX = "pg-panel flex min-w-0 flex-col gap-4 [grid-area:panel]"
