//! 宫格 IPC 协议（Phase 2）：主进程 ↔ 宫格子进程 的 UDS 线协议。
//!
//! 传输：Unix Domain Socket + 行分隔 JSON（serde_json，无新依赖）。
//! 双向三种帧：Request（主→子，带 seq）/ Response（子→主，带 seq）/ Event（子→主，异步）。
//! 子进程死亡/重启时连接断开，主进程 reader 线程置断连标记并唤醒挂起请求。

use serde::{Deserialize, Serialize};

/// 绝对屏幕物理像素矩形（主进程已按主窗 inner_position + scale_factor 换算）。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct IpcRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl IpcRect {
    /// Preserve negative monitor/offscreen coordinates but reject invalid
    /// float-to-native conversions and unbounded renderer viewports.
    pub(crate) fn validate(&self) -> Result<(), String> {
        if !self.x.is_finite()
            || !self.y.is_finite()
            || !(i32::MIN as f64..=i32::MAX as f64).contains(&self.x)
            || !(i32::MIN as f64..=i32::MAX as f64).contains(&self.y)
            || !(1.0..=32768.0).contains(&self.w)
            || !(1.0..=32768.0).contains(&self.h)
        {
            return Err("GRID_NATIVE_RECT_INVALID".into());
        }
        Ok(())
    }
}

/// A native window-system observation for one admitted visibility request.
/// Never evidence of arbitrary webpage pixels, occlusion or monitor scanout.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NativeWindowSource {
    X11Server,
    WindowsDwm,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeWindowReceipt {
    pub visible: bool,
    pub source: NativeWindowSource,
    pub rect: Option<IpcRect>,
    // DwmFlush is a compositor synchronization barrier, not proof that
    // the WebView's content was painted or that no other window occludes it.
    pub compositor_barrier: bool,
}

impl NativeWindowReceipt {
    pub(crate) fn validate_for(&self, expected: Option<IpcRect>) -> Result<(), String> {
        let source_matches = if cfg!(target_os = "windows") {
            self.source == NativeWindowSource::WindowsDwm && self.compositor_barrier
        } else if cfg!(target_os = "linux") {
            self.source == NativeWindowSource::X11Server && !self.compositor_barrier
        } else {
            false
        };
        if !source_matches || self.visible != expected.is_some() {
            return Err("GRID_NATIVE_VISIBILITY_RECEIPT_MISMATCH".into());
        }
        match (expected, self.rect) {
            (None, None) => Ok(()),
            (Some(wanted), Some(actual)) => {
                wanted.validate()?;
                actual.validate()?;
                // The native APIs take integer physical pixels. Permit
                // two pixels of window-manager rounding, not CSS units or
                // an arbitrary old rectangle from the previous operation.
                let close =
                    |observed: f64, requested: f64| (observed - requested.trunc()).abs() <= 2.0;
                if close(actual.x, wanted.x)
                    && close(actual.y, wanted.y)
                    && close(actual.w, wanted.w)
                    && close(actual.h, wanted.h)
                {
                    Ok(())
                } else {
                    Err("GRID_NATIVE_GEOMETRY_UNCONFIRMED".into())
                }
            }
            _ => Err("GRID_NATIVE_VISIBILITY_RECEIPT_MISMATCH".into()),
        }
    }

    pub(crate) fn decode_for(cmd: &GridCmd, data: Option<String>) -> Result<Self, String> {
        let expected = match cmd {
            GridCmd::UpdateRect { rect, .. } => Some(*rect),
            GridCmd::HideWindow { .. } => None,
            _ => return Err("GRID_WINDOW_COMMAND_INVALID".into()),
        };
        let data = data
            .filter(|value| value.len() <= 1024)
            .ok_or("GRID_NATIVE_VISIBILITY_RECEIPT_MISSING")?;
        let receipt: Self =
            serde_json::from_str(&data).map_err(|_| "GRID_NATIVE_VISIBILITY_RECEIPT_INVALID")?;
        receipt.validate_for(expected)?;
        Ok(receipt)
    }
}

#[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
mod native_window_receipt_tests {
    use super::*;
    #[test]
    fn receipt_requires_platform_visibility_and_exact_physical_geometry() {
        let windows = cfg!(target_os = "windows");
        let rect = IpcRect {
            x: -32.5,
            y: 20.0,
            w: 400.0,
            h: 300.0,
        };
        let mut receipt = NativeWindowReceipt {
            visible: true,
            source: if windows {
                NativeWindowSource::WindowsDwm
            } else {
                NativeWindowSource::X11Server
            },
            rect: Some(rect),
            compositor_barrier: windows,
        };
        let command = GridCmd::UpdateRect {
            id: "grid-0".into(),
            rect,
        };
        assert!(NativeWindowReceipt::decode_for(&command, None).is_err());
        assert!(NativeWindowReceipt::decode_for(
            &command,
            Some(serde_json::to_string(&receipt).unwrap())
        )
        .is_ok());
        receipt.rect.as_mut().unwrap().x += 30.0;
        assert!(receipt.validate_for(Some(rect)).is_err());
        receipt.visible = false;
        receipt.rect = None;
        assert!(receipt.validate_for(Some(rect)).is_err());
        assert!(receipt.validate_for(None).is_ok());
        receipt.compositor_barrier = !windows;
        assert!(receipt.validate_for(None).is_err());
    }
}

// Separate ordinary-tab and Grid route namespaces without a second process
// manager or a second IPC transport. A tab route is never a Grid cell index.
const TAB_RENDERER_BIT: u32 = 1 << 31;
pub(crate) const MAX_ISOLATED_TAB_RENDERERS: usize = 8;
/// Hard kernel-accounted per ordinary renderer domain. This does not include
/// GPU/broker allocations outside the owned cgroup or Job.
pub(crate) const TAB_RENDERER_MEMORY_LIMIT: usize = 2 * 1024 * 1024 * 1024;
/// Reserve estimated startup memory while native children are still warming.
/// This is host admission accounting, NOT an engine allocation hard limit.
pub(crate) const RENDERER_STARTUP_RESERVE: std::time::Duration = std::time::Duration::from_secs(10);

/// One sorted, process-owned observation used by telemetry and Agent
/// metadata. Epoch avoids treating a recycled PID as the previous renderer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RendererProcess {
    pub index: u32,
    pub pid: u32,
    pub spawn_epoch: u64,
    pub ready: bool,
    pub startup_reserved: bool,
}

pub(crate) fn tab_renderer_index(id: &str) -> Option<u32> {
    let n: u32 = id.strip_prefix("tab-")?.parse().ok()?;
    if n == 0 || n >= TAB_RENDERER_BIT || id != format!("tab-{n}") {
        return None;
    }
    Some(TAB_RENDERER_BIT | n)
}

pub(crate) fn is_tab_renderer(index: u32) -> bool {
    index > TAB_RENDERER_BIT
}

pub(crate) fn renderer_label(index: u32) -> String {
    if is_tab_renderer(index) {
        format!("tab-{}", index & !TAB_RENDERER_BIT)
    } else {
        format!("grid-{index}")
    }
}

pub(crate) const RENDERER_PROTOCOL: &str = "browseros-renderer-v6";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct NativeDocumentStamp {
    pub instance: u64,
    pub revision: u64,
}

impl NativeDocumentStamp {
    pub(crate) fn from_report(payload: &serde_json::Value) -> Option<Self> {
        let instance = payload["instance"].as_str()?.parse::<u64>().ok()?;
        let revision = payload["revision"].as_str()?.parse::<u64>().ok()?;
        (instance > 0
            && revision > 0
            && payload["instance"].as_str()? == instance.to_string()
            && payload["revision"].as_str()? == revision.to_string())
        .then_some(Self { instance, revision })
    }

    pub(crate) fn usable(self) -> bool {
        self.instance > 0
            && self.instance != u64::MAX
            && self.revision > 0
            && self.revision != u64::MAX
    }
}

/// Parent-owned native identity, never supplied by a remote page or frontend.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct RendererBinding {
    pub index: u32,
    pub owner: (u32, u64),
    pub generation: u64,
    pub navigation_revision: u64,
}
/// Process-domain identity for a Grid close or topology transaction.
/// The listener epoch distinguishes absent slots that were reused and then
/// retired. Closing does not depend on the IPC connection being responsive.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct GridRouteStamp {
    pub index: u32,
    pub pid: Option<u32>,
    pub epoch: Option<u64>,
    // Explicit close invalidates an older cold-start intent even when the
    // slot was already absent and no native spawn epoch changed.
    pub revision: u64,
}

#[derive(Default, Clone)]
pub(crate) struct GridSavedState {
    pub last_url: Option<String>,
    pub last_rect: Option<(f64, f64, f64, f64)>,
    pub hidden: bool,
    pub blur_hidden: bool,
}

/// Advisory native status; contains no address, process identifier or
/// operation authority. None at the response boundary means busy/unknown.
#[derive(Clone, Debug, serde::Serialize)]
pub struct GridRouteStatus {
    pub index: u32,
    pub state: &'static str,
    pub last_visibility_receipt: Option<NativeWindowReceipt>,
}

pub(crate) struct GridPreparedSlot {
    pub stamp: GridRouteStamp,
    pub created: bool,
    pub previous_url: Option<String>,
    pub saved: Option<GridSavedState>,
}

pub(crate) const MAX_RENDERER_CAPTURE_BYTES: usize = 32 * 1024 * 1024;
pub(crate) const RENDERER_CAPTURE_CHUNK_BYTES: usize = 192 * 1024;

pub(crate) fn renderer_ready(index: u32) -> Wire {
    Wire::Event {
        name: "renderer-ready".into(),
        payload: serde_json::json!({ "index": index, "protocol": RENDERER_PROTOCOL }),
    }
}

pub(crate) fn is_renderer_ready(index: u32, frame: &Wire) -> bool {
    matches!(
        frame,
        Wire::Event { name, payload }
            if name == "renderer-ready"
                && payload["index"].as_u64() == Some(u64::from(index))
                && payload["protocol"].as_str() == Some(RENDERER_PROTOCOL)
    )
}

/// An address can be reopened without carrying an original document or
/// embedded HTTP credentials. Explicit navigation policy is unchanged.
pub(crate) fn restorable_address(address: &str) -> bool {
    if address.is_empty()
        || address.len() > 8192
        || address.trim() != address
        || address.chars().any(char::is_control)
    {
        return false;
    }
    let Ok(url) = url::Url::parse(address) else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    match url.scheme() {
        "http" | "https" => url.has_host(),
        "file" => {
            let path = url.path().to_ascii_lowercase();
            (url.host_str().is_none() || url.host_str() == Some("localhost"))
                && !path.starts_with("//")
                && !path.contains("%2f")
                && !path.contains("%5c")
                && url.to_file_path().is_ok()
        }
        "about" => address == "about:blank",
        _ => false,
    }
}

/// An explicit recovery opens a NEW document in an existing logical tab.
/// Require an absolute safe address rather than normalizing arbitrary text,
/// and do not reinterpret a transient or credential-bearing old page.
pub(crate) fn explicit_reopen_address(address: &str) -> bool {
    restorable_address(address)
        && url::Url::parse(address)
            .is_ok_and(|url| matches!(url.scheme(), "http" | "https" | "file" | "about"))
}

/// A denied popup is not a corrupt renderer connection. The parent may
/// reopen an ordinary address but cannot transfer a transient document,
/// opener, script URL, or remote-page access to local files.
pub(crate) fn popup_address_supported(address: &str, source: Option<&str>) -> bool {
    if !restorable_address(address) {
        return false;
    }
    let Ok(url) = url::Url::parse(address) else {
        return false;
    };
    match url.scheme() {
        "http" | "https" => url.has_host(),
        "about" => address == "about:blank",
        "file" => source
            .filter(|source| restorable_address(source))
            .and_then(|source| url::Url::parse(source).ok())
            .is_some_and(|source| source.scheme() == "file"),
        _ => false,
    }
}

/// Cumulative native callbacks, scoped to one spawned renderer. Counts
/// are observations, not a per-download correlation or completion receipt.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct DownloadObservation {
    pub requested: u64,
    pub succeeded: u64,
    pub failed: u64,
}
impl DownloadObservation {
    /// An authenticated native Ping can return all three counts, including
    /// zero. This is a point-in-time observation, not a terminal receipt.
    pub(crate) fn from_counts(payload: &serde_json::Value) -> Option<Self> {
        let observation = Self {
            requested: payload["requested"].as_u64()?,
            succeeded: payload["succeeded"].as_u64()?,
            failed: payload["failed"].as_u64()?,
        };
        const MAX_EXACT_JS_COUNT: u64 = (1u64 << 53) - 1;
        [
            observation.requested,
            observation.succeeded,
            observation.failed,
        ]
        .into_iter()
        .all(|count| count <= MAX_EXACT_JS_COUNT)
        .then_some(observation)
    }
    pub(crate) fn from_report(payload: &serde_json::Value) -> Option<Self> {
        let observation = Self::from_counts(payload)?;
        let phase_count = match payload["phase"].as_str()? {
            "requested" => observation.requested,
            "succeeded" => observation.succeeded,
            "failed" => observation.failed,
            _ => return None,
        };
        (phase_count > 0).then_some(observation)
    }
    pub(crate) fn advances(self, previous: Self) -> bool {
        self.requested >= previous.requested
            && self.succeeded >= previous.succeeded
            && self.failed >= previous.failed
            && self != previous
    }
    pub(crate) fn observed_unfinished(self) -> Option<u64> {
        self.requested
            .checked_sub(self.succeeded.checked_add(self.failed)?)
    }
}

/// Only existing renderer events may cross the process boundary.
pub(crate) fn valid_renderer_event(index: u32, name: &str, payload: &serde_json::Value) -> bool {
    let label = renderer_label(index);
    let index_text = index.to_string();
    let valid_url = || {
        payload["url"]
            .as_str()
            .is_some_and(|url| !url.is_empty() && url.len() <= 8192)
    };
    match name {
        "grid-child-focus" | "grid-child-blur" => {
            payload["index"].as_u64() == Some(u64::from(index))
        }
        "native-document-revision" => {
            payload.as_object().is_some_and(|fields| fields.len() == 3)
                && payload["id"].as_str() == Some(label.as_str())
                && NativeDocumentStamp::from_report(payload).is_some()
        }
        "tab-document-changed" => {
            payload.as_object().is_some_and(|fields| fields.len() == 1)
                && payload["id"].as_str() == Some(label.as_str())
        }
        "tab-navigated" | "new-tab-request" => {
            payload["id"].as_str() == Some(label.as_str()) && valid_url()
        }
        "grid-load-failed" => payload["index"].as_str() == Some(index_text.as_str()) && valid_url(),
        "renderer-resource" => {
            is_tab_renderer(index)
                && payload["id"].as_str() == Some(label.as_str())
                && payload["resource"].is_object()
        }
        "tab-title" => {
            is_tab_renderer(index)
                && payload["id"].as_str() == Some(label.as_str())
                && valid_url()
                && payload["title"]
                    .as_str()
                    .is_some_and(|title| title.len() <= 8192)
                && NativeDocumentStamp::from_report(payload).is_some_and(|stamp| stamp.usable())
        }
        "browser-resources" => {
            is_tab_renderer(index)
                && payload["id"].as_str() == Some(label.as_str())
                && payload["page_url"]
                    .as_str()
                    .is_some_and(|url| url.len() <= 8192)
                && payload["items"]
                    .as_array()
                    .is_some_and(|items| items.len() <= 100)
        }
        "renderer-download" => {
            is_tab_renderer(index)
                && payload.as_object().is_some_and(|fields| fields.len() == 5)
                && payload["id"].as_str() == Some(label.as_str())
                && DownloadObservation::from_report(payload).is_some()
        }
        "browser-tabs://shell-shortcut" => {
            is_tab_renderer(index)
                && payload["id"].as_str() == Some(label.as_str())
                && matches!(
                    payload["action"].as_str(),
                    Some("immersive" | "compact" | "address")
                )
        }
        "open-terminal" => payload.is_null(),
        "note-saved" => payload.is_string(),
        "artifact-collected" => payload.is_object(),
        _ => false,
    }
}

/// 主进程 → 子进程 命令。
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum GridCmd {
    /// 在子进程主窗内 add_child 创建宫格 webview（id 即 label，如 "grid-0"）。
    CreateTab {
        id: String,
        url: String,
    },
    /// 移动/缩放子进程窗口到绝对屏幕矩形（收到后若窗口隐藏则 show）。
    UpdateRect {
        id: String,
        rect: IpcRect,
    },
    /// 隐藏子进程整个窗口（切视图/失焦，等价旧方案的移出屏幕）。
    HideWindow {
        id: String,
    },
    /// 在宫格 webview 内执行 JS。
    Eval {
        id: String,
        js: String,
    },
    ReadReplies {
        id: String,
    },
    DownloadTasks {
        id: String,
        control: Option<(String, String)>,
    },
    ViewportSnapshot {
        id: String,
    },
    ViewportRestore {
        id: String,
        address: String,
        x: f64,
        y: f64,
    },
    FillCredential {
        id: String,
        origin: String,
        username: String,
        password: String,
    },
    CaptureStart {
        id: String,
        ticket: String,
    },
    CaptureRead {
        id: String,
        ticket: String,
        offset: usize,
    },
    CaptureRelease {
        id: String,
        ticket: String,
    },
    /// Read-only native WebView safety probe before discarding an empty Grid.
    /// Absence of an explicit safe response must fail closed.
    HibernationProbe {
        id: String,
    },
    /// 宫格 webview 导航到 url。
    Navigate {
        id: String,
        url: String,
    },
    /// 设置宫格缩放（WebKitGTK zoom_level）。
    SetZoom {
        id: String,
        zoom: f64,
    },
    /// 销毁宫格 webview（子进程随后通常被 kill）。
    CloseTab {
        id: String,
    },
    Ping,
}

impl std::fmt::Debug for GridCmd {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("GridCmd(<private payload>)")
    }
}

impl GridCmd {
    /// Commands that can observe or affect page state require the exact
    /// native document in addition to the process/transport identity.
    pub(crate) fn document_id(&self) -> Option<&str> {
        match self {
            Self::Eval { id, .. }
            | Self::Navigate { id, .. }
            | Self::ReadReplies { id }
            | Self::HibernationProbe { id }
            | Self::ViewportSnapshot { id }
            | Self::ViewportRestore { id, .. }
            | Self::FillCredential { id, .. }
            | Self::CaptureStart { id, .. }
            | Self::CaptureRead { id, .. } => Some(id.as_str()),
            _ => None,
        }
    }

    /// Only a newly created blank document with no subsequent page-affecting
    /// native command can be considered for automatic ordinary-tab reclaim.
    pub(crate) fn preserves_pristine_blank(&self) -> bool {
        matches!(self, Self::CreateTab { url, .. } if url == "about:blank")
            || matches!(
                self,
                Self::UpdateRect { .. }
                    | Self::HideWindow { .. }
                    | Self::HibernationProbe { .. }
                    | Self::DownloadTasks { control: None, .. }
                    | Self::Ping
            )
    }

    pub(crate) fn allowed_during_blank_reclaim(&self) -> bool {
        matches!(
            self,
            Self::HideWindow { .. } | Self::HibernationProbe { .. }
        )
    }

    /// Each child owns exactly one renderer identity. A transport connection
    /// is not permission to address another WebView or create arbitrary tabs.
    pub(crate) fn targets(&self, index: u32) -> bool {
        if matches!(
            self,
            Self::DownloadTasks { .. }
                | Self::ViewportSnapshot { .. }
                | Self::ViewportRestore { .. }
                | Self::FillCredential { .. }
                | Self::CaptureStart { .. }
                | Self::CaptureRead { .. }
                | Self::CaptureRelease { .. }
        ) && !is_tab_renderer(index)
        {
            return false;
        }
        let id = match self {
            Self::CreateTab { id, .. }
            | Self::UpdateRect { id, .. }
            | Self::HideWindow { id }
            | Self::Eval { id, .. }
            | Self::ReadReplies { id }
            | Self::DownloadTasks { id, .. }
            | Self::ViewportSnapshot { id }
            | Self::ViewportRestore { id, .. }
            | Self::FillCredential { id, .. }
            | Self::CaptureStart { id, .. }
            | Self::CaptureRead { id, .. }
            | Self::CaptureRelease { id, .. }
            | Self::HibernationProbe { id }
            | Self::Navigate { id, .. }
            | Self::SetZoom { id, .. }
            | Self::CloseTab { id } => id,
            Self::Ping => return true,
        };
        id == &renderer_label(index)
    }
}

/// The sole request reader fences the exact worker route and strictly
/// increasing sequence before any native dispatch, including async probes.
/// A duplicate/invalid frame is a protocol fault, not a second operation.
#[derive(Default)]
pub(crate) struct GridRequestFence {
    last: u64,
}

impl GridRequestFence {
    pub(crate) fn admit(
        &mut self,
        index: u32,
        seq: u64,
        cmd: &GridCmd,
    ) -> Result<(), &'static str> {
        if seq == 0 || seq <= self.last {
            return Err("GRID_REQUEST_SEQUENCE_REJECTED");
        }
        if !cmd.targets(index) {
            return Err("GRID_REQUEST_TARGET_REJECTED");
        }
        self.last = seq;
        Ok(())
    }
}

pub(crate) fn next_request_sequence(counter: &std::sync::atomic::AtomicU64) -> Result<u64, String> {
    use std::sync::atomic::Ordering;
    counter
        .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| {
            if n == 0 {
                None
            } else {
                n.checked_add(1)
            }
        })
        .map_err(|_| "GRID_REQUEST_SEQUENCE_EXHAUSTED".into())
}

/// Linux UDS credentials are supplied by the kernel, not by a JSON frame
/// or the socket filename. Require the same effective UID and a live PID.
#[cfg(target_os = "linux")]
pub(crate) fn linux_peer_pid(stream: &std::os::unix::net::UnixStream) -> std::io::Result<u32> {
    use std::os::fd::AsRawFd;
    let mut cred: libc::ucred = unsafe { std::mem::zeroed() };
    let mut len = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
    let result = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&mut cred as *mut libc::ucred).cast(),
            &mut len,
        )
    };
    if result != 0 {
        return Err(std::io::Error::last_os_error());
    }
    if len as usize != std::mem::size_of::<libc::ucred>()
        || cred.pid <= 0
        || cred.uid != unsafe { libc::geteuid() }
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "GRID_PEER_CREDENTIALS_REJECTED",
        ));
    }
    Ok(cred.pid as u32)
}

/// 线协议帧。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Wire {
    Request {
        seq: u64,
        cmd: GridCmd,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        native_document: Option<NativeDocumentStamp>,
    },
    Response {
        seq: u64,
        ok: bool,
        err: Option<String>,
        #[serde(default)]
        data: Option<String>,
    },
    /// 子进程 → 主进程 异步事件（导航完成/新窗口请求/桥命令事件转发）。
    Event {
        name: String,
        payload: serde_json::Value,
    },
}

impl Wire {
    pub fn ok(seq: u64) -> Self {
        Wire::Response {
            seq,
            ok: true,
            err: None,
            data: None,
        }
    }
    pub fn err(seq: u64, e: impl Into<String>) -> Self {
        Wire::Response {
            seq,
            ok: false,
            err: Some(e.into()),
            data: None,
        }
    }
}

// Cross-platform IPC bound. Remote/webpage data may be embedded in messages;
// refuse oversized frames before allocation or a synchronous pipe write.
pub const MAX_GRID_WIRE_BYTES: usize = 1024 * 1024;

// Bound admitted native requests independently of caller/worker counts.
pub(crate) const MAX_PENDING_RENDERER_REQUESTS: usize = 32;

/// The request deadline starts before acquiring its writer, not after I/O.
/// Keep this a separate admission bound: OS write/cancellation and short
/// metadata mutexes still have their own semantics.
pub(crate) fn lock_renderer_writer<'a, T>(
    writer: &'a std::sync::Mutex<T>,
    deadline: std::time::Instant,
    mut check: impl FnMut() -> Result<(), String>,
) -> Result<std::sync::MutexGuard<'a, T>, String> {
    use std::sync::TryLockError;
    loop {
        check()?;
        let remaining = deadline.saturating_duration_since(std::time::Instant::now());
        if remaining.is_zero() {
            return Err("GRID_WRITER_ADMISSION_TIMEOUT".into());
        }
        match writer.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(TryLockError::Poisoned(_)) => return Err("GRID_WRITER_POISONED".into()),
            Err(TryLockError::WouldBlock) => {
                std::thread::sleep(remaining.min(std::time::Duration::from_millis(10)))
            }
        }
    }
}

// Encode through a capped sink so a large local payload cannot allocate an
// unbounded encoded frame before the wire limit is checked.
pub(crate) fn encode_wire(msg: &Wire) -> std::io::Result<Vec<u8>> {
    use std::io::{Error, ErrorKind, Write};
    struct Frame(Vec<u8>);
    impl Write for Frame {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            if bytes.len() > (MAX_GRID_WIRE_BYTES - 1).saturating_sub(self.0.len()) {
                return Err(Error::new(ErrorKind::InvalidData, "GRID_WIRE_LIMIT"));
            }
            self.0.extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut frame = Frame(Vec::new());
    serde_json::to_writer(&mut frame, msg).map_err(|e| Error::new(ErrorKind::InvalidData, e))?;
    frame.0.push(b'\n');
    Ok(frame.0)
}

/// Generic complete-frame write. Native request callers use a deadline-aware
/// transport below rather than restarting a timeout on every partial write.
pub fn write_wire<W: std::io::Write>(w: &mut W, msg: &Wire) -> std::io::Result<()> {
    let line = encode_wire(msg)?;
    w.write_all(&line)?;
    w.flush()
}

/// Apply one frame budget across all partial native writes. Each platform
/// still owns cancellation/drain of the individual native operation.
pub(crate) fn write_frame_until(
    mut bytes: &[u8],
    deadline: std::time::Instant,
    mut write: impl FnMut(&[u8], std::time::Duration) -> std::io::Result<usize>,
) -> std::io::Result<()> {
    use std::io::{Error, ErrorKind};
    while !bytes.is_empty() {
        let remaining = deadline.saturating_duration_since(std::time::Instant::now());
        if remaining.is_zero() {
            return Err(Error::new(ErrorKind::TimedOut, "GRID_FRAME_WRITE_DEADLINE"));
        }
        match write(bytes, remaining.min(std::time::Duration::from_secs(2))) {
            Ok(0) => return Err(Error::new(ErrorKind::WriteZero, "GRID_FRAME_WRITE_ZERO")),
            Ok(n) if n <= bytes.len() => bytes = &bytes[n..],
            Ok(_) => return Err(Error::new(ErrorKind::InvalidData, "GRID_FRAME_WRITE_COUNT")),
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

/// Read at most one bounded JSON line without allocating for untrusted
/// oversized messages. Preserve BufRead's extra bytes for the next frame.
pub fn read_wire<R: std::io::BufRead>(r: &mut R) -> std::io::Result<Option<Wire>> {
    use std::io::{Error, ErrorKind};
    let mut bytes = Vec::new();
    loop {
        let available = r.fill_buf()?;
        if available.is_empty() {
            if bytes.is_empty() {
                return Ok(None);
            }
            return Err(Error::new(ErrorKind::UnexpectedEof, "GRID_WIRE_TRUNCATED"));
        }
        let n = available
            .iter()
            .position(|b| *b == b'\n')
            .map(|i| i + 1)
            .unwrap_or(available.len());
        if bytes.len().saturating_add(n) > MAX_GRID_WIRE_BYTES {
            return Err(Error::new(ErrorKind::InvalidData, "GRID_WIRE_LIMIT"));
        }
        let terminated = available[n - 1] == b'\n';
        bytes.extend_from_slice(&available[..n]);
        r.consume(n);
        if terminated {
            break;
        }
    }
    let message = serde_json::from_slice::<Wire>(&bytes[..bytes.len() - 1])
        .map_err(|e| Error::new(ErrorKind::InvalidData, e))?;
    Ok(Some(message))
}

#[cfg(test)]
mod framing_tests {
    use super::*;
    #[test]
    fn ordinary_renderer_and_grid_routes_never_alias() {
        let tab = tab_renderer_index("tab-2").unwrap();
        assert!(is_tab_renderer(tab));
        assert_ne!(tab, 2);
        assert_eq!(renderer_label(tab), "tab-2");
        assert_eq!(renderer_label(2), "grid-2");
        assert!(tab_renderer_index("tab-02").is_none());
        assert!(tab_renderer_index("tab-0").is_none());
        assert!(tab_renderer_index("grid-2").is_none());
        assert!(tab_renderer_index("tab-2147483648").is_none());
        let navigate = GridCmd::Navigate {
            id: "tab-2".into(),
            url: "about:blank".into(),
        };
        assert!(navigate.targets(tab));
        assert!(!navigate.targets(2));
        assert!(!GridCmd::HideWindow {
            id: "grid-2".into()
        }
        .targets(tab));
        assert!(valid_renderer_event(
            tab,
            "tab-navigated",
            &serde_json::json!({"id":"tab-2","url":"about:blank"})
        ));
        assert!(!valid_renderer_event(
            tab,
            "tab-navigated",
            &serde_json::json!({"id":"grid-2","url":"about:blank"})
        ));
    }

    #[test]
    fn only_pristine_blank_and_layout_commands_preserve_automatic_reclaim() {
        let id = "tab-1".to_owned();
        assert!(GridCmd::CreateTab {
            id: id.clone(),
            url: "about:blank".into()
        }
        .preserves_pristine_blank());
        assert!(!GridCmd::CreateTab {
            id: id.clone(),
            url: "https://example.test".into()
        }
        .preserves_pristine_blank());
        assert!(!GridCmd::Navigate {
            id: id.clone(),
            url: "about:blank".into()
        }
        .preserves_pristine_blank());
        assert!(!GridCmd::Eval {
            id: id.clone(),
            js: "history.back()".into()
        }
        .preserves_pristine_blank());
        assert!(!GridCmd::CaptureStart {
            id: id.clone(),
            ticket: "fixture".into()
        }
        .allowed_during_blank_reclaim());
        assert!(GridCmd::HideWindow { id: id.clone() }.allowed_during_blank_reclaim());
        assert!(GridCmd::HibernationProbe { id }.allowed_during_blank_reclaim());
        assert!(!GridCmd::Ping.allowed_during_blank_reclaim());
    }

    #[test]
    fn private_services_are_route_bound_and_debug_redacted() {
        let index = tab_renderer_index("tab-4").unwrap();
        let fill = GridCmd::FillCredential {
            id: "tab-4".into(),
            origin: "https://example.test".into(),
            username: "fixture-user".into(),
            password: "fixture-secret".into(),
        };
        assert!(fill.targets(index));
        assert!(!fill.targets(4));
        assert!(!fill.targets(tab_renderer_index("tab-5").unwrap()));
        assert!(!format!("{fill:?}").contains("fixture-secret"));
        let capture = GridCmd::CaptureRead {
            id: "tab-4".into(),
            ticket: "fixture".into(),
            offset: 0,
        };
        assert!(capture.targets(index));
        assert!(!capture.targets(4));
        assert!(!valid_renderer_event(
            4,
            "renderer-resource",
            &serde_json::json!({"id":"grid-4","resource":{}})
        ));
    }

    #[test]
    fn renderer_ready_and_event_route_are_exact() {
        use serde_json::json;
        let ready = renderer_ready(2);
        assert!(is_renderer_ready(2, &ready));
        assert!(!is_renderer_ready(3, &ready));
        assert!(!is_renderer_ready(2, &Wire::ok(1)));
        assert!(valid_renderer_event(
            2,
            "tab-navigated",
            &json!({"id":"grid-2","url":"about:blank"})
        ));
        assert!(!valid_renderer_event(
            2,
            "tab-navigated",
            &json!({"id":"tab-2","url":"about:blank"})
        ));
        assert!(!valid_renderer_event(
            2,
            "grid-load-failed",
            &json!({"index":"3","url":"about:blank"})
        ));
        assert!(!valid_renderer_event(
            2,
            "renderer-ready",
            &json!({"index":2})
        ));
        assert!(!valid_renderer_event(
            2,
            "arbitrary-host-event",
            &json!(null)
        ));
        assert!(valid_renderer_event(2, "open-terminal", &json!(null)));
        let tab = tab_renderer_index("tab-2").unwrap();
        assert!(valid_renderer_event(
            tab,
            "browser-tabs://shell-shortcut",
            &json!({"id":"tab-2","action":"address"})
        ));
        assert!(!valid_renderer_event(
            tab,
            "browser-tabs://shell-shortcut",
            &json!({"id":"tab-3","action":"address"})
        ));
        assert!(!valid_renderer_event(
            tab,
            "browser-tabs://shell-shortcut",
            &json!({"id":"tab-2","action":"arbitrary"})
        ));
        assert!(!valid_renderer_event(
            2,
            "browser-tabs://shell-shortcut",
            &json!({"id":"grid-2","action":"address"})
        ));
    }

    #[test]
    fn invalid_native_geometry_is_rejected() {
        let rect = IpcRect {
            x: -30000.0,
            y: 10.0,
            w: 800.0,
            h: 600.0,
        };
        assert!(rect.validate().is_ok());
        assert!(IpcRect {
            w: f64::NAN,
            ..rect
        }
        .validate()
        .is_err());
        assert!(IpcRect { h: 0.0, ..rect }.validate().is_err());
        assert!(IpcRect {
            x: f64::INFINITY,
            ..rect
        }
        .validate()
        .is_err());
        assert!(IpcRect { w: 32769.0, ..rect }.validate().is_err());
    }

    #[test]
    fn worker_route_and_sequence_are_fenced_before_native_dispatch() {
        let mut fence = GridRequestFence::default();
        let valid = GridCmd::Navigate {
            id: "grid-2".into(),
            url: "about:blank".into(),
        };
        let foreign = GridCmd::CreateTab {
            id: "tab-1".into(),
            url: "about:blank".into(),
        };
        assert_eq!(
            fence.admit(2, 0, &valid),
            Err("GRID_REQUEST_SEQUENCE_REJECTED")
        );
        assert!(fence.admit(2, 1, &valid).is_ok());
        assert_eq!(
            fence.admit(2, 1, &valid),
            Err("GRID_REQUEST_SEQUENCE_REJECTED")
        );
        assert_eq!(
            fence.admit(2, 2, &foreign),
            Err("GRID_REQUEST_TARGET_REJECTED")
        );
        assert!(fence.admit(2, 3, &GridCmd::Ping).is_ok());
        assert_eq!(
            fence.admit(2, 2, &valid),
            Err("GRID_REQUEST_SEQUENCE_REJECTED")
        );
        assert!(!GridCmd::HideWindow {
            id: "grid-3".into()
        }
        .targets(2));
    }

    #[test]
    fn sequence_exhaustion_never_wraps_or_reuses_a_request_identity() {
        use std::sync::atomic::{AtomicU64, Ordering};
        let counter = AtomicU64::new(u64::MAX - 1);
        assert_eq!(next_request_sequence(&counter).unwrap(), u64::MAX - 1);
        assert!(next_request_sequence(&counter).is_err());
        assert_eq!(counter.load(Ordering::SeqCst), u64::MAX);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_peer_credentials_come_from_kernel() {
        let (first, second) = std::os::unix::net::UnixStream::pair().unwrap();
        assert_eq!(linux_peer_pid(&first).unwrap(), std::process::id());
        assert_eq!(linux_peer_pid(&second).unwrap(), std::process::id());
    }

    #[test]
    fn two_requests_survive_shared_bufreader_without_losing_prefetched_frames() {
        let mut buffer = Vec::new();
        write_wire(
            &mut buffer,
            &Wire::Request {
                seq: 1,
                cmd: GridCmd::Ping,
                native_document: None,
            },
        )
        .unwrap();
        write_wire(
            &mut buffer,
            &Wire::Request {
                seq: 2,
                cmd: GridCmd::Ping,
                native_document: None,
            },
        )
        .unwrap();
        let mut reader = std::io::BufReader::new(buffer.as_slice());
        assert!(matches!(
            read_wire(&mut reader).unwrap(),
            Some(Wire::Request { seq: 1, .. })
        ));
        assert!(matches!(
            read_wire(&mut reader).unwrap(),
            Some(Wire::Request { seq: 2, .. })
        ));
        assert!(read_wire(&mut reader).unwrap().is_none());
    }
    #[test]
    fn rejects_oversized_line_and_truncated_frame() {
        let huge = vec![b'x'; MAX_GRID_WIRE_BYTES + 2];
        let mut reader = std::io::BufReader::new(huge.as_slice());
        assert_eq!(
            read_wire(&mut reader).unwrap_err().kind(),
            std::io::ErrorKind::InvalidData
        );
        let mut reader = std::io::BufReader::new(b"{".as_slice());
        assert_eq!(
            read_wire(&mut reader).unwrap_err().kind(),
            std::io::ErrorKind::UnexpectedEof
        );
    }
}

/// Viewport data is advisory, bounded, and contains no DOM or form values.
pub(crate) fn checked_viewport(encoded: &str, address: &str) -> Result<(f64, f64), String> {
    if encoded.len() > 32 * 1024 {
        return Err("TAB_VIEWPORT_INVALID".into());
    }
    let value: serde_json::Value =
        serde_json::from_str(encoded).map_err(|_| "TAB_VIEWPORT_INVALID")?;
    if value["address"].as_str() != Some(address) || value["protected"].as_bool() != Some(false) {
        return Err("TAB_VIEWPORT_PROTECTED_OR_STALE".into());
    }
    let x = value["scrollX"].as_f64().ok_or("TAB_VIEWPORT_INVALID")?;
    let y = value["scrollY"].as_f64().ok_or("TAB_VIEWPORT_INVALID")?;
    if !valid_viewport(x, y) {
        return Err("TAB_VIEWPORT_INVALID".into());
    }
    Ok((x, y))
}
pub(crate) fn valid_viewport(x: f64, y: f64) -> bool {
    x.is_finite() && y.is_finite() && x.abs() <= 100_000_000.0 && y.abs() <= 100_000_000.0
}

/// "deferred" is permitted only before any write, so a later retry cannot
/// mistake a partial scroll from our own earlier attempt for page-owned state.
pub(crate) fn viewport_restore_script(address: &str, x: f64, y: f64) -> Result<String, String> {
    if !restorable_address(address) || !valid_viewport(x, y) {
        return Err("TAB_VIEWPORT_INVALID".into());
    }
    let address = serde_json::to_string(address).map_err(|_| "TAB_VIEWPORT_INVALID")?;
    Ok(format!("(() => {{ if(location.href!=={} ) return 'stale'; if(document.readyState!=='complete') return 'deferred'; const x={:.3}, y={:.3}; const matches=()=>Math.abs(window.scrollX-x)<=1&&Math.abs(window.scrollY-y)<=1; if(matches()) return 'applied'; if(window.scrollX!==0||window.scrollY!==0) return 'skip_nonzero'; window.scrollTo({{left:x,top:y,behavior:'instant'}}); return matches()?'applied':'not_restored'; }})()",address,x,y))
}
