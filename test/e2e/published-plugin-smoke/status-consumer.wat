;; Synthetic status reader: sole read-status request, verifies real returned counts and revision.
;; No writes, process, network, file/path/credentials, or ambient plugin access.
(component
  (type $api (instance (type $call-type (func (param "request" (list u8)) (result (list u8))))
    (export "call" (func (type $call-type)))))
  (import "giteverything:extension/host-operations@1.0.0" (instance $host-api (type $api)))
  (alias export $host-api "call" (func $call))
  (core module $memory
    (memory (export "memory") 2 2)
    (data (i32.const 32) "\7b\22\6f\70\22\3a\22\63\61\70\61\62\69\6c\69\74\79\2d\69\6e\76\6f\6b\65\22\2c\22\63\61\70\61\62\69\6c\69\74\79\49\64\22\3a\22\67\69\74\65\76\65\72\79\74\68\69\6e\67\2e\77\6f\72\6b\74\72\65\65\2d\73\74\61\74\75\73\22\2c\22\76\65\72\73\69\6f\6e\22\3a\22\31\2e\30\2e\30\22\2c\22\6f\70\65\72\61\74\69\6f\6e\22\3a\22\72\65\61\64\2d\73\74\61\74\75\73\22\2c\22\70\61\79\6c\6f\61\64\22\3a\6e\75\6c\6c\7d")
    (data (i32.const 256) "\22\72\65\76\69\73\69\6f\6e\22\3a\22")
    (data (i32.const 288) "\22\73\74\61\67\65\64\22\3a\31")
    (data (i32.const 320) "\22\75\6e\73\74\61\67\65\64\22\3a\31")
    (data (i32.const 352) "\22\75\6e\74\72\61\63\6b\65\64\22\3a\31")
    (data (i32.const 384) "\22\63\6f\6e\66\6c\69\63\74\65\64\22\3a\30")
    (data (i32.const 512) "\7b\22\73\63\68\65\6d\61\56\65\72\73\69\6f\6e\22\3a\31\2c\22\72\65\76\69\73\69\6f\6e\22\3a\22\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\22\2c\22\73\75\6d\6d\61\72\79\22\3a\22\53\79\6e\74\68\65\74\69\63\20\63\68\65\63\6b\65\64\20\73\74\61\74\75\73\3a\20\73\74\61\67\65\64\3d\31\20\75\6e\73\74\61\67\65\64\3d\31\20\75\6e\74\72\61\63\6b\65\64\3d\31\20\63\6f\6e\66\6c\69\63\74\65\64\3d\30\22\7d")
    (global $heap (mut i32) (i32.const 4096))
    (func (export "realloc") (param $old i32) (param $oldlen i32) (param $align i32) (param $size i32) (result i32)
      (local $ptr i32)
      local.get $align i32.eqz if unreachable end
      global.get $heap local.get $align i32.const 1 i32.sub i32.add
      local.get $align i32.const 1 i32.sub i32.const -1 i32.xor i32.and local.tee $ptr
      local.get $size i32.add global.set $heap
      global.get $heap i32.const 131072 i32.gt_u if unreachable end
      local.get $old i32.const 0 i32.ne local.get $oldlen i32.const 0 i32.ne i32.and
      if
        local.get $oldlen local.get $size i32.gt_u if unreachable end
        local.get $ptr local.get $old local.get $oldlen memory.copy
      end
      local.get $ptr))
  (core instance $mem (instantiate $memory))
  (alias core export $mem "memory" (core memory $memory-view))
  (alias core export $mem "realloc" (core func $realloc))
  (core func $call-lowered (canon lower (func $call) (memory $memory-view) (realloc $realloc)))
  (core instance $host (export "memory" (memory $memory-view)) (export "call" (func $call-lowered)))
  (core module $guest
    (import "host" "memory" (memory 2 2))
    (import "host" "call" (func $call (param i32 i32 i32)))
    (func (export "abi") (result i32) i32.const 3)
    (func $find (param $p i32) (param $len i32) (param $needle i32) (param $n i32) (result i32)
      (local $i i32) (local $j i32)
      local.get $len local.get $n i32.lt_u if i32.const -1 return end
      block $notfound
        loop $outer
          local.get $i local.get $len local.get $n i32.sub i32.gt_u br_if $notfound
          i32.const 0 local.set $j
          block $mismatch
            loop $inner
              local.get $j local.get $n i32.eq if local.get $p local.get $i i32.add return end
              local.get $p local.get $i i32.add local.get $j i32.add i32.load8_u
              local.get $needle local.get $j i32.add i32.load8_u i32.ne br_if $mismatch
              local.get $j i32.const 1 i32.add local.set $j
              br $inner
            end
          end
          local.get $i i32.const 1 i32.add local.set $i
          br $outer
        end
      end
      i32.const -1)
    (func (export "run") (result i32)
      (local $ptr i32) (local $len i32) (local $rev i32) (local $field i32) (local $term i32)
      i32.const 32 i32.const 132 i32.const 0 call $call
      i32.const 0 i32.load local.set $ptr
      i32.const 4 i32.load local.set $len
      local.get $len i32.const 50 i32.lt_u if unreachable end
      local.get $len i32.const 1024 i32.gt_u if unreachable end
      local.get $ptr i32.load8_u i32.const 0 i32.ne if unreachable end
      local.get $ptr local.get $len i32.const 256 i32.const 12 call $find
      local.tee $rev i32.const -1 i32.eq if unreachable end
      local.get $rev i32.const 12 i32.add local.set $rev
      local.get $rev i32.const 40 i32.add local.get $ptr local.get $len i32.add i32.ge_u if unreachable end
      local.get $rev i32.const 40 i32.add i32.load8_u i32.const 34 i32.ne if unreachable end
      local.get $ptr local.get $len i32.const 288 i32.const 10 call $find
      local.tee $field i32.const -1 i32.eq if unreachable end
      local.get $field i32.const 10 i32.add local.tee $field local.get $ptr local.get $len i32.add i32.ge_u if unreachable end
      local.get $field i32.load8_u local.tee $term i32.const 44 i32.ne local.get $term i32.const 125 i32.ne i32.and if unreachable end
      local.get $ptr local.get $len i32.const 320 i32.const 12 call $find
      local.tee $field i32.const -1 i32.eq if unreachable end
      local.get $field i32.const 12 i32.add local.tee $field local.get $ptr local.get $len i32.add i32.ge_u if unreachable end
      local.get $field i32.load8_u local.tee $term i32.const 44 i32.ne local.get $term i32.const 125 i32.ne i32.and if unreachable end
      local.get $ptr local.get $len i32.const 352 i32.const 13 call $find
      local.tee $field i32.const -1 i32.eq if unreachable end
      local.get $field i32.const 13 i32.add local.tee $field local.get $ptr local.get $len i32.add i32.ge_u if unreachable end
      local.get $field i32.load8_u local.tee $term i32.const 44 i32.ne local.get $term i32.const 125 i32.ne i32.and if unreachable end
      local.get $ptr local.get $len i32.const 384 i32.const 14 call $find
      local.tee $field i32.const -1 i32.eq if unreachable end
      local.get $field i32.const 14 i32.add local.tee $field local.get $ptr local.get $len i32.add i32.ge_u if unreachable end
      local.get $field i32.load8_u local.tee $term i32.const 44 i32.ne local.get $term i32.const 125 i32.ne i32.and if unreachable end
      i32.const 543 local.get $rev i32.const 40 memory.copy
      i32.const 8 i32.const 512 i32.store
      i32.const 12 i32.const 156 i32.store
      i32.const 8))
  (core instance $g (instantiate $guest (with "host" (instance $host))))
  (func (export "abi-version") (result u32) (canon lift (core func $g "abi")))
  (func (export "run") (result (list u8)) (canon lift (core func $g "run") (memory $memory-view) (realloc $realloc))))
