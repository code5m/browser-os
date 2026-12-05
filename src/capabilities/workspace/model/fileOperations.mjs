import {containsDocumentPath,documentPathKey,documentPathName,documentPathParent,joinDocumentPath,sameDocumentPath} from '../../../application/documentPaths.mjs';
export const FILE_SELECTION_LIMIT=50;
export const TEXT_COPY_LIMIT=1024*1024;
// Pure UI planning, never filesystem authorization. Native still validates
// original paths and exclusive destination creation on every operation.
export function planFilePaste(entries,destination,mode){
  if(!['copy','cut'].includes(mode)||!entries.length||entries.length>FILE_SELECTION_LIMIT)throw Error('请选择 1–50 项文件');
  documentPathKey('',destination);
  const items=entries.map(entry=>{
    const path=entry.path;documentPathKey('',path);
    const name=documentPathName(path);
    if(name!==entry.name||sameDocumentPath(path,documentPathParent(path)))throw Error('不能操作根目录或无法核对名称的条目');
    if(mode==='copy'&&(entry.is_dir||!Number.isFinite(entry.size)||entry.size<0||entry.size>TEXT_COPY_LIMIT))throw Error('当前复制只支持不超过 1 MiB 的 UTF-8 文本文件');
    if(entry.is_dir&&containsDocumentPath(path,destination))throw Error('不能将目录移动到自身或子目录');
    const target=joinDocumentPath(destination,name);
    if(sameDocumentPath(path,target))throw Error('源与目标相同，请选择其他目录');
    return {entry:{path,name,is_dir:entry.is_dir,size:entry.size},target};
  });
  const targets=new Set(),sources=new Set();
  for(const item of items){
    const key=documentPathKey('',item.target),source=documentPathKey('',item.entry.path);
    if(targets.has(key)||sources.has(source))throw Error('选择中存在重复路径或同名目标');
    targets.add(key);sources.add(source);
    if(items.some(other=>other!==item&&other.entry.is_dir&&containsDocumentPath(other.entry.path,item.entry.path)))throw Error('不能同时操作父目录和它的子项');
  }
  return items;
}
export function sameListedEntry(expected,row){
  return !!row&&sameDocumentPath(expected.path,row.path)&&expected.name===row.name&&expected.is_dir===row.is_dir&&(expected.is_dir||expected.size===row.size);
}
