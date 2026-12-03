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
