;; polytini WASM codec. Hand-written WAT with 128-bit SIMD encode and
;; sentinel-padded peeled decode.
;; Build: node scripts/build-wasm.js (uses the `wabt` dev dependency).
;;
;; Every function returns a negative number when the input needs the exact
;; JS path: invalid characters, truncated strings, values over 6 chunks,
;; non-finite or out-of-range coordinates. The JS glue then calls that path,
;; which throws in strict mode or gives the lenient result.
(module
  (memory (export "memory") 1)

  ;; One line of `len` bytes at p, lat/f and lng/f pairs at out (lng, lat
  ;; when sw = 1). Returns the f64 values written, or -1.
  ;; Saves and restores two bytes at `p + len` to place a '??' sentinel so
  ;; the hot character loop needs no per-byte bounds check (safe for
  ;; contiguous lines in decode_many).
  (func $line
    (param $p i32) (param $len i32) (param $out i32) (param $f f64) (param $sw i32)
    (result i32)
    (local $end i32) (local $save i32) (local $o i32) (local $o0 i32) (local $o1 i32)
    (local $c i32) (local $v i32) (local $s i32) (local $bad i32)
    (local $lat i64) (local $lng i64)
    (if (i32.eqz (local.get $len)) (then (return (i32.const 0))))
    (local.set $end (i32.add (local.get $p) (local.get $len)))
    (local.set $save (i32.load16_u (local.get $end)))
    (i32.store16 (local.get $end) (i32.const 0x3f3f))
    (local.set $o (local.get $out))
    (local.set $o0 (i32.shl (local.get $sw) (i32.const 3)))
    (local.set $o1 (i32.xor (local.get $o0) (i32.const 8)))
    (block $done
      (loop $point
        (br_if $done (i32.ge_u (local.get $p) (local.get $end)))
        ;; lat: peel first 5-bit chunk; 7th chunk sets high bits in $bad via 25 - $s
        (local.set $c (i32.sub (i32.load8_u (local.get $p)) (i32.const 63)))
        (local.set $p (i32.add (local.get $p) (i32.const 1)))
        (local.set $bad (i32.or (local.get $bad) (local.get $c)))
        (local.set $v (i32.and (local.get $c) (i32.const 31)))
        (if (i32.ge_s (local.get $c) (i32.const 32))
          (then
            (local.set $s (i32.const 5))
            (loop $lat_m
              (local.set $c (i32.sub (i32.load8_u (local.get $p)) (i32.const 63)))
              (local.set $p (i32.add (local.get $p) (i32.const 1)))
              (local.set $bad (i32.or (local.get $bad) (i32.or (local.get $c) (i32.sub (i32.const 25) (local.get $s)))))
              (local.set $v (i32.or (local.get $v) (i32.shl (i32.and (local.get $c) (i32.const 31)) (local.get $s))))
              (local.set $s (i32.add (local.get $s) (i32.const 5)))
              (br_if $lat_m (i32.ge_s (local.get $c) (i32.const 32))))))
        ;; 64-bit sums, like the JS paths' doubles: precision 8 and up passes 2^31.
        (local.set $lat (i64.add (local.get $lat)
          (i64.extend_i32_s (i32.xor (i32.shr_u (local.get $v) (i32.const 1))
                                     (i32.sub (i32.const 0) (i32.and (local.get $v) (i32.const 1)))))))
        ;; lng
        (local.set $c (i32.sub (i32.load8_u (local.get $p)) (i32.const 63)))
        (local.set $p (i32.add (local.get $p) (i32.const 1)))
        (local.set $bad (i32.or (local.get $bad) (local.get $c)))
        (local.set $v (i32.and (local.get $c) (i32.const 31)))
        (if (i32.ge_s (local.get $c) (i32.const 32))
          (then
            (local.set $s (i32.const 5))
            (loop $lng_m
              (local.set $c (i32.sub (i32.load8_u (local.get $p)) (i32.const 63)))
              (local.set $p (i32.add (local.get $p) (i32.const 1)))
              (local.set $bad (i32.or (local.get $bad) (i32.or (local.get $c) (i32.sub (i32.const 25) (local.get $s)))))
              (local.set $v (i32.or (local.get $v) (i32.shl (i32.and (local.get $c) (i32.const 31)) (local.get $s))))
              (local.set $s (i32.add (local.get $s) (i32.const 5)))
              (br_if $lng_m (i32.ge_s (local.get $c) (i32.const 32))))))
        (local.set $lng (i64.add (local.get $lng)
          (i64.extend_i32_s (i32.xor (i32.shr_u (local.get $v) (i32.const 1))
                                     (i32.sub (i32.const 0) (i32.and (local.get $v) (i32.const 1)))))))
        (f64.store (i32.add (local.get $o) (local.get $o0)) (f64.div (f64.convert_i64_s (local.get $lat)) (local.get $f)))
        (f64.store (i32.add (local.get $o) (local.get $o1)) (f64.div (f64.convert_i64_s (local.get $lng)) (local.get $f)))
        (local.set $o (i32.add (local.get $o) (i32.const 16)))
        (br $point)))
    (i32.store16 (local.get $end) (local.get $save))
    (if (i32.or (i32.and (local.get $bad) (i32.const -64)) (i32.ne (local.get $p) (local.get $end)))
      (then (return (i32.const -1))))
    (i32.shr_u (i32.sub (local.get $o) (local.get $out)) (i32.const 3)))

  ;; decode(p, len, out, f, sw) -> f64 values written at out, or -1
  (func (export "decode")
    (param $p i32) (param $len i32) (param $out i32) (param $f f64) (param $sw i32)
    (result i32)
    (call $line (local.get $p) (local.get $len) (local.get $out) (local.get $f) (local.get $sw)))

  ;; decode_many(p, lens, count, out, starts, f, sw): `count` lines back to
  ;; back at p, their byte lengths as u32 at lens. All points go to out, and
  ;; the first point index of each line to starts (count + 1 entries).
  ;; Returns the total f64 values, or -1 - (index of the bad line).
  (func (export "decode_many")
    (param $p i32) (param $lens i32) (param $count i32) (param $out i32) (param $starts i32) (param $f f64) (param $sw i32)
    (result i32)
    (local $i i32) (local $len i32) (local $k i32) (local $o i32)
    (local.set $o (local.get $out))
    (i32.store (local.get $starts) (i32.const 0))
    (block $done
      (loop $next
        (br_if $done (i32.ge_u (local.get $i) (local.get $count)))
        (local.set $len (i32.load (i32.add (local.get $lens) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $k (call $line (local.get $p) (local.get $len) (local.get $o) (local.get $f) (local.get $sw)))
        (if (i32.lt_s (local.get $k) (i32.const 0))
          (then (return (i32.sub (i32.const -1) (local.get $i)))))
        (local.set $o (i32.add (local.get $o) (i32.shl (local.get $k) (i32.const 3))))
        (local.set $p (i32.add (local.get $p) (local.get $len)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (i32.store (i32.add (local.get $starts) (i32.shl (local.get $i) (i32.const 2)))
          (i32.shr_u (i32.sub (local.get $o) (local.get $out)) (i32.const 4)))
        (br $next)))
    (i32.shr_u (i32.sub (local.get $o) (local.get $out)) (i32.const 3)))

  ;; One line: n f64 values at in (lat and lng pairs) to characters at out.
  ;; Scales, range-checks (|x| < 2^29 - 1, NaN-safe), rounds half away from zero
  ;; via branchless copysign(0.49999999999999994, v), diffs and zigzags both
  ;; coordinates in parallel with 128-bit SIMD, then writes 1-2 char values
  ;; branchlessly with a single 16-bit store (i32.store16).
  (func $encline
    (param $in i32) (param $n i32) (param $f f64) (param $out i32)
    (result i32)
    (local $end i32) (local $o i32) (local $z i32) (local $m i32)
    (local $vf v128) (local $v v128) (local $pq v128) (local $prev v128) (local $d v128) (local $zz v128)
    (if (i32.and (local.get $n) (i32.const 1)) (then (return (i32.const -1))))
    (local.set $end (i32.add (local.get $in) (i32.shl (local.get $n) (i32.const 3))))
    (local.set $o (local.get $out))
    (local.set $vf (f64x2.splat (local.get $f)))
    (local.set $prev (v128.const i32x4 0 0 0 0))
    (block $done
      (loop $point
        (br_if $done (i32.ge_u (local.get $in) (local.get $end)))
        (local.set $v (f64x2.mul (v128.load (local.get $in)) (local.get $vf)))
        (if (i32.eqz (i64x2.all_true (f64x2.lt (f64x2.abs (local.get $v)) (v128.const f64x2 536870911.0 536870911.0))))
          (then (return (i32.const -1))))
        (local.set $pq (i32x4.trunc_sat_f64x2_s_zero
          (f64x2.add (local.get $v)
            (v128.or (v128.and (local.get $v) (v128.const i64x2 0x8000000000000000 0x8000000000000000))
                     (v128.const f64x2 0.49999999999999994 0.49999999999999994)))))
        (local.set $d (i32x4.sub (local.get $pq) (local.get $prev)))
        (local.set $prev (local.get $pq))
        (local.set $zz (v128.xor (i32x4.shl (local.get $d) (i32.const 1)) (i32x4.shr_s (local.get $d) (i32.const 31))))
        ;; lat: single i32.store16 branchless for z < 1024 (98.5-100% of values)
        (local.set $z (i32x4.extract_lane 0 (local.get $zz)))
        (if (i32.lt_u (local.get $z) (i32.const 1024))
          (then
            (local.set $m (i32.ge_u (local.get $z) (i32.const 32)))
            (i32.store16 (local.get $o)
              (i32.add (i32.const 0x3f3f)
                (i32.or (i32.or (i32.and (local.get $z) (i32.const 31)) (i32.shl (local.get $m) (i32.const 5)))
                        (i32.shl (i32.and (local.get $z) (i32.const 992)) (i32.const 3)))))
            (local.set $o (i32.add (i32.add (local.get $o) (i32.const 1)) (local.get $m))))
          (else
            (loop $m1
              (i32.store8 (local.get $o) (i32.add (i32.and (local.get $z) (i32.const 31)) (i32.const 95)))
              (local.set $o (i32.add (local.get $o) (i32.const 1)))
              (local.set $z (i32.shr_u (local.get $z) (i32.const 5)))
              (br_if $m1 (i32.ge_u (local.get $z) (i32.const 32))))
            (i32.store8 (local.get $o) (i32.add (local.get $z) (i32.const 63)))
            (local.set $o (i32.add (local.get $o) (i32.const 1)))))
        ;; lng
        (local.set $z (i32x4.extract_lane 1 (local.get $zz)))
        (if (i32.lt_u (local.get $z) (i32.const 1024))
          (then
            (local.set $m (i32.ge_u (local.get $z) (i32.const 32)))
            (i32.store16 (local.get $o)
              (i32.add (i32.const 0x3f3f)
                (i32.or (i32.or (i32.and (local.get $z) (i32.const 31)) (i32.shl (local.get $m) (i32.const 5)))
                        (i32.shl (i32.and (local.get $z) (i32.const 992)) (i32.const 3)))))
            (local.set $o (i32.add (i32.add (local.get $o) (i32.const 1)) (local.get $m))))
          (else
            (loop $m2
              (i32.store8 (local.get $o) (i32.add (i32.and (local.get $z) (i32.const 31)) (i32.const 95)))
              (local.set $o (i32.add (local.get $o) (i32.const 1)))
              (local.set $z (i32.shr_u (local.get $z) (i32.const 5)))
              (br_if $m2 (i32.ge_u (local.get $z) (i32.const 32))))
            (i32.store8 (local.get $o) (i32.add (local.get $z) (i32.const 63)))
            (local.set $o (i32.add (local.get $o) (i32.const 1)))))
        (local.set $in (i32.add (local.get $in) (i32.const 16)))
        (br $point)))
    (i32.sub (local.get $o) (local.get $out)))

  ;; encode(in, n, f, out) -> bytes written at out, or -1
  (func (export "encode")
    (param $in i32) (param $n i32) (param $f f64) (param $out i32)
    (result i32)
    (call $encline (local.get $in) (local.get $n) (local.get $f) (local.get $out)))

  ;; encode_many(in, starts, count, f, out, ends): line i is points
  ;; starts[i] to starts[i + 1] of the f64 pairs at in. The strings go back
  ;; to back at out, and each one's end offset (u32) to ends. Returns the
  ;; total bytes, or -1 - (index of the bad line).
  (func (export "encode_many")
    (param $in i32) (param $starts i32) (param $count i32) (param $f f64) (param $out i32) (param $ends i32)
    (result i32)
    (local $i i32) (local $s i32) (local $e i32) (local $k i32) (local $o i32)
    (local.set $o (local.get $out))
    (block $done
      (loop $next
        (br_if $done (i32.ge_u (local.get $i) (local.get $count)))
        (local.set $s (i32.load (i32.add (local.get $starts) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $e (i32.load offset=4 (i32.add (local.get $starts) (i32.shl (local.get $i) (i32.const 2)))))
        (local.set $k (call $encline
          (i32.add (local.get $in) (i32.shl (local.get $s) (i32.const 4)))
          (i32.shl (i32.sub (local.get $e) (local.get $s)) (i32.const 1))
          (local.get $f) (local.get $o)))
        (if (i32.lt_s (local.get $k) (i32.const 0))
          (then (return (i32.sub (i32.const -1) (local.get $i)))))
        (local.set $o (i32.add (local.get $o) (local.get $k)))
        (i32.store (i32.add (local.get $ends) (i32.shl (local.get $i) (i32.const 2)))
          (i32.sub (local.get $o) (local.get $out)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $next)))
    (i32.sub (local.get $o) (local.get $out)))
)
