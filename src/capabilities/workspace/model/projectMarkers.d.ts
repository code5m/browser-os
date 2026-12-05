type MarkerEntry = { name: string; is_dir: boolean; path?:string; size?:number };
export function detectProjectMarkers(entries: readonly MarkerEntry[]): string[];
export function createProjectMarkerIndex(
  readDir: (path: string) => Promise<readonly MarkerEntry[]>,
  results: Map<string, string[] | null>,
  limits?: { concurrency?: number; cacheLimit?: number; queueLimit?: number; catalog?: Map<string, string[]>; catalogLimit?: number; onCatalogLimit?: () => void; inspectLinked?: (path:string,entries:readonly MarkerEntry[],current:()=>boolean)=>Promise<boolean> }
): {
  request(path: string): () => void;
  remember(path: string, entries: readonly MarkerEntry[] | null): void;
  invalidate(): void;
};
