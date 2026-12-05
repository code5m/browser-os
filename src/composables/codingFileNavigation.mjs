import {documentPathKey,documentPathParent,containsDocumentPath,relativeDocumentPath} from '../application/documentPaths.mjs';
// Ephemeral UI intent only: no file contents, credentials, model call, or write grant.
let serial=0,current=null;
const listeners=new Set();
export function codingFileIntentFor(entry,projectRoots=[]){
  if(!entry||typeof entry.path!=='string'||typeof entry.is_dir!=='boolean')throw Error('文件身份无效');
  documentPathKey('',entry.path);
  let root=entry.is_dir?entry.path:documentPathParent(entry.path);
  if(!entry.is_dir){
    const candidates=projectRoots.filter(path=>{try{return containsDocumentPath(path,root);}catch{return false;}});
    candidates.sort((a,b)=>documentPathKey('',b).length-documentPathKey('',a).length);
    if(candidates[0])root=candidates[0];
  }
  const relative=entry.is_dir?'':relativeDocumentPath(root,entry.path);
  if(relative===null||(!entry.is_dir&&!relative))throw Error('无法核对文件所在项目');
  return {root,path:entry.path,relative,kind:entry.is_dir?'directory':'file'};
}
export function requestCodingFileIntent(entry,projectRoots=[]){
  if(current)return null;
  current=Object.freeze({...codingFileIntentFor(entry,projectRoots),serial:++serial});
  for(const listener of listeners)listener(current);
  return current;
}
export function currentCodingFileIntent(){return current;}
export function finishCodingFileIntent(id){
  if(!current||current.serial!==id)return false;
  current=null;for(const listener of listeners)listener(null);return true;
}
export function subscribeCodingFileIntent(listener){listeners.add(listener);return ()=>listeners.delete(listener);}
