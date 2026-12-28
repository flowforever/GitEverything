// Test-only injected block; never linked into a released build.
{
    use std::{fs::{self,File,OpenOptions},io::Read,os::windows::{fs::{OpenOptionsExt,MetadataExt},io::AsRawHandle},path::{Path,PathBuf}};
    use serde_json::{Value,json};
    use windows_sys::Win32::Storage::FileSystem::{GetFileInformationByHandle,BY_HANDLE_FILE_INFORMATION};
    fn e(k:&str)->String {std::env::var(k).expect("seed env")}
    fn hash(b:&[u8])->String {ring::digest::digest(&ring::digest::SHA256,b).as_ref().iter().map(|b|format!("{b:02x}")).collect()}
    fn now()->u64 {std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis().try_into().unwrap()}
    fn hold(p:&Path,d:bool)->File {
        let f=OpenOptions::new().read(true).share_mode(if d {3} else {1}).custom_flags(0x00200000|if d {0x02000000}else{0}).open(p).unwrap();
        let m=f.metadata().unwrap();assert_eq!(m.is_dir(),d);assert_eq!(m.file_attributes()&0x400,0);assert_eq!(fs::canonicalize(p).unwrap(),p);
        if !d {let mut i:BY_HANDLE_FILE_INFORMATION=unsafe{std::mem::zeroed()};assert_ne!(unsafe{GetFileInformationByHandle(f.as_raw_handle(),&mut i)},0);assert_eq!(i.nNumberOfLinks,1);assert!(m.is_file());}
        f
    }
    fn read(f:&File)->Vec<u8>{let mut b=Vec::new();f.take(1024*1024).read_to_end(&mut b).unwrap();assert!(b.len()<1024*1024);b}
    fn names(p:&Path)->Vec<String>{let mut v:Vec<_>=fs::read_dir(p).unwrap().map(|e|e.unwrap().file_name().into_string().unwrap()).collect();v.sort();v}
    // Convert only a canonical extended *local drive* path to its ordinary
    // Win32 spelling for .NET Framework GetAccessControl. Re-canonicalize
    // the ordinary spelling and require the identical original path.
    let s=|p:&Path|{
        use std::path::{Component,Prefix};
        let extended=p.to_str().expect("UTF-8 canonical fixture path");
        let ordinary=extended.strip_prefix(r"\\?\").expect("canonical extended drive path");
        let normal=Path::new(ordinary);
        let mut components=normal.components();
        assert!(matches!(components.next(),Some(Component::Prefix(x)) if matches!(x.kind(),Prefix::Disk(_))));
        assert_eq!(components.next(),Some(Component::RootDir));
        for c in components {
            let Component::Normal(n)=c else {panic!("nonlocal fixture path")};
            let name=n.to_str().unwrap();
            assert!(!name.is_empty()&&!name.ends_with([' ','.'])&&name.chars().all(|ch| !ch.is_control()&& !matches!(ch,':'|'/'|'\\'|'*'|'?'|'"'|'<'|'>'|'|')));
            let stem=name.split('.').next().unwrap().to_ascii_uppercase();
            assert!(!["CON","PRN","AUX","NUL","CONIN$","CONOUT$"].contains(&stem.as_str()));
            for prefix in ["COM","LPT"] {
                if let Some(n)=stem.strip_prefix(prefix) {assert!(!["1","2","3","4","5","6","7","8","9","¹","²","³"].contains(&n));}
            }
        }
        assert_eq!(fs::canonicalize(normal).expect("same ordinary fixture path"),p);
        ordinary.to_string()
    };
    assert_eq!(e("GITHUB_REPOSITORY"),"flowforever/GitEverything");
    assert_eq!(e("GITHUB_REF"),"refs/heads/test/e2e-native-functional-frozen");
    assert_eq!(e("GITHUB_WORKFLOW_REF"),"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/e2e-native-functional-frozen");
    assert_eq!(e("GITHUB_EVENT_NAME"),"workflow_dispatch");assert_eq!(e("RUNNER_OS"),"Windows");
    assert_eq!(e("GE_FROZEN_DESKTOP_SCENARIO"),"desktop-app-profile-batch");assert_eq!(e("GE_NATIVE_DESKTOP_GIT_SCENARIO"),"desktop-app-profile-batch");
    assert_eq!(e("GE_FROZEN_DESKTOP_RUNTIME"),"1");assert_eq!(e("GE_WIN_SEEDED_PROFILE_VARIANT"),"windows-seeded-profile-v1");
    for k in ["GH_TOKEN","GITHUB_TOKEN","GH_ENTERPRISE_TOKEN","GITHUB_ENTERPRISE_TOKEN","GITLAB_TOKEN","GLAB_TOKEN","GITLAB_ACCESS_TOKEN","GLAB_ACCESS_TOKEN","GITHUB_PAT","GH_HOST","GL_HOST"] {assert!(std::env::var_os(k).is_none());}
    assert_eq!(e("GIT_ALLOW_PROTOCOL"),"file");assert_eq!(e("HTTP_PROXY"),"http://127.0.0.1:1");assert_eq!(e("HTTPS_PROXY"),e("HTTP_PROXY"));assert_eq!(e("ALL_PROXY"),e("HTTP_PROXY"));
    let mode=e("GE_APP_PROFILE_MODE");assert!(["missing","empty","mixed","damage"].contains(&mode.as_str()));
    for (key,canonical) in [("GE_NATIVE_DIR",&dir),("GE_NATIVE_PROFILE",&profile),("GD_SETTINGS_DIR",&profile)] {
        let raw=PathBuf::from(e(key));let meta=fs::symlink_metadata(&raw).unwrap();
        assert!(raw.is_absolute()&&meta.is_dir()&&meta.file_attributes()&0x400==0);
        assert_eq!(s(canonical).to_ascii_lowercase(),raw.to_str().unwrap().to_ascii_lowercase());
    }
    let _root=hold(&dir,true);let _profile=hold(&profile,true);let exe=dir.join("gitdesktop.exe");
    assert_eq!(std::env::current_exe().unwrap().canonicalize().unwrap(),exe);
    // A directory cannot be replaced while its handle denies delete; the
    // separately owned fixture root has no untrusted writer. Same-SID hostile
    // processes are outside this disposable CI trust boundary. All profile file
    // handles deny write/delete during verification. Release before app startup.
    let home=dir.join("home");let repo=home.join("FixtureCheckout");
    let _home=hold(&home,true);let _repo=hold(&repo,true);
    let manifest=dir.join("seed-profile-v1.json");let mf=hold(&manifest,false);let bytes=read(&mf);
    assert_eq!(hash(&bytes),e("GE_WIN_SEED_MANIFEST_SHA256"));
    let m:Value=serde_json::from_slice(&bytes).unwrap();let created=m["createdMs"].as_u64().unwrap();let expires=m["expiresMs"].as_u64().unwrap();
    assert_eq!(expires,created.checked_add(120000).unwrap());assert!(created<=now()&&now()<=expires);
    let source=e("GITHUB_SHA");assert_eq!(e("GITHUB_WORKFLOW_SHA"),source);
    let run=e("GITHUB_RUN_ID");let attempt=e("GITHUB_RUN_ATTEMPT");
    assert!(source.len()==40&&source.bytes().all(|b|b.is_ascii_hexdigit())&&!run.is_empty()&&run.bytes().all(|b|b.is_ascii_digit())&&!attempt.is_empty()&&attempt.bytes().all(|b|b.is_ascii_digit()));
    let mut wanted=vec!["mr-chats.json".to_string(),"pr-review-drafts.json".into(),"settings.json".into()];if mode!="missing"{wanted.push("last-checkout.json".into())}wanted.sort();assert_eq!(names(&profile),wanted);
    let mut records=serde_json::Map::new();let mut data=std::collections::BTreeMap::new();let mut handles=Vec::new();
    for n in &wanted{let f=hold(&profile.join(n),false);let b=read(&f);records.insert(n.clone(),json!({"size":b.len(),"sha256":hash(&b)}));data.insert(n.clone(),b);handles.push(f);}
    assert_eq!(m,json!({"schemaVersion":1,"variant":"windows-seeded-profile-v1","mode":mode,"root":s(&dir),"profile":s(&profile),"source":source,"run":run,"attempt":attempt,"createdMs":created,"expiresMs":expires,"files":records}));
    let r=s(&repo);let watch="https://gitlab.e2e.test/team/project/-/merge_requests/4";let sibling=home.join("FixtureSibling");let linked=home.join("FixtureSiblingLinked");
    let mut recent=vec![json!({"path":r,"name":"FixtureCheckout","alias":"Legacy Fixture Alias","pinned":true,"lastOpenedAt":"2026-01-01T00:00:00Z"})];
    let _sb=if mode=="mixed"{recent.push(json!({"path":s(&sibling),"name":"FixtureSibling","alias":"Legacy Sibling Alias","pinned":false,"lastOpenedAt":"2026-01-01T00:00:00Z"}));Some((hold(&sibling,true),hold(&linked,true)))}else{None};
    let parse=|n:&str|->Value{serde_json::from_slice(&data[n]).unwrap()};
    assert_eq!(parse("settings.json"),json!({"legacy-retained":{"sentinel":"retain-exact"},"settings":{"theme":"dark","uiLanguage":"en","analyticsEnabled":false,"seenAnalyticsNotice":true,"recordReplay":false,"autoCheckUpdates":false,"autoFetch":false,"closeToTray":false,"recentRepos":recent,"myWorkWatchedMergeRequests":[watch,format!(" {watch}"),1,""],"myWorkTeamLabels":[" team ","team",null,""]}}));
    assert_eq!(parse("pr-review-drafts.json"),json!({(r.clone()):{"4":[{"id":"legacy-review-draft","path":"e2e-file.txt","line":1,"side":"new","body":"Retain exact legacy review","createdAt":"2026-01-01T00:00:00Z"}]}}));
    assert_eq!(parse("mr-chats.json"),json!({"chats":[{"id":"legacy-chat","mr":{"host":"gitlab.e2e.test","repoFullName":"team/project","number":4},"repoPath":r,"agent":"codex","model":"","effort":"","nativeSessionId":"legacy-native-chat","state":"active","running":false,"turns":[{"prompt":"Legacy question","narration":"Legacy answer","status":"done","statusText":"","segments":[],"commitHash":null,"costUsd":null,"error":null}]}]}));
    match mode.as_str(){"missing"=>{},"empty"=>assert!(data["last-checkout.json"].is_empty()),"damage"=>assert_eq!(data["last-checkout.json"],b"{\"damaged\":"),"mixed"=>{
        let v=parse("last-checkout.json");let key=s(&sibling.join(".git")).replace('\\',"/");let at=v[&key]["at"].as_u64().unwrap();assert!(created.saturating_sub(120000)<=at&&at<=created);
        assert_eq!(v,json!({(key):{"path":s(&linked),"mainPath":s(&sibling),"at":at},"fixture-malformed-record":{"path":42,"mainPath":null,"at":"invalid","sentinel":"retain byte-equivalent record"}}));},_=>unreachable!()}
    let mut paths=vec![dir.clone(),profile.clone(),manifest,home,repo];paths.extend(wanted.iter().map(|n|profile.join(n)));if mode=="mixed"{paths.extend([sibling,linked]);}
    // Actual read-only OS ACL/owner check while locked file handles are open.
    let script=r#"$ErrorActionPreference='Stop';$t=[System.Security.Principal.SecurityIdentifier];$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;$s=[System.Security.AccessControl.AccessControlSections]::Access -bor [System.Security.AccessControl.AccessControlSections]::Owner;foreach($p in (ConvertFrom-Json $env:GE_SEED_ACL_PATHS)){if([IO.Directory]::Exists($p)){$a=([IO.DirectoryInfo]::new($p)).GetAccessControl($s)}else{$a=([IO.FileInfo]::new($p)).GetAccessControl($s)};if($a.GetOwner($t).Value -cne $sid){throw 'foreign seed owner'};$own=$false;foreach($r in $a.GetAccessRules($true,$true,$t)){if($r.AccessControlType.ToString() -cne 'Allow' -or $r.IdentityReference.Value -cnotin @($sid,'S-1-5-18','S-1-5-32-544')){throw 'foreign seed ACL'};if($r.IdentityReference.Value -ceq $sid -and !($r.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly)){$own=$true}};if(!$own){throw 'missing owner ACL'}}"#;
    let ps=PathBuf::from(e("SystemRoot")).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let result=std::process::Command::new(ps).args(["-NoLogo","-NoProfile","-NonInteractive","-Command",script]).env("GE_SEED_ACL_PATHS",serde_json::to_string(&paths.iter().map(|p|s(p)).collect::<Vec<_>>()).unwrap()).output().unwrap();
    assert!(result.status.success(),"seed ACL verification failed");assert_eq!(names(&profile),wanted);assert!(now()<=expires);
    eprintln!("GE_NATIVE_SEEDED_PROFILE_VERIFIED={}",e("GE_WIN_SEED_MANIFEST_SHA256"));
    match std::env::var("GE_WIN_SEED_VERIFY_ONLY").as_deref() {
        Ok("1") => std::process::exit(0),
        Err(std::env::VarError::NotPresent) => (),
        _ => panic!("invalid seeded verification-only mode"),
    }
}
