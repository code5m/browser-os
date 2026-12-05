import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref, type ComputedRef } from 'vue';
import { GRID_ROW_HEIGHT, gridRectangle, gridRangeSize, gridRangeContains, gridRangeSlice, gridRangeTarget, gridVirtualWindow } from '../model/gridInteraction.mjs';

export type GridPoint={row:string;column:number};
export type GridMenuAnchor={point:GridPoint;x:number;y:number};
export type GridMenuItem={id:string;label:string;shortcut?:string;disabled?:boolean;separator?:boolean};

/** One normal table presentation. Range selection and virtualization never
 * change the source, page ownership, transaction, or original row identities. */
export function useGridSurface(options:{
  host:Ref<HTMLElement|null>;rows:ComputedRef<string[]>;columns:ComputedRef<number[]>;
  enabled:ComputedRef<boolean>;blocked?:ComputedRef<boolean>;scope:()=>unknown;owner:()=>string;
  copy:(format:'tsv'|'json')=>void;paste?:()=>void
}){
  const {host,rows,columns,enabled}=options;
  const range=shallowRef<{anchor:GridPoint;end:GridPoint}|null>(null);
  const menu=shallowRef<GridMenuAnchor|null>(null);
  const top=ref(0),height=ref(280),header=ref(28);
  const rowIndex=computed(()=>new Map(rows.value.map((key,index)=>[key,index])));
  const columnIndex=computed(()=>new Map(columns.value.map((key,index)=>[key,index])));
  const rect=computed(()=>gridRectangle(rows.value,columns.value,range.value?.anchor,range.value?.end));
  const size=computed(()=>gridRangeSize(rect.value));
  const windowRange=computed(()=>enabled.value?gridVirtualWindow(rows.value.length,top.value,height.value,header.value):{start:0,end:rows.value.length,before:0,after:0});
  let pointer:number|null=null,version=0,focusTicket=0,observer:ResizeObserver|null=null;
  let dragPosition:{x:number;y:number}|null=null,scrollFrame=0;
  function allowed(){return enabled.value&&!options.blocked?.value;}
  function selected(row:string,column:number){return gridRangeContains(rect.value,rowIndex.value.get(row)??-1,columnIndex.value.get(column)??-1);}
  function selection(){return gridRangeSlice(rows.value,columns.value,rect.value);}
  function clear(){stopPointer();range.value=null;menu.value=null;++focusTicket;}
  function reset(resetScroll=true){
    const epoch=++version;clear();
    if(resetScroll){
      top.value=0;
      // Let the outgoing owner capture its actual DOM scroll position first.
      void nextTick(()=>{if(epoch===version&&host.value){host.value.scrollTop=0;refresh();}});
    }
  }
  function refresh(){
    const root=host.value;if(!root)return;
    top.value=root.scrollTop;
    height.value=root.clientHeight||280;
    header.value=root.querySelector('thead')?.getBoundingClientRect().height||28;
  }
  function pointFor(element:HTMLElement|null):GridPoint|null{
    if(!element||!host.value?.contains(element)||!element.hasAttribute('data-grid-row'))return null;
    const row=element.dataset.gridRow,column=Number(element.dataset.gridCol);
    return row!==undefined&&rowIndex.value.has(row)&&columnIndex.value.has(column)?{row,column}:null;
  }
  function elementFor(point:GridPoint){
    const at=rowIndex.value.get(point.row);
    if(at===undefined||!columnIndex.value.has(point.column))return null;
    return host.value?.querySelector<HTMLElement>('tr[data-grid-index="'+at+'"] [data-grid-col="'+point.column+'"]')||null;
  }
  function setRange(point:GridPoint,extend=false){
    if(!allowed()||!rowIndex.value.has(point.row)||!columnIndex.value.has(point.column))return;
    range.value={anchor:extend&&range.value?range.value.anchor:point,end:point};
  }
  function selectAll(){
    if(!allowed()||!rows.value.length||!columns.value.length)return;
    range.value={anchor:{row:rows.value[0],column:columns.value[0]},end:{row:rows.value.at(-1)!,column:columns.value.at(-1)!}};
  }
  function selectRow(point:GridPoint){
    if(!allowed()||!rowIndex.value.has(point.row)||!columns.value.length)return;
    range.value={anchor:{row:point.row,column:columns.value[0]},end:{row:point.row,column:columns.value.at(-1)!}};
  }
  function selectColumn(point:GridPoint){
    if(!allowed()||!columnIndex.value.has(point.column)||!rows.value.length)return;
    range.value={anchor:{row:rows.value[0],column:point.column},end:{row:rows.value.at(-1)!,column:point.column}};
  }
  async function focusPoint(point:GridPoint){
    const root=host.value,at=rowIndex.value.get(point.row),ticket=++focusTicket,epoch=version;
    if(!root||at===undefined||!allowed())return;
    const usable=Math.max(GRID_ROW_HEIGHT,root.clientHeight-header.value);
    if(at*GRID_ROW_HEIGHT<root.scrollTop)root.scrollTop=at*GRID_ROW_HEIGHT;
    else if((at+1)*GRID_ROW_HEIGHT>root.scrollTop+usable)root.scrollTop=(at+1)*GRID_ROW_HEIGHT-usable;
    refresh();
    await nextTick();
    if(ticket!==focusTicket||epoch!==version||root!==host.value||!allowed())return;
    const target=elementFor(point);
    if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',inline:'nearest'});}
  }
  function closeMenu(restore=false){
    const anchor=menu.value;menu.value=null;
    if(restore&&anchor){const element=elementFor(anchor.point);if(element?.isConnected)element.focus({preventScroll:true});else host.value?.focus({preventScroll:true});}
  }
  function onScroll(){
    const root=host.value;if(!root)return;
    if(menu.value){const active=root.ownerDocument.activeElement;const inMenu=root.parentElement?.querySelector('.db-cell-menu')?.contains(active);closeMenu(false);if(inMenu)root.focus({preventScroll:true});}
    refresh();
    // A wheel scroll may unmount the focused row. Keep keyboard ownership in
    // the same grid, never move focus from an external toolbar or editor.
    const active=root.ownerDocument.activeElement as HTMLElement|null;
    const point=pointFor(active),index=point?rowIndex.value.get(point.row):undefined;
    if(index!==undefined&&(index<windowRange.value.start||index>=windowRange.value.end))root.focus({preventScroll:true});
  }
  function cellFrom(event:Event){return (event.target as HTMLElement|null)?.closest?.<HTMLElement>('[data-grid-row][data-grid-col]')||null;}
  function onPointerDown(event:PointerEvent){
    if(event.button!==0||!event.isPrimary||!allowed())return;
    const cell=cellFrom(event),point=pointFor(cell);
    closeMenu(false);
    if(!point)return;
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    ++focusTicket;stopPointer();pointer=event.pointerId;
    setRange(point,event.shiftKey);
    // Do not capture the pointer: ordinary double-click and existing value
    // editor activation must still reach the original data cell.
    cell?.focus({preventScroll:true});
  }
  function onPointerMove(event:PointerEvent){
    if(pointer!==event.pointerId)return;
    if(!(event.buttons&1)||!allowed()){stopPointer();return;}
    dragPosition={x:event.clientX,y:event.clientY};
    const point=pointFor(cellFrom(event));if(point)setRange(point,true);
    if(!scrollFrame)scrollFrame=requestAnimationFrame(scrollDragEdge);
  }
  function onWindowMove(event:PointerEvent){
    if(pointer===event.pointerId&&(!(event.target instanceof Node)||!host.value?.contains(event.target)))onPointerMove(event);
  }
  function scrollDragEdge(){
    scrollFrame=0;
    const root=host.value,pos=dragPosition,activePointer=pointer,epoch=version;
    if(!root||!pos||activePointer===null||!allowed()||!range.value)return;
    const bounds=root.getBoundingClientRect();
    const left=bounds.left,topEdge=bounds.top+header.value,right=left+root.clientWidth,bottom=bounds.top+root.clientHeight;
    if(bottom<=topEdge||right<=left||pos.x<left-36||pos.x>right+36||pos.y<topEdge-36||pos.y>bottom+36)return;
    const speed=(value:number,low:number,high:number)=>value<low+24?-Math.min(24,Math.ceil((low+24-value)/2)):value>high-24?Math.min(24,Math.ceil((value-high+24)/2)):0;
    const oldTop=root.scrollTop,oldLeft=root.scrollLeft;
    root.scrollTop+=speed(pos.y,topEdge,bottom);
    root.scrollLeft+=speed(pos.x,left,right);
    if(root.scrollTop===oldTop&&root.scrollLeft===oldLeft)return;
    refresh();
    void nextTick(()=>{
      if(activePointer!==pointer||epoch!==version||root!==host.value||!allowed()||!range.value)return;
      const current=dragPosition;if(!current)return;
      const x=Math.max(left+2,Math.min(right-2,current.x)),y=Math.max(topEdge+2,Math.min(bottom-2,current.y));
      const cell=(root.ownerDocument.elementFromPoint(x,y) as HTMLElement|null)?.closest?.<HTMLElement>('[data-grid-row][data-grid-col]')||null;
      const point=pointFor(cell);
      if(point)setRange(point,true);
      else if(rows.value.length){
        const at=Math.max(0,Math.min(rows.value.length-1,Math.floor((root.scrollTop+Math.max(0,y-topEdge))/GRID_ROW_HEIGHT)));
        setRange({row:rows.value[at],column:range.value.end.column},true);
      }
      if(!scrollFrame)scrollFrame=requestAnimationFrame(scrollDragEdge);
    });
  }
  function stopPointer(){pointer=null;dragPosition=null;if(scrollFrame){cancelAnimationFrame(scrollFrame);scrollFrame=0;}}
  function openMenu(point:GridPoint,x:number,y:number){
    const root=host.value;if(!root||!allowed())return;
    if(!selected(point.row,point.column))setRange(point);
    const bounds=root.getBoundingClientRect();
    menu.value={point,x:x-bounds.left,y:y-bounds.top};
  }
  function onContext(event:MouseEvent){
    const cell=cellFrom(event),point=pointFor(cell);
    if(!point||!allowed())return;
    event.preventDefault();event.stopPropagation();stopPointer();
    openMenu(point,event.clientX,event.clientY);
  }
  function onKey(event:KeyboardEvent){
    if(!allowed()||event.isComposing||event.altKey)return;
    const root=host.value,target=event.target as HTMLElement|null;
    if(!root||!target)return;
    let point=pointFor(target);
    if(!point&&target===root&&rows.value.length&&columns.value.length)point={row:rows.value[windowRange.value.start],column:columns.value[0]};
    if(!point)return;
    const handled=()=>{event.preventDefault();event.stopPropagation();};
    const ctrl=event.ctrlKey||event.metaKey,key=event.key;
    if(key==='Escape'&&range.value){handled();clear();return;}
    if(key==='ContextMenu'||key==='F10'&&event.shiftKey){
      handled();const bounds=target.getBoundingClientRect();openMenu(point,bounds.left+12,bounds.bottom);return;
    }
    if(ctrl&&!event.shiftKey&&key.toLowerCase()==='a'){handled();selectAll();return;}
    if(ctrl&&!event.shiftKey&&key.toLowerCase()==='c'){handled();if(!range.value)setRange(point);options.copy('tsv');return;}
    if(ctrl&&!event.shiftKey&&key.toLowerCase()==='v'&&options.paste){handled();if(!range.value)setRange(point);options.paste();return;}
    if(ctrl&&!['Home','End'].includes(key))return;
    const next=gridRangeTarget(rows.value,columns.value,point,key,ctrl);
    if(next){handled();if(event.shiftKey&&!range.value)setRange(point);setRange(next,event.shiftKey);void focusPoint(next);}
  }
  function onOutside(event:PointerEvent){
    if(menu.value&&!host.value?.parentElement?.contains(event.target as Node))closeMenu(false);
  }
  watch([options.scope,options.owner,()=>JSON.stringify(rows.value),()=>columns.value.join(','),enabled],()=>reset(),{flush:'sync'});
  if(options.blocked)watch(options.blocked,blocked=>{if(blocked){stopPointer();closeMenu(false);}});
  watch(host,(root)=>{
    observer?.disconnect();observer=null;
    if(!root)return;
    refresh();
    if(typeof ResizeObserver!=='undefined'){
      observer=new ResizeObserver(refresh);observer.observe(root);
      const head=root.querySelector('thead');if(head)observer.observe(head);
    }
    void nextTick(refresh);
  },{flush:'post'});
  onMounted(()=>{window.addEventListener('pointermove',onWindowMove,{passive:true});window.addEventListener('pointerup',stopPointer);window.addEventListener('pointercancel',stopPointer);window.addEventListener('blur',stopPointer);document.addEventListener('pointerdown',onOutside,true);});
  onBeforeUnmount(()=>{++version;++focusTicket;stopPointer();observer?.disconnect();window.removeEventListener('pointermove',onWindowMove);window.removeEventListener('pointerup',stopPointer);window.removeEventListener('pointercancel',stopPointer);window.removeEventListener('blur',stopPointer);document.removeEventListener('pointerdown',onOutside,true);});
  return {range,rect,size,menu,windowRange,selected,selection,setRange,clear,reset,selectAll,selectRow,selectColumn,elementFor,focusPoint,closeMenu,onScroll,onPointerDown,onPointerMove,onContext,onKey,refresh};
}
