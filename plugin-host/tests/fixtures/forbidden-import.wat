(component
  ;; This intentionally resembles a WASI access but has an empty function
  ;; signature: the host rejects every top-level import before instantiation.
  (type $empty (instance))
  (import "wasi:filesystem/types@0.2.0" (instance (type $empty)))
  (core module $m
    (memory (export "memory") 2 2)
    (func (export "realloc") (param i32 i32 i32 i32) (result i32) i32.const 16)
    (func (export "abi") (result i32) i32.const 1)
    (func (export "run") (param i32 i32) (result i32) i32.const 0)
  )
  (core instance $i (instantiate $m))
  (func (export "abi-version") (result u32) (canon lift (core func $i "abi")))
  (func (export "run") (param "request" (list u8)) (result (list u8))
    (canon lift (core func $i "run") (memory (core memory $i "memory")) (realloc (core func $i "realloc"))))
)
