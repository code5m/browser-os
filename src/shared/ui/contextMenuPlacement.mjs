// Pure CSS-pixel placement, constrained to the owning non-browser work area.
const clamp = (n, min, max) => Math.max(min, Math.min(n, Math.max(min, max)));

export function placeContextMenu(point, size, bounds) {
  return {
    x: clamp(point.x, bounds.left, bounds.right - size.width),
    y: clamp(point.y, bounds.top, bounds.bottom - size.height),
  };
}

export function placeContextSubmenu(main, anchorTop, size, bounds, minimumSideWidth = 128) {
  const right = Math.max(0, bounds.right - main.right + 1);
  const left = Math.max(0, main.left - bounds.left + 1);
  /** @type {"right" | "left" | "replace"} */
  const side = right >= size.width ? "right" : left >= size.width ? "left" :
    Math.max(right, left) >= minimumSideWidth ? (right >= left ? "right" : "left") : "replace";
  const width = Math.min(size.width, side === "right" ? right :
    side === "left" ? left : bounds.right - bounds.left);
  const x = side === "right" ? main.right - 1 : side === "left" ? main.left - width + 1 : main.left;
  return { side, width, ...placeContextMenu({ x, y: side === "replace" ? main.top : anchorTop },
    { width, height: size.height }, bounds) };
}
