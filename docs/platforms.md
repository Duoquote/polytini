# Platforms, WASM, size and speed

## Platform notes

Each entry only has its own code where it measured faster than the portable core on that runtime. The numbers here are million points per second at 10,000 points from the 26 November 2026 benchmark run, each entry against `/web`:

- Node (`src/node.js`): encoding writes bytes into a reused `Buffer` and turns them into a string with one `latin1Slice` call, instead of building the string piece by piece. That was 1.6 to 1.8 times faster (109 against 66 on Node 24). Decoding copies the string into a `Buffer`, counts the points first so the output array is allocated once at its final size, then reads the copy. That was 1 to 14% faster on Node 22 and 24 to 26, and 43% on Node 23, which I'd put partly down to noise. On Node 22 and 23 (V8 12), results over 32,768 points are built by appending instead, which was faster there and slower on newer V8. The copy was `ucs2Write` until 0.1.3 and is `utf8Write` now: see [what changed after 0.1.3](#what-changed-after-013). Since 0.1.10, `decodeLatLng` on Node 22 and 23 builds the objects from `decodeFlat`'s `Float64Array` for strings of 256 characters and more, which skips one array per point (1,000 points 0.82 to 0.93 of the time, the real-world lines 0.90). Node 24 and newer keep the tuples: there the `decodeFlat` route measured even, or 5% faster on long lines with short ones 3% slower.
- Bun (`src/bun.js`): the same code as Node. The `Buffer` encoder was 2.3 times faster than the core (159 against 70). The `Buffer` decoder used to measure within 5% of the core on Bun 1.4.3, ahead in some sizes and behind in others. A paired run showed where: it was 6 to 9% slower at 40 and 100 points, even from 1,000 points, and 3 to 5% faster on the real-world lines. With `utf8Write` it's even with the core up to 100 points, 9% faster at 10,000 and 10% faster on the real-world lines, so Bun keeps the Node entry. `decodeLatLng` goes through `decodeFlat` at every length on Bun: 0.57 to 0.79 of the time from 10 points. JavaScriptCore doesn't have V8's extra cost for a `Float64Array` over 64 bytes.
- Deno (`src/deno.js`): `node:buffer` was slower than the core under Deno, so this entry uses `TextEncoder.encodeInto` and `TextDecoder` on a reused byte array instead. Encoding was 1.5 times faster (103 against 69), decoding about 6% (86 against 81). The decoder is `new TextDecoder()`, UTF-8, since the bytes are ASCII anyway: in Deno 2.5 it makes the string about 3 times as fast as the `'latin1'` one it used until 0.1.3. Lines under 16 points encode through the core, because the `TextDecoder` call has a fixed cost. `decodeLatLng` builds the objects from `decodeFlat` from 256 characters (0.87 at 1,000 points, 0.89 on the real-world lines).
- Browsers (`src/browser.js`): lines from 100 points encode through `TextDecoder('latin1')`, and from 512 in Firefox. Chrome is the other way around from Deno: the UTF-8 decoder was 5 to 6% slower from 10,000 points up. Until 0.1.10 every browser switched at 512, because starting earlier made Chrome's real-world lines 13% slower in a benchmark that never read the strings it built. Once a string is read (sent, stored, compared), the `+=` one has to be flattened first, and then `TextDecoder` was faster from 16 points in Chrome 156 and WebKit (3 times in WebKit). At 100 points Chrome took 0.45 of the time and WebKit 0.19, and nothing got slower: a switch at 16 cost Chrome 4 to 5% at 10,000 points in a process that had encoded short lines first. Firefox 159 was slower below 40 points, and its real-world lines were 3 to 27% slower with any switch from 16 to 100 points, so it keeps 512. See [what changed in 0.1.10](#what-changed-in-0110). Decoding stays on the core's `charCodeAt` loop, because `encodeInto` made it slower in Chrome.
- Cloudflare Workers (the `workerd` condition, `src/deno.js`): the Deno entry, since it uses nothing Deno-only. Wrangler picked `src/browser.js` before this condition existed, and the Deno entry decoded faster than that in every run I did in workerd. It keeps the 512-point switch for encoding: starting at 16 made the real-world lines 6% slower there. `decodeLatLng` keeps the tuples there too, since the `decodeFlat` route wasn't measured in workerd. See [Workers](#cloudflare-workers).
- Everything else (`src/web.js`): the core alone. It uses no Node, Bun or Deno globals.

## Module formats and tools

The package is ESM, with a CommonJS build in `dist/` for whatever can't load ESM with `require()`. The root export's conditions, in the order they're checked:

| Condition | File | Who matches it |
|---|---|---|
| `workerd` | `src/deno.js` | Cloudflare Workers (wrangler) |
| `react-native` | `src/web.js` | Metro on iOS and Android. The Node entry's `node:buffer` doesn't exist there |
| `browser` | `src/browser.js`, or `dist/web.cjs` for `require` | Bundlers for the web, Jest's jsdom environment, Metro on web |
| `bun` | `src/bun.js` | Bun, for `import` and `require()` |
| `module-sync` | `src/node.js` | Node 22.12 and newer, for `import` and `require()` |
| `require` | `dist/node.cjs` | Node 22.0 to 22.11, Jest, Deno's `createRequire`, Yarn PnP |
| `deno`, `node`, `default` | `src/deno.js`, `src/node.js`, `src/web.js` | |

Inside `browser`, `module-sync` and `module` come before `require`, so webpack and esbuild keep bundling `src/browser.js` for `require()` as they did before 0.1.5, and only tools that can't load ESM there (Jest) get `dist/web.cjs`. That's `web.cjs` and not a browser CommonJS build because Jest's jsdom environment has no `TextEncoder` global. Every subpath has the same `bun` and `module-sync` conditions ahead of its `require`, and `/wasm` has a CommonJS build (`dist/wasm.cjs`) too.

So on Node 22.12 and newer, in Bun and in Electron's main process, `require()` and `import` load the same files, and there's one `PolylineError` class for every subpath. Where `require()` gets `dist/` instead, each subpath is its own bundle with its own copy of the class, so check `err.name === 'PolylineError'` or `err.code` there.

Node 22.12.x prints `ExperimentalWarning: CommonJS module ... is loading ES Module ... using require()` once when you `require()` polytini, because that's the version where `require()` of ESM stopped needing a flag. 22.13 and newer don't print it. The code works the same either way; update Node or pass `--disable-warning=ExperimentalWarning` to hide it.

For tools that ignore `exports`, the package has `main` (`dist/node.cjs`), `module` (`src/web.js`), `browser` (`src/browser.js`) and `react-native` (`src/web.js`) fields, and a folder per subpath with its own `package.json` (`turf/package.json` and so on, written by `scripts/build.js`). That's what Parcel's defaults, TypeScript's `node10` resolution and React Native before 0.79 read.

`dist/polytini.iife.js` is the browser entry as one minified script that sets a global `polytini` (5,382 bytes, 2,480 gzipped). See [CDNs](#cdns) for how to load it.

`node test/tools/matrix.mjs` packs the package, installs the tarball and checks what each tool picks and that the result runs. CI runs the `--quick` part (Jest, Parcel, Metro, TypeScript, Node itself and the IIFE). From the full run on 27 November 2026, 0.1.4 against 0.1.5:

| Check | 0.1.4 | 0.1.5 |
|---|---|---|
| Jest 30.5 CommonJS, node environment | `dist/node.cjs` | `dist/node.cjs` |
| Jest CommonJS, jsdom environment | fails: gets `src/browser.js` (ESM) | `dist/web.cjs` |
| Jest CommonJS, `require('/wasm')` | fails: ESM only | `dist/wasm.cjs` |
| Jest ESM, Vitest 4.1 (node and jsdom) | ok | ok |
| webpack 5.113 web, node, web `require()`, `/wasm` | ok | ok, the same files |
| Rollup 4.68 with node-resolve, esbuild (browser, node, neutral), Vite 8.4 | ok | ok, the same files |
| Parcel 2.16 defaults | fails: ignores `exports`, can't find `/turf` | `src/browser.js` |
| Metro 0.84, iOS and Android, `import` | `src/web.js` | `src/web.js` |
| Metro, iOS and Android, `require()` | fails: `dist/node.cjs` imports `node:buffer` | `src/web.js` |
| Metro without package exports (React Native before 0.79) | fails: same | `src/web.js` |
| Metro on web, `import` / `require()` | `src/browser.js` | `src/browser.js` / `dist/web.cjs` |
| TypeScript `node10`, 5.9 and 6.0 | fails on subpaths | ok (TypeScript 7 removed `node10`) |
| TypeScript `node16`, a CommonJS file that imports `/wasm` | fails: no CommonJS types for `/wasm` | ok on 5.9, 6.0 and 7 |
| TypeScript `bundler`, 5.9, 6.0 and 7 | ok | ok |
| TypeScript `classic` | fails | fails (removed in TypeScript 6; can't be fixed) |
| Node 22.0 and 22.11, `require()` | `dist/node.cjs`; `/wasm` throws `ERR_REQUIRE_ESM` | `dist/node.cjs`; `/wasm` works |
| Node 22.12 to 26, `require()` | `dist/node.cjs`, two `PolylineError` classes | `src/node.js`, one class |
| Bun 1.4.3, `require()` | `dist/node.cjs`, two classes | `src/bun.js`, one class |
| Electron 45.5 main process | `dist/node.cjs`, two classes | `src/node.js`, one class |
| Deno 2.5 `createRequire` | `dist/node.cjs` | `dist/node.cjs` |
| `test/smoke.js`: npm, pnpm, Yarn 4 PnP, Yarn 1, Bun, Deno | 6 of 6 | 6 of 6 |

React Native is checked with Metro's resolver, not on a device. Hermes has no WebAssembly, so `/wasm` can't run there.

## CDNs

Without a bundler, import it from a CDN that serves ESM:

```html
<script type="module">
  import { encode, decode } from 'https://esm.sh/@duoquote/polytini@0.1.5';
  // or https://cdn.jsdelivr.net/npm/@duoquote/polytini@0.1.5/+esm
  // or https://unpkg.com/@duoquote/polytini@0.1.5?module
</script>
```

On jsDelivr, keep the `/+esm`. The bare URL (`https://cdn.jsdelivr.net/npm/@duoquote/polytini@0.1.5`) serves `src/browser.js` as is, and its relative imports don't resolve from a URL without a trailing slash, so `import` fails. Subpaths work the same way: `https://esm.sh/@duoquote/polytini@0.1.5/wasm`, `https://cdn.jsdelivr.net/npm/@duoquote/polytini@0.1.5/wasm/+esm`, or the file itself from unpkg, `https://unpkg.com/@duoquote/polytini@0.1.5/src/wasm.js`.

For a plain `<script>` tag, use the IIFE build. It sets a global `polytini` with the browser entry's functions (`dist/polytini-lite.iife.js` sets the same global with `/lite`'s two):

```html
<script src="https://cdn.jsdelivr.net/npm/@duoquote/polytini@0.1.5/dist/polytini.iife.js"></script>
<script>
  polytini.decode('_p~iF~ps|U_ulLnnqC_mqNvxq`@'); // [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]
</script>
```

`node test/tools/matrix.mjs --cdn <version>` imports each of these URLs in headless Chrome and checks the results.

## WASM

There's an opt-in WebAssembly build: a hand-written WAT module that assembles to 1,242 bytes, and since 0.1.5 a second one of 1,039 bytes that uses JS String Builtins (below). Since 0.1.12 both encode with WebAssembly SIMD, so engines without it get the JS core instead (see [Without SIMD](#without-simd)). Both are inlined as hex (since 0.1.6; base64 before) so they load the same way in browsers, bundlers, Node, Bun and Deno. Nothing loads them unless you import `/wasm`:

```js
import { init, decodeFlat, decodeMany, encodeMany } from '@duoquote/polytini/wasm';

await init();                                   // once; initSync() also works
decodeFlat(str);                                // Float64Array, like the main entry
const { coords, starts } = decodeMany(lines);   // every line in one call, deck.gl's binary layout
encodeMany(listOfLines);                        // string[]
```

It has the main entry's whole API, plus `decodeMany` and `encodeMany`. Where it helps:

- typed arrays on long lines (`decodeFlat`, `encodeFlat` from about 1,000 points), and on V8 at every length (see [JS String Builtins](#js-string-builtins))
- many lines in one call (`decodeMany`), where the cost of calling into WASM is paid once instead of per line

Where it doesn't, it hands the call to the JavaScript core, because that measured faster on every runtime: decoding to `[lat, lng]` arrays (building the arrays is most of the work, and reading the numbers back out of WASM memory only added to it) and, where the string builtins aren't used, lines under about 30 points (calling in and moving the data costs more than the work). The exception is `encode` and `encodeFlat` on Bun, where the core's `+=` strings are slow once read: since 0.1.10 they go through the module at every length after `init()`, 0.24 to 0.27 of the time at 10 and 20 points. `encodeFlat` on Bun also copies a plain array in its own loop instead of `Float64Array.prototype.set`, which is slow from a plain array there (0.28 to 0.46 of the time).

What made the difference, from profiling each step on Node, Bun and Deno:

- The encoder works in 32-bit integers with the same 2^29 limit and rounding as the JS fast path, with no function call per character. The WASM loop alone went from 8.2 to 5.2 ns per point on Node.
- Strings go in with `TextEncoder.encodeInto` as one byte per character, which removed a branch per character.
- One instance and one memory for the whole program. The memory grows to fit the biggest call and stays.
- Deno has a global `Buffer` whose `latin1Slice` is a JavaScript polyfill; reading strings out through it made encoding twice as slow there, so the glue uses `TextDecoder` on Deno.
- Batch calls: `decodeMany` and `encodeMany` cross into WASM once for any number of lines.

In the benchmark, WASM's speed divided by the JS entry's for the same call, in the same run (above 1.00 means WASM was faster), before these changes (26 November) and after (27 November):

| | Bun 1.4.3 | Node 24 | Deno 2.5 | Chrome 157 |
|---|--:|--:|--:|--:|
| `decodeFlat`, 1,000 points | 0.91 to 1.01 | 0.87 to 0.78 | 0.55 to 0.93 | 1.09 to 1.24 |
| `decodeFlat`, 100,000 points | 1.05 to 1.14 | 1.08 to 1.02 | 0.47 to 1.16 | 1.51 to 1.28 |
| `encodeFlat`, 1,000 points | 0.64 to 0.93 | 0.99 to 1.41 | 0.43 to 1.25 | 0.88 to 1.19 |
| `encodeFlat`, 100,000 points | 0.56 to 0.66 | 0.88 to 1.29 | 0.35 to 0.96 | 1.03 to 1.02 |
| `encode` (tuples), 1,000 points | 0.59 to 0.88 | 0.92 to 1.23 | 0.44 to 1.01 | 0.77 to 0.95 |

And the batch calls, on the 1000 real-world lines, against the JS way to get the same output:

| | Bun 1.4.3 | Node 24 | Deno 2.5 | Chrome 157 |
|---|--:|--:|--:|--:|
| `decodeMany` vs deck.gl `binaryPaths` (JS) | 1.36 | 1.70 | 2.70 | 0.93 |
| `encodeMany` vs `encode` per line | 0.61 | 0.79 | 0.79 | 0.75 |

Cells moved about 30% between rounds, so read the small differences as even. The clear results: the biggest gains were in Deno, where the old build was 2 to 3 times slower than JS; `decodeMany` is the one call where WASM wins by a lot, except in Chrome; and `encodeMany` loses everywhere, because making one string per line is the expensive part and it doesn't get cheaper in a batch. The full tables are in the benchmark's [results](https://github.com/Duoquote/polyline-benchmark/blob/main/docs/results.md).

### JS String Builtins

Since 0.1.5, `init()` also compiles `wasm/polytini-strings.wat` with `{ builtins: ['js-string'] }`. It has the same decode and encode loops, but strings go in and out as JS strings: decode copies the string once into a Wasm GC `i16` array with `intoCharCodeArray`, and encode writes characters into that array and makes the string with `fromCharCodeArray`. Nothing goes through `TextEncoder`, `latin1Slice` or `TextDecoder`, which is most of the cost of a short call.

Where it's used:

- Only on V8: Chrome 130 and newer, Node 22.19+ and 24+, Deno. Bun has the builtins too, but decoding was 4 to 7% slower there with them, and Firefox and Safari haven't been measured, so they keep the other module. So do Node 22.12 to 22.18, where the builtins need a flag, and Cloudflare Workers, which compile an imported `.wasm` without them. `init(module)` never tries it.
- `decodeFlat` at every length. The 128-character cutoff to the JS core is gone there, because this was faster than the JS core from 10 points up.
- `encode` and `encodeFlat` below 64 points on Node 24 and 26, below 256 in Chrome and Deno, and at every length on Node 22. Above that, one `latin1Slice` or `TextDecoder` call makes the string faster than `fromCharCodeArray`. `encodeMany` takes the same cutoff on the average line length.
- `decodeMany` in Chrome, Deno and Node 22, one call per line. On Node 24 and 26 that was 4 to 8% slower than the other module's one call over the joined lines, so it stays there, except for batches whose lines average under 300 characters: those take the builtins too since 0.1.10, 0.64 to 0.70 of the time for 1,000 lines of 20 points and 200 of 100.

Detection is one compile with the option: an engine without the builtins ignores it, the `wasm:js-string` imports are then missing, and instantiating throws. The test suite runs every check on both modules, and on which one each runtime gets.

0.1.5's `/wasm` against 0.1.4's, time per call, new divided by old. Paired runs with `bench/ab.js` from the research repo: 10 rounds of fresh processes (a fresh Chrome context for Chrome), pinned to 4 cores at high priority, fastest of 40 samples. "same" means the 95% interval included 1.00. A against itself gave 0.93 to 1.09 per cell. The Node 24 and 26 `encode` rows are from a second run after the builtins path for `encode` got its own function, which took `encode` at 100 points from 1.02 to 1.03 down to 1.00 to 1.01:

| | Node 22 | Node 24 | Node 26 | Bun 1.4.3 | Deno 2.5 | Chrome 156 |
|---|--:|--:|--:|--:|--:|--:|
| `decodeFlat`, 10 points | same | 0.88 | 0.89 | same | 0.88 | 0.91 |
| `decodeFlat`, 100 points | same | 0.86 | 0.76 | same | 0.75 | 0.74 |
| `decodeFlat`, real-world lines | same | same | same | 1.03 | same | 0.80 |
| `decodeFlat`, 100,000 points | same | 1.03 | same | 1.03 | 1.03 | 0.82 |
| `decodeMany`, real-world lines | same | 1.04 | same | 1.03 | same | 0.87 |
| `encode`, 10 points | 0.36 | 0.31 | 0.35 | same | 0.45 | 0.48 |
| `encode`, 100 points | 0.81 | same | 1.01 | same | 0.67 | 0.84 |
| `encode`, real-world lines | same | same | same | same | same | 0.94 |
| `encode`, 10,000 points | same | same | same | 1.01 | same | same |
| `encodeFlat`, 100,000 points | 0.89 | same | same | same | same | same |
| `encodeMany`, real-world lines | same | same | same | same | same | same |

The 1.03 and 1.04 cells are the 64-bit sums (see the changelog): the old module added coordinates in 32 bits, which wrapped past 2^31, and real lines get there at precision 8 and up. The fix costs 2 to 4% on long decodes through that module, which is what Bun, and Node 24 and 26 for `decodeMany`, still use. The Node 22 runs were the noisiest, so most of its cells say "same" even where the median moved by 5 to 10%. The research repo has the commands and every round.

What didn't: a Rust version that reads 8 bytes at a time with 64-bit tricks (SWAR) was 2.7 KB and 10 to 40% slower than the byte loop. Each value starts where the last one ended, and typical GPS values are 1 to 3 characters, so a byte loop with a well-predicted branch is already about 3 cycles per character. SIMD runs into the same chain when decoding, so the decoder is still a byte loop. Encoding has no such chain until the characters are written: since 0.1.12 the modules scale, range-check, round, subtract and zigzag both coordinates of a point in one 128-bit SIMD pass (`f64x2` and `i32x4`), and the main module writes a 1- or 2-character value with one 16-bit store.

### Without SIMD

The modules use 128-bit WebAssembly SIMD since 0.1.12. Every current engine has it: Chrome and Node since 2021 (Chrome 91, Node 16.4), Firefox 89, Safari 16.4, Bun, Deno and workerd. Older engines, Safari 15 and 16.0 to 16.3 in particular, can't compile the modules.

There `init()` and `initSync()` still succeed, compile nothing, and every `/wasm` function calls the JS core (`src/core.js`) instead: the same strings, numbers and errors as the main entry, at the core's speed. The same happens where there's no `WebAssembly` at all. The check is `WebAssembly.validate` on a 15-byte module whose one type takes a `v128`, once per `init()`; a compiled `WebAssembly.Module` passed to `init(module)` skips it, because the engine already compiled it. Calls before `init()` behave as before: short lines work, longer ones throw the `'init'` error.

The fallback is 67 bytes gzipped. The test suite runs every codec test against a copy of `/wasm` initialized while `WebAssembly.validate` returns false, and `test/wasm.test.js` checks that nothing is compiled there and that `init(module)` still uses the module. Firefox 159 with `javascript.options.wasm` off (no `WebAssembly` global) gave the main entry's results for every function.

## Cloudflare Workers

`npm run test:workers` packs the package, bundles two Workers with wrangler 4.168.0 and runs them in workerd 1.20261123.1 locally, with no Cloudflare account. One Worker imports only the published entry points, without `nodejs_compat`. The other runs the test files that need no DOM, browser or CLI against the default entry, JSR's default (`src/deno.js`) and `/wasm`. CI runs it on every push.

Workers don't compile WebAssembly from bytes at runtime (`Wasm code generation disallowed by embedder`), so `/wasm`'s inlined bytes can't load there. Import the `.wasm` file instead, which wrangler turns into a compiled `WebAssembly.Module`, and pass it to `init`:

```js
import { init, decodeMany } from '@duoquote/polytini/wasm';
import wasm from '@duoquote/polytini/polytini.wasm';

await init(wasm); // or initSync(wasm) at the top level
```

Without it, `init()` throws a `PolylineError` with code `'init'` that says this. The JSR package doesn't include the `.wasm` file, so use the npm package for `/wasm` on Workers. The other entries work from JSR too: `npx jsr add @duoquote/polytini` installs JSR's npm build, whose default entry is `src/deno.js`.

Speed, from one quick check on my machine, not on Cloudflare's servers: the same calls in Node 25.2.1 (`node` entry) and in workerd (`workerd` entry), each a range over separate runs (3 for Node, 5 for workerd). Workers stop the clock while a request runs, so the workerd numbers are timed from outside: a request making 400 calls minus one making none. Calls per second, higher is faster:

| | Node | workerd |
|---|--:|--:|
| Decode the 1000 real-world lines | 471 to 474 | 259 to 385 |
| Encode the 1000 real-world lines | 356 to 363 | 328 to 360 |
| Decode one 10,000-point line | 7,414 to 8,674 | 4,806 to 8,208 |
| Encode one 10,000-point line | 7,146 to 8,235 | 8,116 to 9,225 |
| `/wasm` `decodeMany`, the 1000 lines | 356 to 372 | 387 to 408 |

Encoding and `/wasm` are about the same as Node. Decoding was close to Node in some runs and up to 1.8 times slower in others, with nothing changed in between; I haven't found out why. It's not in the main benchmark.

## Sending many lines

Encoded polylines are already a compact format, and gzip on top still helps for a big batch. `CompressionStream('gzip')` works in every browser, Node, Bun, Deno and Workers, so neither side needs a library:

```js
import { encode } from '@duoquote/polytini';

const gz = new Blob([JSON.stringify(lines.map((line) => encode(line)))]).stream().pipeThrough(new CompressionStream('gzip'));
await fetch('/routes', { method: 'POST', body: await new Response(gz).blob(), headers: { 'Content-Encoding': 'gzip' } });

// and back
const res = await fetch('/routes.json.gz');
const encoded = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
```

Sizes of the benchmark's inputs in a few forms, raw and with gzip (level 6) and Brotli (level 5):

| | raw | gzip | Brotli |
|---|--:|--:|--:|
| 1000 real-world lines (146,330 points), polylines as a JSON array | 457.9 KB | 311.9 KB | 313.5 KB |
| the same coordinates as JSON numbers | 2,827.8 KB | 688.8 KB | 674.1 KB |
| the same as Float64Array bytes | 2,286.4 KB | 1,050.9 KB | 706.9 KB |
| the same as Int32 deltas at 1e5 | 1,143.2 KB | 389.5 KB | 362.3 KB |
| one 10,000-point track, polyline | 26.6 KB | 12.7 KB | 12.2 KB |
| the same as Int32 deltas at 1e5 | 78.1 KB | 14.4 KB | 13.3 KB |

So gzipped polylines are the smallest of these, smaller even than the binary forms with Brotli. Brotli gains almost nothing over gzip on polylines, and `CompressionStream` only has it on Node, Bun and Workers (not in Chrome 156 or Deno 2.5), so gzip is the one to use. If a server already compresses its responses, sending the polylines as they are gets the same result.

## Size

What a bundle gets depends on what it imports, so the first rows are imports. Minified and gzipped with esbuild and zlib level 9, from `node scripts/size.js`, which CI also runs with a budget per row. A browser bundler resolves the bare import to `src/browser.js`; `/web` is the core alone.

| import | minified | gzipped |
|---|--:|--:|
| `import { decode }` | 2002 B | 1114 B |
| `import { encode }` | 3172 B | 1475 B |
| `import { decode, encode }` | 4413 B | 1995 B |
| `import { decodeLatLng }` | 2152 B | 1190 B |
| `import { toGeoJSON }` | 2148 B | 1188 B |
| `/web`, `import { encode }` | 2230 B | 1214 B |
| `/web`, `import { decode, encode }` | 3471 B | 1734 B |
| `/lite`, `import { decode }` | 478 B | 297 B |
| `/lite`, `import { encode }` | 505 B | 349 B |
| `/lite`, `import { decode, encode }` | 937 B | 508 B |
| `/flexible`, `import { decode }` | 2340 B | 1166 B |
| `/flexible`, `import { encode }` | 2037 B | 1208 B |
| `/flexible`, `import { decode, encode }` | 4068 B | 1978 B |
| `/esri`, `import { decode }` | 3700 B | 1765 B |
| `/esri`, `import { encode }` | 1847 B | 1047 B |
| `/esri`, `import { decode, encode }` | 5316 B | 2504 B |
| `/bing`, `import { decode }` | 1447 B | 915 B |
| `/bing`, `import { encode }` | 1598 B | 969 B |
| `/bing`, `import { decode, encode }` | 2782 B | 1522 B |

Whole entries, every export:

| entry | minified | gzipped |
|---|--:|--:|
| default / web | 4604 B | 2096 B |
| browser (the "browser" condition) | 5576 B | 2358 B |
| node | 6194 B | 2839 B |
| bun | 6194 B | 2839 B |
| deno | 6854 B | 2756 B |
| wasm (JS glue + both inlined modules) | 15898 B | 5971 B |
| leaflet | 3977 B | 1949 B |
| turf | 4745 B | 2201 B |
| presets | 818 B | 284 B |
| flexible | 4331 B | 2116 B |
| esri | 5393 B | 2535 B |
| bing | 2930 B | 1555 B |
| stream | 8378 B | 3699 B |
| stream, PolylineDecoder only | 3439 B | 1772 B |
| google | 3955 B | 1953 B |
| openlayers | 1983 B | 1057 B |
| maplibre | 3069 B | 1584 B |
| mapbox | 3065 B | 1586 B |
| deckgl | 4180 B | 2018 B |
| detect | 9777 B | 4242 B |
| detect/land | 2382 B | 1713 B |
| detect/esri | 4298 B | 2072 B |
| detect/bing | 1781 B | 1105 B |
| detect/all | 15582 B | 6299 B |
| cli (what `-e google` loads) | 18706 B | 7917 B |
| cli, with every encoding | 39432 B | 15688 B |

The same imports with Rollup (node-resolve, commonjs, terser) and webpack 5 in production mode, gzipped, `import * as m` for every export (which also keeps the namespace object). From polyline-benchmark's `bench/size.js` on the 0.1.10 tarball, whose esbuild build keeps what it imports in a global, so its column is a little bigger than the one above:

| import | esbuild | Rollup | webpack |
|---|--:|--:|--:|
| `import { decode }` | 1113 B | 1069 B | 1087 B |
| `import { encode }` | 1485 B | 1483 B | 1538 B |
| `import { decode, encode }` | 2000 B | 1983 B | 2067 B |
| every export | 2381 B | 2406 B | 2517 B |
| `/web`, `import { encode }` | 1228 B | 1167 B | 1209 B |
| `/web`, `import { decode, encode }` | 1743 B | 1685 B | 1737 B |
| `/web`, every export | 2116 B | 2082 B | 2199 B |
| `/lite`, `import { decode }` | 295 B | 298 B | 296 B |
| `/lite`, `import { encode }` | 349 B | 352 B | 349 B |
| `/lite`, `import { decode, encode }` | 503 B | 512 B | 509 B |

The main entry is still bigger than most polyline libraries. The small ES module ones are 230 to 340 bytes gzipped for decode or encode alone and 420 to 500 for both. The extra goes into strict-mode errors with an index, the exact slow path (precision 7 and up, huge values, `strict: false`, objects, other dimensions), both orders and the options, plus a fast loop next to each slow one. In a decode-only bundle the exact decoder is about 30% of the gzipped bytes and the options about 25%. The browser entry's `encode` adds about 260 bytes over `/web` for its TextDecoder path and the Firefox check; import `@duoquote/polytini/web` if you'd rather have the smaller one. The WASM entry is the biggest because it carries both modules and the JS core it hands `[lat, lng]` decoding and anything unusual to.

`/lite` is the other end: the fast loops alone, with a precision number from 0 to 6 and plain errors, at 295 bytes for decode and 503 for both, built the way the benchmark repo builds every library. That's a quarter of the default entry, and 12 to 79 bytes more than the small single-purpose libraries for both. The extra is the checks for truncated strings, invalid characters and values too big for its 32-bit math, and the shape of the default entry's loops, which is what keeps it as fast as the default entry in the browser and faster than those libraries. Smaller versions measured slower. Pick it for browser bundles; on a server the main entry is faster on long lines. [api.md](api.md#smaller-lite) has the numbers, what each check costs and what lite leaves out.

### What 0.1.6 changed

Gzipped, esbuild, from `node scripts/size.js` on each version:

| | 0.1.5 | 0.1.6 |
|---|--:|--:|
| `import { decode }` | 1164 B | 1065 B |
| `import { encode }` | 1507 B | 1435 B |
| `import { decode, encode }` | 2045 B | 1898 B |
| `import { decodeLatLng }` | 1240 B | 1140 B |
| `/web`, `import { decode, encode }` | 1770 B | 1692 B |
| node, every export | 2621 B | 2607 B |
| browser, every export | 2262 B | 2205 B |
| `/web`, every export | 1984 B | 1992 B |
| wasm, every export | 5879 B | 5585 B |

Rollup and webpack, 0.1.5 to 0.1.6: `decode` 1046 to 1021 and 1134 to 1056, `encode` 1438 to 1433 and 1515 to 1508, both 1897 to 1907 and 2058 to 1967, every export 2297 to 2287 and 2408 to 2419.

- `decode` and `decodeFlat` have their own fast loops, so decoding to arrays doesn't bring the Float64Array path. Both loops take the same parameters, declare their variables in the same order and use nothing from outside, so esbuild and terser name them alike and gzip finds the second in the first. A bundle with every export still grows by about 10 to 30 bytes for the second loop; that's the one place 0.1.6 is bigger.
- The decoders for Deno and Workers share the core's decode wrappers, which take the fast loop as a parameter. Encoding keeps one wrapper per entry: sharing it made the browser entry's `encodeFlat` 6% slower in Chrome, because the shared call site saw two loops.
- `src/text.js` creates its `TextEncoder`, `TextDecoder` and scratch buffer with `/* @__PURE__ */`, so a browser `encode` bundle drops the `TextEncoder` it never used. An unused `2 ** 29` is a plain number now, which esbuild can drop.
- `/wasm` inlines its two modules as hex instead of base64. Two characters per byte keep the same bytes as the same text, so gzip finds what the two modules share: 1,018 against 1,320 bytes gzipped for both.

Tried and dropped:

- A Node entry that bundlers can split. `src/node.js` makes its functions with one `fast(Buffer)` call, so a Node bundle gets all four whatever it imports: 2,560 bytes gzipped for `decode` alone. With `src/fast.js` as module-level functions it was 1,507, but decoding long lines got 2 to 3% slower on Node 24 (paired, 0 or 1 rounds of 10 faster: the real-world lines 1.030, 10,000 points 1.015 to 1.027). The factory measured the same as 0.1.4, so it stays.
- Short property names on the shared options object: 9 bytes, but it touches every entry.
- A table of error messages keyed by code: bigger, since each message appears once per bundle.
- Checking `dimensions` through the precision table: 15 bytes, but a BigInt there would throw a TypeError instead of a `PolylineError`.

## Speed

The best-at-what table is in the [README](../README.md#best-at-what). Every table, chart and round, for every runtime, is in the [benchmark repo](https://github.com/Duoquote/polyline-benchmark/blob/main/docs/results.md).

## What changed in 0.1.12

Four changes from an outside AI agent's exploration branch, each checked against 0.1.11 with a differential run and paired benchmarks in Chrome, Firefox, WebKit, Node, Bun and Deno before it shipped. The output is the same as 0.1.11's. The [changelog](../CHANGELOG.md#0112) has the tables; the short version:

- The fast encode loops check `x * x + y * y < 2.88e17` instead of four comparisons. `encode` took 0.75 to 0.95 of the time on Node, 0.80 to 0.95 on Deno and 0.94 to 0.98 on Bun from 100 points up, 0.89 to 0.97 in Chrome and 0.92 to 0.95 in Firefox, and WebKit was 0.91 to 0.94 from 100 to 10,000 points and the same on short lines and the real-world ones.
- `decodeFlat` reads the string once instead of twice, into a reused scratch buffer. In the browser entry it took 0.76 to 0.89 of the time in Chrome from 50 points up, 0.72 to 0.88 in Firefox and 0.72 to 0.82 in WebKit at every length. On Node, Bun and Deno only lines under 64 characters use that loop: 0.84 to 0.95 at 10 points, and the same on Node 24. The copy out of the scratch buffer is a loop for short lines and `set()` for long ones, because `slice()` made short lines 1.13 to 2.2 times slower in Firefox and WebKit.
- `/wasm` encodes with 128-bit SIMD and decodes with a sentinel instead of a bounds check: `encode` 0.42 to 0.85 of the time from 100 points up, `decodeFlat` and `decodeMany` 0.68 to 0.91 from 100 points up. Engines without SIMD get the JS core ([Without SIMD](#without-simd)).
- `/detect/land` is 1,713 bytes gzipped instead of 2,067.

## What changed in 0.1.10

Four changes from the research repo's bit-tricks and path-picking studies, each measured against 0.1.9 in paired runs before it shipped: the encode loops' rounding, the browser entry's `TextDecoder` switch, `decodeLatLng` through `decodeFlat` on Bun, Node 22 and Deno, and three `/wasm` paths on Bun and Node 24 and 26. The output is the same as 0.1.9's. The [changelog](../CHANGELOG.md#0110) has the tables for every runtime and browser; the short version:

- `encode` and `encodeFlat` on 100 points and more took 0.77 to 0.92 of the time on Node 22 to 26, Bun and Deno, and about the same on 10 points and the real-world lines (0.90 to 0.99).
- The browser entry at 100 to 500 points: Chrome 0.39 to 0.46, WebKit 0.17 to 0.19, Firefox 0.92 to 1.00 (rounding only, since Firefox keeps the 512-point switch). The real-world lines: 0.85, 0.55 and 0.97.
- `decodeLatLng` on Bun 0.56 to 0.80 at every length, on Node 22 and Deno 0.82 to 0.93 on long lines and the real-world ones.
- `/wasm` on Bun: short `encode` calls 0.24 to 0.27, `encodeFlat` from plain arrays 0.28 to 0.46. `decodeMany` on batches of short lines on Node 24 and 26: 0.64 to 0.70.

Every result of each experiment, the ones that didn't ship included, is in `rel0110/results` in the research repo.

## What changed after 0.1.3

The benchmark repo's numbers moved about 30% between rounds when I measured these, so they come from `bench/ab.js` instead: the old and the new code on the same inputs, in alternating fresh processes pinned to 4 cores, 10 or 12 rounds, with a 95% confidence interval. A against itself gave about ±2 to 3% that way. Time per call, new divided by old, so 0.70 is 30% faster. "same" means the interval included 1.00. Every call passes the precision, like the benchmark does.

| | Node 22 | Node 24 | Node 26 | Bun 1.4.3 | Deno 2.5 | Chrome 157 |
|---|--:|--:|--:|--:|--:|--:|
| decode, 10 points | 0.70 | 0.82 | 0.84 | same | 0.87 | 0.83 |
| decode, 100 points | 0.89 | 0.91 | 0.89 | 0.94 | same | same |
| decode, 1,000 points | 0.90 | same | 0.85 | 0.92 | | |
| decode, real-world lines | same | same | 0.85 | 0.95 | same | same |
| encode, 10 points | 0.67 | 0.83 | 0.88 | same | 0.92 | 0.91 |
| encode, 100 points | | | | | 0.56 | |
| encode, 1,000 points | | | | | 0.88 | same |
| encode, real-world lines | same | same | same | same | 0.93 | same |

Three changes are behind it:

- `10 ** precision` was computed on every call that passes a precision or an options object, which took about 18 ns on Node 24 and 26 and 58 ns on Node 22. A plain `decode(str)` never computed it, and didn't change. The benchmark passes the precision to every library, so it's what the tables there show. That's 10 to 30% of a 10-point line, and it was most of the gap to `@mapbox/polyline` on short lines. At 10 points polytini went from 15% behind it to 16 to 22% ahead on Node 22, and from 22% behind to 5 to 8% behind on Node 24 and 26. It's a table of 16 numbers now. Bun never cared.
- The `Buffer` decoder copies the string with `utf8Write` instead of `ucs2Write`. `ucs2Write` took 0.24 to 0.45 ns per character on Node 22 and 26, `utf8Write` 0.04, and the count pass reads 4 characters per step instead of 2. A character outside ASCII makes the byte count differ from the length, and that string goes to the slow path, so strict mode is the same.
- Deno's `TextDecoder` label and switch point, described above.

What I tried and dropped, with the same harness:

- Appending with `push` on short lines: 3 to 5% faster at 10 points, but 8 to 26% slower from 100 points up in the portable core, on V8, Bun and Chrome. Doing it only under 64 characters still cost Chrome 11 to 14% at 100 and 1,000 points.
- A branch-free writer for 1 and 2 character values in the byte encoders: 26 to 34% faster on the real-world lines on Node and Bun, and 7 to 29% slower on the GPS tracks. Same trade as in the decoder, so the branch stays.
- One string concatenation per point instead of two in the core's encoder: 4 to 33% slower on Node 24.
- `TextEncoder.encodeInto` for the Node decoder's copy: even with `utf8Write` except 4 to 9% slower at 40 points.
- The core's loop for longer strings on Bun (256 or 1,024 characters instead of 64): 4 to 6% faster at 40 and 100 points, 2 to 9% slower on the real-world lines.
- Counting 4 characters per step in the Deno decoder too: about 5% faster in a noisy run, but 62 bytes, which puts the entry over its budget.
- `String.fromCharCode.apply` to make the string: 2 to 40 times slower than `latin1Slice` or `TextDecoder` from 100 characters up.

Not done yet: `/wasm` on Deno still reads strings out with `TextDecoder('latin1')`. The UTF-8 one made `encode` and `encodeFlat` 7 to 31% faster there, but it's 10 bytes and the entry is at its budget.
