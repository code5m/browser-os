//! Shared screenshot admission/publication budget. Isolated renderer limits
//! do not claim a hard memory limit for the existing live WebView.
pub(crate) const MAX_BYTES: usize = 32 * 1024 * 1024;
pub(crate) const MAX_DIMENSION: u32 = 16_384;
pub(crate) const MAX_PIXELS: u64 = 16_000_000;
pub(crate) const MEMORY_LIMIT: usize = 2 * 1024 * 1024 * 1024;
pub(crate) const DEADLINE_SECS: u64 = 60;
pub(crate) const INTERACTIVE_WAIT_SECS: u64 = 600;
