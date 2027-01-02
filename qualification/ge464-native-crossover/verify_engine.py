"""Verify actual resolver-generated standalone Cargo.lock; no fabricated lock."""
import hashlib,json,pathlib,tomllib
lock=pathlib.Path("Cargo.lock")
assert lock.is_file(),"Cargo must generate actual lock"
expected={
"tauri":("2.13.1","f32140a0823ba467697848cbe41f0b5dd1f90daf82bcef4ac35f37c59ad220cf"),
"tauri-build":("2.8.1","a797d51e2e7e59c3679aa4b32019ce5c6c21769eaf05846364d41024c76ab9c1"),
"tauri-runtime-wry":("2.14.0","cb55eb3c9eb37c2da7a83e79444c96776cada9fb05e2bd800a17b65f11daf118"),
"wry":("0.58.3","688c39c29d04c784f2d36c6555d34542753812fce12799fb58dc08d099ba6ca8"),
"tauri-runtime":("2.13.1","3b97aa45bcc3530bd699cd8d329fa113fdfb98d24742cf035a54da269d7423e3"),
"tauri-utils":("2.11.1","08abe4436b8c4f1e616aa25f54e226bb51342fe490472cdf65465c814ab62015"),
"tauri-macros":("2.8.1","87e5d52e34fceb07fedb6588d448922ac8111027bb505da6af848956e15e1872"),
"objc2":("0.6.4","3a12a8ed07aefc768292f076dc3ac8c48f3781c8f2d5851dd3d98950e8c5a89f")
}
doc=tomllib.loads(lock.read_text())
for name,(version,checksum) in expected.items():
    found=[p for p in doc["package"] if p["name"]==name]
    expected_package=[p for p in found if p["version"]==version and p.get("checksum")==checksum and p.get("source")=="registry+https://github.com/rust-lang/crates.io-index"]
    # An older objc2 transitive may coexist, but exact fixture/runtime direct
    # resolution must use the pinned one. No duplicate Wry/Tauri engine.
    assert len(expected_package)==1 and (name=="objc2" or len(found)==1),(name,version,found)
root=next(p for p in doc["package"] if p["name"]=="ge464-native-embedded-fixture")
def exact_edge(package,name,version):
    edges=[d for d in package.get("dependencies",[]) if d==name or d.startswith(name+" ")]
    assert len(edges)==1 and edges[0] in (name,name+" "+version),(package["name"],edges)
    if edges[0]==name:assert sum(p["name"]==name for p in doc["package"])==1
for name,version in [("tauri","2.13.1"),("tauri-build","2.8.1"),("tauri-runtime-wry","2.14.0"),("wry","0.58.3"),("objc2","0.6.4")]:
    exact_edge(root,name,version)
runtime=next(p for p in doc["package"] if p["name"]=="tauri-runtime-wry")
exact_edge(runtime,"wry","0.58.3")
t=next(p for p in doc["package"] if p["name"]=="tauri")
exact_edge(t,"tauri-runtime-wry","2.14.0")
print("Verified exact published engine lock graph and checksums",json.dumps(expected,sort_keys=True))
print("Cargo.lock SHA256",hashlib.sha256(lock.read_bytes()).hexdigest())
