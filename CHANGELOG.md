# Changelog

## 0.1.13

Two more formats, each with its own import, and every format can now be imported on its own without the others' code. Nothing changes for the Google format: the same strings, numbers and errors as in 0.1.12.

- `@duoquote/polytini/esri`: Esri's compressed geometry, the `compressedGeometry` strings of ArcGIS network analysis results such as route directions. Both forms: the classic one (`+1m91-6fkfr...`) and the newer one with z- and m-values (`+0+1+2+...|+...`). `decode` returns an Esri JSON polyline with one path, `{ factor, hasZ, hasM, zFactor, mFactor, paths }`, which `Polyline.fromJSON` in the ArcGIS Maps SDK takes as is, and `encode(decode(s))` gives `s` back. Without a factor, `encode` picks the one ArcGIS services pick, the largest that keeps every value within 32 bits. Coordinates are whatever the service's spatial reference has; nothing is reprojected.
- `@duoquote/polytini/bing`: Bing Maps point compression, the format of the Elevations API's `points` and the Geodata API's polygon rings. `decode`, `decodeFlat`, `encode` and `encodeFlat`, `[lat, lng]` at precision 5. Bing Maps for Enterprise is being retired (enterprise accounts until June 30, 2028), so this is mostly for data you already have. Where Microsoft's JavaScript sample and its own steps disagree, polytini follows the steps: a repeated point is written as `A`, where the sample writes nothing and the point disappears.
- Both are strict by default, with `PolylineError` codes and indexes, and take `{ strict: false, onIssue }` on decode like the other decoders.
- Detection is opt-in for both. Plain `/detect` still suggests only Google and Flexible readings, so its bundle doesn't carry the new decoders: 4,242 bytes gzipped, 126 more than in 0.1.12 for the new `formats` option. `@duoquote/polytini/detect/esri` and `/detect/bing` are the readers, passed as `detect(str, { formats: [esri, bing] })`, and `@duoquote/polytini/detect/all` is `detect` and `decodeAuto` with both on: 6,299 bytes. An Esri string starts with a sign, which no other format can, and Bing strings are told from Google's by their points. On the inputs of `scripts/detect-accuracy.js`, which now runs through `/detect/all`, every Google and Flexible row is the same as before and the same as with plain `/detect`, with and without the land mask, and the new rows are 99.9 to 100% (docs/api.md).
- The CLI takes `-e flexible`, `-e esri`, `-e bing` and, for decode, `-e auto`, which runs `/detect/all` on each line. `-f esri` and so on work too, because none of the encoding names is an output format. Each encoding loads when `-e` asks for it, so Google's format starts as before. The median of 21 runs on Node 25, in four interleaved rounds under the benchmark lock: `polytini decode` 56.5 to 57.6 ms (0.1.12: 56.5 to 59.0), `-e flexible`, `-e esri` and `-e bing` 57.6 to 60.3 ms, and `-e auto` 63.7 to 66.4 ms. Loading everything up front, which I tried first, made plain `decode` 62 to 64 ms. What the command loads for Google's format is 7,917 bytes gzipped (6,967 in 0.1.12; the rest is the `-e` handling), and 15,688 with every encoding.
- `/flexible`: its decode table was built by a loop at the top of the module, which esbuild, Rollup and webpack all kept in bundles that only encode. It's a pure call now, and `import { encode }` from `/flexible` is 1,207 bytes gzipped instead of 1,263. `import { decode }` is 14 bytes bigger (1,164).

The sources and tests:

- Esri documents the format only through decoders: the C# sample in the ArcGIS Server SOAP reference, and the decoder in the ArcGIS Maps SDK for JavaScript, which reads the newer form. The tests use 36 strings from three responses of Esri's public sample server (WGS84, Web Mercator and with m-values), each vertex checked against the route geometry in the same response, and each one encoded back to itself. `/esri` gives the same numbers as the ArcGIS SDK's decoder on them (checked outside the repo, since it's under Esri's license) and as `@esri/arcgis-rest-routing` on them and on 3000 random strings.
- For Bing, every example in Microsoft's documentation, every step of the worked example included, and agreement with Microsoft's own JavaScript encoder and C# decoder and with `bing-point-encoder` on 2000 random lines each way.
- Both against their own BigInt versions of the format on random lines, round trips, the ends of the range, every error code with its index, and `onIssue`'s first issue against the strict error on 3000 broken strings each. Both files are at 100% of lines and branches.

Speed, million points per second, the median of 5 rounds of 1 second, from `bench/formats.js` on the benchmark repo's tracks and real-world lines. The other libraries have no encoders, except for Bing:

| Esri, 1,000 points / real-world lines | Node 25 | Bun 1.4.3 | Deno 2.5.4 |
|---|--:|--:|--:|
| decode, polytini | 38.0 / 29.9 | 66.5 / 42.4 | 38.2 / 30.6 |
| decode, ArcGIS Maps SDK 4.30 | 10.7 / 8.44 | 11.6 / 8.38 | 9.87 / 7.52 |
| decode, @esri/arcgis-rest-routing 5.0.0 | 11.0 / 8.73 | 11.9 / 8.67 | 10.0 / 7.41 |
| encode, polytini | 23.7 / 17.1 | 33.4 / 17.3 | 22.9 / 16.5 |

| Bing, 1,000 points / real-world lines | Node 25 | Bun 1.4.3 | Deno 2.5.4 |
|---|--:|--:|--:|
| decode, polytini | 29.1 / 20.6 | 36.3 / 23.6 | 29.0 / 21.4 |
| decode, bing-point-encoder 1.0.0 | 9.57 / 8.23 | 8.52 / 5.72 | 8.69 / 7.43 |
| encode, polytini | 56.4 / 33.0 | 50.8 / 30.3 | 54.4 / 36.1 |
| encode, bing-point-encoder 1.0.0 | 18.4 / 12.0 | 16.5 / 10.6 | 18.8 / 11.8 |
| encode, Microsoft's sample | 18.6 / 11.8 | 17.6 / 10.6 | 18.8 / 12.1 |

So decoding is 2.5 to 6 times as fast as the others, and Bing encoding about 3 times. The two Esri decoders split the string with a regular expression and read each value with `parseInt(s, 32)`. Esri's strings are longer: on the real-world lines, at the factor ArcGIS picks (a median of 54 million for those degrees), it's 8.3 characters per point against Bing's 2.9, which is most of the difference between the two encoders. Each library ran in its own process, 5 rounds interleaved, but it's not a paired comparison, so only the big gaps mean something. The ArcGIS SDK row came from a copy of the benchmark outside the repo.

Sizes, gzipped, from `scripts/size.js` (esbuild). Rollup and webpack come within 45 bytes of it; docs/api.md has all three:

| Import | decode | encode | both | whole entry |
|---|--:|--:|--:|--:|
| `/flexible` | 1,166 B | 1,208 B | 1,978 B | 2,116 B |
| `/esri` | 1,765 B | 1,047 B | 2,504 B | 2,535 B |
| `/bing` | 915 B | 969 B | 1,522 B | 1,555 B |

`scripts/size.js` checks each of these against a budget now, so a change that pulls one format's code into another's import fails CI.

## 0.1.12

Faster `encode` on every entry and runtime, faster `decodeFlat` in browsers and on `/web`, a faster `/wasm` (`encode` takes 0.42 to 0.85 of the time from 100 points up), and a `/detect/land` that's 354 bytes smaller. Every string, number and error is the same as in 0.1.11.

The four changes were found by an outside AI agent's exploration branch (`explore/neon`) and verified independently before they shipped: a differential run against 0.1.11, the test suites, and paired benchmarks in Chrome, Firefox and WebKit as well as Node, Bun and Deno. The browsers found one problem the branch hadn't measured, so the `decodeFlat` change shipped in a different form:

- Encode range check. The fast encode loops in the core, the `Buffer` and `TextDecoder` paths, `/stream` and `/openlayers` check `x * x + y * y < 2.88e17` instead of four comparisons against 2^29 - 1. The circle fits inside the old square (its radius is 536,656,314, under 536,870,911), so the few values between the two take the exact slow path, which gives the same string. NaN and Infinity fail the check like before. `/stream`'s encoder also rounds the way the core does now, and `scripts/exact-round.js` checks it there too. `/lite` and `/flexible` keep their checks: `/lite` has no slow path to fall back to, so a circle would make it throw on inputs it takes today, and leaving `/flexible` alone means its strings can't change.
- `decodeFlat` without the counting pass. The core's loop used to read the string twice, once to count the values and once to decode them. Now it decodes into a reused scratch `Float64Array` (up to 1 MB) and copies the result out. The branch copied with `slice()`, which has a fixed cost of about 180 ns in Firefox 159 and 10 ns in WebKit 27: 10-point lines were 2.2 times slower in Firefox and 1.13 in WebKit, and Firefox's real-world lines 1.05. What shipped copies with a loop up to 127 points and with `set()` from a subarray above that, and that was faster than 0.1.11 in all three browsers at every length I measured, except Chrome at 10 and 20 points, where it was the same.
- `/wasm`. Both modules encode both coordinates of a point in one 128-bit SIMD pass (scale, range check, rounding, delta and zigzag), the main module writes a 1- or 2-character value with one 16-bit store, and the decoders put a two-character `??` sentinel after the input, so the character loop has no bounds check and the first 5 bits of each value skip the loop. The modules are 1,242 and 1,039 bytes now (912 and 835 before).
- `/detect/land` stores its run lengths as printable ASCII, one character for a run under 80 cells, two under 990 and three up to 8,280, instead of decimal numbers with commas. 1,713 bytes gzipped instead of 2,067, and `isLand` gives the same answer for all 64,800 cells.

`/wasm` needs WebAssembly SIMD now. Where the engine doesn't have it (Safari before 16.4) or has no WebAssembly at all, `init()` and `initSync()` still succeed, compile nothing, and every function calls the JS core, with the same results. The check is `WebAssembly.validate` on a 15-byte module, once per `init()`, and a compiled module passed to `init(module)` skips it, so Workers work as before. It's 67 bytes gzipped. The test suite runs every codec test against a copy of `/wasm` initialized with `WebAssembly.validate` returning false, and Firefox 159 with WebAssembly turned off gave the main entry's results. See [docs/platforms.md](docs/platforms.md#without-simd).

Checks: the differential against 0.1.11 compared about 2.5 million calls on Node 22, 24, 25 and 26, Bun 1.4.3 and Deno 2.5.4 (every entry, `/wasm` with and without string builtins and in its fallback mode, `/lite`, `/flexible`, `/stream`, `/detect`, `/detect/land`, `/presets` and the integrations, with values near the circle, in the corners of the old square, on half steps, and bad input) and found no difference. `scripts/exact-round.js` checked 24.8 billion values with no wrong rounding. 836 tests pass on Node 22, 24 and 26, Bun and Deno, and `npm run test:workers` passes in workerd, which compiles the SIMD module.

Speed, time per call against 0.1.11, so 0.80 is 20% faster. Paired runs, 10 rounds of fresh processes or browser contexts alternating old and new (8 for the WebKit encode rerun and the `decodeFlat` copy variants), pinned to 4 cores at high priority, the fastest sample per process, with 95% intervals; "same" means the interval included 1.00. Node, Bun and Deno ran polytini's `bench/ab.js` with `--consume full --strings flat` on the main entry (node.js, bun.js, deno.js). `decodeFlat` was measured again on the final copy, so its rows come from that run. 0.1.11 against itself first: every interval included 1.00 except Deno's `decodeFlat` at 10 points (0.959 to 0.991), most within 3%, the widest 0.75 to 1.13 (Bun's `/wasm` `encode` at 100 points).

| main entry | Node 22 | Node 24 | Node 26 | Bun 1.4.3 | Deno 2.5 |
|---|--:|--:|--:|--:|--:|
| `encode`, 10 points | 0.93 | 0.92 | 0.92 | same | same |
| `encode`, 100 points | 0.80 | 0.79 | 0.80 | 0.94 | 0.88 |
| `encode`, 10,000 points | 0.75 | 0.84 | 0.84 | 0.94 | 0.87 |
| `encode`, real-world lines | 0.91 | 0.95 | 0.94 | 0.98 | 0.95 |
| `encodeFlat`, 10,000 points | 0.83 | 0.84 | 0.82 | 0.96 | 0.80 |
| `decodeFlat`, 10 points | 0.94 | same | 0.95 | 0.84 | 0.93 |
| `decodeFlat`, 100 points | same | 0.97 | same | same | same |
| `decodeFlat`, real-world lines | same | same | same | same | same |
| `decodeLatLng`, 10 points | 0.97 | same | 0.98 | 0.89 | same |
| `decodeLatLng`, real-world lines | same | same | same | same | same |

On Node, Bun and Deno only lines under 64 characters (about 16 points) go through the core's `decodeFlat` loop; longer ones take the `Buffer` or `TextDecoder` path, which didn't change. Bun's `decodeLatLng` builds on `decodeFlat`, and its first run gave 1.03 (1.014 to 1.051) on the real-world lines, so I ran it again with 16 rounds: 0.992 (0.984 to 1.001), and 0.1.11 against itself 0.993 (0.983 to 1.003).

The browsers through the research repo's harness, Chrome 159, Firefox 159 and WebKit 27.2 from playwright-core, every encoded string read afterwards. 0.1.11 against itself: every interval included 1.00 except three (Firefox's `decodeFlat` at 10,000 points and on the real-world lines, 0.97 and 0.98, and Chrome's `/wasm` `encodeMany`, 0.93), most within 3%, the widest 0.75 to 1.12.

| browser entry | Chrome | Firefox | WebKit |
|---|--:|--:|--:|
| `encode`, 10 points | 0.97 | 0.95 | same |
| `encode`, 100 points | 0.92 | 0.92 | 0.94 |
| `encode`, 10,000 points | 0.89 | 0.95 | 0.91 |
| `encode`, real-world lines | 0.96 | 0.92 | same |
| `decodeFlat`, 10 points | same | 0.85 | 0.81 |
| `decodeFlat`, 50 points | 0.89 | 0.85 | 0.81 |
| `decodeFlat`, 100 points | 0.84 | 0.88 | 0.82 |
| `decodeFlat`, 1,000 points | 0.82 | 0.76 | 0.73 |
| `decodeFlat`, 10,000 points | 0.76 | 0.73 | 0.72 |
| `decodeFlat`, real-world lines | 0.78 | 0.85 | 0.82 |
| `decodeLatLng`, every length | same | same | same |

`/web` (the core alone): `encode` 0.95 to 0.96 in Chrome, 0.88 to 0.92 in Firefox from 100 points (same at 10), 0.97 to 0.98 in WebKit; `decodeFlat` 0.78 to 0.94 in Chrome (the same at 50 points), 0.86 to 0.91 in Firefox and 0.74 to 0.82 in WebKit, from 10 points to the real-world lines.

`/wasm`, with the same harnesses:

| `/wasm` | Node 22 | Node 24 | Node 26 | Bun | Deno | Chrome | Firefox | WebKit |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| `encode`, 10 points | 0.72 | 0.81 | 0.77 | 0.90 | 0.75 | 0.77 | 0.96 | same |
| `encode`, 100 points | 0.66 | 0.85 | 0.84 | 0.83 | 0.63 | 0.64 | 0.69 | 0.85 |
| `encode`, 10,000 points | 0.52 | 0.54 | 0.54 | 0.64 | 0.55 | 0.54 | 0.72 | 0.64 |
| `encode`, real-world lines | 0.76 | 0.42 | 0.42 | 0.42 | 0.56 | 0.55 | 0.52 | 0.48 |
| `encodeFlat`, 10,000 points | 0.45 | 0.47 | 0.47 | 0.57 | 0.49 | 0.47 | 0.55 | 0.60 |
| `decodeFlat`, 10 points | 0.96 | 0.94 | 0.91 | 0.85 | same | same | 0.85 | 0.81 |
| `decodeFlat`, 100 points | 0.84 | 0.88 | 0.87 | 0.71 | 0.90 | 0.77 | 0.90 | 0.83 |
| `decodeFlat`, 10,000 points | 0.81 | 0.85 | 0.84 | 0.68 | 0.84 | 0.83 | 0.85 | 0.77 |
| `decodeFlat`, real-world lines | 0.86 | 0.87 | 0.85 | 0.79 | 0.87 | 0.91 | 0.84 | 0.86 |
| `decodeMany`, real-world lines | 0.82 | 0.82 | 0.80 | 0.76 | 0.86 | 0.84 | 0.82 | 0.81 |
| `encodeMany`, real-world lines | 0.77 | 0.42 | 0.42 | 0.41 | 0.75 | 0.76 | 0.50 | 0.46 |

`decodeFlat` at 10 points goes through the core's loop where the string builtins aren't used (Bun, Firefox, WebKit), so it has the copy's numbers. The exploration branch had measured Bun there at 1.07; the copy made it 0.85. `decodeMany` and `encodeMany` on 1,000 lines of 20 points: 0.82 to 0.95 and 0.63 to 0.81 on Node, Bun and Deno.

The `decodeFlat` copy variants, against 0.1.11 in the browser entry: `slice()` as the branch had it was 2.17, 1.67 and 1.18 in Firefox at 10, 20 and 50 points and 1.05 on the real-world lines, and 1.13 in WebKit at 10 points. A loop at every length won everywhere but lost 3 to 12% to `slice()` on long lines in Chrome and WebKit. `set()` at every length was 1.14 in Chrome at 20 points and 1.22 in WebKit at 10. Keeping the counting pass under 128 characters gave up the gain under 100 points. Every run is in `rel0112/results` in the research repo.

Sizes, gzipped, from `node scripts/size.js`:

| | 0.1.11 | 0.1.12 |
|---|--:|--:|
| `import { decode }` | 1,114 B | 1,114 B |
| `import { encode }` | 1,489 B | 1,475 B |
| `import { decode, encode }` | 2,010 B | 1,995 B |
| `/web`, `import { decode, encode }` | 1,749 B | 1,734 B |
| default / web, every export | 2,046 B | 2,096 B |
| browser, every export | 2,315 B | 2,358 B |
| node and bun, every export | 2,789 B | 2,839 B |
| deno, every export | 2,711 B | 2,756 B |
| wasm, every export | 5,715 B | 5,971 B |
| stream | 3,725 B | 3,699 B |
| detect | 4,050 B | 4,116 B |
| detect/land | 2,067 B | 1,713 B |
| deckgl | 1,958 B | 2,018 B |
| cli | 6,992 B | 6,967 B |

The encode check made every entry that encodes 11 to 27 bytes smaller, and the `decodeFlat` copy made every entry with `decodeFlat` 58 to 66 bytes bigger. `/wasm` grew by 256 bytes: 145 for the new modules, 67 for the fallback and 59 for the `decodeFlat` copy, less 15 from the encode check. The `deckgl` and `wasm` budgets went up to 2,100 and 6,000 bytes, and the budgets of the entries that got smaller came down to about 4% over their new size.

## 0.1.11

Bug fixes in the encoders, for deltas of 2^30 units or more between two points. That's far beyond real map data: 2^30 units is 10,737 degrees at precision 5 and 1,073 degrees at precision 6, and two coordinates on Earth are never more than 360 degrees apart. For every other input the strings, numbers and errors are the same as in 0.1.10.

- A delta of exactly +2^30 units came out wrong. The fast encode loops took scaled values below 2^29, but a value just under that rounds to 2^29, so a point at -2^29 followed by one at +2^29 is a delta of 2^30. Its zigzag value, 2^31, doesn't fit in the loops' 32-bit math. The core's string loop wrote `undefined` in its place and the `Buffer` and `TextDecoder` loops wrote `?`: `encode([[-536870911.75, 0], [536870911.75, 0]], 0)` gave `~~~~~^?undefined?` or `~~~~~^???` instead of `~~~~~^?______A?`. The loops stop at 2^29 - 1 now, and the values in between take the exact path, so the output matches `test/reference.js`.
- That bug was in every version from 0.1.0 to 0.1.10. It affected `encode`, `encodeFlat` and `fromGeoJSON` on every entry, `/stream` since it was added in 0.1.7 (and so the CLI's `encode`), `/flexible`, and the integrations that encode (`/google`, `/turf`, `/leaflet`). In `/wasm` it only hit lines that went through the JS core: short lines on runtimes without JS String Builtins, and `encodeMany` when one of its lines was out of the module's range. The WASM loops themselves were right. `/lite` and `/openlayers` weren't affected, because their range checks already stopped before 2^29.
- `/wasm` on runtimes with JS String Builtins (Node 22.19 and later, Chrome, Deno) could throw a `RuntimeError` from `encode` or `encodeFlat` for a line with deltas of 2^29 units or more. Those take 7 characters per value, and that module made room for 6, so when an earlier call had left a buffer between the two sizes it wrote past the end. This was in 0.1.5 to 0.1.10.

`test/boundary.test.js` encodes deltas of ±(2^30 - 1), ±2^30, ±(2^30 + 1), ±(2^31 - 1) and ±2^31 units at precisions 0, 5, 6 and 7 on every entry, `/stream`, `/flexible`, `/lite` and the integrations, reached through exact values and values that round to them, and compares with `test/reference.js`. It decodes the same strings too; the decoders had no such bug. A differential run against 0.1.10 on 20,000 random lines per runtime (about 915,000 calls each on Node 24, Node 25, Bun and Deno, with many values near 2^29) gave different output in 13,049 calls, all of them lines with a +2^30 delta, and every new string matched the reference.

The speed is the same. The only change in the hot loops is the number they compare against. Time per call against 0.1.10, with 95% intervals, from paired runs: `bench/ab.js` on the main entry (`--consume full`, 10 rounds, high priority, pinned to 4 cores), and Chrome 156 through the research repo's harness with every string read:

| `encode` | Node 24 | Bun 1.4.3 | Deno 2.5 | Chrome 156 |
|---|--:|--:|--:|--:|
| 10 points | 0.998 (0.967 to 1.029) | 1.014 (0.984 to 1.044) | 1.019 (1.001 to 1.037) | 1.003 (0.984 to 1.022) |
| 100 points | 0.998 (0.993 to 1.003) | 1.013 (1.000 to 1.026) | 1.003 (0.994 to 1.013) | 0.999 (0.990 to 1.009) |
| 10,000 points | 1.004 (0.999 to 1.009) | 1.004 (0.986 to 1.022) | 0.999 (0.990 to 1.008) | 0.999 (0.994 to 1.004) |
| real-world lines | 0.994 (0.982 to 1.007) | 1.011 (0.991 to 1.031) | 0.993 (0.988 to 0.998) | 1.007 (0.976 to 1.039) |

0.1.10 against itself first was 0.982 to 1.015 on Node 24, 0.995 to 1.000 on Deno and 1.000 to 1.010 in Chrome. Bun's first run against itself was disturbed (60 to 78% spread), so I ran Bun again with 16 rounds, twice: 0.990 to 0.999 against itself, 0.998 to 1.011 against the fix, every interval including 1.00. Deno at 10 points was at the edge of its noise, and a 16-round rerun gave 1.011 (0.997 to 1.025), with the real-world lines at 0.982 (0.966 to 0.999).

Sizes: gzipped, the default entry's `import { encode }` is 2 bytes smaller (1,489), `/flexible` and `/stream` are 2 and 4 bytes bigger (2,112 and 3,725), and `/stream`'s decoder alone is 9 bytes smaller (1,772), since it shares the core's `LIMIT` now. The WASM module is the same size.

## 0.1.10

Faster encoding on every entry and runtime, and faster `decodeLatLng` on Bun, Node 22 and Deno, the browser entry's encoder on lines of 100 points and more, and `/wasm` on Bun and for batches of short lines. Every string, number and error is the same as in 0.1.9.

The changes come from two research passes, one on bit-level tricks and one on picking a code path per call. I measured each against 0.1.9 before shipping it, and a few didn't hold up the way the research said, so what shipped is a bit different from what it proposed:

- Rounding. The fast encode loops round with `(x < 0 ? x - 0.49999999999999994 : x + 0.49999999999999994) | 0` instead of adding 0.5 and setting values under 0.5 to 0 afterwards. Adding the largest double below 0.5 and truncating is exact half away from zero for every value those loops take, 0.49999999999999994 included. `node scripts/exact-round.js` checks that at every half step below 2^29 (24.8 billion values, about 2 minutes on 6 cores), and `test/rounding.test.js` checks 226,158 of them on every entry. Two other spellings of the same numbers were slower: `/lite`'s `(x + (x < 0 ? -h : h)) | 0` made Firefox's string loop 20 to 30% slower at 100 to 500 points, and the number as an exported constant was a load from the module on every use in V8 (Chrome 9% slower at 100 points instead of faster).
- The browser entry encodes through `TextDecoder` from 100 points instead of 512, except in Firefox, which keeps 512. Chrome 156 and WebKit were faster that way from 16 points, but a switch at 16 cost Chrome 4 to 5% at 10,000 points in a page that had encoded shorter lines first. Firefox 159 was slower below 40 points, and its real-world lines were 3 to 27% slower with the switch anywhere from 16 to 100 points, depending on what ran before. The check is on the user agent, like `/wasm`'s check for Chrome.
- `decodeLatLng` builds the `{ lat, lng }` objects from `decodeFlat` for strings of 256 characters and more on Node 22 and Deno, and at every length on Bun. Node 24 and 26 keep the tuples: there it was even or 5% faster on long lines, and the extra check made 10 and 20 point lines 3% slower. The browser and web entries keep the tuples too, because the flat route was slower in Chrome, and so does workerd, where I haven't measured it.
- `/wasm` on Bun: `encode` and `encodeFlat` go through the module at every length after `init()` (before, lines under 32 points went to the JS core, whose `+=` strings are slow once read on JavaScriptCore), and `encodeFlat` copies a plain array in its own loop instead of `Float64Array.prototype.set`.
- `/wasm` on Node 24 and 26: `decodeMany` takes the string builtins, one call per line, when the lines average under 300 characters.
- `/wasm` passes an empty imports object when it instantiates the string-builtins module. Bun 1.4.3 throws without one even for a module that has no imports. `/wasm` doesn't use that module on Bun, so this changes nothing yet.

Speed, time per call against 0.1.9, so 0.80 is 20% faster. Paired runs, 10 rounds of fresh processes (or browser contexts) alternating old and new, pinned to 4 cores at high priority, the fastest of the samples per process, with 95% intervals; "same" means the interval included 1.00. 0.1.9 against itself first: within 1 to 2% per cell, up to 4% on a few. Node, Bun and Deno ran polytini's `bench/ab.js` on the main entry (node.js, or deno.js on Deno) with `--consume full`:

| | Node 22 | Node 24 | Node 26 | Bun 1.4.3 | Deno 2.5 |
|---|--:|--:|--:|--:|--:|
| `encode`, 10 points | 0.96 | same | 0.99 | 0.96 | same |
| `encode`, 100 points | 0.77 | 0.86 | 0.85 | 0.84 | 0.78 |
| `encode`, 10,000 points | 0.77 | 0.83 | 0.84 | 0.89 | 0.92 |
| `encode`, real-world lines | 0.96 | 0.97 | 0.98 | 0.99 | 0.98 |
| `encodeFlat`, 10 points | same | 0.90 | 0.96 | 0.97 | same |
| `encodeFlat`, 10,000 points | 0.89 | 0.79 | 0.92 | 0.86 | 0.89 |
| `encodeFlat`, real-world lines | 0.99 | 0.93 | 0.96 | 0.98 | 0.93 |
| `decodeLatLng`, 10 points | same | same | same | 0.80 | 1.03 |
| `decodeLatLng`, 100 points | same | same | same | 0.56 | same |
| `decodeLatLng`, 1,000 points | 0.82 to 0.93 | same | same | 0.57 | 0.89 to 0.91 |
| `decodeLatLng`, real-world lines | 0.90 | same | same | 0.80 | 0.89 to 0.90 |

Deno's `decodeLatLng` at 10 points was 1.03 in two runs, and one of the two intervals included 1.00 (0.996 to 1.065). An earlier version of the same wrapper measured 0.97 there, so it may be where the code landed rather than the check itself. I didn't chase it further.

The browser entry, through the research repo's harness (the same pairing in fresh browser contexts) in Chrome 156, Firefox 159 and WebKit 27.2 from playwright-core, with every encoded string read afterwards:

| | Chrome | Firefox | WebKit |
|---|--:|--:|--:|
| `encode`, 10 points | same | 0.97 | same |
| `encode`, 50 points | 0.96 | 0.94 | 0.99 |
| `encode`, 100 points | 0.44 | 0.92 | 0.19 |
| `encode`, 500 points | 0.39 | same | 0.18 |
| `encode`, 10,000 points | same | 0.93 | same |
| `encode`, real-world lines | 0.85 | 0.97 | 0.55 |
| `encodeFlat`, 100 points | 0.46 | 0.93 | 0.17 |
| `encodeFlat`, 10,000 points | 0.82 | 0.92 | 0.91 |
| `encodeFlat`, real-world lines | 0.79 | same | 0.54 |

With the cases in the opposite order (10,000 points first), Chrome was 0.90 at 10,000 points and 0.82 on the real-world lines, WebKit 0.88 and 0.56, Firefox 0.94 and 0.99. When nothing reads the strings (only their length is used), a string built with `+=` is never flattened, so the old path looks cheaper: Chrome's real-world lines were 1.05 there and everything else was faster or the same. Any real use of the string (sending, storing, comparing it) flattens it.

`/wasm`, the research harness, against 0.1.9:

| | Bun 1.4.3 | Node 24 | Node 26 |
|---|--:|--:|--:|
| `encode`, 10 and 20 points | 0.25, 0.24 | | |
| `encodeFlat`, 10 points | 0.27 | | |
| `encodeFlat` from a plain array, 50 and 1,000 points | 0.32, 0.28 | | |
| `encodeFlat` from a plain array, real-world lines | 0.46 | | |
| `decodeMany`, 1,000 lines of 20 points | | 0.70 | 0.67 |
| `decodeMany`, 200 lines of 100 points | | 0.68 | 0.64 |
| `decodeMany`, 20 lines of 1,000 points, and the real-world lines | same | same | same |

Gzipped bytes with esbuild, from `node scripts/size.js`:

| | 0.1.9 | 0.1.10 |
|---|--:|--:|
| `import { decode }` | 1,115 | 1,114 |
| `import { encode }` | 1,449 | 1,491 |
| `import { decode, encode }` | 1,968 | 2,010 |
| `import { decodeLatLng }` | 1,192 | 1,190 |
| `/web`, `import { encode }` | 1,238 | 1,229 |
| `/web`, every export | 2,056 | 2,047 |
| browser entry, every export | 2,272 | 2,315 |
| node and bun entries | 2,671 | 2,789 |
| deno entry | 2,571 | 2,711 |
| `/wasm` | 5,655 | 5,715 |
| `/leaflet`, `/turf`, `/google` | 1,976, 2,225, 1,979 | 1,965, 2,215, 1,969 |

`/lite`, `/stream`, `/flexible`, `/detect` and the CLI are the same size. The browser entry's 43 extra bytes are mostly the Firefox check. The node entry carries both `decodeLatLng` routes, and the deno entry also carries the browser cutoff's user agent check, which it doesn't use. The budgets moved with the sizes, 4% over each.

Tests:

- `test/rounding.test.js`: the half steps and integers above, through `encode` and `encodeFlat` on short and long lines on every entry. It fails with plain `x + 0.5`.
- `scripts/exact-round.js`: the exhaustive version, and a check that `core.js`, `fast.js` and `text.js` round with the expression it tests.
- `test/core.test.js` checks `decodeLatLng` against `decode` on every entry for short and long strings, every option, broken input and `onIssue`, and runs the new helper itself at both cutoffs, since which entries use it depends on the runtime. `test/wasm.test.js` covers the Bun paths on every runtime and `decodeMany` on short and long batches.
- A differential run against the 0.1.9 sources found no difference in any result or error (code, index and message, numbers compared with `Object.is`): every entry, `/wasm` with and without string builtins, `/lite`, `/stream`, `/flexible`, `/detect`, `/presets` and the integrations, on the vectors, PostGIS, the benchmark tracks, the real-world lines and 1,500 to 2,000 rounds of random and broken input. 1.7 to 2 million checks per runtime on Node 22, 24 and 26, Bun and Deno, and 545,000 each in Chrome, Firefox and WebKit for the browser, web, wasm and lite entries.

## 0.1.9

Two additions: `@duoquote/polytini/detect`, which works out how a string was encoded, and `onIssue`, which says what lenient decoding skipped. Strict output, strict errors and lenient output are the same as in 0.1.8, whose codec is 0.1.7's.

`@duoquote/polytini/detect`, a new entry. Docs: [docs/api.md](docs/api.md#detecting-the-encoding).

- `detect(str)` ranks the readings of a string: Google format at precision 5, 6, 7, 4 and 8, latitude or longitude first, two or three values per point (GraphHopper's elevation), and HERE's Flexible Polyline. Each comes with a `confidence`, whether strict mode accepts it (`valid`, and the `issue` it throws), `reasons`, the matching `presets`, and `options` to pass to `decode`. `decodeAuto(str)` decodes with the best one.
- It scores what real geometry looks like: coordinates in range, typical step lengths, no huge jumps, each step going on from the last, elevation in range, valid in strict mode, and a prior for the common precisions. The string is decoded once with `decodeFlat`, and every reading is scored on 256 points spread over the line: 1.1 ms for a 10,000-point line on Node 25 and 0.65 ms on Bun.
- Right on 100% of the 1000 real-world lines at precision 5 and 99.9% re-encoded at 6 and 7, and on all of the generated tracks in 12 places, from the poles to the antimeridian, at precision 5 and 6 and with elevation. Latitude and longitude swaps are the weak part: 18.5% of the swapped generated tracks and none of the swapped real-world lines, because when both readings land on land nothing in the string tells them apart.
- `@duoquote/polytini/detect/land` is a 1 degree land mask for `detect(str, { isLand })`, 2,067 bytes gzipped. It brings the swapped tracks to 49% and costs lines that it counts as sea, like a track on the Ross Ice Shelf. Or pass your own `isLand`. The table with each mask size is in the docs.
- 4,048 bytes gzipped. It uses the core's decoder and `/flexible`'s, so no other entry grew. `/flexible` builds its encode table with a pure call now, so a bundle that only decodes Flexible drops it.
- Ported from the demo site's playground, which had its own detector. `node scripts/detect-accuracy.js` prints the accuracy tables.

`onIssue`, for every decoder that has a lenient mode. Docs: [docs/api.md](docs/api.md#reporting-what-lenient-mode-skipped).

- `decode(str, { strict: false, onIssue(e) { ... } })` calls `onIssue` with a `PolylineError` for each problem lenient decoding skips: every invalid character, every value past 2^53 (once, where it passes), and a cut-off end. The first one is exactly the error strict mode throws for that input, with the same code, index and message. Decoding goes on after it; throw from it to stop. With `strict: true` it's never called. Docs: [docs/api.md](docs/api.md#reporting-what-lenient-mode-skipped).
- It works in `decodeFlat`, `decodeLatLng`, `toGeoJSON` and the presets on every entry, in `/wasm` (`decodeMany` reports each line's issues), in the integrations that decode (Google, MapLibre, Mapbox, Turf, deck.gl, Leaflet), and in `/stream`, where the index is in the whole input wherever the chunks were cut, and the line decoders add the line number as `line`.
- `/flexible`'s `decode` takes `{ strict: false, onIssue }` too, which is new: it skips invalid characters and drops an incomplete last point like the Google-format decoders. A bad header still throws.
- Only the slow decoder that already handles bad input reads it, so decoding valid input runs the same code as before. In paired runs against 0.1.7 (`bench/ab.js`, 10 rounds: decode and decodeFlat at 10 and 100 points and on the real-world lines, and decode with an options object) every 95% interval on Node 24, Bun, Deno and Chrome included 1.00, except Node 24 decode on the real-world lines at 1.013 (1.000 to 1.025). 0.1.7 against itself was as far off: 0.984 (0.973 to 0.996) for decodeFlat on the same lines.
- Gzipped, `import { decode }` grew by 50 bytes to 1,115, every export of the browser entry by 67 to 2,272, `/stream` by 97 to 3,721 (it also tags issues with the line) and `/flexible` by 74 to 2,110 for its new lenient mode.
- `test/issues.test.js` checks on every entry, on random and broken inputs, that the first issue matches what strict mode throws, that the output is the same as without `onIssue`, and that strict mode never calls it. A differential run against the 0.1.7 sources on 60,000 random and broken inputs per runtime (Node, Bun, Deno) found no difference in any output or error.

## 0.1.8

`@duoquote/polytini/lite`, a new entry for small browser bundles: `decode(str, precision?)` and `encode(points, precision?)` for `[lat, lng]` tuples at precision 0 to 6, and nothing else. No other entry changed.

Gzipped bytes, each import built the way the benchmark repo builds every library (esbuild / Rollup with terser / webpack 5):

| import | /lite | default entry | @placemarkio/polyline | @googlemaps/polyline-codec |
|---|--:|--:|--:|--:|
| `decode` | 295 / 298 / 296 | 1,063 / 1,021 / 1,043 | 230 / 236 / 234 | 252 / 247 / 245 |
| `encode` | 349 / 352 / 349 | 1,432 / 1,433 / 1,495 | 293 / 297 / 296 | 340 / 340 / 338 |
| both | 503 / 512 / 509 | 1,895 / 1,907 / 1,954 | 424 / 432 / 432 | 472 / 481 / 479 |

- It's the default entry's fast loops without the exact fallback paths and the options. For everything it accepts it gives exactly what the default entry gives, rounding and division included. Where it can't, it throws, so it never returns a different number.
- Still strict about what would draw a wrong line: a cut-off string, a latitude without a longitude, a character outside `?` to `~`, a value too big for its 32-bit math, and NaN, Infinity or a missing value in encode. The errors are plain `Error`s (`'Invalid polyline'`, `'Invalid coordinate'`) without a code or an index. Decode-only with no checks at all would be 245 bytes; docs/api.md has the cost of each check.
- What it leaves out: options objects and presets, `order`, `strict: false`, other dimensions, `{ lat, lng }` objects, precision 7 and up, and values past 2^29 units (536 degrees at precision 6). It throws on all of them. `null` in encode counts as 0, where the default entry throws.
- Rounding adds 0.49999999999999994, the largest double below 0.5, and truncates. That's exact half away from zero, 0.49999999999999994 included, and 16 bytes smaller than the default entry's add-0.5-and-fix.
- `dist/polytini-lite.iife.js` for a `<script>` tag, under the same global `polytini`.

Speed, paired runs with `bench/ab.js --mode same` (10 rounds, pinned to 4 cores) and fresh contexts in Chrome 158. Time per call, lite over the other, so below 1 is lite faster; "same" means the 95% interval included 1.00.

- Against the portable core (`/web`) on Node 24, Bun 1.4.3, Deno 2.5 and Chrome: decoding 0.93 to 1.03, encoding 0.82 to 0.95.
- Against the browser entry in Chrome: the same for decoding, 0.84 to 0.93 for encoding, and 1.26 for encoding 10,000 points, where the browser entry uses `TextDecoder`.
- Against the Node, Bun and Deno entries, which have `Buffer` and `TextEncoder` paths: within 1% or faster on 10-point decodes, 1.08 to 1.35 on long decodes, and up to 1.82 on encodes. On a server the main entry is the one to use.
- Against `@placemarkio/polyline`, `@googlemaps/polyline-codec`, `@pirxpilot/google-polyline` and `google-polyline` on Node 24, Bun, Deno and Chrome: their time over lite's is 0.88 to 3.1 for decoding and 0.94 to 6.3 for encoding, and lite is faster than `@placemarkio/polyline` everywhere except two even Chrome cells. The exceptions are `@googlemaps/polyline-codec` decoding 10,000 points (6 to 12% faster) and 100 points in Chrome (9%), and `@pirxpilot/google-polyline` encoding 10 points on Bun (6%).
- Smaller versions measured slower, so they're not what shipped: a do/while decoder with `push` (32 bytes smaller, 18 to 39% slower on Bun from 100 points), a loop per character in the encoder (52 bytes smaller, 39% slower on the real-world lines), and `10 ** precision` (16 bytes smaller, about 50 ns per call on Node 22).

The tables are in [docs/api.md](docs/api.md#smaller-lite).

Tests: `test/lite.test.js` checks lite against the default entry on the vectors, the PostGIS fixture, the real-world lines, random lines at precisions 0 to 6, random and cut strings, and random encode input, valid or not, and again in headless Chrome. It runs on Node, Bun, Deno and in workerd, `src/lite.js` is at 100% coverage, and the smoke test imports `/lite` with every package manager.

## 0.1.7

Streaming, and a CLI whose documented commands work the same in bash, PowerShell and cmd. Nothing else changed: no other entry got bigger or slower, and every output is the same.

`@duoquote/polytini/stream`, a new entry, for input that arrives in pieces. Docs: [docs/streaming.md](docs/streaming.md).

- One long polyline in chunks, like a fetch body or a file: `res.body.pipeThrough(new DecodeStream())` gives the points each chunk completes. `PolylineDecoder` does the same with `write(chunk)` and `end()`, without streams. Chunks can be strings or bytes and can end anywhere, even inside a value.
- Points to a string as they come: `EncodeStream`, and `PolylineEncoder` with `write(points)` and `end()`.
- One polyline per line, or NDJSON with a polyline field: `DecodeLinesStream` and `EncodeLinesStream`, with `errors: 'skip'` and `onError` for bad lines.
- `decodeIterable`, `encodeIterable`, `decodeLines` and `encodeLines` for `for await` over async generators, Node Readables and ReadableStreams.
- They take the same options as `decode` and `encode`, presets included, plus `flat` for `Float64Array` batches.
- Wherever the input is cut, the result is what `decode` and `encode` give on the whole input: the same numbers, the same string, and the same `PolylineError` code, index and message. `test/stream.test.js` checks that by cutting random, broken and fixture inputs (the vectors, PostGIS and the real-world lines) at every position, as strings and as UTF-8 bytes, and at random chunk sizes, on Node, Bun, Deno, headless Chrome and workerd.
- Speed, 1,000,000 points in 64 KB chunks against one call on the whole string, paired runs with `bench/ab.js`: decoding to tuples costs 0 to 8% on Node 22 to 25 and Deno and is 7 to 9% faster on Bun, both for string chunks and for byte chunks against `decode(await res.text())`. Flat output costs up to 19% (Node 22) and is 13 to 20% faster on Bun. Encoding costs up to 15%, except on Node 22, where it's almost three times as fast in pieces. In Chrome, tuples were 6% faster and flat output 12% slower. The tables are in [docs/streaming.md](docs/streaming.md#speed).
- 3,624 bytes gzipped for the whole entry, 1,717 for `PolylineDecoder` alone.

CLI:

- `encode` takes points as arguments: `polytini encode 51.5007,-0.1246 51.5014,-0.1419`. No JSON quoting, and a negative number is a coordinate, not an option. In PowerShell an unquoted pair reaches the command as `51.5007 -0.1246` through the `pnpm`, `bunx` and `npx` shims, which works too.
- `-` and `--file -` read stdin, and `decode` takes several polylines as arguments.
- `--lines` reads one input per line and writes one output per line, so a file of any size goes through with constant memory: `polytini decode --lines --file routes.txt`. `--field <name>` decodes or encodes one field of each line's JSON object, and `--skip-errors` reports a bad line and goes on. Errors say which line.
- stdin and `--file` are read in chunks and output is written as it's ready, so a polyline of a million points needs little memory too. The output is byte for byte what 0.1.4 printed for the same input.
- In cmd, a polyline that ends in `\` reaches the command with a `"` instead, because Windows reads `\"` as a quote. The error now says to double that backslash.
- The CLI is 6,918 bytes gzipped, up from 3,755 in 0.1.6: it carries the stream decoder and encoder. No library entry includes it.

Docs:

- The CLI examples in the README, docs/cli.md and llms.txt use polylines without `` ` ``, `\`, `|` or `^`, in double quotes, so they work in every shell as written. The old example, `` '_p~iF~ps|U_ulLnnqC_mqNvxq`@' ``, didn't work in cmd, where single quotes aren't quotes and `|` starts a pipe. I ran every documented command in cmd, PowerShell 5.1 and Git Bash with `pnpm dlx`, `bunx`, `deno run`, `yarn dlx` (Yarn 4.19) and `npx`. `yarn dlx` needs Yarn 2 or newer, so the docs point Yarn 1 users to `npx`. docs/cli.md says how to quote your own polylines in each shell.
- `deno run` needs `-R` for `--file`, and the docs say so.

Tests:

- `test/smoke.js` installs the tarball with Yarn 4 using the node-modules linker as well as Plug'n'Play, and with Yarn 1, both through Corepack when it's there, and runs the bin through `yarn polytini`, `yarn exec`, `yarn run` and `yarn dlx`. Every package manager's consumers import `/stream` too.
- `test/yarn-dlx.js` runs the CLI through `yarn dlx` from the packed tarball in every shell the machine has. CI runs it with Yarn 4 from Corepack on Linux (bash) and Windows (cmd, PowerShell and Git Bash).

## 0.1.6

Smaller bundles for what people actually import, with the same output, the same errors and the same speed. Nothing was removed.

Gzipped bytes with esbuild for the browser, from `node scripts/size.js`. The first rows are what an app ships when it imports one or two functions; browser bundlers resolve the bare import to the browser entry.

| | 0.1.5 | 0.1.6 |
|---|--:|--:|
| `import { decode }` | 1,164 | 1,065 |
| `import { encode }` | 1,507 | 1,435 |
| `import { decode, encode }` | 2,045 | 1,898 |
| `import { decodeLatLng }` | 1,240 | 1,140 |
| `/web`, `import { decode, encode }` | 1,770 | 1,692 |
| browser entry, every export | 2,262 | 2,205 |
| `/web`, every export | 1,984 | 1,992 |
| node entry, every export | 2,621 | 2,607 |
| `/wasm`, every export | 5,879 | 5,585 |
| `/leaflet` | 1,989 | 1,910 |
| `/maplibre` | 1,634 | 1,537 |
| `/deckgl` | 2,039 | 1,913 |

With Rollup (terser) and webpack 5, the same imports: `decode` 1,046 to 1,021 and 1,134 to 1,056, `encode` 1,438 to 1,433 and 1,515 to 1,508, both 1,897 to 1,907 and 2,058 to 1,967, every export 2,297 to 2,287 and 2,408 to 2,419. Every import and bundler is in [docs/platforms.md](docs/platforms.md#size).

What changed:

- `decode` and `decodeFlat` have their own fast loops, so decoding to arrays doesn't bring the `Float64Array` path. Both loops take the same parameters, declare their variables in the same order and use nothing from outside, so esbuild and terser name them alike and gzip finds the second in the first. A bundle with every export still pays 10 to 30 bytes for the second loop, which is why `/web` with every export is 8 bytes bigger.
- The Deno and Workers decoders share the core's decode wrappers instead of repeating the option checks and the fallback to the exact path.
- The browser entry's `TextEncoder`, `TextDecoder` and scratch buffer are created with `/* @__PURE__ */`, so a browser `encode` bundle drops the `TextEncoder` it never used. An unused `2 ** 29` is a plain number now, which esbuild can drop.
- The exact decoder and encoder (precision 7 and up, other dimensions, objects, bad input) are a bit shorter. Same numbers, same error codes, indexes and messages.
- `/turf` and `/deckgl` use the core's option helper instead of their own copy.
- `/wasm` inlines its two modules as hex instead of base64. Hex keeps the same bytes as the same text, so gzip finds what the two modules share: 1,018 bytes gzipped for both, against 1,320. The file is 1.4 KB bigger before gzip. On Node 24, which has no `Uint8Array.fromHex`, the first `initSync()` in a process takes about 0.1 ms longer (0.81 to 0.87 ms before, 0.91 to 1.03 after); Node 26, Deno and Bun stayed within 0.03 ms.
- `scripts/size.js` has a budget per import, so CI fails when a change pins code into a bundle that doesn't use it. The other budgets are lower. The size badge shows decode only and the whole browser entry.

Tried and dropped, with the reasons in docs/platforms.md: a Node entry that bundlers can split (decode only would have been 1,507 bytes instead of 2,560, but decoding long lines got 2 to 3% slower on Node 24), one encode wrapper shared with the browser entry's TextDecoder path (`encodeFlat` got 6% slower in Chrome), short property names on the options object, and a table of error messages.

Same behavior: the test suite on every entry and runtime, and a differential check that gave 0.1.5 and 0.1.6 the same 200,000 random and hand-picked calls on every entry, `/wasm` and the integrations (strict and not, every option, bad input) and compared results and errors: name, code, index and message. No differences.

Same speed. Paired runs of `bench/ab.js` against 0.1.4's code (0.1.5 only changed `/wasm`), 10 rounds pinned to 4 cores. The machine was busy with other work, so the Node, Bun and Deno runs used `--mode same`: both versions in one process, sampled in ABBA order, which the tool allows for code that shares nothing. Chrome 156 ran each version in a fresh context, 12 rounds. Time per call, new divided by old, so 0.92 is 8% faster; "same" means the 95% interval included 1.00. 0.1.4 against itself stayed within 0.97 to 1.04.

| | Node 22 | Node 24 | Node 26 | Bun 1.4.3 | Deno 2.5 | Chrome 156 |
|---|--:|--:|--:|--:|--:|--:|
| decode, 10 points | 0.93 | 0.92 | 0.98 | same | same | 0.92 |
| decode, 100 points | same | same | same | same | same | 0.96 |
| decode, 10,000 points | same | same | same | same | same | 0.98 |
| decode, real-world lines | same | same | same | 1.01 | same | 0.95 |
| decodeFlat, 10 points | same | same | same | 0.96 | 0.96 | 0.95 |
| decodeFlat, real-world lines | same | 1.02 | same | same | 0.98 | 0.98 |
| encode, 10 points | same | same | same | same | same | same |
| encode, 100 points | same | 1.01 | same | same | same | same |
| encode, 10,000 points | same | 0.99 | same | same | same | 0.99 |
| encode, real-world lines | same | same | same | same | 0.99 | same |
| encodeFlat, 10 points | same | same | same | same | same | same |
| encodeFlat, real-world lines | same | same | same | same | 1.00 | same |

Node 24's 1.02 for `decodeFlat` is inside what 0.1.4 against itself gave for that case (0.97), and the same code measured 0.99 in an earlier run. The `/web` entry on Node 24 decoded 2 to 9% faster at every length; Chrome's `/web` matched the browser entry. `/wasm` against 0.1.5 on Node 24, Bun and Chrome: no case outside the noise except faster ones: Chrome's `decode` (0.83 at 10 points, 0.96 on the real-world lines, from the core) and Bun's `decodeFlat` at 10 points (0.95).

## 0.1.5

Packaging for the tools that couldn't use 0.1.4, a faster `/wasm` on V8, and two fixes. Nothing was removed.

Packaging: nothing removed, the CommonJS build stays. Checked with `test/tools/matrix.mjs` against the packed tarball; the table is in [docs/platforms.md](docs/platforms.md#module-formats-and-tools).

- `require()` gets the ESM sources on Node 22.12 and newer (the `module-sync` condition) and on Bun (`bun`, now ahead of `require`), so `require()` and `import` share one copy and one `PolylineError` class. Node 22.0 to 22.11, Jest, Deno's `createRequire` and Yarn PnP still get `dist/*.cjs`. Node 22.12.x prints an `ExperimentalWarning` for it; 22.13 and newer don't.
- `/wasm` has a CommonJS build, `dist/wasm.cjs`. `require('@duoquote/polytini/wasm')` threw `ERR_REQUIRE_ESM` on Node 22.0 to 22.11 and in Jest.
- A `react-native` condition (`src/web.js`): Metro's `require()` on iOS and Android used to get `dist/node.cjs`, which imports `node:buffer`.
- `require` inside the `browser` condition (`dist/web.cjs`), for Jest's jsdom environment, which got ESM before. webpack and esbuild still bundle `src/browser.js` there.
- `module`, `browser` and `react-native` fields, and a folder with a `package.json` per subpath, for tools that ignore `exports`: Parcel's defaults (which failed on `/turf`), TypeScript's `node10` (which failed on every subpath) and React Native before 0.79.
- `dist/polytini.iife.js`: the browser entry as a global `polytini` for a `<script>` tag (5,382 bytes, 2,480 gzipped). No import gets bigger.
- CI runs the cheap half of the tool matrix (Jest, Parcel, Metro, TypeScript, Node, the IIFE) on every push.

Fixed:

- JSR types: `MapLike` in the maplibre and mapbox modules didn't accept a real maplibre-gl or mapbox-gl `Map`, so `addPolylineLayer(map, ...)` and `setPolylineData` were type errors for JSR users. Its `addSource` and `addLayer` take any parameters now. The npm types were fine. A new type check (`test/fixtures/jsr`) passes real maplibre-gl, mapbox-gl, Turf, OpenLayers, Google Maps and Leaflet objects to every JSR copy.
- `/wasm` added each line's coordinates in 32-bit integers, so once a running sum passed 2^31 its `decodeFlat` (128 characters and up) and `decodeMany` gave wrapped numbers where every other entry gave the right ones. That happens on real lines at precision 8 and up (30 degrees is 3e9 there). The sums are 64-bit now. It costs about 2% on long `decodeFlat` and `decodeMany` calls through that module (paired runs on Node 24 and Bun: 1.02 to 1.03, noise 0.99 to 1.01).

`/wasm`:

- JS String Builtins: on V8 (Chrome 130+, Node 22.19+ and 24+, Deno), `init()` also compiles a second module, `wasm/polytini-strings.wat` (835 bytes), where strings go in and out of WebAssembly as JS strings instead of through `TextEncoder`, `latin1Slice` or `TextDecoder`. It's feature-detected once at init. Everywhere else (Bun, where it measured slower, Firefox and Safari, which aren't measured, Node 22.12 to 22.18, Workers, and `init(module)`) nothing changes. Against 0.1.4 in paired runs: `decodeFlat` at 10 and 100 points 9 to 26% faster on Node 24 and 26, Deno and Chrome (the 128-character cutoff to the JS core is gone there), and 18 to 20% faster on long lines in Chrome; `decodeMany` 13% faster in Chrome; `encode` at 10 points 2 to 3 times as fast everywhere it's on, and at 100 points 16 to 33% faster on Node 22, Deno and Chrome. Long lines keep the old string path where it measured faster. Outputs and errors are the same: the whole suite runs on both modules, and a 4,323-case comparison against 0.1.4 passed on Node 22, 24 and 25, Bun, Deno and Chrome. The table is in [docs/platforms.md](docs/platforms.md#js-string-builtins). The entry grew from 4,561 to 5,879 bytes gzipped (about 590 of it the second module's base64, the rest the glue that picks a path), and its budget from 4,740 to 6,110.
- `/wasm` finds Node's and Bun's `latin1Slice` without naming their `Buffer` class, so esm.sh stops adding its 8,772-byte (gzipped) `Buffer` polyfill to it. Encoding speed is the same: 0.99 to 1.01 on Node 24 and Bun in paired runs. It costs 30 bytes.
- `/wasm` turns its inlined base64 into bytes with `Uint8Array.fromBase64` where the runtime has it, and a plain loop over `atob` where it doesn't (Node 24). The first `initSync()` in a fresh process went from 0.60 to 0.51 ms on Node 26, 0.63 to 0.51 in Deno, 2.81 to 2.36 on Bun, and 0.62 to 0.51 on Node 24 with the loop (medians of 15). 38 bytes.

Docs:

- CDNs: jsDelivr needs `/+esm` (its bare URL fails for `import`), with esm.sh and unpkg URLs next to it, and the `<script>` tag for the IIFE. In [docs/platforms.md](docs/platforms.md#cdns), and one line in the README.
- Sending many lines: `CompressionStream('gzip')` on encoded polylines, with sizes. Gzip took the 1000 real-world lines from 457.9 to 311.9 KB and a 10,000-point track from 26.6 to 12.7 KB, smaller than the coordinates as JSON, Float64Array or Int32 deltas, even with Brotli. In [docs/platforms.md](docs/platforms.md#sending-many-lines).
- The export conditions, the tool matrix and the Node 22.12.x `ExperimentalWarning` in [docs/platforms.md](docs/platforms.md#module-formats-and-tools); docs/api.md, docs/integrations.md and llms.txt point there.

## 0.1.4

Faster, with the same output. The numbers are paired before and after runs with `bench/ab.js`; the table is in [docs/platforms.md](docs/platforms.md#what-changed-after-013).

- Short lines, when you pass a precision or options: `10 ** precision` was computed on every such call, and it's a table lookup now. A plain `decode(str)` never computed it and is as fast as before. Decoding 10 points got 30% faster on Node 22, 18% on Node 24, 16% on Node 26, 13% in Deno and 17% in Chrome. Encoding 10 points got 33%, 17%, 12%, 8% and 9% faster. Bun didn't change.
- Node and Bun: the decoder copies the string with `utf8Write` instead of `ucs2Write`. Lines of 100 to 1,000 points decode 10 to 15% faster on Node 22 and 26 and 6 to 8% on Bun. Node 24 stayed about the same.
- Deno: encoding makes its string with a UTF-8 `TextDecoder` instead of a `'latin1'` one, and from 16 points instead of 512. 44% faster at 100 points, 10 to 12% from 1,000 points up, 7% on the real-world lines.
- `/wasm` in Deno: the glue makes encoded strings with a UTF-8 `TextDecoder` too. Encoding 100 points got 25% faster and the real-world lines 15% faster (paired runs, 8 of 8 rounds); other runtimes take the same path as before. The wasm entry's size budget went from 4550 to 4740 bytes for it (now 4561).
- `bench/ab.js`: a paired A/B benchmark for changes to the codec, with a confidence interval. AGENTS.md says how to use it.
- More tests for the byte-buffer paths: characters outside ASCII anywhere in a long string, and every length around the points where an entry switches paths.

## 0.1.3

Fixed:

- `decodeLatLng` with a `'lnglat'` preset (`osrm`, `osrm6`, `valhalla`, `stadia`, `graphhopper`, `openrouteservice`, `mapbox`, `mapbox6`) returned `lat` and `lng` swapped. It now always uses `[lat, lng]` order internally, like `toGeoJSON` always uses `[lng, lat]`. With a plain precision or the `google`, `strava` and `otp` presets it was already right.
- Removed the `test:browser` script, which pointed at a file that doesn't exist. The browser checks run in the MapLibre and deck.gl tests.

Added, no code changes:

- `llms.txt` for AI agents: install, the main calls, every import path and the mistakes to avoid (coordinate order, precision, strict mode, WASM on Workers). It ships in the npm and JSR packages, so an agent reading `node_modules` finds it.
- `llms-full.txt` in the repository: `llms.txt` plus every type file and the API, integrations and CLI docs, generated by `scripts/llms.js`. CI fails if it's out of date.
- `AGENTS.md` (with a `CLAUDE.md` that imports it), `CONTRIBUTING.md`, issue templates and a pull request template.
- package.json: a longer description and more keywords. `context7.json` for the Context7 docs index.

## 0.1.2

- Cloudflare Workers: a `workerd` export condition, which gives Workers the Deno entry (`src/deno.js`). Wrangler used to pick the browser entry, and the Deno entry decoded faster than it in workerd.
- `/wasm`: `init(module)` and `initSync(module)` take a compiled `WebAssembly.Module` or the `.wasm` bytes, and the package exports the file as `@duoquote/polytini/polytini.wasm`. Workers don't compile WebAssembly from bytes, so there you import the file and pass it in. Without it, `init()` throws a `PolylineError` with code `'init'` that says how, instead of the runtime's own error.
- `npm run test:workers` runs the package and the test files that need no DOM in workerd, locally through wrangler. CI runs it.
- JSR: every entry has a module doc, and CI checks that.

## 0.1.1

No changes to the code. The npm types only gained doc comments.

- JSR: the mapbox, maplibre, turf and openlayers entries have their own type files now (`types/*.jsr.d.ts`), with structural types and the GeoJSON types written out. JSR builds docs without node_modules, so its first 0.1.0 publish failed on types that import `geojson`, `mapbox-gl`, `maplibre-gl`, `@turf/helpers` and `ol`. JSR's 0.1.0 already has these files; this is the first npm release with them.
- Every JSR export has doc comments, so `deno doc --lint` passes.
- CI checks the JSR package the way the server sees it: a clean checkout with no npm install, a script that fails if a JSR type file imports a package, then `deno publish --dry-run` and `deno doc --lint`.
- The smoke test bundles with esbuild's JS API instead of the CLI.
- The npm dry-run check runs `npm pack --dry-run` once the version is already on npm, because a publish dry run of a published version fails.
- The release workflow no longer installs dependencies before `deno publish`. It only needed Deno to skip package.json.

## 0.1.0

First release.
