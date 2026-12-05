//! Opt-in terminal receipt delivery; this module never schedules or runs a task.
//! One bounded worker, no historical replay, no task payload in messages.
use crate::domain::{RunStatus,TaskRunRecord};
use crate::capabilities::workspace::safe_paths;
use serde::{Deserialize,Serialize};
use std::{path::{Path,PathBuf},sync::{Mutex,OnceLock,mpsc::{self,SyncSender,TrySendError}},time::{Duration,Instant}};
use uuid::Uuid;

const FILE:&str="task-notifications.json";
const LIMIT:usize=100;
const MAX_BYTES:usize=128*1024;
static GATE:Mutex<()>=Mutex::new(());
static WORKER:OnceLock<Option<SyncSender<Job>>>=OnceLock::new();

#[derive(Clone,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Settings{local:bool,cross_device:bool,topic:Option<String>,revision:Uuid}
impl Default for Settings{
    fn default()->Self{Self{local:false,cross_device:false,topic:None,revision:Uuid::nil()}}
}
#[derive(Clone,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt{run_id:String,status:RunStatus,at:chrono::DateTime<chrono::Utc>,local:String,cross_device:String}
#[derive(Default,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
struct Store{settings:Settings,receipts:Vec<Receipt>}
#[derive(Serialize)]
pub struct NotificationView{local:bool,cross_device:bool,topic:Option<String>,receipts:Vec<Receipt>}
struct Job{root:PathBuf,settings:Settings,receipt:Receipt}

fn valid_topic(v:&str)->bool{v.strip_prefix("browseros-").and_then(|s|Uuid::parse_str(s).ok()).is_some_and(|u|u.get_version_num()==4&&format!("browseros-{u}")==v)}
fn valid_state(v:&str)->bool{matches!(v,"disabled"|"pending"|"dispatched"|"accepted"|"failed"|"dropped"|"revoked")}
fn load(root:&Path)->Result<(Store,Option<safe_paths::FileSnapshot>),String>{
    let snapshot=safe_paths::read_versioned(&root.join(FILE),&[root.to_path_buf()],MAX_BYTES)?;
    let store=match snapshot.as_ref(){Some(v)=>serde_json::from_slice::<Store>(&v.bytes).map_err(|_|"TASK_NOTIFICATION_STORE_INVALID")?,None=>Store::default()};
    let mut seen=std::collections::HashSet::new();
    if store.receipts.len()>LIMIT||store.settings.cross_device!=store.settings.topic.is_some()
      ||store.settings.topic.as_deref().is_some_and(|v|!valid_topic(v))
      ||store.receipts.iter().any(|r|!r.status.is_terminal()||!valid_state(&r.local)||!valid_state(&r.cross_device)||r.run_id.len()>64||!seen.insert(r.run_id.clone())){
        return Err("TASK_NOTIFICATION_STORE_INVALID".into());
    }
    Ok((store,snapshot))
}
fn save(root:&Path,store:&Store,previous:Option<&safe_paths::FileSnapshot>)->Result<(),String>{
    let bytes=serde_json::to_vec(store).map_err(|_|"TASK_NOTIFICATION_STORE_INVALID")?;
    let identity=safe_paths::directory_identity(root).map_err(|_|"TASK_NOTIFICATION_STORE_UNAVAILABLE")?;
    safe_paths::write_versioned_approved(&root.join(FILE),&[root.to_path_buf()],root,&identity,previous,&bytes,MAX_BYTES,|_,_|Ok(()))?;
    let (_,saved)=load(root)?;
    if saved.is_none_or(|s|s.bytes!=bytes){return Err("TASK_NOTIFICATION_PUBLICATION_UNKNOWN".into());}
    Ok(())
}
pub(super) fn configure(root:&Path,local:Option<bool>,cross_device:Option<bool>,confirmed:bool)->Result<NotificationView,String>{
    let _guard=GATE.lock().map_err(|_|"TASK_NOTIFICATION_BUSY")?;
    let (mut store,previous)=load(root)?;
    match (local,cross_device){
        (None,None)=>{},
        (Some(local),Some(remote)) if confirmed=>{
            if local!=store.settings.local||remote!=store.settings.cross_device{
                let topic=if remote{store.settings.topic.or_else(||Some(format!("browseros-{}",Uuid::new_v4())))}else{None};
                store.settings=Settings{local,cross_device:remote,topic,revision:Uuid::new_v4()};
                save(root,&store,previous.as_ref())?;
            }
        }
        _=>return Err("TASK_NOTIFICATION_CONFIRM_REQUIRED".into()),
    }
    Ok(NotificationView{local:store.settings.local,cross_device:store.settings.cross_device,topic:store.settings.topic,receipts:store.receipts})
}
fn upsert(store:&mut Store,receipt:Receipt){
    store.receipts.retain(|r|r.run_id!=receipt.run_id);
    store.receipts.push(receipt);
    if store.receipts.len()>LIMIT{let n=store.receipts.len()-LIMIT;store.receipts.drain(..n);}
}
fn update(root:&Path,receipt:Receipt){
    let Ok(_guard)=GATE.lock()else{return;};
    let Ok((mut store,previous))=load(root)else{return;};
    if !store.receipts.iter().any(|r|r.run_id==receipt.run_id){return;}
    upsert(&mut store,receipt);
    let _=save(root,&store,previous.as_ref());
}
pub(super) fn enqueue(root:PathBuf,record:&TaskRunRecord){
    if !record.status.is_terminal(){return;}
    let job={
        // Never block the scheduling owner on an active delivery.
        let Ok(_guard)=GATE.try_lock()else{return;};
        let Ok((mut store,previous))=load(&root)else{return;};
        let settings=store.settings.clone();
        if (!settings.local&&!settings.cross_device)||store.receipts.iter().any(|r|r.run_id==record.run_id){return;}
        let receipt=Receipt{run_id:record.run_id.clone(),status:record.status,at:record.finished_at.unwrap_or(record.started_at),
            local:if settings.local{"pending"}else{"disabled"}.into(),
            cross_device:if settings.cross_device{"pending"}else{"disabled"}.into()};
        upsert(&mut store,receipt.clone());
        if save(&root,&store,previous.as_ref()).is_err(){return;}
        Job{root,settings,receipt}
    };
    let sender=WORKER.get_or_init(||{
        let (tx,rx)=mpsc::sync_channel::<Job>(32);
        std::thread::Builder::new().name("task-notification-delivery".into()).spawn(move||{
            while let Ok(job)=rx.recv(){deliver(job);}
        }).ok().map(|_|tx)
    });
    let unsent=match sender{Some(sender)=>match sender.try_send(job){Ok(())=>return,Err(TrySendError::Full(job)|TrySendError::Disconnected(job))=>job},None=>job};
    let mut receipt=unsent.receipt;
    if receipt.local=="pending"{receipt.local="dropped".into();}
    if receipt.cross_device=="pending"{receipt.cross_device="dropped".into();}
    update(&unsent.root,receipt);
}
fn still_enabled(job:&Job,local:bool)->bool{
    let Ok(_guard)=GATE.lock()else{return false;};
    load(&job.root).is_ok_and(|(store,_)|store.settings.revision==job.settings.revision
      &&(if local{store.settings.local}else{store.settings.cross_device&&store.settings.topic==job.settings.topic}))
}
fn message(status:RunStatus)->&'static str{match status{
    RunStatus::Succeeded=>"A BrowserOS task succeeded.",RunStatus::Failed=>"A BrowserOS task failed.",
    RunStatus::Cancelled=>"A BrowserOS task was cancelled.",RunStatus::Timeout=>"A BrowserOS task timed out.",
    RunStatus::Running=>"A BrowserOS task changed state.",
}}
fn deliver(mut job:Job){
    let text=message(job.receipt.status);
    if job.settings.local{
        job.receipt.local=if !still_enabled(&job,true){"revoked"}else if desktop(text){"dispatched"}else{"failed"}.into();
        update(&job.root,job.receipt.clone());
    }
    if job.settings.cross_device{
        job.receipt.cross_device=if !still_enabled(&job,false){"revoked"}else if job.settings.topic.as_deref().is_some_and(|topic|remote(topic,text)){"accepted"}else{"failed"}.into();
        update(&job.root,job.receipt);
    }
}
fn remote(topic:&str,text:&'static str)->bool{
    if !valid_topic(topic){return false;}
    tauri::async_runtime::block_on(async{
        let Ok(client)=reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(8)).build()else{return false;};
        client.post(format!("https://ntfy.sh/{topic}")).header("Title","BrowserOS task").body(text)
            .send().await.is_ok_and(|r|r.status().is_success())
    })
}
fn desktop(text:&'static str)->bool{
    use std::process::{Command,Stdio};
    #[cfg(target_os="linux")]
    let mut command={let mut c=Command::new("/usr/bin/notify-send");c.args(["--app-name=BrowserOS","--expire-time=5000","BrowserOS task",text]);c};
    #[cfg(target_os="macos")]
    let mut command={let mut c=Command::new("/usr/bin/osascript");c.args(["-e",&format!("display notification \"{text}\" with title \"BrowserOS task\"")]);c};
    #[cfg(target_os="windows")]
    let mut command={
        use std::os::windows::process::CommandExt;
        let Some(root)=std::env::var_os("SystemRoot").map(PathBuf::from).filter(|p|p.is_absolute())else{return false;};
        let mut c=Command::new(root.join("System32/WindowsPowerShell/v1.0/powershell.exe"));
        // Constant messages only; no user-controlled PowerShell source.
        let script=format!("Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=[System.Drawing.SystemIcons]::Information; $n.Visible=$true; $n.ShowBalloonTip(4000,'BrowserOS task','{text}',[System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Seconds 4; $n.Dispose()");
        c.creation_flags(0x08000000).args(["-NoProfile","-NonInteractive","-Command",&script]);c
    };
    #[cfg(not(any(target_os="linux",target_os="windows",target_os="macos")))]
    return false;
    #[cfg(any(target_os="linux",target_os="windows",target_os="macos"))]
    {
        let Ok(mut child)=command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()else{return false;};
        let deadline=Instant::now()+Duration::from_secs(9);
        loop{
            match child.try_wait(){Ok(Some(status))=>return status.success(),Ok(None) if Instant::now()<deadline=>std::thread::sleep(Duration::from_millis(50)),_=>{let _=child.kill();let _=child.wait();return false;}}
        }
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn notification_defaults_and_fixed_topic(){
        let settings=Settings::default();assert!(!settings.local&&!settings.cross_device&&settings.topic.is_none());
        assert!(valid_topic("browseros-12345678-1234-4234-8234-123456789abc"));
        assert!(!valid_topic("https://example.com/topic"));assert!(!valid_topic("browseros-../../secret"));
        assert_eq!(message(RunStatus::Succeeded),"A BrowserOS task succeeded.");
    }
}
