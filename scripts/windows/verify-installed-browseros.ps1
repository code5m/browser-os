# BrowserOS Windows installed payload verification or release-window smoke test.
# Not proof of Bilibili login or a full interactive GUI acceptance.
[CmdletBinding()]
param(
  [string]$ExePath = 'src-tauri\target\release\mvp-browser-os.exe',
  [string]$EvidenceDir = (Join-Path $env:TEMP 'browseros-windows-gui-smoke'),
  [int]$TimeoutSeconds = 45,
  [switch]$CaptureScreenshot,
  [switch]$StopLaunched,
  [switch]$PayloadOnly,
  [string]$ExpectedReleaseDirectory,
  [string]$ExpectedRuntimeDirectory,
  [string]$SourceSha
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) {
  throw "Release executable not found: $ExePath. Build or install a Windows release first."
}
$exe = (Resolve-Path -LiteralPath $ExePath).Path
$hash = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
if ($PayloadOnly) {
  if ($SourceSha -notmatch '^[0-9a-f]{40}$' -or
      [string]::IsNullOrWhiteSpace($ExpectedReleaseDirectory) -or
      [string]::IsNullOrWhiteSpace($ExpectedRuntimeDirectory)) {
    throw 'NSIS_PAYLOAD_EXPECTED_SOURCE_REQUIRED'
  }
  $installedRoot = Split-Path -Parent $exe
  $expectedExe = [IO.Path]::GetFullPath((Join-Path $ExpectedReleaseDirectory 'mvp-browser-os.exe'))
  if ([StringComparer]::OrdinalIgnoreCase.Equals($exe, $expectedExe)) {
    throw 'NSIS_PAYLOAD_EXPECTS_INSTALLED_COPY'
  }
  foreach ($directory in @($installedRoot, (Join-Path $installedRoot 'windows-lsp'), $ExpectedReleaseDirectory, $ExpectedRuntimeDirectory)) {
    if (-not (Test-Path -LiteralPath $directory -PathType Container) -or
        ((Get-Item -LiteralPath $directory).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw 'NSIS_PAYLOAD_DIRECTORY_INVALID'
    }
  }
  $expectedFiles = [ordered]@{
    'mvp-browser-os.exe' = Join-Path $ExpectedReleaseDirectory 'mvp-browser-os.exe'
  }
  foreach ($name in @('rust-analyzer.exe', 'runtime.json', 'LICENSE-MIT', 'LICENSE-APACHE', 'Cargo.lock')) {
    $expectedFiles[('windows-lsp/' + $name)] = Join-Path $ExpectedRuntimeDirectory $name
  }
  # Tauri v2's bundler patches the *in-installer* executable token from
  # __TAURI_BUNDLE_TYPE_VAR_UNK to __TAURI_BUNDLE_TYPE_VAR_NSS and then restores
  # target/release's unsigned, unpatched executable (tauri-bundler bundle.rs).
  # Thus hashing the installed NSIS exe against the restored release exe is
  # provably wrong. Derive the exact 27-byte patched payload hash in memory,
  # permitting no other byte, length, or resource changes.
  function Get-ExpectedNsisExecutableHash([string]$ReleaseExecutable) {
    $metadata = Get-Item -LiteralPath $ReleaseExecutable
    if ($metadata.Length -le 0 -or $metadata.Length -gt 268435456) {
      throw 'NSIS_PAYLOAD_SOURCE_BINARY_SIZE_INVALID'
    }
    [byte[]]$bytes = [IO.File]::ReadAllBytes($ReleaseExecutable)
    [byte[]]$old = [Text.Encoding]::ASCII.GetBytes('__TAURI_BUNDLE_TYPE_VAR_UNK')
    [byte[]]$new = [Text.Encoding]::ASCII.GetBytes('__TAURI_BUNDLE_TYPE_VAR_NSS')
    if ($old.Length -ne $new.Length) {
      throw 'NSIS_PAYLOAD_PATCH_TOKEN_LENGTH_INVALID'
    }
    $found = -1
    $cursor = 0
    while ($cursor -le $bytes.Length - $old.Length) {
      $candidate = [Array]::IndexOf($bytes, $old[0], $cursor)
      if ($candidate -lt 0 -or $candidate -gt $bytes.Length - $old.Length) {
        break
      }
      $same = $true
      for ($index = 1; $index -lt $old.Length; $index++) {
        if ($bytes[$candidate + $index] -ne $old[$index]) {
          $same = $false
          break
        }
      }
      if ($same) {
        if ($found -ge 0) {
          throw 'NSIS_PAYLOAD_SOURCE_PATCH_TOKEN_AMBIGUOUS'
        }
        $found = $candidate
      }
      $cursor = $candidate + 1
    }
    if ($found -lt 0) {
      throw 'NSIS_PAYLOAD_SOURCE_PATCH_TOKEN_MISSING'
    }
    [Array]::Copy($new, 0, $bytes, $found, $new.Length)
    return [Convert]::ToHexString(
      [Security.Cryptography.SHA256]::HashData($bytes)
    ).ToLowerInvariant()
  }

  $verified = [ordered]@{}
  $inventory = [ordered]@{}
  $mismatches = [System.Collections.Generic.List[string]]::new()
  foreach ($entry in $expectedFiles.GetEnumerator()) {
    $installed = Join-Path $installedRoot $entry.Key
    if (-not (Test-Path -LiteralPath $entry.Value -PathType Leaf) -or
        -not (Test-Path -LiteralPath $installed -PathType Leaf)) {
      throw "NSIS_PAYLOAD_FILE_MISSING:$($entry.Key)"
    }
    $sourceItem = Get-Item -LiteralPath $entry.Value
    $installedItem = Get-Item -LiteralPath $installed
    if (($sourceItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        ($installedItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw "NSIS_PAYLOAD_REPARSE_POINT:$($entry.Key)"
    }
    $releaseHash = (Get-FileHash -LiteralPath $entry.Value -Algorithm SHA256).Hash.ToLowerInvariant()
    $expectedHash = if ($entry.Key -ceq 'mvp-browser-os.exe') {
      Get-ExpectedNsisExecutableHash $entry.Value
    } else {
      $releaseHash
    }
    $actualHash = (Get-FileHash -LiteralPath $installed -Algorithm SHA256).Hash.ToLowerInvariant()
    $match = $actualHash -ceq $expectedHash -and $installedItem.Length -eq $sourceItem.Length
    $inventory[$entry.Key] = [ordered]@{
      restored_release_sha256 = $releaseHash
      expected_nsis_sha256 = $expectedHash
      installed_sha256 = $actualHash
      expected_bytes = [int64]$sourceItem.Length
      installed_bytes = [int64]$installedItem.Length
      match = [bool]$match
    }
    if ($actualHash -cne $expectedHash -or $installedItem.Length -ne $sourceItem.Length) {
      $mismatches.Add([string]$entry.Key)
    } else {
      $verified[$entry.Key] = $actualHash
    }
  }
  New-Item -ItemType Directory -Path $EvidenceDir -Force | Out-Null
  if ($mismatches.Count -gt 0) {
    # Report ALL six verified payload files before rejecting the install.
    # A digest and byte count distinguish a stale source, signing, and wrong
    # install origin; failure evidence is produced without copying executables.
    $mismatchReport = [ordered]@{
      status = 'NSIS_PAYLOAD_MISMATCH'
      source_sha = $SourceSha
      payload_pass = $false
      gui_pass = $false
      mismatched_files = @($mismatches.ToArray())
      files = $inventory
    }
    [IO.File]::WriteAllText(
      (Join-Path $EvidenceDir 'payload-mismatch.json'),
      ($mismatchReport | ConvertTo-Json -Depth 6) + [Environment]::NewLine,
      [Text.UTF8Encoding]::new($false)
    )
    Write-Host ('NSIS_PAYLOAD_MISMATCH_EVIDENCE=' + ($mismatchReport | ConvertTo-Json -Depth 6 -Compress))
    throw "NSIS_PAYLOAD_HASH_MISMATCH:$($mismatches -join ',')"
  }
  $payloadReport = [ordered]@{
    status = 'PACKAGE_PAYLOAD_PASS_GUI_PENDING'
    source_sha = $SourceSha
    gui_pass = $false
    real_bfc_login_verified = $false
    files = $verified
  }
  $json = $payloadReport | ConvertTo-Json -Depth 5
  [IO.File]::WriteAllText(
    (Join-Path $EvidenceDir 'package-payload.json'),
    $json + [Environment]::NewLine,
    [Text.UTF8Encoding]::new($false)
  )
  Write-Host 'NSIS_INSTALLED_PAYLOAD=PASS files=6 GUI=GUI_PENDING'
  Write-Host $json
  return
}
$existing = @(Get-Process -Name 'mvp-browser-os' -ErrorAction SilentlyContinue)
if ($existing.Count -gt 0) {
  throw 'BrowserOS is already running. Close the application normally before this isolated smoke test.'
}
New-Item -ItemType Directory -Path $EvidenceDir -Force | Out-Null
$started = Get-Date
$proc = $null
$failureStage = 'launch'
$exitCode = $null
try {
  $proc = Start-Process -FilePath $exe -PassThru
  $failureStage = 'wait_for_main_window'
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $observedWindowHandle = [IntPtr]::Zero
  $observedWindowTitle = $null
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    $proc.Refresh()
    if ($proc.HasExited) {
      $failureStage = 'exited_before_main_window'
      $exitCode = $proc.ExitCode
      throw "BrowserOS exited before window creation. ExitCode=$exitCode"
    }
    $candidateHandle = $proc.MainWindowHandle
    if ($candidateHandle -ne [IntPtr]::Zero) {
      $observedWindowTitle = $proc.MainWindowTitle
      $observedWindowHandle = $candidateHandle
      break
    }
  }
  if ($observedWindowHandle -eq [IntPtr]::Zero) {
    $failureStage = 'window_timeout'
    throw 'WINDOW_SMOKE_PENDING: release process did not expose a top-level window.'
  }
  # Validate the process we launched, not merely the executable path supplied
  # by the caller. Windows observes the process image path and the on-disk
  # file digest; this is not a hash of mapped executable memory.
  $failureStage = 'verify_process_image'
  $proc.Refresh()
  if ($proc.HasExited) { throw 'WINDOW_SMOKE_PROCESS_EXITED' }
  $observedExe = $proc.MainModule.FileName
  if (-not [StringComparer]::OrdinalIgnoreCase.Equals($exe, [IO.Path]::GetFullPath($observedExe))) {
    throw 'WINDOW_SMOKE_PROCESS_IMAGE_MISMATCH'
  }
  $observedHash = (Get-FileHash -LiteralPath $observedExe -Algorithm SHA256).Hash
  if ($observedHash -cne $hash) { throw 'WINDOW_SMOKE_PROCESS_IMAGE_HASH_MISMATCH' }
  $observedStartTime = $proc.StartTime.ToUniversalTime().ToString('o')
  $proc.Refresh()
  if ($proc.HasExited -or $proc.MainWindowHandle -ne $observedWindowHandle) {
    throw 'WINDOW_SMOKE_PROCESS_OR_WINDOW_CHANGED'
  }
  $failureStage = 'write_window_receipt'
  $report = [ordered]@{
    status = 'WINDOW_SMOKE_PASS_GUI_PENDING'
    gui_pass = $false
    real_bfc_login_verified = $false
    executable = $exe
    sha256 = $hash
    observed_process_image_sha256 = $observedHash
    observed_process_start_utc = $observedStartTime
    image_evidence_kind = 'process-image-path-and-on-disk-digest'
    source_sha_claimed = if ($SourceSha -match '^[0-9a-f]{40}
    window_handle = $observedWindowHandle.ToInt64()
    window_title = $observedWindowTitle
    started_at = $started.ToString('o')
  }
  if ($CaptureScreenshot) {
    # Screenshot stays on the local device and can contain private account data.
    try {
      Add-Type -AssemblyName System.Drawing
      $source = @'
using System;
using System.Runtime.InteropServices;
public static class BrowserOSWindowRect {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
}
'@
      Add-Type -TypeDefinition $source -ErrorAction Stop
      $rect = New-Object BrowserOSWindowRect+RECT
      # Capture only the same observed window if the process still owns it.
      $proc.Refresh()
      if ($proc.HasExited -or $proc.MainWindowHandle -ne $observedWindowHandle) {
        throw 'Observed main window is no longer current; screenshot not captured.'
      }
      if (-not [BrowserOSWindowRect]::GetWindowRect($observedWindowHandle,[ref]$rect)) {
        throw 'Cannot query main window rectangle'
      }
      $width = $rect.Right - $rect.Left
      $height = $rect.Bottom - $rect.Top
      if ($width -lt 300 -or $height -lt 200) {
        throw "Window suspiciously small: $width x $height"
      }
      $bitmap = [System.Drawing.Bitmap]::new($width,$height)
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      try {
        $graphics.CopyFromScreen($rect.Left,$rect.Top,0,0,$bitmap.Size)
        $output = Join-Path $EvidenceDir "browseros-window-pid$($proc.Id).png"
        $bitmap.Save($output,[System.Drawing.Imaging.ImageFormat]::Png)
        $report.screenshot_local_only = $output
        $report.window_width = $width
        $report.window_height = $height
      } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
      }
    } catch {
      $report.screenshot_pending_reason = $_.Exception.Message
    }
  }
  $evidencePath = Join-Path $EvidenceDir "browseros-window-pid$($proc.Id).json"
  $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $evidencePath -Encoding utf8
  Write-Host ($report | ConvertTo-Json -Depth 5)
} catch {
  $originalError = $_
  $failure = [ordered]@{
    status = 'WINDOW_SMOKE_FAILED_GUI_PENDING'
    gui_pass = $false
    real_bfc_login_verified = $false
    stage = $failureStage
    executable = $exe
    sha256 = $hash
    pid = if ($null -ne $proc) { $proc.Id } else { $null }
    exit_code = $exitCode
    timeout_seconds = $TimeoutSeconds
    started_at = $started.ToString('o')
    finished_at = (Get-Date).ToString('o')
    error = $originalError.Exception.Message
  }
  try {
    $failurePath = Join-Path $EvidenceDir "browseros-window-failure-$([guid]::NewGuid().ToString('N')).json"
    [IO.File]::WriteAllText($failurePath, ($failure | ConvertTo-Json -Depth 5),
      [Text.UTF8Encoding]::new($false))
    Write-Host "Windows smoke failure evidence: $failurePath"
  } catch {
    Write-Warning "Could not save Windows smoke failure evidence: $($_.Exception.Message)" -WarningAction Continue
  }
  throw $originalError
} finally {
  # Only stop this script's process when explicitly requested. Never stop
  # other BrowserOS or unrelated user processes.
  if ($StopLaunched -and $proc -and -not $proc.HasExited) {
    Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue
  }
}
) { $SourceSha } else { $null }
    pid = $proc.Id
    window_handle = $observedWindowHandle.ToInt64()
    window_title = $observedWindowTitle
    started_at = $started.ToString('o')
  }
  if ($CaptureScreenshot) {
    # Screenshot stays on the local device and can contain private account data.
    try {
      Add-Type -AssemblyName System.Drawing
      $source = @'
using System;
using System.Runtime.InteropServices;
public static class BrowserOSWindowRect {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
}
'@
      Add-Type -TypeDefinition $source -ErrorAction Stop
      $rect = New-Object BrowserOSWindowRect+RECT
      # Capture only the same observed window if the process still owns it.
      $proc.Refresh()
      if ($proc.HasExited -or $proc.MainWindowHandle -ne $observedWindowHandle) {
        throw 'Observed main window is no longer current; screenshot not captured.'
      }
      if (-not [BrowserOSWindowRect]::GetWindowRect($observedWindowHandle,[ref]$rect)) {
        throw 'Cannot query main window rectangle'
      }
      $width = $rect.Right - $rect.Left
      $height = $rect.Bottom - $rect.Top
      if ($width -lt 300 -or $height -lt 200) {
        throw "Window suspiciously small: $width x $height"
      }
      $bitmap = [System.Drawing.Bitmap]::new($width,$height)
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      try {
        $graphics.CopyFromScreen($rect.Left,$rect.Top,0,0,$bitmap.Size)
        $output = Join-Path $EvidenceDir "browseros-window-pid$($proc.Id).png"
        $bitmap.Save($output,[System.Drawing.Imaging.ImageFormat]::Png)
        $report.screenshot_local_only = $output
        $report.window_width = $width
        $report.window_height = $height
      } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
      }
    } catch {
      $report.screenshot_pending_reason = $_.Exception.Message
    }
  }
  $evidencePath = Join-Path $EvidenceDir "browseros-window-pid$($proc.Id).json"
  $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $evidencePath -Encoding utf8
  Write-Host ($report | ConvertTo-Json -Depth 5)
} catch {
  $originalError = $_
  $failure = [ordered]@{
    status = 'WINDOW_SMOKE_FAILED_GUI_PENDING'
    gui_pass = $false
    real_bfc_login_verified = $false
    stage = $failureStage
    executable = $exe
    sha256 = $hash
    pid = if ($null -ne $proc) { $proc.Id } else { $null }
    exit_code = $exitCode
    timeout_seconds = $TimeoutSeconds
    started_at = $started.ToString('o')
    finished_at = (Get-Date).ToString('o')
    error = $originalError.Exception.Message
  }
  try {
    $failurePath = Join-Path $EvidenceDir "browseros-window-failure-$([guid]::NewGuid().ToString('N')).json"
    [IO.File]::WriteAllText($failurePath, ($failure | ConvertTo-Json -Depth 5),
      [Text.UTF8Encoding]::new($false))
    Write-Host "Windows smoke failure evidence: $failurePath"
  } catch {
    Write-Warning "Could not save Windows smoke failure evidence: $($_.Exception.Message)" -WarningAction Continue
  }
  throw $originalError
} finally {
  # Only stop this script's process when explicitly requested. Never stop
  # other BrowserOS or unrelated user processes.
  if ($StopLaunched -and $proc -and -not $proc.HasExited) {
    Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue
  }
}
