// One source of truth for Windows/Linux IDE presets. Browser shell shortcuts
// remain separate: identical keys may have different owners by focus.
export const IDE_KEYMAPS = Object.freeze({
  vscode: Object.freeze({
    save:'Ctrl+S', find:'Ctrl+F', replace:'Ctrl+H', gotoLine:'Ctrl+G',
    comment:'Ctrl+/', format:'Alt+Shift+F', definition:'F12', rename:'F2',
    completion:'Ctrl+Space', selectNext:'Ctrl+D', deleteLine:'Ctrl+Shift+K',
    duplicateDown:'Alt+Shift+Down', duplicateUp:'Alt+Shift+Up',
    moveUp:'Alt+Up', moveDown:'Alt+Down', expandSelection:'Alt+Shift+Right',
    shrinkSelection:'Alt+Shift+Left', projectSearch:'Ctrl+Shift+F', closeEditor:'Ctrl+W',
  }),
  idea: Object.freeze({
    save:'Ctrl+S', find:'Ctrl+F', replace:'Ctrl+R', gotoLine:'Ctrl+G',
    comment:'Ctrl+/', format:'Ctrl+Alt+L', definition:'Ctrl+B', rename:'Shift+F6',
    completion:'Ctrl+Space', duplicateDown:'Ctrl+D', deleteLine:'Ctrl+Y',
    moveUp:'Alt+Shift+Up', moveDown:'Alt+Shift+Down', expandSelection:'Ctrl+W',
    shrinkSelection:'Ctrl+Shift+W', projectSearch:'Ctrl+Shift+F', closeEditor:'Ctrl+F4',
  }),
  eclipse: Object.freeze({
    save:'Ctrl+S', find:'Ctrl+F', replace:'Ctrl+F', gotoLine:'Ctrl+L',
    comment:'Ctrl+/', format:'Ctrl+Shift+F', definition:'F3', rename:'Alt+Shift+R',
    completion:'Ctrl+Space', deleteLine:'Ctrl+D', duplicateDown:'Ctrl+Alt+Down',
    duplicateUp:'Ctrl+Alt+Up', moveUp:'Alt+Up', moveDown:'Alt+Down',
    projectSearch:'Ctrl+H', closeEditor:'Ctrl+W',
  }),
});
// Eclipse opens the combined find/replace UI through Ctrl+F. Use the
// replace action as the single binding, not two ambiguous commands.
export const IDE_ACTION_LABELS = Object.freeze({
  save:'保存文件', find:'查找', replace:'查找/替换', gotoLine:'跳转到行',
  comment:'切换行注释', format:'格式化代码', definition:'跳转到定义', rename:'重命名符号',
  completion:'代码补全', selectNext:'选择下一个匹配项', deleteLine:'删除行',
  duplicateDown:'向下复制行', duplicateUp:'向上复制行', moveUp:'向上移动行',
  moveDown:'向下移动行', expandSelection:'扩大选区', shrinkSelection:'缩小选区',
  projectSearch:'搜索项目内容', closeEditor:'关闭代码文件',
});
export const EDITOR_ACTIONS = Object.freeze({
  find:'actions.find', replace:'editor.action.startFindReplaceAction',
  gotoLine:'editor.action.gotoLine', comment:'editor.action.commentLine',
  format:'editor.action.formatDocument', definition:'editor.action.revealDefinition',
  rename:'editor.action.rename', completion:'editor.action.triggerSuggest',
  selectNext:'editor.action.addSelectionToNextFindMatch',
  deleteLine:'editor.action.deleteLines', duplicateDown:'editor.action.copyLinesDownAction',
  duplicateUp:'editor.action.copyLinesUpAction', moveUp:'editor.action.moveLinesUpAction',
  moveDown:'editor.action.moveLinesDownAction', expandSelection:'editor.action.smartSelect.expand',
  shrinkSelection:'editor.action.smartSelect.shrink',
});
const MUTATING = new Set(['save','replace','comment','format','rename','deleteLine','duplicateDown','duplicateUp','moveUp','moveDown']);
export function isKeymapScheme(value) {
  return typeof value === 'string' && Object.hasOwn(IDE_KEYMAPS,value);
}
export function editorKeymap(scheme) {
  return IDE_KEYMAPS[isKeymapScheme(scheme)?scheme:'vscode'];
}
export function isKeyboardEditingTarget(target) {
  if(!target)return false;
  return !!(target.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(target.tagName?.toUpperCase()) ||
    target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],.monaco-editor,.xterm,[data-keyboard-shortcuts-owner="editor"]'));
}
export function isMonacoTextTarget(target) {
  return !!(target?.closest?.('.monaco-editor') && target.closest('.inputarea'));
}
export function matchShortcut(event,combo) {
  if(!combo||event.defaultPrevented||event.isComposing||event.repeat||event.getModifierState?.('AltGraph'))return false;
  const parts=combo.toLowerCase().split('+'), key=parts.pop();
  if(!!event.ctrlKey!==parts.includes('ctrl')||!!event.altKey!==parts.includes('alt')||
     !!event.shiftKey!==parts.includes('shift')||!!event.metaKey!==parts.includes('meta'))return false;
  const aliases={up:'arrowup',down:'arrowdown',left:'arrowleft',right:'arrowright',space:' '};
  return String(event.key??'').toLowerCase()===(aliases[key]??key);
}
export function resolveIdeShortcut(event,scheme,scope='editor') {
  const map=editorKeymap(scheme);
  const actions=scope==='workbench'?['projectSearch','closeEditor']:['save',...Object.keys(EDITOR_ACTIONS)];
  if(scope==='editor'&&matchShortcut(event,'Meta+S'))return 'save'; // preserve existing macOS save
  for(const action of actions){
    if(scheme==='eclipse'&&action==='find')continue;
    if(matchShortcut(event,map[action]))return action;
  }
  return null;
}
export function consumeShortcut(event) {
  event.preventDefault();
  event.stopPropagation();
}
export function runEditorShortcut(event,scheme,editor,{readOnly=false,save}={}) {
  if(!editor?.hasTextFocus?.())return false;
  const action=resolveIdeShortcut(event,scheme);
  if(!action||readOnly&&MUTATING.has(action))return false;
  if(action==='save'){
    if(typeof save!=='function')return false;
    consumeShortcut(event);save();return true;
  }
  const command=editor.getAction?.(EDITOR_ACTIONS[action]);
  if(!command?.isSupported?.())return false;
  consumeShortcut(event);
  void Promise.resolve(command.run()).catch(()=>console.warn('[keymap] editor action failed:',action));
  return true;
}
