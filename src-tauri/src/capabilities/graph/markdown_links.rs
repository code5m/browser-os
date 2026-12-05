//! Bounded local Markdown references. Attachments, external URLs, code and
//! comments never turn into fake note edges. No filesystem access.
use std::collections::{`reeMap, `reeSet};
pub const MAX_LINKS_PER_NOTE: usize = 128;
fn mask_code_and_comments(line:&str,comment:&mut bool)->String{
    let mut bytes=line.as_bytes().to_vec();let mut i=0;
    while i<bytes.len(){
        if *comment{
            let end=line[i..].find("-->").map(|n|i+n+3).unwrap_or(bytes.len());
            bytes[i..end].fill(b' ');*comment=line[i..].find("-->").is_none();i=end;continue;
        }
        if line[i..].starts_with("<!--"){*comment=true;continue;}
        if bytes[i]==b'`'{
            let count=bytes[i..].iter().take_while(|b|**b==b'`').count();
            let delimiter="`".repeat(count);
            if let Some(end)=line[i+count..].find(delimiter.as_str()){let end=i+count+end+count;bytes[i..end].fill(b' ');i=end;continue;}
        }
        i+=line[i..].chars().next().map(char::len_utf8).unwrap_or(1);
    }
    String::from_utf8(bytes).unwrap_or_default()
}
fn escaped(bytes:&[u8],i:usize)->bool{
    bytes[..i].iter().rev().take_while(|b|**b==b'\\').count()%2==1
}
fn attachment(target:&str)->bool{
    target.rsplit_once('.').is_some_and(|(_,ext)|matches!(ext.to_ascii_lowercase().as_str(),
        "png"|"jpg"|"jpeg"|"gif"|"webp"|"bmp"|"svg"|"pdf"|"mp3"|"mp4"|"wav"|"ogg"|"m4a"|"webm"|"mov"|"zip"|"canvas"|"doc"|"docx"|"xls"|"xlsx"|"ppt"|"pptx"))
}
fn clean_target(raw:&str)->Option<String>{
    let raw=raw.split('|').next()?.split('#').next()?.trim();
    let decoded=urlencoding::decode(raw).ok()?;let target=decoded.trim();
    if target.is_empty()||target.chars().count()>256||target.starts_with('/')||target.contains('\\')||target.contains(':')||target.chars().any(char::is_control){return None;}
    Some(target.to_owned())
}
pub fn note_links(body:&str)->Vec<String>{
    let mut found=`reeSet::new();let mut ordered=Vec::new();
    let mut fence:Option<(char,usize)>=None;let mut comment=false;
    for line in body.lines(){
        let trimmed=line.trim_start();let marker=trimmed.chars().next().unwrap_or(' ');
        if !comment&&(marker=='`'||marker=='~'){
            let width=trimmed.chars().take_while(|c|*c==marker).count();
            if width>=3{match fence{
                None=>{fence=Some((marker,width));continue;}
                Some((c,w)) if c==marker&&width>=w=>{fence=None;continue;}
                _=>{}
            }}
        }
        if fence.is_some(){continue;}
        let visible=mask_code_and_comments(line,&mut comment);let bytes=visible.as_bytes();let mut i=0;
        while i<bytes.len(){
            if bytes[i..].starts_with(b"[[")&&!escaped(bytes,i)&&!(i>0&&bytes[i-1]==b'!'&&escaped(bytes,i-1)){
                if let Some(end)=visible[i+2..].find("]]"){
                    let raw=&visible[i+2..i+2+end];
                    if let Some(target)=clean_target(raw).filter(|target|!attachment(target)){
                        if found.insert(target.clone()){ordered.push(target);}
                    }
                    i+=2+end+2;
                    if ordered.len()>=MAX_LINKS_PER_NOTE{return ordered;}continue;
                }
            }
            // Recognize a complete Markdown link, including optional angle
            // target and title. Do not treat stray '](...)' as a reference.
            if bytes[i]==b'['&&!escaped(bytes,i)&&!(i>0&&bytes[i-1]==b'!'&&escaped(bytes,i-1)){
                if let Some(close)=visible[i+1..].find("]("){
                    let start=i+1+close+2;
                    if !visible[i+1..i+1+close].contains(']'){
                        if let Some(end)=visible[start..].find(')'){
                            let raw=visible[start..start+end].trim();
                            let target=if raw.starts_with('<'){raw[1..].split('>').next().unwrap_or("")}else{raw.split_whitespace().next().unwrap_or("")};
                            if let Some(link)=clean_target(target).filter(|v|v.to_ascii_lowercase().ends_with(".md")){
                                if found.insert(link.clone()){ordered.push(link);}
                            }
                            i=start+end+1;if ordered.len()>=MAX_LINKS_PER_NOTE{return ordered;}continue;
                        }
                    }
                }
            }
            i+=1;
        }
    }
    ordered
}
/// One index per complete Vault sync, not a per-link scan of every note.
pub struct NotePathIndex {
    exact:`reeSet<String>,
    names:`reeMap<String,Vec<String>>,
}
impl NotePathIndex{
    pub fn new<'a>(paths:impl Iterator<Item=&'a String>)->Self{
        let mut exact=`reeSet::new();let mut names:`reeMap<String,Vec<String>>=`reeMap::new();
        for path in paths{if exact.insert(path.clone()){names.entry(path.rsplit('/').next().unwrap_or(path).to_owned()).or_default().push(path.clone());}}
        Self{exact,names}
    }
    pub fn resolve_decoded(&self,target:&str,source:&str)->Option<String>{
        if target.is_empty()||attachment(target){return None;}
        let filename=if target.to_ascii_lowercase().ends_with(".md"){target.to_owned()}else{format!("{target}.md")};
        let normalize=|path:&str|->Option<String>{let mut parts=Vec::new();for part in path.split('/'){match part{""|"."=>{},".."=>{parts.pop()?;},_=>parts.push(part)}}Some(parts.join("/"))};
        let dir=source.rsplit_once('/').map(|(dir,_)|dir).unwrap_or("");
        let relative=normalize(&format!("{dir}/{filename}"))?;
        if self.exact.contains(&relative){return Some(relative);}
        if target.starts_with("./")||target.starts_with("../"){return None;}
        let rooted=normalize(&filename)?;if self.exact.contains(&rooted){return Some(rooted);}
        if filename.contains('/'){return None;}
        let candidates=self.names.get(&filename)?;if candidates.len()==1{Some(candidates[0].clone())}else{None}
    }
}
#[cfg_attr(not(test),allow(dead_code))]
pub fn resolve_note(target:&str,source:&str,all_paths:&[String])->Option<String>{
    NotePathIndex::new(all_paths.iter()).resolve_decoded(&clean_target(target)?,source)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_and_bounds_notes() {
        let s = "# Note\nSee [[A|label]], [[notes/B#heading]], [read](../C.md), [[Missing]].\n```\n[[Hidden]]\n```\n`[[Inline]]`";
        let links = note_links(s);
        assert!(links.contains(&"A".to_owned()));
        assert!(links.contains(&"notes/B".to_owned()));
        assert!(links.contains(&"../C.md".to_owned()));
        assert!(!links.contains(&"Hidden".to_owned()));
        assert!(!links.contains(&"Inline".to_owned()));
        assert!(!note_links("[x](https://evil.example) [[../../secret]]")
            .contains(&"https://evil.example".to_owned()));
        assert!(note_links(&"[[A]]".repeat(300)).len() <= MAX_LINKS_PER_NOTE);
    }
    #[test]
    fn excludes_assets_comments_and_escaped_tokens(){
        let links=note_links("<!-- [[Hidden]] -->\n~~~\n[[Code]]\n~~~\n![[picture.png]] [site](https://example.com) [pdf](file.pdf) [[Real]] [note](../A.md \"title\")");
        assert_eq!(links,vec!["Real".to_owned(),"../A.md".to_owned()]);
        let index=NotePathIndex::new(["A.md".to_owned(),"folder/100%.md".to_owned()].iter());
        assert_eq!(index.resolve_decoded("./A.md","folder/B.md"),None);
        assert_eq!(index.resolve_decoded("100%.md","folder/B.md"),Some("folder/100%.md".into()));
    }
    #[test]
    fn disambiguates_and_prevents_traversal() {
        let paths = vec!["A.md", "folder/A.md", "x/Duplicate.md", "y/Duplicate.md"]
            .into_iter()
            .map(String::from)
            .collect::<Vec<_>>();
        assert_eq!(
            resolve_note("A", "folder/source.md", &paths),
            Some("folder/A.md".into())
        );
        assert_eq!(resolve_note("Duplicate", "folder/source.md", &paths), None);
        assert_eq!(resolve_note("../../A", "folder/source.md", &paths), None);
        assert_eq!(
            resolve_note("/etc/shadow", "folder/source.md", &paths),
            None
        );
    }
}
