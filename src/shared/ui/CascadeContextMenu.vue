<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import ContextMenu from "./ContextMenu.vue";
import { placeContextMenu, placeContextSubmenu } from "./contextMenuPlacement.mjs";

const props = defineProps<{ x: number; y: number; boundary: HTMLElement | null; formMode?: boolean }>();
const emit = defineEmits<{ dismiss: [] }>();
provide("browseros.cascade-menu", true);

const host = ref<HTMLElement | null>(null);
const active = ref("");
const mainPosition = ref({ x: props.x, y: props.y });
const subPosition = ref({ x: props.x, y: props.y });
const side = ref<"left" | "right" | "replace">("right");
const availableWidth = ref(224);
const availableHeight = ref(400);
const subWidth = ref(248);
const positioned = ref(false);
const subPositioned = ref(false);
let previousFocus: HTMLElement | null = null;
let observer: ResizeObserver | null = null;
let scheduled = false;
let alive = true;

const main = () => host.value?.querySelector<HTMLElement>(".cascade-main");
const sub = () => host.value?.querySelector<HTMLElement>(".cascade-sub");
const trigger = () => Array.from(main()?.querySelectorAll<HTMLElement>("[data-menu-group]") ?? [])
  .find(el => el.dataset.menuGroup === active.value);
function menuItems(panel?: HTMLElement | null) {
  return Array.from(panel?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])
    .filter(el => !el.closest("[hidden]"));
}
function focusItem(panel?: HTMLElement | null, last = false) {
  const items = menuItems(panel);
  (last ? items.at(-1) : items[0])?.focus({ preventScroll: true });
}

function bounds() {
  const r = props.boundary?.getBoundingClientRect();
  return {
    left: Math.max(4, (r?.left ?? 0) + 4),
    top: Math.max(4, (r?.top ?? 0) + 4),
    right: Math.min(window.innerWidth - 4, (r?.right ?? window.innerWidth) - 4),
    bottom: Math.min(window.innerHeight - 4, (r?.bottom ?? window.innerHeight) - 4),
  };
}
const mainStyle = computed(() => ({
  width: Math.min(224, availableWidth.value) + "px", minWidth: "0",
  maxHeight: availableHeight.value + "px", boxSizing: "border-box" as const,
  visibility: positioned.value && !(active.value && side.value === "replace" && subPositioned.value) ? "visible" : "hidden",
}));
const subStyle = computed(() => ({
  width: subWidth.value + "px", minWidth: "0", maxHeight: availableHeight.value + "px",
  boxSizing: "border-box" as const, visibility: subPositioned.value ? "visible" : "hidden",
}));
async function position() {
  if (!alive) return;
  const b = bounds();
  if (b.right <= b.left || b.bottom <= b.top) { emit("dismiss"); return; }
  availableWidth.value = b.right - b.left;
  availableHeight.value = b.bottom - b.top;
  await nextTick();
  const root = main();
  if (!alive || !root) return;
  mainPosition.value = placeContextMenu({ x: props.x, y: props.y },
    { width: root.offsetWidth, height: root.offsetHeight }, b);
  positioned.value = true;
  await nextTick();
  const child = sub(), anchor = trigger();
  if (!alive || !active.value || !child || !anchor) return;
  const mainRect = root.getBoundingClientRect();
  const anchorRect = anchor.getBoundingClientRect();
  if (anchorRect.bottom <= mainRect.top || anchorRect.top >= mainRect.bottom) { void closeGroup(); return; }
  const layout = placeContextSubmenu(mainRect, anchorRect.top,
    { width: Math.min(248, availableWidth.value), height: child.offsetHeight }, b);
  side.value = layout.side;
  subWidth.value = layout.width;
  // A narrower pane can wrap labels and the fallback adds a Back row.
  await nextTick();
  if (!alive || child !== sub() || anchor !== trigger()) return;
  const placed = placeContextSubmenu(mainRect, anchorRect.top,
    { width: Math.min(248, availableWidth.value), height: child.offsetHeight }, b);
  subPosition.value = { x: placed.x, y: placed.y };
  subPositioned.value = true;
}
function schedulePosition() {
  if (scheduled || !alive) return;
  scheduled = true;
  void nextTick().then(async () => { try { await position(); } finally { scheduled = false; } });
}
async function openGroup(key: string, focus = false) {
  if (props.formMode) return;
  if (active.value !== key) {
    active.value = key;
    side.value = "right";
    subPositioned.value = false;
    subWidth.value = Math.min(248, availableWidth.value);
  }
  await nextTick();
  if (!alive || active.value !== key) return;
  const child = sub();
  if (child) observer?.observe(child);
  await position();
  if (alive && active.value === key && (focus || side.value === "replace")) focusItem(sub());
}
async function closeGroup(focus = false) {
  const anchor = trigger();
  const child = sub();
  if (child) observer?.unobserve(child);
  active.value = "";
  subPositioned.value = false;
  side.value = "right";
  await nextTick();
  if (focus && alive) anchor?.focus({ preventScroll: true });
}
function mainPointerOver(event: PointerEvent) {
  if (event.pointerType === "touch" || props.formMode) return;
  const item = (event.target as HTMLElement | null)?.closest<HTMLElement>(".ctx-item");
  if (!item || !main()?.contains(item)) return;
  const key = item.dataset.menuGroup;
  if (key && key !== active.value) void openGroup(key);
  else if (!key && active.value) void closeGroup();
}
function dismissWithFocus() {
  emit("dismiss");
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
}
function keydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  if (event.key === "Escape") {
    event.preventDefault(); event.stopPropagation(); dismissWithFocus(); return;
  }
  if (props.formMode) {
    if (event.key === "Tab") {
      const fields = Array.from(main()?.querySelectorAll<HTMLElement>("input, button:not([disabled])") ?? []);
      const i = fields.indexOf(target);
      if (fields.length) fields[i < 0 ? (event.shiftKey ? fields.length - 1 : 0) : (i + (event.shiftKey ? fields.length - 1 : 1)) % fields.length]?.focus();
      event.preventDefault(); event.stopPropagation();
    }
    return;
  }
  if (event.key === "Tab") {
    event.preventDefault(); event.stopPropagation(); dismissWithFocus(); return;
  }
  if (target.matches("input, textarea, select")) return;
  const child = sub();
  const inSub = !!child?.contains(target);
  const panel = inSub ? child : main();
  const items = menuItems(panel);
  const index = items.indexOf(target.closest<HTMLElement>('[role="menuitem"]')!);
  const key = target.closest<HTMLElement>("[data-menu-group]")?.dataset.menuGroup;
  if (event.key === "ArrowRight" && key && !inSub) void openGroup(key, true);
  else if (event.key === "ArrowLeft" && inSub) void closeGroup(true);
  else if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
    if (!items.length) return;
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
      index < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1) :
      (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    if (!inSub && active.value && items[next]?.dataset.menuGroup !== active.value) void closeGroup();
    items[next]?.focus();
  } else if ((event.key === "Enter" || event.key === " ") && index >= 0) {
    if (key && !inSub) void openGroup(key, true);
    else items[index].click();
  } else return;
  event.preventDefault(); event.stopPropagation();
}
watch(() => props.formMode, async (form) => {
  await closeGroup();
  await position();
  if (!alive) return;
  if (form) main()?.querySelector<HTMLElement>("input, button:not([disabled])")?.focus({ preventScroll: true });
  else focusItem(main());
});
watch(() => [props.x, props.y, props.boundary], schedulePosition);
onMounted(async () => {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(schedulePosition);
    if (props.boundary) observer.observe(props.boundary);
    const root = main(); if (root) observer.observe(root);
  }
  window.addEventListener("resize", schedulePosition);
  await position();
  if (alive) {
    if (props.formMode) main()?.querySelector<HTMLElement>("input, button:not([disabled])")?.focus({ preventScroll: true });
    else focusItem(main());
  }
});
onBeforeUnmount(() => {
  alive = false;
  observer?.disconnect();
  window.removeEventListener("resize", schedulePosition);
});
</script>

<template>
  <div ref="host" class="cascade-context" @keydown="keydown" @click.stop @contextmenu.prevent.stop>
    <ContextMenu class="cascade-main" :x="mainPosition.x" :y="mainPosition.y" :style="mainStyle"
      :role="formMode ? 'group' : 'menu'" aria-label="资源操作" @pointerover="mainPointerOver" @scroll="schedulePosition">
      <slot :active="active" :open-group="openGroup" />
    </ContextMenu>
    <ContextMenu v-if="active" class="cascade-sub" :x="subPosition.x" :y="subPosition.y"
      :style="subStyle" role="menu" aria-label="二级操作">
      <div v-if="side === 'replace'" role="menuitem" tabindex="-1" class="ctx-item" @click="closeGroup(true)">‹ 返回上一级</div>
      <slot name="submenu" :active="active" />
    </ContextMenu>
  </div>
</template>

<style scoped>
.cascade-context { display: contents; }
.cascade-context :deep(.ctx-menu) {
  overflow-y: auto; overflow-x: hidden;
  border-color: var(--ui-border, #b9c1cc);
  overscroll-behavior: contain;
}
.cascade-context :deep(.ctx-item) {
  display: flex; align-items: center; gap: 8px;
  overflow-wrap: anywhere;
  outline-offset: -2px;
}
.cascade-context :deep(.ctx-item:focus-visible),
.cascade-context :deep(.ctx-item[aria-expanded="true"]) {
  background: var(--ui-hover-bg);
  outline: 1px solid var(--ui-text-muted, #64748b);
}
.cascade-context :deep(.menu-arrow) { margin-left: auto; flex: 0 0 auto; }
.cascade-context :deep(.ctx-item svg) { flex: 0 0 auto; }
</style>
