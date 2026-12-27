(component
  (core module $m
    (memory (export "memory") 2 2)
    (func (export "realloc") (param i32 i32 i32 i32) (result i32) i32.const 16)
    (func (export "abi") (result i32) i32.const 1)
    (func (export "run") (param $ptr i32) (param $len i32) (result i32)
      i32.const 0
      local.get $ptr
      i32.store
      i32.const 4
      local.get $len
      i32.store
      i32.const 0)
  )
  (core instance $i (instantiate $m))
  (func (export "abi-version") (result u32)
    (canon lift (core func $i "abi")))
  (func (export "run") (param "request" (list u8)) (result (list u8))
    (canon lift (core func $i "run") (memory (core memory $i "memory")) (realloc (core func $i "realloc"))))
)
