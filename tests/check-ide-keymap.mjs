import { IDE_KEYMAPS, EDITOR_ACTIONS, editorKeymap, isKeymapScheme, matchShortcut, resolveIdeShortcut, runEditorShortcut, isKeyboardEditingTarget, isMonacoTextTarget } from '../src/application/ideKeymap.mjs';
let checks=0;
function eq(actual,expected,message){checks++;if(actual!==expected)throw new Error(message+': expected '+expected+', got '+actual);}
function event(combo,extra={}){
  const parts=combo.toLowerCase().split('+'),key=parts.pop();
  const aliases={up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',space:' '};
  return {key:aliases[key]??key,ctrlKey:parts.includes('ctrl'),shiftKey:parts.includes('shift'),altKey:parts.includes('alt'),metaKey:parts.includes('meta'),defaultPrevented:false,repeat:false,isComposing:false,stopped:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...extra};
}
eq(isKeymapScheme('idea'),true,'valid scheme');
eq(isKeymapScheme('__proto__'),false,'invalid prototype');
eq(editorKeymap('bad'),IDE_KEYMAPS.vscode,'fallback');
for(const [scheme,bindings] of Object.entries(IDE_KEYMAPS)){
  const seen=new Set();
  for(const [action,combo] of Object.entries(bindings)){
    if(scheme==='eclipse'&&action==='find')continue;
    eq(seen.has(combo),false,scheme+' duplicate '+combo);seen.add(combo);
    const scope=['projectSearch','closeEditor'].includes(action)?'workbench':'editor';
    eq(resolveIdeShortcut(event(combo),scheme,scope),action,scheme+' '+action);
    eq(resolveIdeShortcut(event(combo,{isComposing:true}),scheme,scope),null,'IME');
    eq(resolveIdeShortcut(event(combo,{repeat:true}),scheme,scope),null,'repeat');
    eq(resolveIdeShortcut(event(combo,{defaultPrevented:true}),scheme,scope),null,'already consumed');
    eq(resolveIdeShortcut(event(combo,{getModifierState:k=>k==='AltGraph'}),scheme,scope),null,'AltGraph');
    if(scope==='editor'){
      let ran=null;
      const e=event(combo);
      const editor={hasTextFocus:()=>true,getAction:id=>({isSupported:()=>true,run:()=>{ran=id;}})};
      eq(runEditorShortcut(e,scheme,editor,{save:()=>{ran='save';}}),true,'dispatch '+action);
      eq(ran,action==='save'?'save':EDITOR_ACTIONS[action],'command '+action);
      eq(e.defaultPrevented&&e.stopped,true,'consume '+action);
    }
  }
}
for(const [scheme,action] of [['vscode','selectNext'],['idea','duplicateDown'],['eclipse','deleteLine']])eq(resolveIdeShortcut(event('Ctrl+D'),scheme),action,'Ctrl+D collision');
eq(resolveIdeShortcut(event('Ctrl+W'),'idea'),'expandSelection','IDEA selection vs close');
eq(resolveIdeShortcut(event('Ctrl+W'),'idea','workbench'),null,'IDEA must not close');
eq(resolveIdeShortcut(event('Ctrl+Shift+F'),'eclipse'),'format','Eclipse format vs project search');
eq(resolveIdeShortcut(event('Ctrl+L'),'eclipse'),'gotoLine','Eclipse line vs address');
eq(resolveIdeShortcut(event('Meta+S'),'idea'),'save','macOS save');
eq(matchShortcut(event('Ctrl+Meta+F'),'Ctrl+F'),false,'extra modifier');
eq(matchShortcut(event('Ctrl+Alt+F'),'Ctrl+F'),false,'extra alt');
eq(matchShortcut(event('Ctrl+PageDown'),'Ctrl+PageDown'),true,'shell page down');
eq(matchShortcut(event('Alt+Right'),'Alt+Right'),true,'shell arrow');
for(const tagName of ['INPUT','TEXTAREA','SELECT'])eq(isKeyboardEditingTarget({tagName}),true,'editable '+tagName);
eq(isKeyboardEditingTarget({isContentEditable:true}),true,'contenteditable');
eq(isKeyboardEditingTarget({tagName:'BUTTON'}),false,'button');
eq(isKeyboardEditingTarget(null),false,'no target');
eq(isMonacoTextTarget({closest:s=>s==='.monaco-editor'||s==='.inputarea'?{}:null}),true,'Monaco text');
eq(isMonacoTextTarget({closest:s=>s==='.monaco-editor'?{}:null}),false,'Monaco widget');
let executed=0;
const fake={hasTextFocus:()=>true,getAction:()=>({isSupported:()=>true,run:()=>executed++})};
for(const combo of ['Ctrl+S','Ctrl+D','Ctrl+Alt+L','Shift+F6','Ctrl+R','Ctrl+Y','Alt+Shift+Up']){
  const e=event(combo);eq(runEditorShortcut(e,'idea',fake,{readOnly:true,save:()=>executed++}),false,'read-only '+combo);eq(e.defaultPrevented,false,'read-only not swallowed');
}
eq(executed,0,'read-only no write');
const unavailable=event('Ctrl+Alt+L');
eq(runEditorShortcut(unavailable,'idea',{hasTextFocus:()=>true,getAction:()=>({isSupported:()=>false})}),false,'unsupported action');
eq(unavailable.defaultPrevented,false,'unsupported action not swallowed');
eq(runEditorShortcut(event('Ctrl+S'),'idea',{hasTextFocus:()=>false},{save:()=>executed++}),false,'unfocused');
eq(executed,0,'unfocused no save');
console.log('IDE_KEYMAP_CHECKS='+checks+' PASS');
