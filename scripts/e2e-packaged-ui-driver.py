"""External X11/OCR interaction only, with exact released app window identity.
No DOM, IPC, WebDriver, devtools, screenshot rewriting or result substitution.
"""
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import time

def require(ok,message):
    if not ok: raise ValueError(message)

def command(*args):
    return subprocess.check_output(args,text=True,timeout=30).strip()

def filehash(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()

def boxes(tsv,phrase,scale=3,offset=(0,0)):
    # Exact contiguous words in the SAME OCR line. Do not fuzzy-match, infer a
    # missing token or combine unrelated columns/lines. Coordinates are raw
    # screenshot pixels, mapped back from a lossless magnification/crop.
    want=phrase.split()
    require(want and " ".join(want)==phrase,"phrase must be literal normalized spaces")
    lines={}
    for row in csv.DictReader(io.StringIO(tsv),delimiter="\t"):
        if row.get("level")!="5" or not row.get("text","").strip():continue
        if float(row["conf"])<0:continue
        key=tuple(row[n] for n in ("page_num","block_num","par_num","line_num"))
        lines.setdefault(key,[]).append(row)
    found=[]
    for words in lines.values():
        for i in range(len(words)-len(want)+1):
            span=words[i:i+len(want)]
            if [r["text"] for r in span]!=want:continue
            x0=min(int(r["left"]) for r in span);y0=min(int(r["top"]) for r in span)
            x1=max(int(r["left"])+int(r["width"]) for r in span);y1=max(int(r["top"])+int(r["height"]) for r in span)
            found.append((x0//scale+offset[0],y0//scale+offset[1],(x1+scale-1)//scale+offset[0],(y1+scale-1)//scale+offset[1]))
    return found

class ExternalUIDriver:
    def __init__(self,window,pid,exe,evidence,case):
        self.window_id=int(window);self.pid=int(pid);self.exe=Path(exe).resolve(strict=True)
        self.evidence=Path(evidence).resolve(strict=True);self.case=case
        self.index=0;self.last=None
        require(self.window_id>0 and self.pid>0 and self.evidence.is_dir(),"invalid actual fixture identity")
        require(re.fullmatch(r"[A-Za-z0-9_-]+",case) is not None,"invalid case lane")
        self.verify()
    @classmethod
    def from_env(cls):
        require(os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture","external case requires isolated package container")
        return cls(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],os.environ["GE_UI_EVIDENCE"],os.environ["GE_UI_CASE"])
    def verify(self):
        require(Path(f"/proc/{self.pid}/exe").resolve(strict=True)==self.exe,"actual app process executable changed")
        require(int(command("xdotool","getwindowpid",str(self.window_id)))==self.pid,"actual app window owner changed")
        require(int(command("xdotool","getactivewindow"))==self.window_id,"native input focus is not exact fixture window")
    def geometry(self):
        self.verify()
        values=dict(line.split("=",1) for line in command("xdotool","getwindowgeometry","--shell",str(self.window_id)).splitlines() if "=" in line)
        w,h=int(values["WIDTH"]),int(values["HEIGHT"])
        require(w>200 and h>200,"fixture window too small")
        return (w,h)
    def screenshot(self,label):
        self.verify()
        require(re.fullmatch(r"[A-Za-z0-9_-]+",label) is not None,"unsafe screenshot label")
        self.index+=1
        path=self.evidence/f"{self.index:04d}-{label}.png"
        require(not path.exists(),"screenshot would overwrite earlier observation")
        subprocess.run(["import","-window",str(self.window_id),str(path)],check=True,timeout=20)
        require(path.is_file() and path.stat().st_size>0,"actual screenshot absent")
        size=tuple(map(int,command("identify","-format","%w %h",str(path)).split()))
        require(size==self.geometry(),"window/screenshot geometry mismatch; refuse input")
        self.last={"screenshot":path.name,"sha256":filehash(path),"width":size[0],"height":size[1]}
        return path
    def _observe(self,phrase,region):
        path=self.screenshot("ocr")
        w,h=self.geometry()
        if region is None:region=(0,0,w,h)
        x0,y0,x1,y1=region
        require(all(type(x) is int for x in region) and 0<=x0<x1<=w and 0<=y0<y1<=h,"OCR region outside verified window")
        processed=path.with_suffix(".ocr.png");tsv=path.with_suffix(".tsv")
        subprocess.run(["convert",str(path),"-crop",f"{x1-x0}x{y1-y0}+{x0}+{y0}","+repage","-resize","300%",str(processed)],check=True,timeout=20)
        text=subprocess.check_output(["tesseract",str(processed),"stdout","--psm","11","tsv"],text=True,stderr=subprocess.DEVNULL,timeout=20)
        tsv.write_text(text,encoding="utf-8")
        found=boxes(text,phrase,3,(x0,y0))
        self.last.update({"ocr":tsv.name,"ocrSha256":filehash(tsv),"exactPhrase":phrase,"region":list(region),"matches":found})
        return found
    def expect_text(self,phrase,timeout=20,region=None):
        deadline=time.monotonic()+timeout
        while True:
            found=self._observe(phrase,region)
            if len(found)==1:return found[0]
            if time.monotonic()>=deadline:raise ValueError(f"Exact visible text is missing or ambiguous: {phrase!r}; matches={len(found)}")
            time.sleep(.4)
    def click_text(self,phrase,timeout=20,region=None):
        x0,y0,x1,y1=self.expect_text(phrase,timeout,region)
        self.verify()
        x,y=(x0+x1)//2,(y0+y1)//2
        w,h=self.geometry();require(0<=x<w and 0<=y<h,"click outside current verified window")
        subprocess.run(["xdotool","mousemove","--window",str(self.window_id),str(x),str(y),"click","1"],check=True,timeout=15)
        return (x0,y0,x1,y1)
    def navigation_region(self):
        # Actual released default horizontal toolbar in the hosted failure:
        # verified window width/height, only the top navigation area. Never
        # select a similarly named body heading or guess from appearance.
        w,h=self.geometry()
        return (0,0,w,min(120,h//4))
    def wait_ready(self,timeout=45):
        return self.expect_text("Repositories",timeout=timeout,region=self.navigation_region())
    def open_repositories(self,timeout=35):
        # Case setup is not keyboard-shortcut evidence. Use a real visible
        # exact unique nav control and let each caller assert its destination.
        self.wait_ready(timeout)
        return self.click_text("Repositories",timeout=timeout,region=self.navigation_region())

    def repositories_heading_region(self,timeout=25):
        # In exact released run52102189155 real Repositories screenshots,
        # full-window OCR merges the visually correct heading into one word.
        # Anchor the tight header crop to *current* two independent controls,
        # not to a guessed coordinate or fuzzy heading match.
        x0,y0,x1,y1=self.expect_text("Open repository",timeout=timeout,region=self.navigation_region())
        self.expect_text("All worktrees",timeout=timeout)
        w,h=self.geometry()
        region=(max(0,x0-36),min(h,y1+16),min(w,x1+118),min(h,y1+74))
        require(region[0]<region[2] and region[1]<region[3],"invalid measured repository heading region")
        return region
    def expect_repositories_surface(self,timeout=25):
        # The actual targeted crop in both seeded/fresh hosted screenshots
        # reads exactly "Local repositories" in existing PSM11 OCR. Retain
        # the raw crop/TSV and actual heading bbox; never accept merged token.
        region=self.repositories_heading_region(timeout)
        return self.expect_text("Local repositories",timeout=timeout,region=region)
    def focus_repositories_heading(self,timeout=25):
        # Native pointer interaction with the exact visible noninteractive
        # heading clears Repositories' auto-focused search before bare F1.
        # Subsequent actual shortcut result still needs positive destination.
        region=self.repositories_heading_region(timeout)
        return self.click_text("Local repositories",timeout=timeout,region=region)

    def keys(self,*key_names):
        self.verify()
        require(key_names and all(re.fullmatch(r"[A-Za-z0-9_+.-]+",k) is not None for k in key_names),"invalid key sequence")
        subprocess.run(["xdotool","key","--clearmodifiers",*key_names],check=True,timeout=20)
    def type_text(self,value):
        self.verify()
        require(isinstance(value,str) and len(value)<=4096 and "\0" not in value,"invalid synthetic input")
        subprocess.run(["xdotool","type","--clearmodifiers","--",value],check=True,timeout=25)
    def record(self,case_id,check,details):
        self.verify()
        require(re.fullmatch(r"GE-[A-Z]+-[0-9]{3}",case_id) and isinstance(check,str) and check and self.last is not None,"missing actual observation")
        path=self.evidence/"external-checks.jsonl"
        row={"caseId":case_id,"check":check,"result":"observed-passed-subcheck","scope":"actual published package external UI; non-admission","window":self.window_id,"pid":self.pid,"binaryPath":str(self.exe),"observation":self.last,"details":details}
        with path.open("a",encoding="utf-8") as f:f.write(json.dumps(row,sort_keys=True)+"\n")
