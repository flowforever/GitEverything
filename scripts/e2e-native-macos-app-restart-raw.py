"""Independent final native Mac lifecycle raw proof; no signed/physical claim."""
import json,os,re,sys
from pathlib import Path
def req(v,msg):
    if not v:raise ValueError(msg)
def validate(rows,pin,natives):
    f,r,dup,c1,c2,e1,e2,cleanup,rt1,rt2,provenance=rows
    req(f["phase"]=="first" and r["phase"]=="restored" and all(f[k]==r[k] for k in ("source","root","profile","repo","git","registration","closeToTray")),"different profile or Git state after restart")
    req(f["registration"] is True and f["closeToTray"] is False and f["profile"]==f["root"]+"/profile" and f["repo"]==f["root"]+"/home/FreshLifecycleRepo","wrong exact profile/registration/close pref")
    req(provenance["currentTest"]["sourceIdentity"]==f["source"] and provenance["currentTest"]["source"]==f["source"]["sourceSha"] and provenance["caseResultsReused"] is False and provenance["signedReleaseClaim"] is False and provenance["platform"]=="macos" and provenance["scenario"]=="desktop-app-restart","foreign current source")
    h=provenance["historicalBuild"];req(h["artifact"]["artifactId"]==pin["artifactId"]==17978399962 and all(h["producer"][k]==pin[k] for k in ("run","attempt","source","tree")) and h["binarySha256"]==pin["binarySha256"] and h["manifestSha256"]==pin["manifestSha256"],"wrong historical exact producer")
    req(f["pid"]!=r["pid"] and f["webview"]!=r["webview"] and all(re.fullmatch("[0-9a-f]{32}",x["webview"]) for x in (f,r)),"reused runtime identity")
    for phase,row,c,e,rt in (("first",f,c1,e1,rt1),("restored",r,c2,e2,rt2)):
        req(c["phase"]=="close-"+phase and c["pid"]==e["pid"]==rt["pid"]==row["pid"] and c["handle"]==row["handle"] and c["nativePreQuitReady"] is True,"missing actual native close")
        q=c["ready"]
        req(q=={"layout":"horizontal","active":["repositories"],"rows":[row["repo"]],"repoTabs":1,"documentFocused":True},"wrong actual pre-Quit Repositories context")
        req(e["exit"]==0 and e["noListener"] is True and e["forced"] is False and rt["sha256"]==pin["binarySha256"] and rt["webview"]==row["webview"],"not actual clean exit or exact binary")
    for row,n in zip((f,r),natives):
        window,ready,quit,retired=n
        req(window["pid"]==ready["pid"]==quit["pid"]==retired["pid"]==row["pid"],"wrong exact native quit pid")
        req(type(window["window"]) is int and window["window"]>0 and all(x["window"]==window["window"] and x["binary"]==row["root"]+"/gitdesktop" for x in n),"wrong native window/executable")
        req(window["observedBundleId"] in ("","io.github.flowforever.giteverything.e2e.mac") and ready["observedBundleId"]==window["observedBundleId"] and ready["foregroundVerified"] is True and ready["ready"]["role"]=="AXRadioButton" and ready["ready"]["label"]=="Repositories" and ready["ready"]["existingGrant"] is True,"actual foreground native AX readiness missing")
        req(quit["operation"]=="targeted native Cmd+Q" and all(quit[x] is True for x in ("foregroundVerified","accessibilityExistingGrant","eventExistingGrant")) and all(quit[x] is False for x in ("permissionsChanged","globalInputPosted","signalSent")),"native targeted Quit not proven")
        req(all(retired[x] is True for x in ("pidAbsent","runningApplicationAbsent","exactExecutableNotRunning","windowAbsent","windowServerAvailable")),"owned window not retired")
    req(dup["primary"]==f["pid"] and dup["child"] not in (f["pid"],r["pid"]) and dup["exit"]==0 and dup["onlyPrimary"] is True and dup["listener"]=="127.0.0.1:4444","no exact singleton proof")
    req(cleanup["root"]==f["root"] and cleanup["removed"] is True and cleanup["cleanExits"]==2 and cleanup["scenarioStatus"]==0,"failed cleanup")
    req(f["git"]["branch"]=="main" and f["git"]["status"]=="" and f["git"]["readme"]=="# FreshLifecycleRepo\n" and all(re.fullmatch("[0-9a-f]{40}",f["git"][x]) for x in ("head","tree")),"wrong actual created repo")
def raw(out):
    out=Path(out).resolve();base=Path(os.environ["RUNNER_TEMP"]).resolve()/"ge-native-frozen-macos-desktop-app-restart-evidence";req(out==base,"wrong evidence directory")
    def read(n):
        p=out/n;req(p.is_file() and not p.is_symlink() and p.stat().st_size<4_000_000,"unsafe evidence");return p.read_bytes()
    def j(n):return json.loads(read(n+".json"))
    rows=[j(n) for n in ("first","restored","duplicate","close-first","close-restored","exit-first","exit-restored","restart-cleanup","runtime-first","runtime-restored","frozen-desktop-provenance")]
    pin=j("frozen-desktop-reuse-pin");natives=[[j("native-"+n+"-"+phase) for n in ("window","ready","quit","retired")] for phase in ("first","restored")];validate(rows,pin,natives);req(not Path(rows[0]["root"]).exists(),"fixture still present")
    for n in ("fresh-welcome","fresh-create-form","fresh-repo-open","fresh-close-pref-saved","close-first-before","restored-registration","restored-repo-open","close-restored-before"):
        req(read(n+".png").startswith(b"\x89PNG\r\n\x1a\n"),"missing actual native screenshot")
    print("Actual Mac fresh-create, same-profile normal native close/restart, unique process and exact repo; NON-ADMISSION")
if __name__=="__main__":raw(sys.argv[1])
