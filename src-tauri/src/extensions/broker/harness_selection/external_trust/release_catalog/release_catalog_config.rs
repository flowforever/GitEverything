//! Production signer configuration intentionally empty.
//! Release owners must provide the independently reviewed public root and
//! immutable signed catalog bytes as source-controlled build inputs. Never
//! store a private signing key here or use runtime configuration.
pub(super) const ROOT:Option<[u8;32]>=None;
pub(super) const MANIFEST:Option<&'static [u8]>=None;
pub(super) const SIGNATURE:Option<&'static [u8]>=None;
