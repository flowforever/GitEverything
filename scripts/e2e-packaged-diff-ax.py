#!/usr/bin/env python3
"""Read-only actual AT-SPI and isolated X11 clipboard adapter for signed AppImage.
No driver build/instrumentation, AX action invocation, and no AX text mutation.
Only physical X11 input through the independently authenticated window guard.
Optional hosted OS packages: python3-gobject-base/Atspi typelib, xclip, xwininfo.
"""
from __future__ import annotations
from dataclasses import dataclass,asdict
from pathlib import Path
import hashlib
import os
import re
import signal
import subprocess
import time
import uuid

class Unavailable(RuntimeError): pass
def require(ok,message):
    if not ok: raise Unavailable(message)
def command(*args, timeout=5, input=None):
    p=subprocess.run(args,input=input,capture_output=True,timeout=timeout)
    require(p.returncode==0,"external OS command failed: "+args[0])
    return p.stdout
def sha(b):return hashlib.sha256(b).hexdigest()
def exact_state(s,positive,negative=()):
    return all(s.get(x) is True for x in positive) and all(s.get(x) is False for x in negative)
def pixel_rect(rect,window):
    """Screen-coordinate AX normalized to verified window-client pixels."""
    x,y,w,h=rect;wx,wy,ww,wh=window
    require(all(type(i) is int for i in (*rect,*window)),"noninteger geometry")
    require(w>0 and h>0 and ww>0 and wh>0,"empty bounds")
    require(wx<=x and wy<=y and x+w<=wx+ww and y+h<=wy+wh,"AX target clipped or outside exact window")
    return (x-wx,y-wy,w,h)
def read_window(driver):
    driver.verify()
    txt=command("xwininfo","-id",str(driver.window_id)).decode("utf8",errors="strict")
    values=[]
    for field in ("Absolute upper-left X","Absolute upper-left Y","Width","Height"):
        m=re.findall(r"^\s*"+re.escape(field)+r":\s*(-?\d+)\s*$",txt,re.M)
        require(len(m)==1,"missing exact client geometry through xwininfo: "+field)
        values.append(int(m[0]))
    require(tuple(values[2:])==driver.geometry(),"AX/window screenshot dimensions disagree")
    return tuple(values)
def guarded_pid(pid,driver):
    # Never inspect a different accessible application. A WebKit subprocess
    # must be in the exact process group owned by the verified app, and have
    # the known system WebKit process name (not merely a same-user process).
    require(type(pid) is int and pid>0,"unknown AX process")
    driver.verify()
    process=Path(f"/proc/{pid}/exe").resolve(strict=True)
    if pid==driver.pid:
        require(process==driver.exe,"AX app executable differs from verified package")
    else:
        require(os.getpgid(pid)==os.getpgid(driver.pid),"AX process not owned by exact app group")
        require(process.name=="WebKitWebProcess" and any(part in ("webkit2gtk-4.1","webkit2gtk-4.0") for part in process.parts),"not exact app or owned WebKit process")
    return str(process)
def isolated(driver):
    driver.verify()
    require(os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture","not isolated package container")
    require(re.fullmatch(r":\d+(?:\.\d+)?",os.environ.get("DISPLAY","")) is not None,"not isolated X11 display")
    require({p.name for p in Path("/sys/class/net").iterdir()}=={"lo"},"non-loopback network interface")
    root=Path(os.environ["GE_UI_ROOT"]).resolve(strict=True)
    require(re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) is not None and root.parent==Path("/tmp"),"not a fresh signed package fixture")
    require((root/"release/squashfs-root").resolve(strict=True) in driver.exe.parents,"process not within exact package extraction")
    return root
@dataclass(frozen=True)
class Node:
    name:str
    role:str
    pid:int
    executable:str
    rect:tuple
    states:dict
    ancestry:tuple
    description:str
    attrs:dict
    text:str|None
    caret:int|None
    selection:tuple|None
    selected_text:str|None

def unique(nodes,name,roles,region=None,positive=(),negative=()):
    choices=[]
    for n in nodes:
        if n.name!=name or n.role not in roles: continue
        if not exact_state(n.states,("VISIBLE","SHOWING",*positive),("DEFUNCT",*negative)):continue
        if n.rect is None:continue
        x,y,w,h=n.rect
        if region and not (region[0]<=x and region[1]<=y and x+w<=region[2] and y+h<=region[3]):continue
        choices.append(n)
    require(len(choices)==1,f"exact visible AX control missing or ambiguous: {name!r}, roles={roles}, matches={len(choices)}")
    return choices[0]
def safe_text_range(text,start,end):
    require(isinstance(text,str) and type(start) is int and type(end) is int and 0<=start<=end<=len(text),"invalid AX scalar range")
    return text[start:end]
class AccessibilityObserver:
    def __init__(self,driver,max_nodes=2400,max_depth=38):
        self.driver=driver;self.root=isolated(driver)
        self.max_nodes=max_nodes;self.max_depth=max_depth;self._objects={}
        try:
            import gi
            gi.require_version("Atspi","2.0")
            from gi.repository import Atspi,GLib
        except (ImportError,ValueError) as ex:raise Unavailable("actual AT-SPI typelib unavailable; cannot infer AX from screenshots") from ex
        self.api=Atspi;self.glib=GLib
        require(self.api.init()==0,"actual AT-SPI bus init failed")
    def _window(self):
        return read_window(self.driver)
    def _root_nodes(self):
        desktop=self.api.get_desktop(0);require(desktop is not None,"AT-SPI desktop unavailable")
        result=[];n=desktop.get_child_count()
        require(0<n<120,"unexpected accessible desktop size")
        for i in range(n):
            app=desktop.get_child_at_index(i)
            if app is None:continue
            pid=app.get_process_id()
            # Only inspect the exact process group. Do not query accessible
            # names, descriptions or children of any other application.
            if type(pid) is not int or pid<=0:continue
            try:check=pid==self.driver.pid or os.getpgid(pid)==os.getpgid(self.driver.pid)
            except ProcessLookupError:continue
            if check:
                guarded_pid(pid,self.driver);result.append(app)
        require(1<=len(result)<=4,"no or ambiguous exact package AX root")
        return result
    def _deadline(self):
        # GI calls may block on a missing a11y bus; default Atspi timeout plus
        # outer wall deadline, not an unbounded retry. Only main-thread use.
        def _timeout(*_):raise Unavailable("bounded AT-SPI scan expired")
        signal.signal(signal.SIGALRM,_timeout);signal.alarm(35)
    def scan(self, wanted_names=None, roles=None, text_needles=(), text_only=False, full=False):
        # WebKit replaces its accessible application/document during real
        # modal transitions. Actual R8 raised this exact GError after linked
        # Worktree creation even though the verified app/window remained
        # present. Discard the entire partial scan, never skip stale nodes or
        # return incomplete uniqueness. Other errors and app loss fail closed.
        for attempt in range(3):
            try:return self._scan_once(wanted_names,roles,text_needles,text_only,full)
            except self.glib.GError as error:
                if str(error)!="atspi_error: The application no longer exists (0)" or attempt==2:raise
                self.driver.verify()
                time.sleep(.15)
        raise Unavailable("bounded stale AX application retry exhausted")
    def _scan_once(self, wanted_names=None, roles=None, text_needles=(), text_only=False, full=False):
        """Complete bounded scan of only app-owned accessible tree. Fail closed
        if limits or unknown role/state geometry prevent exact visibility.
        """
        self.driver.verify();win=self._window();self._deadline();nodes=[];visits=0;self._objects={}
        allowed={"VISIBLE","SHOWING","DEFUNCT","ENABLED","SENSITIVE","FOCUSED","FOCUSABLE","CHECKED","PRESSED","SELECTED","EXPANDED","COLLAPSED","EDITABLE","SELECTABLE_TEXT","INDETERMINATE"}
        try:
            todo=[(a,(),0) for a in reversed(self._root_nodes())]
            while todo:
                a,anc,depth=todo.pop();visits+=1
                require(visits<=self.max_nodes and depth<=self.max_depth,"AX scan limit reached; no unique-target claim")
                ss=a.get_state_set();require(ss is not None,"missing AX state set")
                states={k:bool(ss.contains(getattr(self.api.StateType,k))) for k in allowed if hasattr(self.api.StateType,k)}
                if states.get("DEFUNCT"):continue
                name=a.get_name() or "";role=a.get_role_name() or ""
                require(isinstance(name,str) and isinstance(role,str),"invalid accessible identity")
                # Query text only for candidate visible nodes, bound bytes and
                # avoid dumping arbitrary full tree strings into logs.
                named=(wanted_names is None or name in wanted_names) and (roles is None or role in roles)
                visible=exact_state(states,("VISIBLE","SHOWING"),("DEFUNCT",))
                text=caret=selection=selected=None
                if visible and (text_needles or (named and text_only)):
                    iface=a.get_text_iface()
                    if iface is not None:
                        count=iface.get_character_count()
                        if type(count) is int and 0<count<=8192:
                            candidate=self.api.Text.get_text(iface,0,count)
                            if isinstance(candidate,str) and ((named and text_only) or any(k in candidate for k in text_needles)):
                                text=candidate;caret=iface.get_caret_offset()
                                ns=iface.get_n_selections()
                                if ns==1:
                                    r=iface.get_selection(0);start,end=r.start_offset,r.end_offset
                                    selection=(start,end);selected=self.api.Text.get_text(iface,start,end)
                                    require(selected==safe_text_range(text,start,end),"AX scalar selection mapping differs")
                                elif ns!=0:raise Unavailable("multiple unexpected AX selections")
                if visible and ((named and not text_only) or text is not None):
                    comp=a.get_component_iface()
                    if comp is not None:
                        ext=comp.get_extents(self.api.CoordType.SCREEN)
                        try:rect=pixel_rect((ext.x,ext.y,ext.width,ext.height),win)
                        except Unavailable:rect=None
                        if rect is not None:
                            pid=a.get_process_id();exe=guarded_pid(pid,self.driver)
                            attrs=a.get_attributes() or {}
                            require(isinstance(attrs,dict),"malformed AX attributes")
                            node=Node(name,role,pid,exe,rect,states,anc,a.get_description() or "",dict(attrs),text,caret,selection,selected)
                            nodes.append(node);self._objects.setdefault(self._identity(node),[]).append(a)
                child_count=a.get_child_count()
                require(type(child_count) is int and 0<=child_count<=self.max_nodes,"invalid AX child count")
                # Keep tree position for disambiguation, never skip unnamed/
                # hidden containers solely on their names.
                ancestry=anc+((role,name),)
                for i in range(child_count-1,-1,-1):
                    child=a.get_child_at_index(i)
                    if child is not None:todo.append((child,ancestry,depth+1))
        finally:signal.alarm(0)
        self.driver.verify();require(self._window()==win,"app moved during AX scan")
        return nodes
    @staticmethod
    def _identity(n):return (n.name,n.role,n.pid,n.rect,n.ancestry)
    def hover(self,name,roles,region=None):
        first=self.find(name,roles,region,("ENABLED","SENSITIVE"))
        observation=self.expect(name,roles,region,("ENABLED","SENSITIVE"))
        second=self.find(name,roles,region,("ENABLED","SENSITIVE"))
        require(first==second and observation["node"]==asdict(second),"AX hover target changed")
        self.driver.verify();x,y,w,h=second.rect;px=x+w//2;py=y+h//2
        command("xdotool","mousemove","--window",str(self.driver.window_id),str(px),str(py),timeout=10)
        self.driver.verify()
        return dict(observation,nativeHover=[px,py])
    def select_text_by_drag(self,needle,region=None):
        """Locate exact visible read-only AX Text needle; drag across actual
        glyph extents and observe exact resulting selection. No Text mutation.
        If WebKit exposes fragmented/clipped text or caret/selection is absent,
        fail closed instead of emulating a selection.
        """
        require(isinstance(needle,str) and needle and "\n" not in needle and "\r" not in needle,"single visible glyph run required")
        self.driver.verify()
        nodes=self.scan(set(),text_needles=(needle,),text_only=True)
        found=[n for n in nodes if n.text and n.text.count(needle)==1 and exact_state(n.states,("VISIBLE","SHOWING"),("DEFUNCT","EDITABLE"))]
        if region:found=[n for n in found if region[0]<=n.rect[0] and region[1]<=n.rect[1] and n.rect[0]+n.rect[2]<=region[2] and n.rect[1]+n.rect[3]<=region[3]]
        require(len(found)==1,"exact single read-only visible text range unavailable")
        n=found[0];objects=self._objects.get(self._identity(n),[])
        require(len(objects)==1,"exact AX Text object identity ambiguous")
        a=objects[0];text=a.get_text_iface()
        start=n.text.index(needle);end=start+len(needle)
        require(self.api.Text.get_text(text,start,end)==needle,"AX text offset changed")
        # Character extents are read-only native OS accessibility queries.
        first=text.get_character_extents(start,self.api.CoordType.SCREEN)
        last=text.get_character_extents(end-1,self.api.CoordType.SCREEN)
        win=self._window()
        f=pixel_rect((first.x,first.y,first.width,first.height),win)
        l=pixel_rect((last.x,last.y,last.width,last.height),win)
        require(f[1]<=l[1]+l[3] and l[1]<=f[1]+f[3] and f[0]<=l[0],"wrapped/RTL glyph selection not safely automatable")
        x0=f[0];y0=f[1]+f[3]//2;x1=l[0]+l[2];y1=l[1]+l[3]//2
        ww,hh=self.driver.geometry()
        require(0<=x0<x1<ww and 0<=y0<hh and 0<=y1<hh,"native text drag outside exact window")
        self.driver.verify();before=self.driver.screenshot("ax-before-native-drag")
        # Guarantee release even if subprocess fails. The fixture window is
        # verified again before copy/selection observation.
        command("xdotool","mousemove","--window",str(self.driver.window_id),str(x0),str(y0),"mousedown","1",timeout=5)
        try:command("xdotool","mousemove","--window",str(self.driver.window_id),str(x1),str(y1),timeout=5)
        finally:command("xdotool","mouseup","1",timeout=5)
        self.driver.verify()
        result=self.text_observation(needle,require_selection=True,region=region)
        return dict(result,nativeDrag=[x0,y0,x1,y1],beforeScreenshot=before.name,beforeScreenshotSha256=sha(before.read_bytes()),sourceScalarRange=[start,end])
    def find(self,name,roles,region=None,positive=(),negative=(),timeout=20):
        end=time.monotonic()+timeout
        while True:
            nodes=self.scan({name},roles)
            try:return unique(nodes,name,roles,region,positive,negative)
            except Unavailable:
                if time.monotonic()>=end:raise
                time.sleep(.3)
    def expect(self,name,roles,region=None,positive=(),negative=()):
        node=self.find(name,roles,region,positive,negative)
        path=self.driver.screenshot("ax-observation")
        return dict(node=asdict(node),screenshot=path.name,screenshotSha256=sha(path.read_bytes()))
    def click(self,name,roles,region=None,positive=(),negative=()):
        # Strictly read-only AX lookup, then actual native pointer action.
        pos=tuple(dict.fromkeys(("ENABLED","SENSITIVE",*positive)))
        first=self.find(name,roles,region,pos,negative)
        observation=self.expect(name,roles,region,pos,negative)
        second=self.find(name,roles,region,pos,negative)
        require(first==second and observation["node"]==asdict(second),"AX target changed between actual observations")
        self.driver.verify();x,y,w,h=second.rect;px=x+w//2;py=y+h//2
        ww,hh=self.driver.geometry();require(0<=px<ww and 0<=py<hh,"native pointer outside window")
        command("xdotool","mousemove","--window",str(self.driver.window_id),str(px),str(py),"click","1",timeout=15)
        self.driver.verify()
        return dict(observation,nativeClick=[px,py])
    def text_observation(self,needle,require_selection=False,region=None):
        # Match exact token within accessible Text; a focused, read-only text
        # node and stable caret/selection must be observed to claim them.
        self.driver.verify();nodes=self.scan(set(),text_needles=(needle,),text_only=True)
        found=[n for n in nodes if n.text is not None and needle in n.text and n.rect is not None and exact_state(n.states,("VISIBLE","SHOWING"),("DEFUNCT","EDITABLE"))]
        if region:found=[n for n in found if region[0]<=n.rect[0] and region[1]<=n.rect[1] and n.rect[0]+n.rect[2]<=region[2] and n.rect[1]+n.rect[3]<=region[3]]
        if require_selection:found=[n for n in found if n.selected_text==needle and n.selection is not None and type(n.caret) is int and 0<=n.caret<=len(n.text)]
        require(len(found)==1,"read-only exact AX text/selection missing or ambiguous")
        n=found[0];path=self.driver.screenshot("ax-readonly-text")
        return dict(node=asdict(n),screenshot=path.name,screenshotSha256=sha(path.read_bytes()))
class IsolatedClipboard:
    def __init__(self,driver):
        self.driver=driver;isolated(driver)
        self.sentinel=("GE-SYNTHETIC-CLIPBOARD-"+uuid.uuid4().hex).encode("ascii")
    def read(self):
        self.driver.verify()
        # Exact bytes, no strip or clipboard fallback. Xvfb/session only.
        value=command("xclip","-selection","clipboard","-out","-target","UTF8_STRING",timeout=5)
        require(len(value)<=65536,"oversized clipboard response")
        return value
    def seed(self):
        isolated(self.driver)
        self.driver.verify();command("xclip","-selection","clipboard","-in", "-target","UTF8_STRING",input=self.sentinel,timeout=8)
        require(self.read()==self.sentinel,"could not establish isolated clipboard sentinel")
        return sha(self.sentinel)
    def assert_copied(self,expected,timeout=5):
        require(isinstance(expected,bytes) and expected!=self.sentinel,"invalid expected clipboard bytes")
        deadline=time.monotonic()+timeout
        while True:
            actual=self.read()
            if actual==expected:
                self.driver.verify();return {"bytes":len(actual),"sha256":sha(actual),"exactHex":actual.hex(),"sentinelSha256":sha(self.sentinel)}
            if time.monotonic()>=deadline:raise Unavailable("native clipboard does not match exact expected bytes")
            time.sleep(.15)
