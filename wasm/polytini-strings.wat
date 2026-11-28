;; wasm/polytini.wat's decode and encode on JS String Builtins (wasm:js-string).
;; Strings never go through linear memory: decode takes the JS string as an
;; externref and copies it into a reused GC i16 array with one
;; intoCharCodeArray call, and encode writes characters into that array and
;; makes the JS string with fromCharCodeArray. Coordinates stay in linear
;; memory as f64.
;;
;; Uses sentinel-padded peeled decode (two '?' elements past len) and 128-bit
;; SIMD encode (f64x2 scale/range/copysign-round + i32x4 delta/zigzag).
(module
  (type $a16 (array (mut i16)))
  (import "wasm:js-string" "fromCharCodeArray" (func $from (param (ref null $a16) i32 i32) (result (ref extern))))
  (import "wasm:js-string" "intoCharCodeArray" (func $into (param externref (ref null $a16) i32) (result i32)))
  (import "wasm:js-string" "length" (func $length (param externref) (result i32)))
  (memory (export "memory") 1)

  ;; Character scratch, reused and grown by half again when too small.
  (global $buf (mut (ref null $a16)) (ref.null $a16))

  (func $room (param $n i32) (result (ref $a16))
    ;; Not i32.or: both operands run, and array.len traps on null.
    (if (if (result i32) (ref.is_null (global.get $buf))
          (then (i32.const 1))
          (else (i32.lt_u (array.len (global.get $buf)) (local.get $n))))
      (then (global.set $buf (array.new_default $a16 (i32.add (local.get $n) (i32.shr_u (local.get $n) (i32.const 1)))))))
    (ref.as_non_null (global.get $buf)))

  ;; decode(str, out, f, sw) -> f64 values written at out, or -1.
  (func (export "decode")
    (param $str externref) (param $out i32) (param $f f64) (param $sw i32) (result i32)
    (local $len i32) (local $b (ref $a16)) (local $p i32) (local $o i32) (local $o0 i32) (local $o1 i32)
    (local $c i32) (local $v i32) (local $s i32) (local $bad i32) (local $lat i64) (local $lng i64)
    (local.set $len (call $length (local.get $str)))
    (if (i32.eqz (local.get $len)) (then (return (i32.const 0))))
    (local.set $b (call $room (i32.add (local.get $len) (i32.const 2))))
    (drop (call $into (local.get $str) (local.get $b) (i32.const 0)))
    (array.set $a16 (local.get $b) (local.get $len) (i32.const 63))
    (array.set $a16 (local.get $b) (i32.add (local.get $len) (i32.const 1)) (i32.const 63))
    (local.set $o (local.get $out))
    (local.set $o0 (i32.shl (local.get $sw) (i32.const 3)))
    (local.set $o1 (i32.xor (local.get $o0) (i32.const 8)))
    (block $done
      (loop $point
        (br_if $done (i32.ge_u (local.get $p) (local.get $len)))
        ;; lat
        (local.set $c (i32.sub (array.get_u $a16 (local.get $b) (local.get $p)) (i32.const 63)))
        (local.set $p (i32.add (local.get $p) (i32.const 1)))
        (local.set $bad (i32.or (local.get $bad) (local.get $c)))
        (local.set $v (i32.and (local.get $c) (i32.const 31)))
        (if (i32.ge_s (local.get $c) (i32.const 32))
          (then
            (local.set $s (i32.const 5))
            (loop $lat_m
              (local.set $c (i32.sub (array.get_u $a16 (local.get $b) (local.get $p)) (i32.const 63)))
              (local.set $p (i32.add (local.get $p) (i32.const 1)))
              (local.set $bad (i32.or (local.get $bad) (i32.or (local.get $c) (i32.sub (i32.const 25) (local.get $s)))))
              (local.set $v (i32.or (local.get $v) (i32.shl (i32.and (local.get $c) (i32.const 31)) (local.get $s))))
              (local.set $s (i32.add (local.get $s) (i32.const 5)))
              (br_if $lat_m (i32.ge_s (local.get $c) (i32.const 32))))))
        (local.set $lat (i64.add (local.get $lat)
          (i64.extend_i32_s (i32.xor (i32.shr_u (local.get $v) (i32.const 1))
                                     (i32.sub (i32.const 0) (i32.and (local.get $v) (i32.const 1)))))))
        ;; lng
        (local.set $c (i32.sub (array.get_u $a16 (local.get $b) (local.get $p)) (i32.const 63)))
        (local.set $p (i32.add (local.get $p) (i32.const 1)))
        (local.set $bad (i32.or (local.get $bad) (local.get $c)))
        (local.set $v (i32.and (local.get $c) (i32.const 31)))
        (if (i32.ge_s (local.get $c) (i32.const 32))
          (then
            (local.set $s (i32.const 5))
            (loop $lng_m
              (local.set $c (i32.sub (array.get_u $a16 (local.get $b) (local.get $p)) (i32.const 63)))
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
    (if (i32.or (i32.and (local.get $bad) (i32.const -64)) (i32.ne (local.get $p) (local.get $len)))
      (then (return (i32.const -1))))
    (i32.shr_u (i32.sub (local.get $o) (local.get $out)) (i32.const 3)))

  ;; encode(in, n, f) -> the encoded string of n f64 values at in, or null.
  (func (export "encode")
    (param $in i32) (param $n i32) (param $f f64) (result externref)
    (local $b (ref $a16)) (local $end i32) (local $o i32) (local $z i32)
    (local $vf v128) (local $v v128) (local $pq v128) (local $prev v128) (local $d v128) (local $zz v128)
    (if (i32.and (local.get $n) (i32.const 1)) (then (return (ref.null extern))))
    ;; At most 7 characters per value: a zigzag value from 2^30 up (a delta
    ;; from 2^29) takes 7.
    (local.set $b (call $room (i32.add (i32.mul (local.get $n) (i32.const 7)) (i32.const 8))))
    (local.set $end (i32.add (local.get $in) (i32.shl (local.get $n) (i32.const 3))))
    (local.set $vf (f64x2.splat (local.get $f)))
    (local.set $prev (v128.const i32x4 0 0 0 0))
    (block $done
      (loop $point
        (br_if $done (i32.ge_u (local.get $in) (local.get $end)))
        (local.set $v (f64x2.mul (v128.load (local.get $in)) (local.get $vf)))
        (if (i32.eqz (i64x2.all_true (f64x2.lt (f64x2.abs (local.get $v)) (v128.const f64x2 536870911.0 536870911.0))))
          (then (return (ref.null extern))))
        (local.set $pq (i32x4.trunc_sat_f64x2_s_zero
          (f64x2.add (local.get $v)
            (v128.or (v128.and (local.get $v) (v128.const i64x2 0x8000000000000000 0x8000000000000000))
                     (v128.const f64x2 0.49999999999999994 0.49999999999999994)))))
        (local.set $d (i32x4.sub (local.get $pq) (local.get $prev)))
        (local.set $prev (local.get $pq))
        (local.set $zz (v128.xor (i32x4.shl (local.get $d) (i32.const 1)) (i32x4.shr_s (local.get $d) (i32.const 31))))
        ;; lat
        (local.set $z (i32x4.extract_lane 0 (local.get $zz)))
        (if (i32.ge_u (local.get $z) (i32.const 32))
          (then
            (loop $m1
              (array.set $a16 (local.get $b) (local.get $o) (i32.add (i32.and (local.get $z) (i32.const 31)) (i32.const 95)))
              (local.set $o (i32.add (local.get $o) (i32.const 1)))
              (local.set $z (i32.shr_u (local.get $z) (i32.const 5)))
              (br_if $m1 (i32.ge_u (local.get $z) (i32.const 32))))))
        (array.set $a16 (local.get $b) (local.get $o) (i32.add (local.get $z) (i32.const 63)))
        (local.set $o (i32.add (local.get $o) (i32.const 1)))
        ;; lng
        (local.set $z (i32x4.extract_lane 1 (local.get $zz)))
        (if (i32.ge_u (local.get $z) (i32.const 32))
          (then
            (loop $m2
              (array.set $a16 (local.get $b) (local.get $o) (i32.add (i32.and (local.get $z) (i32.const 31)) (i32.const 95)))
              (local.set $o (i32.add (local.get $o) (i32.const 1)))
              (local.set $z (i32.shr_u (local.get $z) (i32.const 5)))
              (br_if $m2 (i32.ge_u (local.get $z) (i32.const 32))))))
        (array.set $a16 (local.get $b) (local.get $o) (i32.add (local.get $z) (i32.const 63)))
        (local.set $o (i32.add (local.get $o) (i32.const 1)))
        (local.set $in (i32.add (local.get $in) (i32.const 16)))
        (br $point)))
    (call $from (local.get $b) (i32.const 0) (local.get $o)))
)
