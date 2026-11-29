// Benchmarks polytini's Esri compressed geometry and Bing Maps point
// compression codecs (src/esri.js, src/bing.js) against the other
// implementations, on the same inputs.
//
//   node --expose-gc bench/formats.js --format esri|bing [--time 1000] [--rounds 3] [--only polytini]
//   bun bench/formats.js --format bing
//   deno run -A --v8-flags=--expose-gc bench/formats.js --format esri
//
// Inputs are the GPS-like tracks of the polyline-benchmark repo
// (test/bench-fixtures.js) and its 1000 real-world lines, at precision 5.
// For Esri they're [lng, lat] in degrees, encoded with the factor ArcGIS
// services pick for them (about 1.8e7 here); for Bing, [lat, lng].
//
// The others:
// - Esri: @esri/arcgis-rest-routing's decompressGeometry, the decoder of
//   Esri's REST JS library (the classic form only; no encoder there).
// - Bing: bing-point-encoder, and the JavaScript encoder from Microsoft's
//   Point Compression Algorithm page. Both drop repeated points (they write
//   nothing for a value of 0), so their encode output is checked against
//   polytini's for the line without them.
//
// Each library runs in its own child process, so the JIT and GC state one
// leaves behind can't change the numbers of the other. Prints million
// points per second, the median of the rounds. Higher is better.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { Bench } = await import('tinybench');
const { benchFixtures } = await import(new URL('../test/bench-fixtures.js', import.meta.url).href);

const args = globalThis.Deno ? Deno.args : process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i == -1 ? fallback : args[i + 1];
};
const format = opt('format', 'esri');
const time = Number(opt('time', 1000));
const rounds = Number(opt('rounds', 3));
const only = opt('only', '');
const worker = opt('worker', null);

// Each timed call handles at least this many points, so short lines are not
// dominated by timer overhead.
const MIN_POINTS_PER_CALL = 20_000;

const src = (f) => import(new URL(`../src/${f}.js`, import.meta.url).href);

// Microsoft's sample, as published (see test/bing.test.js).
function msEncode(points) {
  var latitude = 0;
  var longitude = 0;
  var result = [];
  for (var point in points) {
    var newLatitude = Math.round(points[point][0] * 100000);
    var newLongitude = Math.round(points[point][1] * 100000);
    var dy = newLatitude - latitude;
    var dx = newLongitude - longitude;
    latitude = newLatitude;
    longitude = newLongitude;
    dy = (dy << 1) ^ (dy >> 31);
    dx = (dx << 1) ^ (dx >> 31);
    var index = ((dy + dx) * (dy + dx + 1)) / 2 + dy;
    while (index > 0) {
      var rem = index & 31;
      index = (index - rem) / 32;
      if (index > 0) rem += 32;
      result.push('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'[rem]);
    }
  }
  return result.join('');
}

// Per format: how to make the inputs, and per library a decode and an
// encode (either can be missing), each returning something to check.
const FORMATS = {
  esri: {
    points: (line) => line.map(([lat, lng]) => [lng, lat]),
    encode: (E, pts) => E.encode(pts),
    libraries: {
      polytini: { load: () => src('esri'), decode: (E, s) => E.decode(s).paths[0], encode: (E, pts) => E.encode(pts) },
      '@esri/arcgis-rest-routing': { load: () => import('@esri/arcgis-rest-routing'), decode: (R, s) => R.decompressGeometry(s).paths[0] },
    },
  },
  bing: {
    points: (line) => line,
    encode: (B, pts) => B.encode(pts),
    libraries: {
      polytini: { load: () => src('bing'), decode: (B, s) => B.decode(s), encode: (B, pts) => B.encode(pts) },
      'bing-point-encoder': {
        load: async () => (await import('bing-point-encoder')).default,
        decode: (L, s) => L.decode(s),
        encode: (L, pts) => L.encode(pts),
        // It takes [lng, lat], like GeoJSON.
        input: (pts) => pts.map(([a, b]) => [b, a]),
        dropsRepeats: true,
      },
      "Microsoft's sample": { load: async () => ({}), encode: (_, pts) => msEncode(pts), dropsRepeats: true },
    },
  },
};

async function benchmark(name) {
  const F = FORMATS[format], spec = F.libraries[name], lib = await spec.load(), ours = await F.libraries.polytini.load();
  const collectGarbage = globalThis.gc ?? (globalThis.Bun ? () => globalThis.Bun.gc(true) : () => {});
  let sink = 0;
  const results = [];
  for (const f of benchFixtures(5).filter((f) => f.name != '100,000 pts')) {
    const lines = f.coords.map(F.points), encoded = lines.map((pts) => F.encode(ours, pts));
    for (const op of ['decode', 'encode']) {
      if (!spec[op]) continue;
      const inputs = op == 'encode' ? lines.map(spec.input ?? ((x) => x)) : encoded;
      const fn = (x) => spec[op](lib, x).length;
      // A wrong answer makes the numbers meaningless, so check once first.
      inputs.forEach((input, i) => {
        const out = spec[op](lib, input);
        const repeat = (p, j, a) => j && Math.round(p[0] * 1e5) == Math.round(a[j - 1][0] * 1e5) && Math.round(p[1] * 1e5) == Math.round(a[j - 1][1] * 1e5);
        const want = op == 'encode' ? F.encode(ours, spec.dropsRepeats ? lines[i].filter((p, j, a) => !repeat(p, j, a)) : lines[i]) : null;
        const good = op == 'encode' ? out === want : out.length === lines[i].length;
        if (!good) throw new Error(`${name} ${op} gives a wrong result on ${f.name}, line ${i}`);
      });
      const reps = Math.max(1, Math.ceil(MIN_POINTS_PER_CALL / f.points));
      const bench = new Bench({ time, warmupTime: Math.min(250, time), throws: true });
      bench.add(name, () => {
        for (let r = 0; r < reps; r++) for (let i = 0; i < inputs.length; i++) sink += fn(inputs[i]);
      });
      collectGarbage();
      await bench.run();
      const { latency } = bench.tasks[0].result;
      results.push({ op, fixture: f.name, lib: name, mpts: (reps * f.points) / (latency.p50 / 1000) / 1e6 });
    }
  }
  if (sink == 42) console.error('');
  return results;
}

function selfCommand() {
  const script = fileURLToPath(import.meta.url);
  if (globalThis.Deno) return [Deno.execPath(), ['run', '-A', '--v8-flags=--expose-gc', script]];
  if (globalThis.Bun) return [process.execPath, [script]];
  return [process.execPath, [...process.execArgv, script]];
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const fmt = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

async function main() {
  const names = Object.keys(FORMATS[format].libraries).filter((n) => n.includes(only));
  const [cmd, base] = selfCommand();
  const runs = [];
  // Rounds are interleaved, so a slow moment on the machine hits every
  // library a little instead of one a lot.
  for (let round = 1; round <= rounds; round++) {
    for (const name of names) {
      process.stderr.write(`round ${round}/${rounds} ${name} ... `);
      const child = spawnSync(cmd, [...base, '--worker', name, '--format', format, '--time', String(time)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const line = child.stdout?.split('\n').find((l) => l.startsWith('RESULTS '));
      if (child.status !== 0 || !line) throw new Error(`worker for ${name} failed (status ${child.status}):\n${child.stderr}`);
      runs.push(...JSON.parse(line.slice(8)));
      process.stderr.write('done\n');
    }
  }
  const runtime = globalThis.Bun ? `Bun ${Bun.version}` : globalThis.Deno ? `Deno ${Deno.version.deno}` : `Node ${process.version}`;
  const cols = [...new Set(runs.map((r) => r.fixture))];
  const out = [`## ${format}, ${runtime}`, '', `Million points per second, median of ${rounds} rounds of ${time} ms. Higher is better.`];
  for (const op of ['decode', 'encode']) {
    const libs = names.filter((n) => runs.some((r) => r.op == op && r.lib == n));
    if (!libs.length) continue;
    out.push('', `| ${op} | ${cols.join(' | ')} |`, `|---|${cols.map(() => '--:').join('|')}|`);
    for (const name of libs) {
      const cell = (c) => fmt(median(runs.filter((r) => r.op == op && r.fixture == c && r.lib == name).map((r) => r.mpts)));
      out.push(`| ${name} | ${cols.map(cell).join(' | ')} |`);
    }
  }
  console.log(out.join('\n'));
}

if (worker) {
  const results = await benchmark(worker);
  process.stdout.write(`RESULTS ${JSON.stringify(results)}\n`);
} else {
  await main();
}
