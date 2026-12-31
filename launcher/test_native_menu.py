"""The desktop app's menu bar (native_menu.py): the page's flat list of commands, the submenus nested again.

A stand-in for WinForms holds what the bar would: no window is made.   py -3 -m unittest launcher.test_native_menu
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from native_menu import NativeMenus, _snapshot  # noqa: E402


class _Items(list):
    Add = list.append
    Remove = list.remove


class _Item:
    def __init__(self, text=''):
        self.Text, self.Enabled, self.Checked, self.ShortcutKeyDisplayString = text, True, False, ''
        self.DropDownItems, self.hidden, self.Click = _Items(), 0, _Event()

    def HideDropDown(self):
        self.hidden += 1


class _Event(list):
    def __iadd__(self, handler):
        self.append(handler)
        return self


class _Separator:
    pass


class _Strip:
    IsDisposed = False

    def __init__(self):
        self.Items, self.Enabled = _Items(), True

    def SendToBack(self):
        pass

    def Dispose(self):
        self.IsDisposed = True


class _Forms:
    MenuStrip, ToolStripMenuItem, ToolStripSeparator = _Strip, _Item, _Separator
    DockStyle = type('DockStyle', (), {'Top': 1})
    ToolStripGripStyle = type('ToolStripGripStyle', (), {'Hidden': 0})


class _Form:
    IsDisposed = Disposing = InvokeRequired = False
    IsHandleCreated, MainMenuStrip = True, None

    def __init__(self):
        self.Controls = _Items()

    def SuspendLayout(self):
        pass

    def ResumeLayout(self, _):
        pass


class _Window:
    def __init__(self):
        self.native, self.ran = _Form(), []

    def evaluate_js(self, text):
        self.ran.append(text)


def _menu(enabled=True):
    return [{'title': 'Edit', 'items': [
        {'id': 'm1_0', 'label': 'Undo', 'enabled': enabled, 'checked': False, 'shortcut': 'Ctrl+Z'},
        {'sep': True},
        {'id': 'm1_2', 'label': 'Move tool', 'enabled': enabled, 'checked': False, 'shortcut': 'W', 'group': 'Tools'},
        {'sep': True, 'group': 'Tools'},
        {'id': 'm1_4', 'label': 'Draw wall', 'short': 'Wall', 'enabled': False, 'checked': True, 'shortcut': '', 'group': 'Tools'},
        {'id': 'm1_5', 'label': 'Drop & align', 'enabled': False, 'checked': False, 'shortcut': '', 'group': 'Place'},
        {'id': 'm1_6', 'label': 'Find object...', 'enabled': True, 'checked': False, 'shortcut': ''}]}]


class NativeMenuTest(unittest.TestCase):
    def install(self, menu):
        window = _Window()
        menus = NativeMenus(window, (_Forms, lambda f: f))
        self.assertTrue(menus.install(menu), menus._last_error)
        return window, menus, window.native.MainMenuStrip.Items[0]

    def test_submenus_hold_their_commands_in_order(self):
        _, _, edit = self.install(_menu())
        self.assertEqual([getattr(i, 'Text', '-') for i in edit.DropDownItems], ['Undo', '-', 'Tools', 'Place', 'Find object...'])
        tools = edit.DropDownItems[2]
        self.assertEqual([getattr(i, 'Text', '-') for i in tools.DropDownItems], ['Move tool', '-', 'Wall'])
        self.assertEqual(edit.DropDownItems[3].DropDownItems[0].Text, 'Drop && align')
        self.assertTrue(tools.DropDownItems[2].Checked)

    def test_a_submenu_with_nothing_to_choose_is_off(self):
        _, menus, edit = self.install(_menu())
        self.assertTrue(edit.DropDownItems[2].Enabled)
        self.assertFalse(edit.DropDownItems[3].Enabled)
        self.assertTrue(menus.update([{'id': 'm1_5', 'enabled': True, 'label': 'Drop & align', 'group': 'Place'}]))
        self.assertTrue(edit.DropDownItems[3].Enabled)

    def test_a_menu_with_everything_off_but_a_submenu_stays_on(self):
        menu = _menu(False)
        menu[0]['items'][-1]['enabled'] = False
        _, menus, edit = self.install(menu)
        self.assertFalse(edit.Enabled)
        self.assertTrue(menus.update([{'id': 'm1_2', 'enabled': True}]))
        self.assertTrue(edit.Enabled)
        self.assertTrue(edit.DropDownItems[2].Enabled)

    def test_an_update_keeps_the_short_name(self):
        _, menus, edit = self.install(_menu())
        self.assertTrue(menus.update([{'id': 'm1_4', 'label': 'Draw wall', 'short': 'Wall', 'group': 'Tools', 'enabled': True, 'checked': False, 'shortcut': ''}]))
        self.assertEqual(edit.DropDownItems[2].DropDownItems[2].Text, 'Wall')

    def test_a_menu_without_submenus_is_as_before(self):
        flat = [{'title': 'Help', 'items': [{'id': 'm7_0', 'label': 'Guide'}, {'sep': True}, {'id': 'm7_2', 'label': 'About'}]}]
        _, _, menu = self.install(flat)
        self.assertEqual([getattr(i, 'Text', '-') for i in menu.DropDownItems], ['Guide', '-', 'About'])

    def test_what_is_not_text_is_refused(self):
        for bad in (7, '', 'a\nb', 'x' * 41):
            menu = _menu()
            menu[0]['items'][2]['group'] = bad
            with self.assertRaises(ValueError):
                _snapshot(menu)


if __name__ == '__main__':
    unittest.main()
