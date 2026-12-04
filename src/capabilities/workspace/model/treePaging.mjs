/** Presentation-only directory pagination; native listing and authorization are unchanged. */
export const TREE_PAGE_SIZE = 200;
export function treePageCount(length, size = TREE_PAGE_SIZE) {
  return Math.max(1, Math.ceil(length / size));
}
export function treePageForIndex(index, length, size = TREE_PAGE_SIZE) {
  if (!Number.isInteger(index) || index < 0 || index >= length) return null;
  return Math.floor(index / size);
}
export function treePageSlice(entries, page, size = TREE_PAGE_SIZE) {
  const current = Math.max(0, Math.min(treePageCount(entries.length, size)-1, Number.isInteger(page)?page:0));
  return entries.slice(current*size,(current+1)*size);
}
