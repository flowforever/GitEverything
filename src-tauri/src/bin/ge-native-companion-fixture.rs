fn main(){
    // Compile host only after building the exact fixed peer binary. No
    // runtime path, hash, or executable override is accepted.
    gitdesktop_lib::run_native_companion_fixture(env!("GE_FIXTURE_PEER_SHA256"));
}
