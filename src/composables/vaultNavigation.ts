import { shallowRef } from 'vue';
import { documentPathKey } from '../application/documentPaths.mjs';

// One pending navigation intent. No note content or write authority.
let sequence=0;
const pending=shallowRef<{id:number;root:string}|null>(null);
const observed=shallowRef(new Map<string,boolean>());
export function requestVaultDirectory(root:string){
  documentPathKey('',root);
  if(pending.value)return pending.value.root===root?pending.value:null;
  const intent={id:++sequence,root};pending.value=intent;return intent;
}
export function requestedVaultDirectory(){return pending.value;}
export function finishVaultDirectory(id:number){if(pending.value?.id===id)pending.value=null;}
export function reportVaultDirectory(root:string,hasLinks:boolean){
  const key=documentPathKey('',root),next=new Map(observed.value);
  next.delete(key);next.set(key,hasLinks);
  while(next.size>256){const oldest=next.keys().next().value;if(oldest===undefined)break;next.delete(oldest);}
  observed.value=next;
}
export function observedVaultLinks(root:string){try{return observed.value.get(documentPathKey('',root))===true;}catch{return false;}}
