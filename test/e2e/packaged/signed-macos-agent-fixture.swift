// Closed hosted synthetic native CLI. No network, command execution, provider calls,
// arbitrary file writes, or application build. External harness verifies real Git
// state and child identity before releasing each independently held turn.
import Foundation
import Darwin
import CryptoKit

enum Refusal: Error { case invalid }
func need(_ ok: Bool) throws { if !ok { throw Refusal.invalid } }
func value(_ k:String) -> String { ProcessInfo.processInfo.environment[k] ?? "" }
func matches(_ s:String,_ pattern:String)->Bool { s.range(of:pattern,options:.regularExpression) != nil }
func path(_ s:String)->String { URL(fileURLWithPath:s).resolvingSymlinksInPath().path }
func dirname(_ s:String)->String { (s as NSString).deletingLastPathComponent }
func basename(_ s:String)->String { (s as NSString).lastPathComponent }
func regular(_ p:String,_ mode:mode_t?=nil)throws {
    var st=stat()
    try need(lstat(p,&st)==0 && (st.st_mode & mode_t(S_IFMT))==mode_t(S_IFREG) && st.st_uid==geteuid() && st.st_nlink==1 && path(p)==p)
    if let mode = mode { try need(st.st_mode&0o777==mode) }
}
func directory(_ p:String,_ mode:mode_t?=nil)throws {
    var st=stat()
    try need(lstat(p,&st)==0 && (st.st_mode & mode_t(S_IFMT))==mode_t(S_IFDIR) && st.st_uid==geteuid() && path(p)==p)
    if let mode = mode { try need(st.st_mode&0o777==mode) }
}
func read(_ p:String,_ max:Int=131072)throws->Data {
    try regular(p)
    let fd=open(p,O_RDONLY|O_NOFOLLOW|O_CLOEXEC)
    try need(fd>=0);defer { _=close(fd) }
    var before=stat(),after=stat(),entry=stat()
    try need(fstat(fd,&before)==0 && (before.st_mode & mode_t(S_IFMT))==mode_t(S_IFREG) && before.st_uid==geteuid() && before.st_nlink==1 && before.st_size>=0 && before.st_size<=Int64(max))
    let h=FileHandle(fileDescriptor:fd,closeOnDealloc:false)
    var data=Data()
    while let part=try h.read(upToCount:min(65536,max+1-data.count)), !part.isEmpty { data.append(part);try need(data.count<=max) }
    try need(fstat(fd,&after)==0 && lstat(p,&entry)==0 && before.st_dev==after.st_dev && before.st_ino==after.st_ino && before.st_size==after.st_size && before.st_ctimespec.tv_sec==after.st_ctimespec.tv_sec && before.st_ctimespec.tv_nsec==after.st_ctimespec.tv_nsec && before.st_mtimespec.tv_sec==after.st_mtimespec.tv_sec && before.st_mtimespec.tv_nsec==after.st_mtimespec.tv_nsec && entry.st_dev==before.st_dev && entry.st_ino==before.st_ino && entry.st_nlink==1 && Int64(data.count)==before.st_size)
    return data
}
func sha(_ data:Data)->String { SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined() }
func object(_ p:String)throws->[String:Any] {
    guard let o=try JSONSerialization.jsonObject(with:read(p)) as? [String:Any] else {throw Refusal.invalid}
    return o
}
func encoded(_ row:[String:Any])throws->Data { try JSONSerialization.data(withJSONObject:row,options:[.sortedKeys,.withoutEscapingSlashes]) }
func output(_ row:[String:Any])throws { FileHandle.standardOutput.write(try encoded(row)+Data([10])) }
func write(_ p:String,_ row:[String:Any])throws {
    let data=try encoded(row)
    let fd=open(p,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0o600);try need(fd>=0);defer{_=close(fd)}
    try FileHandle(fileDescriptor:fd,closeOnDealloc:false).write(contentsOf:data)
    try need(fsync(fd)==0)
}
func image(_ pid:pid_t)throws->String {
    var bytes=[CChar](repeating:0,count:Int(GE_DIAGNOSTIC_PATH_CAP))
    let n=bytes.withUnsafeMutableBufferPointer { proc_pidpath(pid,$0.baseAddress,UInt32($0.count)) };try need(n>0 && Int(n)<bytes.count && bytes[Int(n)]==0)
    return String(cString:bytes)
}
func identity(_ executable:String,_ parent:pid_t,_ parentImage:String?)throws->[String:Any] {
    let pid=getpid()
    var sec:UInt64=0,usec:UInt64=0,uid:UInt32=0,euid:UInt32=0
    var bytes=[CChar](repeating:0,count:Int(GE_DIAGNOSTIC_PATH_CAP))
    let cap=UInt32(bytes.count)
    try need(parent==getppid() && parent>1 && pid>1 && getpgid(0)==pid)
    let observed=bytes.withUnsafeMutableBufferPointer { ge_diagnostic_identity(pid,parent,&sec,&usec,&uid,&euid,$0.baseAddress,cap) }
    try need(observed==1 && String(cString:bytes)==executable && sec>0 && usec<1_000_000)
    if let expected=parentImage { try need(image(parent)==expected) }
    return ["pid":pid,"ppid":parent,"pgid":getpgid(0),"startSeconds":String(sec),"startMicroseconds":String(usec),"executableExact":true]
}
let thread="fixture-isolated-agent-thread", model="fixture-model"
let first="FIXTURE_AGENT_START Inspect the private checkout without editing."
let next="FIXTURE_AGENT_CONTINUE Resume the exact prior session without editing."
let results=["Fixture first native session response","Fixture exact resumed native session response"]
let tracked="FIXTURE_PRIVATE_TRACKED_BYTES\n"
func run()throws {
    let root=value("GE_MAC_DELIVERY_ROOT"),repo=root+"/FixtureRepo",profile=root+"/home/Library/Application Support/io.github.flowforever.gitdesktop",exe=root+"/bin/codex",journal=root+"/agent-journal",app=root+"/install/GitEverything.app/Contents/MacOS/gitdesktop-flowforever"
    try need(value("GE_MAC_AGENT_ONLY")=="1" && value("GE_SIGNED_NATIVE_UI")=="core-open-restart" && value("GITHUB_ACTIONS")=="true" && value("RUNNER_ENVIRONMENT")=="github-hosted" && value("RUNNER_OS")=="macOS")
    try need(dirname(root)==path(value("RUNNER_TEMP")) && matches(basename(root),"^ge-signed-mac-delivery\\.[a-z0-9_]{8}$"))
    try directory(root,0o700);try directory(root+"/bin",0o700);try directory(journal,0o700);try directory(repo);try directory(repo+"/.git");try directory(profile);try regular(exe,0o700)
    try need(value("HOME")==root+"/home" && value("GD_SETTINGS_DIR")==profile && value("CODEX_HOME")==root+"/codex-home" && value("GIT_CONFIG_GLOBAL")==root+"/gitconfig" && value("GIT_ALLOW_PROTOCOL")=="file" && value("GIT_CONFIG_NOSYSTEM")=="1")
    for k in ["GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","OPENAI_API_KEY","ANTHROPIC_API_KEY","GH_TOKEN","GITHUB_TOKEN","SSH_AUTH_SOCK","GIT_EXEC_PATH","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_SSH_COMMAND","GIT_ASKPASS"] { try need(value(k).isEmpty) }
    let seed=try object(root+"/agent-seed.json")
    let binaryHash=sha(try read(exe,8*1024*1024))
    try need(seed["fixtureSha256"] as? String==binaryHash)
    let args=Array(CommandLine.arguments.dropFirst())
    try need(CommandLine.arguments[0]==exe)
    if args==["--ge-fixture-preflight"] {
        try need(value("GE_MAC_AGENT_PREFLIGHT")=="1" && value("GE_MAC_AGENT_PREFLIGHT_PARENT")==String(getppid()))
        var row=try identity(exe,getppid(),nil);row["fixtureSha256"]=binaryHash;row["preflightOnly"]=true;try output(row);return
    }
    try need(value("GE_MAC_AGENT_PREFLIGHT").isEmpty && value("GE_MAC_AGENT_PREFLIGHT_PARENT").isEmpty && image(getpid())==exe)
    try need(image(getppid())==app)
    if args==["--version"] { print("codex-cli 0.0.0-fixture");return }
    if args==["login","status"] { print("Logged in using ChatGPT (isolated synthetic fixture)");return }
    if args==["debug","models"] { try output(["models":[["slug":model,"visibility":"list","priority":1,"supported_in_api":true]]]);return }
    let prefix=["exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true"]
    let tail=["--skip-git-repo-check","--json","-c","model_reasoning_effort=\"low\"","-m",model,"-"]
    let seq:Int
    if args==prefix+tail {seq=0} else if args==prefix+["resume",thread]+tail {seq=1} else {throw Refusal.invalid}
    let cwd=FileManager.default.currentDirectoryPath
    try directory(cwd);try regular(cwd+"/.git")
    try need(dirname(dirname(cwd))==profile+"/worktrees" && matches(basename(dirname(cwd)),"^[a-f0-9]{16}$") && matches(basename(cwd),"^[a-f0-9]+$"))
    let trackedBytes=Data(tracked.utf8);let trackedHash=sha(trackedBytes)
    try need(read(cwd+"/fixture.txt")==trackedBytes && read(repo+"/fixture.txt")==trackedBytes && seed["trackedSha256"] as? String==trackedHash)
    let names=try FileManager.default.contentsOfDirectory(atPath:journal)
    if seq==0 {try need(names.isEmpty)} else {
        try need(Set(names)==Set(["0.start.json","0.release","0.done.json"]))
        let prev=try object(journal+"/0.start.json"),done=try object(journal+"/0.done.json")
        try need(prev["cwd"] as? String==cwd && prev["thread"] as? String==thread && done.count==2 && done["thread"] as? String==thread && done["result"] as? String==results[0])
    }
    var prompt=Data()
    while let part=try FileHandle.standardInput.read(upToCount:min(65536,131073-prompt.count)),!part.isEmpty {prompt.append(part);try need(prompt.count<=131072)}
    guard let text=String(data:prompt,encoding:.utf8) else {throw Refusal.invalid}
    try need(seq==1 ? text==next : text.hasSuffix("\n\n"+first) && !text.contains(next))
    let own=try identity(exe,getppid(),app)
    try write(journal+"/\(seq).start.json",["seq":seq,"thread":thread,"cwd":cwd,"argv":args,"pid":getpid(),"ppid":getppid(),"pgid":getpgid(0),"promptSha256":sha(prompt),"trackedSha256":trackedHash])
    let deadline=ProcessInfo.processInfo.systemUptime+35.0
    let gate=journal+"/\(seq).release"
    var released=false
    while ProcessInfo.processInfo.systemUptime<deadline {
        var st=stat()
        if lstat(gate,&st)==0 {
            let gateBytes=try read(gate,8)
            if gateBytes.isEmpty { Thread.sleep(forTimeInterval:0.2);continue }
            try need(gateBytes==Data("release\n".utf8))
            released=true;break
        }
        try need(errno==ENOENT);Thread.sleep(forTimeInterval:0.2)
    }
    try need(released)
    let after=try identity(exe,getppid(),app)
    try need(NSDictionary(dictionary:own)==NSDictionary(dictionary:after) && sha(read(exe,8*1024*1024))==binaryHash && read(cwd+"/fixture.txt")==trackedBytes && read(repo+"/fixture.txt")==trackedBytes)
    try output(["type":"thread.started","thread_id":thread])
    try output(["type":"item.completed","item":["type":"agent_message","text":results[seq]]])
    try output(["type":"turn.completed"])
    try write(journal+"/\(seq).done.json",["thread":thread,"result":results[seq]])
}
do {try run()} catch {FileHandle.standardError.write(Data("closed synthetic fixture refused\n".utf8));exit(3)}
