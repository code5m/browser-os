//! Read-only provenance and platform facts. No filesystem path, user data,
//! environment secrets, network or new command/permission surface.
use sha2::{Digest, Sha256};

#[derive(Clone, serde::Serialize)]
pub(crate) struct BuildIdentity {
    pub commit: Option<String>,
    pub branch: Option<String>,
    pub tree: String,
    pub policy_sha256: String,
    pub version: String,
    pub platform: String,
    pub arch: String,
    pub mode: String,
    pub renderer_protocol: String,
    pub engine_family: String,
    pub default_browser_action: String,
    pub secure_file_adapter: Option<&'static str>,
}

fn nonempty(value: &'static str) -> Option<String> {
    if value.is_empty() { None } else { Some(value.to_owned()) }
}

fn policy_digest() -> String {
    // The JS build hashes the identical ordered file names and LF-normalized
    // text; this is provenance, not a signature or a substitute for ACL checks.
    let mut hash = Sha256::new();
    for (path, text) in [
        ("docs/architecture/native-boundary/native-commands.yaml", include_str!("../../../docs/architecture/native-boundary/native-commands.yaml")),
        ("src-tauri/src/shared/native_legacy_policy.rs", include_str!("../../../src-tauri/src/shared/native_legacy_policy.rs")),
        ("src-tauri/permissions/default-commands.toml", include_str!("../../../src-tauri/permissions/default-commands.toml")),
        ("src-tauri/permissions/remote-collect.toml", include_str!("../../../src-tauri/permissions/remote-collect.toml")),
        ("src-tauri/permissions/bfc-readback.toml", include_str!("../../../src-tauri/permissions/bfc-readback.toml")),
        ("src-tauri/capabilities/default.json", include_str!("../../../src-tauri/capabilities/default.json")),
        ("src-tauri/capabilities/browser-remote.json", include_str!("../../../src-tauri/capabilities/browser-remote.json")),
        ("src-tauri/capabilities/bfc-readback.json", include_str!("../../../src-tauri/capabilities/bfc-readback.json")),
        ("src-tauri/dev-capabilities/main.json", include_str!("../../../src-tauri/dev-capabilities/main.json")),
    ] {
        hash.update(path.as_bytes());
        hash.update([0u8]);
        hash.update(text.replace("\r\n", "\n").as_bytes());
        hash.update([0u8]);
    }
    format!("{:x}", hash.finalize())
}

pub(crate) fn current() -> BuildIdentity {
    static IDENTITY: std::sync::OnceLock<BuildIdentity> = std::sync::OnceLock::new();
    IDENTITY.get_or_init(|| BuildIdentity {
        commit: nonempty(env!("BROWSEROS_BUILD_COMMIT")),
        branch: nonempty(env!("BROWSEROS_BUILD_BRANCH")),
        tree: env!("BROWSEROS_BUILD_TREE").to_owned(),
        policy_sha256: policy_digest(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        platform: std::env::consts::OS.to_owned(),
        arch: std::env::consts::ARCH.to_owned(),
        mode: if cfg!(debug_assertions) { "debug" } else { "release" }.to_owned(),
        renderer_protocol: crate::grid_ipc::RENDERER_PROTOCOL.to_owned(),
        engine_family: if cfg!(target_os = "windows") { "WebView2" } else if cfg!(target_os = "linux") { "WebKitGTK" } else if cfg!(target_os = "macos") { "WKWebView (unverified)" } else { "unknown" }.to_owned(),
        secure_file_adapter: crate::capabilities::workspace::safe_paths::secure_adapter(),
        default_browser_action: if cfg!(target_os = "windows") { "system-settings" } else if cfg!(target_os = "linux") { "direct" } else { "unsupported" }.to_owned(),
    }).clone()
}
