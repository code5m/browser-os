/** Stable IDs for one active connection's object tree. No schema fetches. */
export function objectNodeKey(folder,name) {return name===undefined?folder:JSON.stringify([folder,name]);}
export function visibleObjectNodes(tables,views,tablesOpen,viewsOpen) {
  return [['tables',tables,tablesOpen],['views',views,viewsOpen]].flatMap(([folder,items,open])=>[
    {key:folder,folder,expanded:open},...(open?items.map(item=>({key:objectNodeKey(folder,item.name),folder,name:item.name})):[])
  ]);
}
export function nextObjectNode(nodes,key,command) {
  if(!nodes.length)return null;
  const index=nodes.findIndex(item=>item.key===key);
  const node=nodes[index];
  if(command==='Home')return nodes[0].key;
  if(command==='End')return nodes.at(-1).key;
  if(command==='ArrowDown')return nodes[Math.min(nodes.length-1,index+1)].key;
  if(command==='ArrowUp')return nodes[Math.max(0,index-1)].key;
  if(command==='ArrowLeft'&&node?.name!==undefined)return node.folder;
  if(command==='ArrowRight'&&node?.expanded&&nodes[index+1]?.folder===node.folder)return nodes[index+1].key;
  return node?.key??nodes[0].key;
}
