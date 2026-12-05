import { createClipboardCapability, clipboardContribution, type ClipboardPorts } from '@browser-os/capability-clipboard'
import { createVaultCapability, vaultContribution, type VaultPorts } from '@browser-os/capability-vault'
import { bridge } from '../../bridge'
import { defineAsyncComponent } from 'vue'
import { documentOwnership } from '../../application/documentOwnership.mjs'
import { joinDocumentPath } from '../../application/documentPaths.mjs'
import { useLayoutStore } from '../../stores/useLayoutStore'
import { useWorkbenchStore } from '../../capabilities/workbench/public'
import { useBrowserStore } from '../../capabilities/browser/public'
import { useGridStore } from '../../capabilities/grid/public'
import { layoutPositions } from '../../utils/graphUi'
import { requestedVaultDirectory, finishVaultDirectory, reportVaultDirectory } from '../../composables/vaultNavigation'
import { redactSecrets } from '../../utils/redact'
import { contributionRegistry, type ContributionRegistry } from '../contribution/registry'
import { hostServices, type BrowserContextPort, type HostServiceRegistry } from './host-services'

export interface LegacyHostAdapters {
  vault: ReturnType<typeof createVaultCapability>
  clipboard: ReturnType<typeof createClipboardCapability>
  vaultPorts: VaultPorts
  clipboardPorts: ClipboardPorts
}

export function createLegacyHostAdapters(
  services: HostServiceRegistry = hostServices,
  contributions: ContributionRegistry = contributionRegistry,
): LegacyHostAdapters {
  services.register('bridge', bridge)
  services.register('layout', useLayoutStore)
  services.register('workbench', useWorkbenchStore)
  services.register('graph-layout', (nodes: unknown[], edges: unknown[]) => layoutPositions(nodes as any, edges as any))
  services.register('redact-secrets', redactSecrets)
  const browserContext: BrowserContextPort = {
    get activeTabId() { return useBrowserStore().activeTabId },
    get activeUrl() { return useBrowserStore().activeTab?.url || useBrowserStore().url || '' },
    get recentlyClosed() { return useBrowserStore().recentlyClosed },
    get aiNavOpen() { return useBrowserStore().aiNavOpen },
    openTab(url: string) { return useBrowserStore().tabNew(url) },
    evalInTab(tabId: string, script: string) { return bridge.evalInTab(tabId, script) },
    async captureTextPreview(tabId: string) {
      const text = await bridge.evalInTab(
        tabId,
        "(document.body && document.body.innerText ? document.body.innerText.slice(0, 2000) : '')",
      )
      return typeof text === 'string' ? text : ''
    },
    activateGrid() { return useGridStore().activateGrid() },
    setAiNavOpen(value: boolean) { useBrowserStore().setAiNavOpen(value) },
    adoptRestoredTab(tab: unknown) {
      const browser = useBrowserStore()
      const restored = tab as { id: string; url?: string }
      browser.tabs.push(restored as any)
      browser.activeTabId = restored.id
      useLayoutStore().setView('browser')
    },
  }
  services.register('browser-context', browserContext)

  const vaultOwner='vault-workbench';
  const vaultPorts: VaultPorts = {
    native: {
      openVault: (path: string) => services.require<typeof bridge>('bridge').vaultOpen(path),
      async saveNote(root,relativePath,expectedText,content){
        const path=joinDocumentPath(root,relativePath),release=documentOwnership.beginSave(vaultOwner,path);
        try{
          await services.require<typeof bridge>('bridge').vaultSaveNote(root,relativePath,expectedText,content);
          documentOwnership.invalidatePath(path,false,[vaultOwner]);
        }catch(err){
          if(String(err).includes('VAULT_NOTE_SAVED_GRAPH_SYNC_PENDING'))documentOwnership.invalidatePath(path,false,[vaultOwner]);
          throw err;
        }finally{release();}
      },
      syncGraph: root=>services.require<typeof bridge>('bridge').graphSyncVault(root),
      readResource:(root,path)=>services.require<typeof bridge>('bridge').vaultReadResource(root,path),
      async renameNote(root,source,newName,revision,edits){
        const destination=(source.includes('/')?source.slice(0,source.lastIndexOf('/')+1):'')+newName;
        const paths=[...new Set([source,destination,...edits.map(edit=>edit.path)])].map(path=>joinDocumentPath(root,path));
        const release=documentOwnership.beginMutation(paths.map(path=>({path,isDirectory:false})));
        try{
          const receipt=await services.require<typeof bridge>('bridge').vaultRenameNote(root,source,newName,revision,edits);
          if(receipt.renamed)for(const path of paths)documentOwnership.invalidatePath(path,false,[vaultOwner]);
          return receipt;
        }catch(err){
          // A lost response does not prove no effect. Invalidate other clean
          // buffers; Vault will reopen the authoritative snapshot.
          for(const path of paths)documentOwnership.invalidatePath(path,false,[vaultOwner]);
          throw err;
        }finally{release();}
      },
    },
    documents:{
      replace:(root,entries)=>documentOwnership.replace(vaultOwner,root?entries.map(entry=>({root,path:entry.path,dirty:entry.dirty})):[]),
      reset:()=>documentOwnership.replace(vaultOwner,[]),
    },
    shell: {
      isWorkbenchCollapsed: () => services.require<typeof useWorkbenchStore>('workbench')().collapsed,
      requestedDirectory:requestedVaultDirectory, finishDirectoryRequest:finishVaultDirectory, reportDirectory:reportVaultDirectory,
      editor:defineAsyncComponent(async()=> (await (await import('../../capabilities/agent/public')).loadSharedMarkdownEditor()).default),
      openExternal:url=>services.require<typeof bridge>('bridge').openSource(url),
      revealResource:(root,path)=>services.require<typeof bridge>('bridge').revealPath(joinDocumentPath(root,path)),
    },
    graphLayout: { layoutGraph: (nodes, edges) => services.require<(nodes: unknown[], edges: unknown[]) => unknown>('graph-layout')(nodes as any, edges as any) },
  }
  const vault = createVaultCapability(vaultPorts)
  vault.vaultCapability.lifecycle.onActivate = () => contributions.registerContribution(vaultContribution as any)

  const clipboardPorts: ClipboardPorts = {
    native: {
      clipboardRead: () => services.require<typeof bridge>('bridge').clipboardRead(),
      clipboardWrite: (text: string) => services.require<typeof bridge>('bridge').clipboardWrite(text),
    },
    ui: {
      showToast: (message: string) => services.require<typeof useLayoutStore>('layout')().showToast(message),
      requestClose: () => services.require<typeof useLayoutStore>('layout')().closeClipboard(),
      redactSecrets: (text: string) => services.require<(text: string) => string>('redact-secrets')(text),
    },
  }
  const clipboard = createClipboardCapability(clipboardPorts)
  const clipboardActivate = clipboard.clipboardCapability.lifecycle.onActivate
  clipboard.clipboardCapability.lifecycle.onActivate = () => {
    clipboardActivate?.()
    contributions.registerContribution(clipboardContribution as any)
  }

  return { vault, clipboard, vaultPorts, clipboardPorts }
}
