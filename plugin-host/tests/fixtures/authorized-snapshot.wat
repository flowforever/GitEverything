(component
  (type $snapshot-interface (instance
    (type $read-type (func (result (list u8))))
    (export "read" (func (type $read-type)))))
  (import "giteverything:extension/authorized-snapshot@1.0.0"
    (instance $snapshot (type $snapshot-interface)))
  (alias export $snapshot "read" (func $read))
  (core module $memory
    (memory (export "memory") 2 2)
    (global $heap (mut i32) (i32.const 64))
    (func (export "realloc") (param i32 i32 i32 i32) (result i32)
      (local $ptr i32)
      global.get $heap
      local.tee $ptr
      local.get 3
      i32.add
      global.set $heap
      local.get $ptr))
  (core instance $mem (instantiate $memory))
  (alias core export $mem "memory" (core memory $memory-view))
  (alias core export $mem "realloc" (core func $realloc))
  (core func $read-lowered (canon lower (func $read)
    (memory $memory-view) (realloc $realloc)))
  (core instance $host
    (export "memory" (memory $memory-view))
    (export "read" (func $read-lowered)))
  (core module $guest
    (import "host" "memory" (memory 2 2))
    (import "host" "read" (func $read (param i32)))
    (func (export "abi") (result i32) i32.const 2)
    (func (export "run") (result i32)
      i32.const 0
      call $read
      i32.const 0))
  (core instance $g (instantiate $guest (with "host" (instance $host))))
  (func (export "abi-version") (result u32)
    (canon lift (core func $g "abi")))
  (func (export "run") (result (list u8))
    (canon lift (core func $g "run") (memory $memory-view) (realloc $realloc)))
)
