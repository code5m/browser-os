#[path = "build_support/output_layout.rs"]
mod build_output_layout;

fn prepare_windows_lsp_runtime() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    for input in [
        "build_support/output_layout.rs",
        "../scripts/build-windows-lsp-runtime.ps1",
        "../vendor/windows-rust-analyzer/source.json",
        "../vendor/windows-rust-analyzer/metadata-stdin.patch",
        "../vendor/windows-rust-analyzer/Cargo.lock",
        "resources/windows-lsp/runtime.json",
        "resources/windows-lsp/rust-analyzer.exe",
        "resources/windows-lsp/Cargo.lock",
        "resources/windows-lsp/LICENSE-MIT",
        "resources/windows-lsp/LICENSE-APACHE",
    ] {
        println!("cargo:rerun-if-changed={input}");
    }
    let manifest = std::path::PathBuf::from(
        std::env::var_os("CARGO_MANIFEST_DIR").expect("Cargo provides the manifest directory"),
    );
    let repository = manifest.parent().expect("host crate belongs to BrowserOS");
    // Cargo changed the package-output suffix in 1.100. Preserve its actual
    // profile and optional target prefix after validating either known suffix.
    let output = std::path::PathBuf::from(
        std::env::var_os("OUT_DIR").expect("Cargo provides the build output directory"),
    );
    let package = std::env::var("CARGO_PKG_NAME").expect("Cargo provides the package name");
    let executable_directory = build_output_layout::executable_directory(&output, &package)
        .expect("Unsupported Cargo output layout for Windows LSP resources");
    let script = repository.join("scripts/build-windows-lsp-runtime.ps1");
    let status = std::process::Command::new("pwsh")
        .args(["-NoProfile", "-File"])
        .arg(&script)
        .arg("-ExecutableDirectory")
        .arg(executable_directory)
        .current_dir(repository)
        .status()
        .expect("Windows LSP preparation requires PowerShell 7, Git and rustup");
    assert!(
        status.success(),
        "Windows LSP runtime preparation failed; run scripts/build-windows-lsp-runtime.ps1"
    );
}

// Use independent native source provenance; do not copy the frontend stamp.
fn source_identity() {
    use std::process::Command;
    let repo = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").expect("manifest directory"))
        .parent().expect("repository").to_path_buf();
    let git = |args: &[&str]| -> Option<String> {
        let out = Command::new("git").args(args).current_dir(&repo).output().ok()?;
        if !out.status.success() { return None; }
        Some(String::from_utf8(out.stdout).ok()?.trim().to_owned())
    };
    // Support ordinary checkouts, worktrees and detached CI checkouts.
    for name in ["HEAD", "index", "packed-refs"] {
        if let Some(path) = git(&["rev-parse", "--git-path", name]) {
            println!("cargo:rerun-if-changed={}", repo.join(path).display());
        }
    }
    if let Some(reference) = git(&["symbolic-ref", "--quiet", "HEAD"]) {
        if let Some(path) = git(&["rev-parse", "--git-path", &reference]) {
            println!("cargo:rerun-if-changed={}", repo.join(path).display());
        }
    }
    for input in ["src", "permissions", "capabilities", "dev-capabilities",
        "../src", "../vite.config.ts", "../package.json", "../docs/architecture/native-boundary/native-commands.yaml"] {
        println!("cargo:rerun-if-changed={input}");
    }
    let commit = git(&["rev-parse", "HEAD"])
        .filter(|s| (s.len() == 40 || s.len() == 64) && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .unwrap_or_default();
    let branch = git(&["symbolic-ref", "--quiet", "--short", "HEAD"])
        .filter(|s| !s.chars().any(char::is_control)).unwrap_or_default();
    let tree = match git(&["status", "--porcelain", "--untracked-files=normal"]) {
        Some(s) if s.is_empty() => "clean",
        Some(_) => "dirty",
        None => "unknown",
    };
    println!("cargo:rustc-env=BROWSEROS_BUILD_COMMIT={commit}");
    println!("cargo:rustc-env=BROWSEROS_BUILD_BRANCH={branch}");
    println!("cargo:rustc-env=BROWSEROS_BUILD_TREE={tree}");
}

fn main() {
    source_identity();
    // Vite uses hashed asset names. Track the directory recursively so a new
    // frontend build cannot silently reuse a binary with stale embedded assets.
    println!("cargo:rerun-if-changed=../dist");
    // Dev, bare Cargo, CI and NSIS use the same idempotent preparation. The
    // nested Cargo build has an independent target directory and toolchain.
    prepare_windows_lsp_runtime();
    tauri_build::build();
}
