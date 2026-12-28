"""Exact owned foreground client window on the isolated frozen Xvfb display.

XTest wheel buttons are discrete native input. Require actual X11 client
ownership, root-to-client pointer ancestry and unchanged physical point each
pulse. Never grab/activate a foreign window or claim physical trackpad input.
"""
import ctypes as C
import json, os, re, time
def require(condition, message):
    if not condition:raise RuntimeError(message)
def bind(lib,name,result,args):
    fn=getattr(lib,name);fn.restype=result;fn.argtypes=args;return fn
class X11:
    def __init__(self,display):
        self.x=C.CDLL("libX11.so.6");self.t=C.CDLL("libXtst.so.6")
        P,W,I,U,L,B=C.c_void_p,C.c_ulong,C.c_int,C.c_uint,C.c_long,C.c_ubyte
        ptr=C.POINTER
        self.open=bind(self.x,"XOpenDisplay",P,[C.c_char_p])
        self.close=bind(self.x,"XCloseDisplay",I,[P])
        self.root=bind(self.x,"XDefaultRootWindow",W,[P])
        self.screen=bind(self.x,"XDefaultScreen",I,[P])
        self.atom=bind(self.x,"XInternAtom",W,[P,C.c_char_p,I])
        self.prop=bind(self.x,"XGetWindowProperty",I,[P,W,W,L,L,I,W,ptr(W),ptr(I),ptr(W),ptr(W),ptr(ptr(B))])
        self.free=bind(self.x,"XFree",I,[P])
        self.geom=bind(self.x,"XGetGeometry",I,[P,W,ptr(W),ptr(I),ptr(I),ptr(U),ptr(U),ptr(U),ptr(U)])
        self.translate=bind(self.x,"XTranslateCoordinates",I,[P,W,W,I,I,ptr(I),ptr(I),ptr(W)])
        self.pointer=bind(self.x,"XQueryPointer",I,[P,W,ptr(W),ptr(W),ptr(I),ptr(I),ptr(I),ptr(I),ptr(U)])
        self.sync=bind(self.x,"XSync",I,[P,I])
        self.query=bind(self.t,"XTestQueryExtension",I,[P,ptr(I),ptr(I),ptr(I),ptr(I)])
        self.motion=bind(self.t,"XTestFakeMotionEvent",I,[P,I,I,I,W])
        self.button=bind(self.t,"XTestFakeButtonEvent",I,[P,U,I,W])
        self.d=self.open(display.encode("ascii"));require(self.d,"cannot open exact private X11 display")
        self.r=self.root(self.d);self.scr=self.screen(self.d)
        require(self.r>0 and self.scr>=0,"invalid native X11 root/screen")
        a,b,c,d=(I() for _ in range(4));require(self.query(self.d,*map(C.byref,(a,b,c,d))),"existing XTest capability unavailable")
    def scalar(self,w,name,kind):
        a=self.atom(self.d,name.encode("ascii"),1);require(a>0,"missing exact X11 property atom")
        actual=C.c_ulong();fmt=C.c_int();n=C.c_ulong();rest=C.c_ulong();data=C.POINTER(C.c_ubyte)()
        status=self.prop(self.d,w,a,0,1,0,kind,C.byref(actual),C.byref(fmt),C.byref(n),C.byref(rest),C.byref(data))
        try:
            require(status==0 and actual.value==kind and fmt.value==32 and n.value==1 and rest.value==0 and bool(data),"invalid exact X11 scalar property "+name)
            return C.cast(data,C.POINTER(C.c_ulong))[0]
        finally:
            if data:self.free(data)
    def active(self):return self.scalar(self.r,"_NET_ACTIVE_WINDOW",33)
    def pid(self,w):return self.scalar(w,"_NET_WM_PID",6)
    def client_geometry(self,w):
        root=C.c_ulong();x=C.c_int();y=C.c_int();width=C.c_uint();height=C.c_uint();border=C.c_uint();depth=C.c_uint()
        require(self.geom(self.d,w,*map(C.byref,(root,x,y,width,height,border,depth))) and root.value==self.r,"client geometry not on exact private screen")
        rx=C.c_int();ry=C.c_int();child=C.c_ulong()
        require(self.translate(self.d,w,self.r,0,0,C.byref(rx),C.byref(ry),C.byref(child)),"cannot translate exact client point")
        return rx.value,ry.value,width.value,height.value
    def pointer_chain(self):
        # A WM frame can be the pointer's root child. Walk the actual X11
        # ancestry, never infer a client from window title or generic frame.
        chain=[self.r];point=None
        for _ in range(32):
            root=C.c_ulong();child=C.c_ulong();rx=C.c_int();ry=C.c_int();wx=C.c_int();wy=C.c_int();mask=C.c_uint()
            require(self.pointer(self.d,chain[-1],*map(C.byref,(root,child,rx,ry,wx,wy,mask))) and root.value==self.r,"pointer is not on exact private screen")
            here=(rx.value,ry.value)
            require(point is None or point==here,"pointer moved during exact ancestry query")
            point=here
            if child.value==0:return point,chain
            require(child.value not in chain,"cyclic pointer ancestry");chain.append(child.value)
        raise RuntimeError("unbounded native pointer ancestry")
    def move(self,point):
        require(self.motion(self.d,self.scr,*point,0),"native XTest pointer move failed")
        self.sync(self.d,0)
    def wheel(self,sign):
        button=5 if sign==1 else 4
        require(self.button(self.d,button,1,0),"native XTest button down refused")
        require(self.button(self.d,button,0,0),"native XTest button release refused")
        self.sync(self.d,0)
    def shutdown(self):self.close(self.d)
def exact_process(pid,binary):
    require(type(pid) is int and pid>1 and os.path.realpath("/proc/"+str(pid)+"/exe")==binary,"foreground exact executable changed")
    info=open("/proc/"+str(pid)+"/stat",encoding="utf8").read().rsplit(")",1)[1].split()
    require(len(info)>19 and info[19].isdigit(),"exact app start identity unavailable")
    return info[19]
def main():
    env=os.environ
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="Linux","hosted Linux only")
    require(env.get("GE_NATIVE_NETWORK_ISOLATED")=="1" and env.get("GE_NATIVE_SCENARIO")=="repo-edge-native","exact isolated scenario")
    require(re.fullmatch(r":[0-9]+(?:\.0)?",env["DISPLAY"]) is not None,"private local display only")
    root=os.path.realpath(env["GE_NATIVE_DIR"])
    require(os.path.dirname(root)==os.path.realpath(env["RUNNER_TEMP"]) and re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+",os.path.basename(root)),"exact fixture root")
    auth=os.path.realpath(env["XAUTHORITY"])
    require(auth.startswith(root+"/xvfb-tmp/") and os.path.isfile(auth) and not os.path.islink(env["XAUTHORITY"]),"exact private Xvfb authorization required")
    repo=root+"/home/FixtureCheckout";binary=os.path.realpath(env["GE_NATIVE_BIN"])
    require(env["GE_NATIVE_REPO"]==repo and os.path.realpath(repo)==repo and binary==root+"/gitdesktop" and os.access(binary,os.X_OK),"exact fixture identity")
    v=json.loads(env["GE_OWNED_EDGE_VIEWPORT_JSON"]);plan=json.loads(env["GE_OWNED_EDGE_PLAN_JSON"])
    require(0<len(plan)<=40 and all(set(p)=={"sign","pause"} and type(p["sign"]) is int and p["sign"] in (-1,1) and type(p["pause"]) is int and 20<=p["pause"]<=100 for p in plan) and sum(p["pause"] for p in plan)<=4000,"bounded wheel plan")
    x,y,w,h=(v[k] for k in ("x","y","innerWidth","innerHeight"))
    require(all(type(i) is int for i in (x,y,w,h)) and 320<=w<=4096 and 240<=h<=4096 and 0<=x<w and 0<=y<h and v["devicePixelRatio"]==1,"exact viewport")
    d=X11(env["DISPLAY"])
    try:
        wid=d.active();pid=d.pid(wid);start=exact_process(pid,binary);geometry=d.client_geometry(wid)
        require(wid>0 and geometry[2:]==(w,h),"exact native client geometry")
        point=(geometry[0]+x,geometry[1]+y)
        def verify(require_pointer):
            require(d.active()==wid and d.pid(wid)==pid and exact_process(pid,binary)==start and d.client_geometry(wid)==geometry,"exact active owned client changed")
            if require_pointer:
                actual,chain=d.pointer_chain()
                require(actual==point and chain.count(wid)==1,"actual point is not inside exact owned foreground client ancestry")
                return chain
        verify(False);d.move(point)
        for i,p in enumerate(plan):
            chain=verify(True)
            d.wheel(p["sign"])
            print(json.dumps(dict(index=i,sign=p["sign"],pause=p["pause"],pid=pid,windowID=str(wid),x=point[0],y=point[1],uptime=time.monotonic(),existingGrant=True,permissionsChanged=False,globalInputPosted=True,activeClient=str(wid),pointerAncestry=[str(n) for n in chain],privateXvfb=True)),flush=True)
            if i+1<len(plan):time.sleep(p["pause"]/1000)
    finally:d.shutdown()
if __name__=="__main__":main()
