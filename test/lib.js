// A very small test harness that runs the same on Node, Bun and Deno.
//   import { test, eq, near, throws, entries } from './lib.js';
//   test('name', async () => { eq(actual, expected) });
// test/run.js imports every test/*.test.js file and runs what they register.
export const tests = [];
export const test = (name, fn) => tests.push({ name, fn });

export class AssertionError extends Error {}
const show = (v) => {
  try {
    const s = JSON.stringify(v, (k, x) => (typeof x == 'number' && !Number.isFinite(x) ? String(x) : ArrayBuffer.isView(x) ? Array.from(x) : x));
    return s && s.length > 200 ? s.slice(0, 200) + '...' : s;
  } catch {
    return String(v);
  }
};
export function ok(cond, message = 'expected true') {
  if (!cond) throw new AssertionError(message);
}
/** Deep equality; numbers must be identical (Object.is, except 0 == -0). */
export function eq(actual, expected, message = '') {
  const same = (a, b) => {
    if (typeof a == 'number' && typeof b == 'number') return a === b || (a !== a && b !== b);
    if (ArrayBuffer.isView(a)) a = Array.from(a);
    if (ArrayBuffer.isView(b)) b = Array.from(b);
    if (Array.isArray(a) && Array.isArray(b)) return a.length == b.length && a.every((x, i) => same(x, b[i]));
    if (a && b && typeof a == 'object' && typeof b == 'object') {
      const ka = Object.keys(a), kb = Object.keys(b);
      return ka.length == kb.length && ka.every((k) => same(a[k], b[k]));
    }
    return a === b;
  };
  if (!same(actual, expected)) throw new AssertionError(`${message ? message + ': ' : ''}got ${show(actual)}, expected ${show(expected)}`);
}
/** Like eq, but numbers may differ by `tol`. */
export function near(actual, expected, tol = 1e-9, message = '') {
  const close = (a, b) => {
    if (typeof a == 'number') return Math.abs(a - b) <= tol || a === b;
    if (ArrayBuffer.isView(a)) a = Array.from(a);
    if (ArrayBuffer.isView(b)) b = Array.from(b);
    if (Array.isArray(a)) return Array.isArray(b) && a.length == b.length && a.every((x, i) => close(x, b[i]));
    if (a && typeof a == 'object') return b && typeof b == 'object' && Object.keys(b).every((k) => close(a[k], b[k]));
    return a === b;
  };
  if (!close(actual, expected)) throw new AssertionError(`${message ? message + ': ' : ''}got ${show(actual)}, expected ${show(expected)} (within ${tol})`);
}
/** Expects fn to throw. `code` checks PolylineError#code when given. */
export function throws(fn, code, message = '') {
  let err;
  try {
    fn();
  } catch (e) {
    err = e;
  }
  if (!err) throw new AssertionError(`${message ? message + ': ' : ''}expected a throw`);
  if (code && err.code !== code) throw new AssertionError(`${message ? message + ': ' : ''}expected code ${code}, got ${err.code} (${err.message})`);
  return err;
}

const here = (p) => new URL(p, import.meta.url).href;
// In a Worker (scripts/test-workers.js) there is no file system and no
// dynamic import of files, so the Worker sets this first: the entry points
// it bundled, and the fixture files by path relative to test/.
const bundled = () => globalThis.__polytiniTest;
let cached;
/**
 * Every Google-format entry point that can load on this runtime, each with
 * the same API: web, browser, node, bun, deno and wasm (after init).
 */
export async function entries() {
  if (cached) return cached;
  if (bundled()) return (cached = bundled().entries);
  const list = [];
  for (const name of ['web', 'browser', 'node', 'bun', 'deno']) list.push({ name, api: await import(here(`../src/${name}.js`)) });
  // The node entry's appending decode, which only V8 12 uses on its own.
  const { Buffer } = await import('node:buffer');
  const { fast } = await import(here('../src/fast.js'));
  list.push({ name: 'node (appending)', api: { ...list.find((e) => e.name == 'node').api, ...fast(Buffer, 0) } });
  const wasm = await import(here('../src/wasm.js'));
  wasmBuiltins.on = await watch(() => wasm.init());
  list.push({ name: 'wasm', api: wasm });
  // The same entry without string builtins, which is what Bun, Firefox,
  // Safari, workerd and Node 22.12 to 22.18 run: a fresh copy, initialized
  // while compiling with { builtins } throws.
  const plain = await freshWasm();
  const { Module } = WebAssembly;
  WebAssembly.Module = function (b, o) {
    if (o?.builtins) throw new WebAssembly.CompileError('no string builtins (test)');
    return new Module(b, o);
  };
  WebAssembly.Module.prototype = Module.prototype;
  try {
    await plain.init();
  } finally {
    WebAssembly.Module = Module;
  }
  list.push({ name: 'wasm (no string builtins)', api: plain });
  // And without WebAssembly SIMD (Safari before 16.4): init compiles nothing
  // and every function runs the JS core.
  list.push({ name: 'wasm (no SIMD)', api: await noSimd((w) => w.init()) });
  return (cached = list);
}

/**
 * A fresh copy of src/wasm.js, initialized by fn while WebAssembly.validate
 * says no, as it does for SIMD modules on engines without SIMD. Counts the
 * modules compiled meanwhile in noSimd.compiled.
 */
export async function noSimd(fn) {
  const w = await freshWasm();
  const { validate, Module, instantiate } = WebAssembly;
  let compiled = 0;
  WebAssembly.validate = () => false;
  WebAssembly.Module = function (b, o) {
    compiled++;
    return new Module(b, o);
  };
  WebAssembly.Module.prototype = Module.prototype;
  WebAssembly.instantiate = (...a) => (compiled++, instantiate(...a));
  try {
    await fn(w);
  } finally {
    Object.assign(WebAssembly, { validate, Module, instantiate });
  }
  noSimd.compiled = compiled;
  return w;
}

/** Whether the wasm entry in entries() runs on string builtins. */
export const wasmBuiltins = { on: false };

// Runs fn and says whether it instantiated a module compiled with
// { builtins }.
async function watch(fn) {
  const { Module, Instance } = WebAssembly;
  let on = false;
  const withBuiltins = new WeakSet();
  WebAssembly.Module = function (b, o) {
    const m = new Module(b, o);
    if (o?.builtins) withBuiltins.add(m);
    return m;
  };
  WebAssembly.Module.prototype = Module.prototype;
  WebAssembly.Instance = function (m, i) {
    const x = new Instance(m, i);
    if (withBuiltins.has(m)) on = true;
    return x;
  };
  WebAssembly.Instance.prototype = Instance.prototype;
  try {
    await fn();
  } finally {
    Object.assign(WebAssembly, { Module, Instance });
  }
  return on;
}

/**
 * A fresh copy of src/wasm.js, with its own instance: the instance is module
 * state, and Bun returns the same module for ?query imports.
 */
let copies = 0;
export async function freshWasm() {
  // A query gives a new module on Node and Deno, and keeps the file's path,
  // so coverage counts it as src/wasm.js.
  if (!globalThis.Bun) return import(here(`../src/wasm.js?copy=${++copies}`));
  const { cpSync, mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'polytini-wasm-'));
  cpSync(new URL('../src/', import.meta.url), dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  try {
    return await import(pathToFileURL(join(dir, 'wasm.js')).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Reads a text file relative to test/. */
export async function text(path) {
  if (bundled()) {
    if (!(path in bundled().files)) throw new Error(`${path} is not in the Worker's files`);
    return bundled().files[path];
  }
  const url = new URL(path, import.meta.url);
  if (globalThis.Deno) return Deno.readTextFile(url);
  const { readFile } = await import('node:fs/promises');
  return readFile(url, 'utf8');
}

/** Reads a JSON file relative to test/. */
export const json = async (path) => JSON.parse(await text(path));

/** The names of the files in a directory relative to test/, like 'fixtures/vectors/'. */
export async function list(dir) {
  if (bundled()) return Object.keys(bundled().files).filter((p) => p.startsWith(dir) && !p.slice(dir.length).includes('/')).map((p) => p.slice(dir.length));
  const url = new URL(dir, import.meta.url);
  if (globalThis.Deno) return [...Deno.readDirSync(url)].map((e) => e.name);
  const { readdirSync } = await import('node:fs');
  return readdirSync(url);
}
