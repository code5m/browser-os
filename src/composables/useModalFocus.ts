import { watch, onBeforeUnmount, type Ref } from "vue";
import { FOCUSABLE_SELECTOR, ariaRoleForVariant, shouldCloseOnEscape, type ModalVariant } from "../utils/modalA11y";

export interface ModalFocusOptions {
  variant?: ModalVariant;
  onEscape?: () => void;
}

export function useModalFocus(root: Ref<HTMLElement | null>, options: ModalFocusOptions = {}): void {
  const variant = options.variant ?? "dialog";
  let previouslyFocused: HTMLElement | null = null;
  let activeEl: HTMLElement | null = null;
  let focusFrame: number | null = null;
  let keyHandler: ((e: KeyboardEvent) => void) | null = null;

  function focusableList(el: HTMLElement): HTMLElement[] {
    return Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  }

  function focusInitial(el: HTMLElement): void {
    const preferred = el.querySelector<HTMLButtonElement>("button[data-modal-initial-focus]:not(:disabled)");
    const primary = variant === "confirm" || variant === "danger"
      ? el.querySelector<HTMLElement>("button.primary:not([disabled]), button.danger:not([disabled]), [data-modal-primary]:not([disabled])")
      : null;
    (preferred ?? primary ?? focusableList(el)[0] ?? el).focus();
  }

  function detachActive(): void {
    if (focusFrame !== null) {
      cancelAnimationFrame(focusFrame);
      focusFrame = null;
    }
    if (activeEl && keyHandler) activeEl.removeEventListener("keydown", keyHandler);
    activeEl = null;
    keyHandler = null;
  }

  function activate(el: HTMLElement): void {
    if (activeEl === el) return;
    // Keep the original opener when a render replaces the dialog root.
    if (activeEl === null) {
      const opener = el.ownerDocument.activeElement;
      previouslyFocused = opener instanceof HTMLElement ? opener : null;
    }
    detachActive();
    el.setAttribute("role", ariaRoleForVariant(variant));
    el.setAttribute("aria-modal", "true");
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && shouldCloseOnEscape(variant)) {
        e.stopPropagation();
        options.onEscape?.();
        return;
      }
      if (e.key !== "Tab") return;
      const list = focusableList(el);
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      const idx = list.indexOf(document.activeElement as HTMLElement);
      list[e.shiftKey ? (idx <= 0 ? list.length - 1 : idx - 1) : (idx + 1) % list.length]?.focus();
    };
    el.addEventListener("keydown", keyHandler);
    activeEl = el;
    focusFrame = requestAnimationFrame(() => {
      focusFrame = null;
      if (activeEl === el && el.isConnected) focusInitial(el);
    });
  }

  function deactivate(): void {
    detachActive();
    const opener = previouslyFocused;
    previouslyFocused = null;
    if (opener?.isConnected) opener.focus();
  }

  watch(
    root,
    (el) => {
      if (el) activate(el);
      else deactivate();
    },
    { flush: "post" },
  );

  onBeforeUnmount(() => deactivate());
}
