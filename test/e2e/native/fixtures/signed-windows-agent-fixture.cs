// Disposable closed fixture, not application or provider. No process/network APIs.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
public static class FixtureCodex {
  static readonly JavaScriptSerializer J=new JavaScriptSerializer();
  const string ThreadId="fixture-isolated-agent-thread", Model="fixture-model";
  static readonly string[] Prompt={"FIXTURE_AGENT_START Inspect the private checkout without editing.","FIXTURE_AGENT_CONTINUE Resume the exact prior session without editing."};
  static readonly string[] Result={"Fixture first native session response","Fixture exact resumed native session response"};
  static void Need(bool ok,string msg){if(!ok)throw new InvalidOperationException(msg);}
  static string Hash(string text){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-","").ToLowerInvariant();}
  static string Full(string p){return Path.GetFullPath(p).TrimEnd('\\');}
  static bool Same(string a,string b){return String.Equals(Full(a),Full(b),StringComparison.OrdinalIgnoreCase);}
  static void Plain(string p){Need((File.GetAttributes(p)&FileAttributes.ReparsePoint)==0,"reparse refused");}
  static void Write(string p,object v){using(var f=new FileStream(p,FileMode.CreateNew,FileAccess.Write,FileShare.None))using(var w=new StreamWriter(f,new UTF8Encoding(false)))w.Write(J.Serialize(v));}
  static Dictionary<string,object> Read(string p){Plain(p);return J.Deserialize<Dictionary<string,object>>(File.ReadAllText(p));}
  static object Record(params object[] pairs){var d=new Dictionary<string,object>();for(int i=0;i<pairs.Length;i+=2)d.Add((string)pairs[i],pairs[i+1]);return d;}
  static void Emit(object v){Console.WriteLine(J.Serialize(v));Console.Out.Flush();}
  public static int Main(string[] args){try{
    string root=Environment.GetEnvironmentVariable("GE_AGENT_FIXTURE_ROOT"), profile=Environment.GetEnvironmentVariable("GE_AGENT_FIXTURE_PROFILE");
    Need(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")=="true" && Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")=="github-hosted" && Environment.GetEnvironmentVariable("RUNNER_OS")=="Windows" && Environment.GetEnvironmentVariable("GITHUB_REF")=="refs/heads/test/e2e-signed-windows-core-matrix" && Environment.GetEnvironmentVariable("GE_WIN_MATRIX_SCENARIO")=="core-agent-session" && Environment.GetEnvironmentVariable("GE_SIGNED_NATIVE_UI")=="core-agent-session" && Environment.GetEnvironmentVariable("GE_AGENT_SYNTHETIC_ONLY")=="1" && root!=null && profile!=null,"fixture scope missing");
    string temp=Environment.GetEnvironmentVariable("RUNNER_TEMP"), appdata=Environment.GetEnvironmentVariable("APPDATA"), original=Environment.GetEnvironmentVariable("GE_AGENT_FIXTURE_PROFILE_ROOT");
    Need(!String.IsNullOrWhiteSpace(temp) && String.Equals(root,Full(root),StringComparison.OrdinalIgnoreCase),"foreign fixture temp/root canonical identity");
    Need(Same(Path.GetDirectoryName(root),temp),"foreign fixture root parent");
    Need(System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(root),"^ge-signed-win-ui-[0-9a-f]{32}$"),"foreign fixture root name");
    Need(!String.IsNullOrWhiteSpace(original) && String.Equals(original,Full(original),StringComparison.OrdinalIgnoreCase),"original roaming profile root unavailable");
    Need(!String.IsNullOrWhiteSpace(appdata) && Same(appdata,original),"original roaming profile root disagrees with APPDATA");
    Need(String.Equals(profile,Full(profile),StringComparison.OrdinalIgnoreCase) && Same(Path.GetDirectoryName(profile),original) && String.Equals(Path.GetFileName(profile),"io.github.flowforever.gitdesktop",StringComparison.Ordinal),"foreign fixture profile name or parent");
    string originalHome=Environment.GetEnvironmentVariable("GE_AGENT_FIXTURE_ORIGINAL_HOME"), userProfile=Environment.GetEnvironmentVariable("USERPROFILE"), home=Environment.GetEnvironmentVariable("HOME"), codexHome=Environment.GetEnvironmentVariable("CODEX_HOME");
    Need(!String.IsNullOrWhiteSpace(originalHome) && Same(originalHome,userProfile) && Same(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),originalHome) && (String.IsNullOrWhiteSpace(home)||Same(home,originalHome)) && Same(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),original),"native original hosted home/roaming profile split");
    Need(Same(codexHome,Path.Combine(root,"agent-home",".codex")) && Directory.Exists(codexHome),"closed private CODEX_HOME missing");
    Plain(originalHome);Plain(codexHome);
    string journal=Path.Combine(root,"agent-journal"), exe=Path.Combine(root,"agent-bin","codex.exe");Plain(temp);Plain(root);Plain(Path.GetDirectoryName(profile));Plain(profile);Plain(journal);Plain(Path.GetDirectoryName(exe));Plain(exe);
    Need(Same(Process.GetCurrentProcess().MainModule.FileName,exe),"wrong exact fixture image");
    if(args.SequenceEqual(new[]{"--fixture-self-test"})){Need(Full(root+Path.DirectorySeparatorChar)==Full(root) && Directory.GetFileSystemEntries(journal).Length==0 && !File.Exists(Path.Combine(profile,"sessions")) && !Directory.Exists(Path.Combine(profile,"sessions")),"self-test state changed");Emit(Record("scope","closed-compiled-fixture-only","fixtureSelfTest",true,"noSession",true,"noNetwork",true));return 0;}
    if(args.SequenceEqual(new[]{"--version"})){Console.WriteLine("codex-cli 0.0.0-fixture");return 0;}
    if(args.SequenceEqual(new[]{"login","status"})){Console.WriteLine("Logged in using ChatGPT (isolated synthetic fixture)");return 0;}
    if(args.SequenceEqual(new[]{"debug","models"})){Emit(Record("models",new[]{Record("slug",Model,"visibility","list","priority",1,"supported_in_api",true)}));return 0;}
    string[] prefix={"exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true","-c","windows.sandbox=\"unelevated\""};
    Need(args.Take(prefix.Length).SequenceEqual(prefix),"unexpected actual Windows CLI profile");var rest=args.Skip(prefix.Length).ToArray();
    bool resume=rest.Take(2).SequenceEqual(new[]{"resume",ThreadId});if(resume)rest=rest.Skip(2).ToArray();
    Need(rest.SequenceEqual(new[]{"--skip-git-repo-check","--json","-c","model_reasoning_effort=\"low\"","-m",Model,"-"}),"foreign command/thread/tool override");
    int seq=resume?1:0;string cwd=Full(Directory.GetCurrentDirectory());Plain(cwd);
    var wt=new DirectoryInfo(cwd);Need(wt.Parent!=null && wt.Parent.Parent!=null && Same(wt.Parent.Parent.FullName,Path.Combine(profile,"worktrees")) && System.Text.RegularExpressions.Regex.IsMatch(wt.Parent.Name,"^[a-f0-9]{16}$") && System.Text.RegularExpressions.Regex.IsMatch(wt.Name,"^[a-f0-9]+$"),"foreign actual Worktree");
    Plain(wt.Parent.FullName);Plain(wt.Parent.Parent.FullName);Plain(Path.Combine(cwd,".git"));Plain(Path.Combine(cwd,"fixture.txt"));
    string tracked=File.ReadAllText(Path.Combine(cwd,"fixture.txt"));Need(tracked=="FIXTURE_PRIVATE_TRACKED_BYTES\n","fixture tracked bytes changed");
    var b=new char[131073];int n=Console.In.ReadBlock(b,0,b.Length);Need(n<=131072,"oversized prompt");string prompt=new string(b,0,n);
    Need(seq==1?prompt==Prompt[1]:prompt.EndsWith("\n\n"+Prompt[0],StringComparison.Ordinal)&&!prompt.Contains(Prompt[1]),"unexpected actual prompt");
    if(seq==0)Need(Directory.GetFileSystemEntries(journal).Length==0,"unexpected prior context");
    else{var prior=Read(Path.Combine(journal,"0.start.json"));var done=Read(Path.Combine(journal,"0.done.json"));Need((string)prior["cwd"]==cwd && (string)prior["thread"]==ThreadId && (string)done["thread"]==ThreadId && (string)done["result"]==Result[0],"prior native context absent");}
    var process=Process.GetCurrentProcess();Write(Path.Combine(journal,seq+".start.json"),Record("seq",seq,"thread",ThreadId,"cwd",cwd,"argv",args,"pid",process.Id,"procStart",process.StartTime.ToUniversalTime().ToString("o"),"exe",exe,"promptSha256",Hash(prompt),"trackedSha256",Hash(tracked)));
    string gate=Path.Combine(journal,seq+".release");var deadline=DateTime.UtcNow.AddSeconds(100);while(!File.Exists(gate)&&DateTime.UtcNow<deadline)Thread.Sleep(100);
    Need(File.Exists(gate),"fixture release absent");Plain(gate);Need(File.ReadAllText(gate)=="release\n","wrong release marker");
    Emit(Record("type","thread.started","thread_id",ThreadId));Emit(Record("type","item.completed","item",Record("type","agent_message","text",Result[seq])));Emit(Record("type","turn.completed"));Write(Path.Combine(journal,seq+".done.json"),Record("thread",ThreadId,"result",Result[seq]));return 0;
  }catch(Exception e){Console.Error.WriteLine("Closed synthetic fixture refused: "+e.Message);return 91;}}
}
