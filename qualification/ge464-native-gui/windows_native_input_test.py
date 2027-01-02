"""Logic/ABI tests only; actual Windows GUI input remains mandatory."""
import ctypes as C
import unittest
import windows_native_input as w

class FakeNative:
    def __init__(self):
        self.keys=[];self.mode=0;self.highlight=False;self.host=0x123
        self.bad_owner=False;self.bad_root=False;self.bad_popup=False
        self.disabled=False;self.changed=False;self.no_highlight=False
    def find_host(self,pid):return self.host
    def owner(self,hwnd):return 42,7
    def title(self,hwnd):return w.HOST_TITLE
    def activate(self,hwnd):pass
    def foreground(self):return self.host
    def menu(self,hwnd):return 10
    def count(self,menu):return 2 if self.bad_root and menu==10 else 1
    def submenu(self,menu):return 11
    def label(self,menu):return w.ROOT_TITLE if menu==10 else w.ITEM_TITLE+"\tCtrl+Alt+J"
    def item_id(self,menu):return 99 if self.changed and self.mode==2 else 77
    def state(self,menu):
        if menu==11 and self.disabled:return w.MF_DISABLED_OR_GRAY
        if menu==10 and self.mode:return w.MF_HILITE
        if menu==11 and self.highlight:return w.MF_HILITE
        return 0
    def gui(self,thread):
        if self.mode==0:return 0,0,self.host
        if self.mode==1:return w.GUI_INMENUMODE,0x999 if self.bad_owner else self.host,self.host
        if self.bad_popup:return w.GUI_INMENUMODE,0x999,self.host
        return w.GUI_INMENUMODE|w.GUI_POPUPMENUMODE,self.host,self.host
    def modifiers_clear(self):return True
    def press(self,vk):
        self.keys.append(vk)
        if vk==w.VK_MENU:self.mode=1
        elif vk==w.VK_DOWN:self.mode=2;self.highlight=not self.no_highlight
        elif vk==w.VK_RETURN:self.mode=0

class NativeMenuLogic(unittest.TestCase):
    def test_exact_native_menu_coordinates_gate_real_enter(self):
        a=FakeNative();receipt=w.native_menu_key(a,42)
        self.assertEqual(a.keys,[w.VK_MENU,w.VK_DOWN,w.VK_RETURN])
        self.assertIn("accelerator_unverified=true",receipt)
    def test_wrong_owner_never_sends_enter(self):
        a=FakeNative();a.bad_owner=True
        with self.assertRaisesRegex(RuntimeError,"Alt"):
            w.native_menu_key(a,42)
        self.assertEqual(a.keys,[w.VK_MENU])
    def test_wrong_popup_or_missing_highlight_never_sends_enter(self):
        for bad in ("bad_popup","no_highlight"):
            a=FakeNative();setattr(a,bad,True)
            with self.assertRaises(RuntimeError):w.native_menu_key(a,42)
            self.assertNotIn(w.VK_RETURN,a.keys)
    def test_changed_command_denied_and_bad_root_or_disabled_never_input(self):
        a=FakeNative();a.changed=True
        with self.assertRaisesRegex(RuntimeError,"changed"):w.native_menu_key(a,42)
        self.assertNotIn(w.VK_RETURN,a.keys)
        for bad in ("bad_root","disabled"):
            a=FakeNative();setattr(a,bad,True)
            with self.assertRaises(RuntimeError):w.native_menu_key(a,42)
            self.assertFalse(a.keys)
    def test_win32_input_abi_and_key_down_up_flags(self):
        self.assertEqual(C.sizeof(w.Input),40 if C.sizeof(C.c_void_p)==8 else 28)
        for key in (w.VK_MENU,w.VK_DOWN,w.VK_RETURN):
            first,last=w.key_pair(key)
            self.assertEqual((first.kind,last.kind),(1,1))
            self.assertEqual((first.value.ki.wVk,last.value.ki.wVk),(key,key))
            self.assertEqual(first.value.ki.dwFlags,1 if key==w.VK_DOWN else 0)
            self.assertEqual(last.value.ki.dwFlags,3 if key==w.VK_DOWN else 2)
if __name__=="__main__":unittest.main()
