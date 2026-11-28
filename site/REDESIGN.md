# Site redesign, November 2026

The demo page had every feature on screen at once. This is the audit of that version and what the simpler one does with each part. The features are almost all still there; most of them moved behind one click.

| Before | After |
|---|---|
| ![The old first screen on a desktop: a hero with five install commands, then the top of the playground](redesign/before-desktop.jpg) | ![The new first screen on a desktop: the intro, input and output on the left, the map on the right](redesign/after-desktop.jpg) |
| ![The old first screen on a phone: the hero and install commands, no map](redesign/before-phone.jpg) | ![The new first screen on a phone: the intro, the map and the input](redesign/after-phone.jpg) |

## What made it feel complicated

Measured on the live page at 1440x900 and 375x812, before the change:

- The first screen didn't let you try anything. The hero took 366 px on desktop and 725 px on a phone, with five install commands and six links, so the map started below the fold on a phone and half below it on desktop.
- The playground showed 228 controls at once on desktop. The input, the detection box with its alternatives, three override selects, the output select, five tabs and a 100-row editable table were all open from the start.
- The same string was on screen twice. The default example is a precision 6 polyline, and the output is a precision 6 polyline.
- Detection read like a log line: "Looks like precision 6 (OSRM polyline6, Valhalla, Mapbox polyline6), high confidence (98%)", then chips with percentages.
- Apply and Cancel were in three places: on the map, in the detection box and in the tool's tab.
- The Fix tab listed 13 fixes, and for the default route 10 of them said "nothing to change".
- Output and Export were two answers to one question. The output select had three precisions, 13 presets and Flexible Polyline, and the Export tab had 16 more rows, including "Encoded polyline, as in Output". Both had their own "all lines or one line" toggle.
- The playground was one of seven sections. Strict repeated the playground's warning with its own map, Formats repeated the playground's conversions, Integrations had a third map and eight tabs, and Benchmark and Published results were separate. The page was 6,486 px tall on desktop and 8,939 px on a phone.
- On a phone the header nav scrolled sideways with its labels cut off, the three override selects shared one row, and the playground alone was 2,070 px tall.

## The plan

The first screen is where you try it. It says what polytini is in two sentences and has one input, the map and one output. The defaults do the work: the format and precision are detected, a broken string is still decoded, and focusing the example selects it so a paste replaces it. An empty map is already in draw mode, so the first click starts a line.

Everything else is one click away, and only one thing is open at a time. A tool takes over the panel while it's open, so there's only ever the map and one panel, on a phone too.

### Stays on the first screen

- What polytini is and the version. The install command too, except on a phone, where it's one section down.
- The input, with detection. It's one line now: "Polyline, precision 6 · 319 points · 4.72 km".
- The map, with drawing and editing. The toolbar is "Draw a line", polygon, undo, redo, delete and zoom to fit. Editing is what a click does when you aren't drawing, so the select button is gone.
- The output, with Copy and Download.
- The warning for a string strict mode rejects, with the error code, the exact index and "Show it in the input".
- Share links, in the same format as before, so old links still open.

### Merged

- Output and Export are one "Output" select: polylines, the text formats and the binary files. Text shows in the box, binary files download.
- The strict mode demo is the playground's warning. The "Cut off" and "Invalid character" examples show it, and the Install section says in one sentence what other decoders do.
- Formats became a few lines of code in the Install section, and the output select covers the conversions.
- Benchmark and Published results are one section: the summary, four rows of numbers, the heatmap and the button that runs it in your browser.
- The hero is the top of the playground's left column.

### Behind one click

- Other readings of the input and the by-hand precision, order and elevation: "Change", next to the detected line.
- Fix problems, Simplify, Edit points and Details: the "Tools" menu. Each one opens in place of the panel, with a Back button.
- In Fix problems, what was found comes first, then the changes that apply, and the fixes that would change nothing are folded.
- In Simplify, one slider. The method and the rounding are under "More options".
- Elevation in the output and "all lines or one line" only show up when the data has them.
- The 14 examples are in one menu, in three groups.

### Gone

- Previewing another reading before applying it. Picking a reading applies it at once, and undo takes it back. Previews are for the tools that change the geometry.
- The routing engine presets in the output select. They were names for precision 5 or 6 with or without elevation, which the precision options and the elevation switch cover.
- The Flexible Polyline output's own precision and third-value type. It writes precision 5, with elevation when the data has it.
- The live MapLibre map in Integrations, and the tabs for Turf, OpenLayers, deck.gl and streaming. MapLibre, Leaflet, Google Maps and the CLI stay, and the rest is a link to the docs.
- The two per-runtime bar charts and the eight-row table in the results. They're one link away in polyline-benchmark.
- The copy button on the input, and the "Reads Google and HERE Flexible polylines, GeoJSON, ..." line under it. The placeholder says it.

## After

Measured the same way on the new page:

| | Before | After |
|---|--:|--:|
| Page height, 1440 px wide | 6,486 px | 2,522 px |
| Page height, 375 px wide | 8,939 px | 4,080 px |
| Sections | 7 | 3 |
| Controls in the playground on load | 228 | 18 |
| Controls on the whole page | 292 | 55 |
| Words on the page | 1,225 | 624 |
| Main chunk, gzipped | 145.5 KB | 103.1 KB |
| Main and playground chunks, gzipped | 166.6 KB | 158.2 KB |

The playground chunk grew from 21.1 KB to 55.1 KB, because the select, slider and toggle components are only used there now and moved out of the main chunk.

## Loading

The map is on the first screen now. On a phone the old page only loaded MapLibre (300 KB gzipped) once you scrolled down to the map, and loading it with the page costs main-thread time there. The one Lighthouse phone run I have with the map loading at once reported 1,040 ms of blocking time, on a machine that was busy with other work. With the map held back, four runs gave 20 to 80 ms.

So below 1024 px the map waits for the first touch, key or scroll, or for six seconds, and its box shows a sketch of the line until then. From 1024 px up it loads at once, as before.

The page also draws the input box, with the example in it, before the playground's chunk arrives. That text is the biggest thing on a phone's first screen, and waiting for the chunk put the largest contentful paint at 2.9 s. It's 1.4 s now.

Lighthouse on the production build, served locally: 100 for performance, accessibility, best practices and SEO, on both the phone and the desktop profile.

## Checking it

`bun run test` covers the logic: detection, fixes, simplifying, the formats, the preview reducer and share links. The page itself was checked in Chrome with playwright-core at 1440x900 and 375x812, in light and dark: the first screen, pasting over the example, a cut-off string and an invalid character, another reading, GeoJSON, WKT and shapefile output with copy and download, simplify and fix with preview, Apply, Escape and undo, the points table, drawing a line on an empty map, a share link opened in a new tab, the sketch a phone shows before the first touch, and no console errors.
