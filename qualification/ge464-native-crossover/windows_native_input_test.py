"""Logic/ABI tests only; actual Windows GUI input remains mandatory."""
import ctypes as C
import unittest
import windows_native_input as w

class FakeNative:
    def __init__(self):
        self.keys=[];self.mode=0;self.highlight=False;self.host=0x123
        self.bad_owner=False;self.bad_root=False;self.bad_popup=False
        self.disabled=False;self.changed=False;self.no_highlight=False
        self.popup=0x456;self.no_popup_bit=False;self.only_popup_bit=False
        self.popup_active=False;self.wrong_popup_pid=False;self.wrong_popup_hmenu=False
        self.popup_hidden=False;self.no_popup_focus=False;self.no_item_focus=False
        self.no_popup_rect=False;self.wrong_popup_rect=False
    def find_host(self,pid):return self.host
    def owner(self,hwnd):
        return (999,7) if hwnd==self.popup and self.wrong_popup_pid else (42,7)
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
    def visible(self,hwnd):return hwnd==self.popup and self.mode==2 and not self.popup_hidden
    def bar_info(self,hwnd,object_id,item):
        if hwnd==self.host and object_id==w.OBJID_MENU:
            return (10,self.popup if self.mode==2 else None,bool(self.mode),bool(self.mode),(0,0,100,20))
        if hwnd==self.popup and object_id==w.OBJID_CLIENT:
            return (99 if self.wrong_popup_hmenu else 11,None,not self.no_popup_focus,
                    self.highlight and not self.no_item_focus,(0,20,120,40))
        return None
    def menu_item_rect(self,menu):
        return None if self.no_popup_rect else (200,200,300,300) if self.wrong_popup_rect else (0,20,120,40)
    def gui(self,thread):
        if self.mode==0:return 0,0,self.host
        if self.mode==1:return w.GUI_INMENUMODE,0x999 if self.bad_owner else self.host,self.host
        if self.bad_popup:return w.GUI_INMENUMODE,0x999,self.host
        flags=(w.GUI_INMENUMODE if self.no_popup_bit else w.GUI_POPUPMENUMODE if self.only_popup_bit
               else w.GUI_INMENUMODE|w.GUI_POPUPMENUMODE)
        return flags,self.host,self.popup if self.popup_active else self.host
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
    def test_direct_exact_popup_proof_handles_documented_flag_variants(self):
        for flag in ("no_popup_bit","only_popup_bit"):
            a=FakeNative();setattr(a,flag,True);a.popup_active=True
            w.native_menu_key(a,42)
            self.assertEqual(a.keys,[w.VK_MENU,w.VK_DOWN,w.VK_RETURN])
    def test_direct_popup_identity_and_visibility_focus_geometry_are_required(self):
        for bad in ("wrong_popup_pid","wrong_popup_hmenu","popup_hidden","no_popup_focus","no_item_focus","no_popup_rect","wrong_popup_rect"):
            a=FakeNative();setattr(a,bad,True);a.no_popup_bit=True
            with self.assertRaises(RuntimeError):w.native_menu_key(a,42)
            self.assertNotIn(w.VK_RETURN,a.keys)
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
        self.assertEqual(C.sizeof(w.MenuBarInfo),48 if C.sizeof(C.c_void_p)==8 else 32)
        self.assertEqual(w.MenuBarInfo.focus_bits.offset,40 if C.sizeof(C.c_void_p)==8 else 28)
        for key in (w.VK_MENU,w.VK_DOWN,w.VK_RETURN):
            first,last=w.key_pair(key)
            self.assertEqual((first.kind,last.kind),(1,1))
            self.assertEqual((first.value.ki.wVk,last.value.ki.wVk),(key,key))
            self.assertEqual(first.value.ki.dwFlags,1 if key==w.VK_DOWN else 0)
            self.assertEqual(last.value.ki.dwFlags,3 if key==w.VK_DOWN else 2)
if __name__=="__main__":unittest.main()
