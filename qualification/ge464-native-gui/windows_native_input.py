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
    def correct_menu_mode(popup):
        if not owner_ok():raise RuntimeError("native host lost foreground")
        flags,menu_owner,active=api.gui(thread)
        if flags&GUI_SYSTEMMENUMODE:raise RuntimeError("unexpected system menu mode")
        return (menu_owner==hwnd and active==hwnd and bool(flags&GUI_INMENUMODE)
                and bool(flags&GUI_POPUPMENUMODE)==popup)
    wait_for(lambda:correct_menu_mode(False) and bool(api.state(menu)&MF_HILITE),
             "Alt did not activate exact native app menu")
    print("GE464_WIN_NATIVE_MENU_MODE exact_owner=true",flush=True)
    api.press(VK_DOWN)
    wait_for(lambda:correct_menu_mode(True),"Down did not open exact native app popup")
    # Standard menu navigation normally highlights the first enabled item.
    # If no item is selected, one further actual Down selects the sole item.
    if not api.state(submenu)&MF_HILITE:
        if not correct_menu_mode(True):raise RuntimeError("native popup lost ownership")
        api.press(VK_DOWN)
    wait_for(lambda:correct_menu_mode(True) and bool(api.state(submenu)&MF_HILITE),
             "exact native action not selected")
    final_state=api.state(submenu)
    if (not owner_ok() or api.menu(hwnd)!=menu or api.submenu(menu)!=submenu
        or api.count(menu)!=1 or api.label(menu)!=ROOT_TITLE
        or api.count(submenu)!=1 or api.item_id(submenu)!=command
        or api.label(submenu).split("\t",1)[0]!=ITEM_TITLE
        or final_state&MF_DISABLED_OR_GRAY or not final_state&MF_HILITE
        or not api.modifiers_clear() or not correct_menu_mode(True)):
        raise RuntimeError("native action changed before Enter")
    api.press(VK_RETURN)
    return f"GE464_WINDOWS_NATIVE_MENU_KEY exact_PID={pid} exact_HWND={hwnd:#x} command={command} route=Alt+Down+Enter accelerator_unverified=true"

if __name__=="__main__":
    raise SystemExit("Use the owned fixture driver, not a standalone target.")
