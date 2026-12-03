import type { NativeBuildIdentity } from "../types";
export interface FrontendBuildIdentity {
  commit: string | null;
  branch: string | null;
  tree: string;
  policy_sha256: string;
  mode: string;
}
export function nativeErrorMessage(error: unknown, fallback?: string): string;
export function compareBuildIdentity(frontend: FrontendBuildIdentity | null, native: NativeBuildIdentity | null): "unknown" | "mismatch" | "unverified" | "matching-source";
export function defaultBrowserAction(native: NativeBuildIdentity | null): "direct" | "system-settings" | "unsupported" | "unknown";

export type CaptureMode = "current_document" | "independent_address" | "interactive_address";
export interface CaptureCapabilities {
  current_document: boolean;
  independent_address: boolean;
  interactive_address: boolean;
  max_png_bytes: number;
  max_dimension_px: number;
  max_pixels: number;
  isolated_memory_bytes: number;
  isolated_deadline_seconds: number;
  interactive_wait_seconds: number;
}
export function projectCaptureCapabilities(value: unknown): CaptureCapabilities | null;
export function captureModeAvailable(capabilities: CaptureCapabilities | null, mode: CaptureMode): boolean;

export function secureFileAdapter(native: NativeBuildIdentity | null): "linux-dirfd" | "windows-handle" | "unsupported" | "unknown";
