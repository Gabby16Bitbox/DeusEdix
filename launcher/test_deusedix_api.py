"""The desktop app's bridge to the Game panel (deusedix.py's Api, pywebview's js_api): the page's game_cover goes to
NativeGamePanel.cover, which keeps the editor's window above every other window while an embedded Play starts.

    .venv/Scripts/python.exe -m unittest discover -s launcher -p "test_*.py"
"""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import deusedix                                                     # noqa: E402


class GamePanelBridgeTests(unittest.TestCase):
    def test_the_page_asks_the_panel_for_the_cover_and_gets_its_answer(self):
        api, asked = deusedix.Api(), []
        api._game_panel = SimpleNamespace(cover=lambda on: asked.append(on) or dict(covered=on, error=''))
        self.assertEqual((api.game_cover(True), api.game_cover(False)),
                         (dict(covered=True, error=''), dict(covered=False, error='')))
        self.assertEqual(asked, [True, False])

    def test_continue_in_game_window_asks_the_panel_to_bring_the_game_to_the_front(self):
        # review su3 #5 (31 Oct 2026): the page's game_detach(true) is Continue in game window's; with no argument it
        # is every other detach's (Stop's hand-back, the Game view left, an error)
        api, asked = deusedix.Api(), []
        api._game_panel = SimpleNamespace(detach=lambda front=False: asked.append(front) or dict(attached=False))
        self.assertEqual((api.game_detach(), api.game_detach(True)), (dict(attached=False), dict(attached=False)))
        self.assertEqual(asked, [False, True])


class EngineWatchTests(unittest.TestCase):
    def setUp(self):
        self.now, self.did, self.log = 0, [], []
        self.trace, deusedix.trace = deusedix.trace, lambda *a: self.log.append(' '.join(str(x) for x in a))
        self.watch = deusedix.EngineWatch(lambda: self.did.append('reload'), lambda text: self.did.append('tell'), lambda: self.now)

    def tearDown(self):
        deusedix.trace = self.trace

    def test_the_graphics_come_back_by_themselves_and_are_logged(self):
        self.watch.failed(6, 'Crashed', -1)
        self.assertEqual((self.did, self.log), ([], ['window engine: the graphics stopped Crashed -1']))

    def test_a_dead_page_is_loaded_again_but_not_for_ever(self):
        for self.now in (0, 10, 20, 30):
            self.watch.failed(1)
        self.assertEqual(self.did, ['reload'] * 3 + ['tell'])
        self.now = 1000
        self.watch.failed(1)
        self.assertEqual(self.did[-1], 'reload')

    def test_without_the_browser_the_player_is_told(self):
        self.watch.failed(0)
        self.assertEqual(self.did, ['tell'])

    def test_a_busy_page_is_logged_once_a_minute(self):
        for self.now in (0, 5, 10, 59, 61):
            self.watch.failed(2)
        self.assertEqual((len(self.log), self.did), (2, []))


if __name__ == '__main__':
    unittest.main()
