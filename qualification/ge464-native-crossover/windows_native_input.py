"""Actual Windows native menu keyboard navigation, never direct WM_COMMAND."""
import ctypes as C
import time
from ctypes import wintypes as W

HOST_TITLE="GE464 Native Host Fixture"
ROOT_TITLE="Fixture"
ITEM_TITLE="Select next fixture document"
MF_BYPOSITION=0x400
MF_HILITE=0x80
MF_DISABLED_OR_GRAY=0x3
GUI_INMENUMODE=0x4
GUI_SYSTEMMENUMODE=0x8
GUI_POPUPMENUMODE=0x10
VK_MENU=0x12
VK_DOWN=0x28
VK_RETURN=0x0D
OBJID_MENU=-3
OBJID_CLIENT=-4

# Exact Win32 INPUT ABI (union includes largest MOUSEINPUT variant).
class MouseInput(C.Structure):
    _fields_=[("dx",C.c_int32),("dy",C.c_int32),("mouseData",C.c_uint32),
        ("dwFlags",C.c_uint32),("time",C.c_uint32),("dwExtraInfo",C.c_size_t)]
class KeyInput(C.Structure):
    _fields_=[("wVk",C.c_uint16),("wScan",C.c_uint16),("dwFlags",C.c_uint32),
        ("time",C.c_uint32),("dwExtraInfo",C.c_size_t)]
class HardwareInput(C.Structure):
    _fields_=[("uMsg",C.c_uint32),("wParamL",C.c_uint16),("wParamH",C.c_uint16)]
class InputUnion(C.Union):
    _fields_=[("mi",MouseInput),("ki",KeyInput),("hi",HardwareInput)]
class Input(C.Structure):
    _fields_=[("kind",C.c_uint32),("value",InputUnion)]
class GuiInfo(C.Structure):
    _fields_=[("cbSize",W.DWORD),("flags",W.DWORD),("hwndActive",W.HWND),
        ("hwndFocus",W.HWND),("hwndCapture",W.HWND),("hwndMenuOwner",W.HWND),
        ("hwndMoveSize",W.HWND),("hwndCaret",W.HWND),("rcCaret",W.RECT)]

# MENUBARINFO includes a single DWORD of BOOL bitfields: fBarFocused
# (bit 0), fFocused (bit 1). Fixed 32-bit RECT works in ABI tests too.
class MenuRect(C.Structure):
    _fields_=[("left",C.c_int32),("top",C.c_int32),("right",C.c_int32),("bottom",C.c_int32)]
class MenuBarInfo(C.Structure):
    _fields_=[("cbSize",C.c_uint32),("rcBar",MenuRect),("hMenu",C.c_void_p),
        ("hwndMenu",C.c_void_p),("focus_bits",C.c_uint32)]
def rect_tuple(rect):
    return (rect.left,rect.top,rect.right,rect.bottom)
def real_rect(rect):
    return rect is not None and rect[2]>rect[0] and rect[3]>rect[1]
def same_item_geometry(a,b):
    return (real_rect(a) and real_rect(b) and min(a[2],b[2])>max(a[0],b[0])
            and min(a[3],b[3])>max(a[1],b[1]))

def key_pair(vk):
    extended=1 if vk==VK_DOWN else 0
    return (Input*2)(Input(1,InputUnion(ki=KeyInput(vk,0,extended,0,0))),
        Input(1,InputUnion(ki=KeyInput(vk,0,extended|2,0,0))))

class NativeWindows:
    def __init__(self):
        self.u=C.WinDLL("user32",use_last_error=True)
        self.enum_callback=C.WINFUNCTYPE(W.BOOL,W.HWND,W.LPARAM)
        for name,args,ret in [
            ("EnumWindows",[self.enum_callback,W.LPARAM],W.BOOL),
            ("IsWindowVisible",[W.HWND],W.BOOL),
            ("GetWindowTextW",[W.HWND,W.LPWSTR,C.c_int],C.c_int),
            ("GetWindowThreadProcessId",[W.HWND,C.POINTER(W.DWORD)],W.DWORD),
            ("SetForegroundWindow",[W.HWND],W.BOOL),
            ("GetForegroundWindow",[],W.HWND),
            ("GetMenu",[W.HWND],W.HMENU),
            ("GetMenuItemCount",[W.HMENU],C.c_int),
            ("GetSubMenu",[W.HMENU,C.c_int],W.HMENU),
            ("GetMenuStringW",[W.HMENU,W.UINT,W.LPWSTR,C.c_int,W.UINT],C.c_int),
            ("GetMenuItemID",[W.HMENU,C.c_int],W.UINT),
            ("GetMenuState",[W.HMENU,W.UINT,W.UINT],W.UINT),
            ("GetMenuBarInfo",[W.HWND,C.c_int32,C.c_int32,C.POINTER(MenuBarInfo)],W.BOOL),
            ("GetMenuItemRect",[W.HWND,W.HMENU,W.UINT,C.POINTER(MenuRect)],W.BOOL),
            ("GetGUIThreadInfo",[W.DWORD,C.POINTER(GuiInfo)],W.BOOL),
            ("GetAsyncKeyState",[C.c_int],C.c_short),
            ("SendInput",[W.UINT,C.POINTER(Input),C.c_int],W.UINT),
        ]:
            fn=getattr(self.u,name);fn.argtypes=args;fn.restype=ret
    def title(self,hwnd):
        buf=C.create_unicode_buffer(256)
        self.u.GetWindowTextW(hwnd,buf,len(buf))
        return buf.value
    def owner(self,hwnd):
        pid=W.DWORD()
        thread=self.u.GetWindowThreadProcessId(hwnd,C.byref(pid))
        if not thread:raise RuntimeError("Win32 HWND thread/PID missing")
        return pid.value,thread
    def foreground(self):
        return self.u.GetForegroundWindow()
    def find_host(self,pid):
        found=[]
        @self.enum_callback
        def visit(hwnd,_):
            if self.u.IsWindowVisible(hwnd) and self.title(hwnd)==HOST_TITLE:
                if self.owner(hwnd)[0]==pid:found.append(hwnd)
            return True
        if not self.u.EnumWindows(visit,0):raise C.WinError(C.get_last_error())
        if len(found)!=1:raise RuntimeError(f"expected one visible exact fixture HWND, got {found}")
        return found[0]
    def activate(self,hwnd):
        # Ordinary foreground activation only, no AttachThreadInput or focus
        # bypass. Selection must be verified again before every real key.
        if self.foreground()!=hwnd:self.u.SetForegroundWindow(hwnd)
    def menu(self,hwnd):
        return self.u.GetMenu(hwnd)
    def count(self,menu):
        return self.u.GetMenuItemCount(menu)
    def submenu(self,menu):
        return self.u.GetSubMenu(menu,0)
    def label(self,menu):
        buf=C.create_unicode_buffer(256)
        if not self.u.GetMenuStringW(menu,0,buf,len(buf),MF_BYPOSITION):
            raise RuntimeError("Win32 native menu text unavailable")
        return buf.value
    def item_id(self,menu):
        return self.u.GetMenuItemID(menu,0)
    def state(self,menu):
        flags=self.u.GetMenuState(menu,0,MF_BYPOSITION)
        if flags==0xffffffff:raise RuntimeError("Win32 menu state unavailable")
        return flags
    def visible(self,hwnd):
        return bool(self.u.IsWindowVisible(hwnd))
    def bar_info(self,hwnd,object_id,item):
        info=MenuBarInfo();info.cbSize=C.sizeof(info)
        if not self.u.GetMenuBarInfo(hwnd,object_id,item,C.byref(info)):
            return None
        return (info.hMenu,info.hwndMenu,bool(info.focus_bits&1),
                bool(info.focus_bits&2),rect_tuple(info.rcBar))
    def menu_item_rect(self,menu):
        rect=MenuRect()
        # MSDN: NULL hwnd finds the menu window for a popup HMENU;
        # geometry is meaningful only while that popup is displayed.
        if not self.u.GetMenuItemRect(None,menu,0,C.byref(rect)):return None
        return rect_tuple(rect)
    def gui(self,thread):
        info=GuiInfo();info.cbSize=C.sizeof(GuiInfo)
        if not self.u.GetGUIThreadInfo(thread,C.byref(info)):
            raise C.WinError(C.get_last_error())
        return info.flags,info.hwndMenuOwner,info.hwndActive
    def modifiers_clear(self):
        return not any(self.u.GetAsyncKeyState(vk)&0x8000 for vk in (0x10,0x11,0x12,0x5B,0x5C))
    def press(self,vk):
        events=key_pair(vk)
        if self.u.SendInput(2,events,C.sizeof(Input))!=2:
            raise RuntimeError(f"actual Win32 SendInput failed for key {vk:#x}: {C.get_last_error()}")

def wait_for(check,description,seconds=0.2):
    deadline=time.monotonic()+seconds
    while True:
        if check():return
        if time.monotonic()>=deadline:raise RuntimeError(f"Win32 native input: {description}")
        time.sleep(.01)

def native_menu_key(api,pid):
    """Use actual Alt/Down/Enter only after native menus and HWND are proven.
    The original Ctrl+Alt+J accelerator is not claimed to work on Windows.
    """
    hwnd=api.find_host(pid)
    actual_pid,thread=api.owner(hwnd)
    if actual_pid!=pid or api.title(hwnd)!=HOST_TITLE:raise RuntimeError("wrong fixture HWND")
    api.activate(hwnd)
    wait_for(lambda:api.foreground()==hwnd,"exact fixture HWND did not become foreground",.3)
    def owner_ok():
        return api.foreground()==hwnd and api.owner(hwnd)[0]==pid and api.title(hwnd)==HOST_TITLE
    if not owner_ok():raise RuntimeError("wrong foreground fixture HWND")
    menu=api.menu(hwnd)
    if not menu or api.count(menu)!=1 or api.label(menu)!=ROOT_TITLE:
        raise RuntimeError("exact one-item app-owned native root menu absent")
    submenu=api.submenu(menu)
    if not submenu or api.count(submenu)!=1 or api.label(submenu).split("\t",1)[0]!=ITEM_TITLE:
        raise RuntimeError("exact one-item native action submenu absent")
    command=api.item_id(submenu)
    if command in (0,0xffffffff) or api.state(submenu)&MF_DISABLED_OR_GRAY:
        raise RuntimeError("native fixture action unavailable")
    label=api.label(submenu)
    print(f"GE464_WIN_MENU_PRECHECK pid={pid} hwnd={hwnd:#x} command={command} text={label!r}",flush=True)
    flags,menu_owner,_=api.gui(thread)
    if flags&(GUI_INMENUMODE|GUI_POPUPMENUMODE|GUI_SYSTEMMENUMODE):
        raise RuntimeError("unexpected existing native menu mode")
    if not api.modifiers_clear() or not owner_ok():
        raise RuntimeError("modifier held or native host lost focus")
    api.press(VK_MENU)
    # The bar state is a valid exact test for Alt. For a visible dropdown,
    # GUITHREADINFO flags alone cannot identify a specific popup HMENU and
    # do not document requiring BOTH menu-mode bits for every dropdown.
    # Prove the actual native submenu directly, never infer it from Down.
    last_observation={}
    def observe(stage,require_popup=False,require_highlight=False):
        if not owner_ok():raise RuntimeError("native host lost foreground")
        flags,menu_owner,active=api.gui(thread)
        root=api.bar_info(hwnd,OBJID_MENU,1)
        popup=root[1] if root and root[0]==menu else None
        popup_visible=bool(popup and api.visible(popup))
        popup_identity=api.owner(popup) if popup_visible else None
        popup_info=api.bar_info(popup,OBJID_CLIENT,1) if popup_visible else None
        popup_rect=api.menu_item_rect(submenu) if popup_visible else None
        root_state=api.state(menu);item_state=api.state(submenu)
        state=(flags,menu_owner,active,root,popup_visible,popup_identity,popup_info,popup_rect,root_state,item_state)
        if last_observation.get(stage)!=state:
            print(f"GE464_WIN_NATIVE_OBSERVATION stage={stage} flags={flags:#x} owner={menu_owner!r} active={active!r} root={root!r} popup_visible={popup_visible} popup_owner={popup_identity!r} popup={popup_info!r} item_rect={popup_rect!r} root_state={root_state:#x} item_state={item_state:#x}",flush=True)
            last_observation[stage]=state
        if flags&GUI_SYSTEMMENUMODE:raise RuntimeError("unexpected system menu mode")
        if not require_popup:
            return (menu_owner==hwnd and active==hwnd and bool(flags&GUI_INMENUMODE)
                    and not flags&GUI_POPUPMENUMODE and bool(root_state&MF_HILITE))
        if popup_visible and popup_identity!=(pid,thread):
            raise RuntimeError("visible native popup has wrong PID/thread")
        if popup_info and popup_info[0]!=submenu:
            raise RuntimeError("visible native popup has wrong HMENU")
        # Native exact owner, foreground, visible same-thread popup, direct
        # app-menu root -> HWND -> HMENU chain, focus and meaningful geometry
        # are required. No alternate popup or UI message is synthesized.
        direct_popup=(menu_owner==hwnd and bool(flags&(GUI_INMENUMODE|GUI_POPUPMENUMODE))
            and active in (hwnd,popup) and popup_visible and popup_identity==(pid,thread)
            and popup_info is not None and popup_info[0]==submenu
            and popup_info[2] and same_item_geometry(popup_info[4],popup_rect))
        if require_highlight:
            return (direct_popup and popup_info[3] and bool(item_state&MF_HILITE)
                    and not item_state&MF_DISABLED_OR_GRAY)
        return direct_popup
    wait_for(lambda:observe("after_alt"),"Alt did not activate exact native app menu")
    print("GE464_WIN_NATIVE_MENU_MODE exact_owner=true",flush=True)
    api.press(VK_DOWN)
    wait_for(lambda:observe("after_down",True),"Down did not open exact native app popup")
    # Standard menu navigation normally highlights the first enabled item.
    # If no item is selected, one further actual Down selects the sole item.
    if not api.state(submenu)&MF_HILITE:
        if not observe("before_select",True):raise RuntimeError("native popup lost ownership")
        api.press(VK_DOWN)
    wait_for(lambda:observe("selected_item",True,True),"exact native action not selected")
    final_state=api.state(submenu)
    if (not owner_ok() or api.menu(hwnd)!=menu or api.submenu(menu)!=submenu
        or api.count(menu)!=1 or api.label(menu)!=ROOT_TITLE
        or api.count(submenu)!=1 or api.item_id(submenu)!=command
        or api.label(submenu).split("\t",1)[0]!=ITEM_TITLE
        or final_state&MF_DISABLED_OR_GRAY or not final_state&MF_HILITE
        or not api.modifiers_clear() or not observe("before_enter",True,True)):
        raise RuntimeError("native action changed before Enter")
    api.press(VK_RETURN)
    return f"GE464_WINDOWS_NATIVE_MENU_KEY exact_PID={pid} exact_HWND={hwnd:#x} command={command} route=Alt+Down+Enter accelerator_unverified=true"

if __name__=="__main__":
    raise SystemExit("Use the owned fixture driver, not a standalone target.")
