// Native shell adapter: deliberately outside framework-agnostic shared/ui.
import { isTauri } from '@tauri-apps/api/core';
import { Menu, type MenuOptions } from '@tauri-apps/api/menu';
import { LogicalPosition } from '@tauri-apps/api/dpi';

export interface NativeMenuEntry {
  text: string;
  enabled?: boolean;
  checked?: boolean;
  children?: NativeMenuEntry[];
  action?: () => void | Promise<void>;
}
export interface MenuAnchor { x: number; y: number; }
/** DOM client coordinates are logical pixels; Tauri performs native scale conversion. */
export function menuAnchor(element: Element): MenuAnchor {
  const rect=element.getBoundingClientRect();
  return {x:Math.max(0,Math.round(rect.left)),y:Math.max(0,Math.round(rect.bottom))};
}

/** Reuse the existing core:menu permission. Never creates windows or moves WebViews. */
export function createNativeMenu(onError: (error: unknown) => void) {
  let disposed=false, busy=false;
  // One native menu invocation owns its callbacks. Disabled ancestors and
  // duplicate or late OS events cannot dispatch an action.
  type MenuSession = { active:boolean; dispatched:boolean };
  function options(entries: NativeMenuEntry[], session: MenuSession, parentEnabled=true): NonNullable<MenuOptions['items']> {
    return entries.map(entry=>{
      const enabled=parentEnabled && entry.enabled !== false;
      const action=entry.action;
      return {
        // Treat titles as literal text across the native menu adapters.
        text:entry.text.replace(/&/g,'&&'), enabled,
        ...(entry.children ? {items:options(entry.children,session,enabled)} : {
          ...(entry.checked === undefined ? {} : {checked:entry.checked}),
          action:()=>{
            if(disposed || !session.active || session.dispatched || !enabled || !action)return;
            session.dispatched=true;
            return Promise.resolve().then(()=>{
              if(!disposed) return action();
            }).catch(error=>{if(!disposed)onError(error);});
          },
        }),
      };
    });
  }
  return {
    async open(entries: NativeMenuEntry[], anchor: MenuAnchor): Promise<boolean> {
      if(disposed || busy)return false;
      if(!Number.isFinite(anchor.x)||!Number.isFinite(anchor.y)||anchor.x<0||anchor.y<0){
        onError(new Error('NATIVE_MENU_INVALID_ANCHOR'));return false;
      }
      busy=true;
      const session:MenuSession={active:true,dispatched:false};
      let menu:Menu|undefined;
      try {
        if(!isTauri())throw Error('原生菜单仅在桌面客户端可用');
        menu=await Menu.new({items:options(entries.length ? entries : [{text:'暂无内容',enabled:false}],session)});
        if(!disposed)await menu.popup(new LogicalPosition(anchor.x,anchor.y));
        return !disposed;
      } catch(error) { if(!disposed)onError(error); return false; }
      finally {
        // Linux popup resolves on selection/cancel, so the resource stays alive while visible.
        if(menu)await menu.close().catch(error=>{if(!disposed)onError(error);});
        session.active=false;
        busy=false;
      }
    },
    dispose(){disposed=true;},
  };
}
