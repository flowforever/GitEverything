(component
  (type $api (instance
    (type $call-type (func (param "request" (list u8)) (result (list u8))))
    (export "call" (func (type $call-type)))))
  (import "giteverything:extension/host-operations@1.0.0" (instance $host-api (type $api)))
  (alias export $host-api "call" (func $call))
  (core module $memory
    (memory (export "memory") 2 2)
    (data (i32.const 32) "{\22op\22:\22context\22}")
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
  (core func $call-lowered (canon lower (func $call) (memory $memory-view) (realloc $realloc)))
  (core instance $host (export "memory" (memory $memory-view)) (export "call" (func $call-lowered)))
  (core module $guest
    (import "host" "memory" (memory 2 2))
    (import "host" "call" (func $call (param i32 i32 i32)))
    (func (export "abi") (result i32) i32.const 3)
    (func (export "run") (result i32)
      i32.const 32 i32.const 16 i32.const 0 call $call i32.const 0))
  (core instance $g (instantiate $guest (with "host" (instance $host))))
  (func (export "abi-version") (result u32) (canon lift (core func $g "abi")))
  (func (export "run") (result (list u8)) (canon lift (core func $g "run") (memory $memory-view) (realloc $realloc)))
)
