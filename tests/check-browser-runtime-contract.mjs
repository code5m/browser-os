import assert from 'node:assert/strict';
import { projectDownloadCapability, canQueryDownloads, validDownloadTarget, validDownloadTaskView,
  validDownloadHistory, validRendererRecoveryTarget, sameRendererRecoveryTarget,
  validDomainRecoveryTarget } from '../src/application/browserRuntimeContract.mjs';
const unknown=projectDownloadCapability({isolated_renderer_mode:false});
assert.equal(unknown.mode,'unknown');
assert.equal(canQueryDownloads(unknown),false);
assert.equal(projectDownloadCapability({isolated_renderer_mode:false,download_tracking_adapter:null}).mode,'unsupported');
const linux=projectDownloadCapability({isolated_renderer_mode:false,download_tracking_adapter:'webkitgtk'});
const win=projectDownloadCapability({isolated_renderer_mode:true,download_tracking_adapter:'webview2'});
assert.equal(linux.mode,'embedded');
assert.equal(win.mode,'isolated');
const tab={id:'tab-1'}, owner={id:'tab-1',pid:45,spawn_epoch:'9'};
assert.equal(validDownloadTarget(tab,linux),true);
assert.equal(validDownloadTarget(owner,linux),false);
assert.equal(validDownloadTarget(tab,win),false);
assert.equal(validDownloadTarget(owner,win),true);
assert.equal(validDownloadTarget({...owner,spawn_epoch:'09'},win),false);
const row={transfer_id:'1:1',name:'下载🎵.mp3',state:'in_progress',received_bytes:'0',total_bytes:null,progress:0,controls:['cancel']};
const observation={native_instance:'1',coverage:'since_registration',platform:'linux',limited:false,limit:64,control_dispatched:false,items:[row]};
const view={id:'tab-1',pid:null,spawn_epoch:null,observation};
assert.equal(validDownloadTaskView(view,tab,linux),true);
const withRow=patch=>({...view,observation:{...observation,items:[{...row,...patch}]}});
for(const patch of [
  {controls:['pause']},{controls:['cancel','cancel']},{state:'completed'},
  {state:'unknown'},{name:'../secret'},{name:'a\u202eb'},{received_bytes:'18446744073709551616'},
  {transfer_id:'2:1'},{progress:NaN}
])assert.equal(validDownloadTaskView(withRow(patch),tab,linux),false,JSON.stringify(patch));
assert.equal(validDownloadTaskView({...view,observation:{...observation,limited:'false'}},tab,linux),false);
assert.equal(validDownloadTaskView({...view,observation:{...observation,items:[row,row]}},tab,linux),false);
assert.equal(validDownloadTaskView(view,tab,linux,true),false);
const windowsView={...view,...owner,observation:{...observation,platform:'windows',items:[{...row,state:'paused',controls:['resume','cancel']}]}};
assert.equal(validDownloadTaskView(windowsView,owner,win),true);
assert.equal(validDownloadTaskView({...windowsView,pid:46},owner,win),false);
const session='12345678-1234-4234-8234-123456789abc';
const historyRow={session,id:'tab-1',pid:null,spawn_epoch:null,transfer_id:'1:1',name:'test',state:'completed',received_bytes:'1',total_bytes:'1',observed_at_ms:1};
const history={coverage:'explicit_observations',limit:256,rows:[historyRow]};
assert.equal(validDownloadHistory(history),true);
assert.equal(validDownloadHistory({...history,rows:[historyRow,historyRow]}),false);
assert.equal(validDownloadHistory({...history,rows:[{...historyRow,name:'/private/secret'}]}),false);
assert.equal(validDownloadHistory({...history,rows:[{...historyRow,observed_at_ms:Infinity}]}),false);
assert.equal(validRendererRecoveryTarget(owner,'tab-1'),true);
assert.equal(validRendererRecoveryTarget({...owner,pid:0},'tab-1'),false);
assert.equal(sameRendererRecoveryTarget({...owner,spawn_epoch:'10'},owner),false);
assert.equal(sameRendererRecoveryTarget({...owner},owner),true);
assert.equal(validDomainRecoveryTarget({epoch:session,sequence:'1',ticket:null,scope:'application'}),true);
assert.equal(validDomainRecoveryTarget({epoch:session,sequence:'1',ticket:null,scope:'renderer'}),false);
assert.equal(validDomainRecoveryTarget({epoch:session,sequence:'01',ticket:session,scope:'renderer'}),false);
assert.equal(validDomainRecoveryTarget({epoch:session,sequence:'1',ticket:session,scope:'renderer'}),true);
console.log('BROWSER_RUNTIME_CONTRACT=PASS (source fixtures only)');

assert.equal(validDownloadTaskView(withRow({state:'completed',controls:['open_file','open_folder']}),tab,linux),true);
assert.equal(validDownloadTaskView(withRow({state:'completed',name:'run.exe',controls:['open_file']}),tab,linux),false);
assert.equal(validDownloadTaskView(withRow({state:'completed',name:'run.exe',controls:['open_folder']}),tab,linux),true);
assert.equal(validDownloadTaskView(withRow({state:'in_progress',controls:['open_folder']}),tab,linux),false);
assert.equal(validDownloadTaskView(withRow({state:'completed',name:null,controls:['open_folder']}),tab,linux),false);

const {matchLiveDownloadHistory}=await import('../src/application/browserRuntimeContract.mjs');
assert.equal(matchLiveDownloadHistory(historyRow,view,session,linux),row);
assert.equal(matchLiveDownloadHistory(historyRow,view,'12345678-1234-4234-8234-123456789abd',linux),null);
assert.equal(matchLiveDownloadHistory({...historyRow,transfer_id:'1:2'},view,session,linux),null);
assert.equal(matchLiveDownloadHistory(historyRow,windowsView,session,win),null);
assert.equal(matchLiveDownloadHistory({...historyRow,...owner},windowsView,session,win),windowsView.observation.items[0]);

assert.equal(validDownloadTaskView(withRow({state:'completed',controls:['retain_destination']}),tab,linux),true);
assert.equal(validDownloadTaskView(withRow({state:'in_progress',controls:['retain_destination']}),tab,linux),false);
assert.equal(validDownloadHistory({...history,rows:[{...historyRow,receipt_id:session}]}),true);
assert.equal(validDownloadHistory({...history,rows:[{...historyRow,state:'in_progress',receipt_id:session}]}),false);
assert.equal(validDownloadHistory({...history,rows:[{...historyRow,receipt_id:'/tmp/file'}]}),false);
