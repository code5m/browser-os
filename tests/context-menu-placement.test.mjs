import test from "node:test";
import assert from "node:assert/strict";
import { placeContextMenu, placeContextSubmenu } from "../src/shared/ui/contextMenuPlacement.mjs";
const bounds = { left: 10, top: 20, right: 800, bottom: 600 };
test("root stays inside its owning work area", () => {
  assert.deepEqual(placeContextMenu({ x: 790, y: 590 }, { width: 224, height: 300 }, bounds), { x: 576, y: 300 });
});
test("submenu opens right aligned with the active row", () => {
  const result = placeContextSubmenu({ left: 50, right: 274, top: 50 }, 123, { width: 248, height: 200 }, bounds);
  assert.deepEqual(result, { side: "right", width: 248, x: 273, y: 123 });
});
test("submenu flips left and avoids the bottom edge", () => {
  const result = placeContextSubmenu({ left: 560, right: 784, top: 260 }, 550, { width: 248, height: 260 }, bounds);
  assert.deepEqual(result, { side: "left", width: 248, x: 313, y: 340 });
});
test("both sides constrained: shrink or replace without escaping the work area", () => {
  const result = placeContextSubmenu({ left: 225, right: 449, top: 100 }, 150, { width: 248, height: 100 }, { ...bounds, right: 640 });
  assert.equal(result.side, "left"); assert.equal(result.width, 216);
  const narrow = placeContextSubmenu({ left: 20, right: 244, top: 100 }, 150, { width: 248, height: 100 }, { ...bounds, right: 300 });
  assert.equal(narrow.side, "replace"); assert.equal(narrow.y, 100); assert.ok(narrow.x + narrow.width <= 300);
});
