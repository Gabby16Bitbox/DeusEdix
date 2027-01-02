"""launcher/linux/deusedix_linux.py on a stand-in of Steam's folders. Run on Linux: python3 -m unittest test_linux_launcher"""
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'launcher/linux/deusedix_linux.py'


@unittest.skipUnless(os.name == 'posix', 'Linux paths')
class Launcher(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        spec = importlib.util.spec_from_file_location('deusedix_linux', SOURCE)
        self.m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.m)
        self.m.APP = self.home / 'app'
        self.m.CONFIG, self.m.STATUS = self.m.APP / 'linux/config.json', self.m.APP / 'linux/session.json'
        (self.m.APP / 'linux').mkdir(parents=True)
        (self.m.APP / 'deusedix-cli.exe').write_bytes(b'')
        change = patch.dict(os.environ, HOME=str(self.home))
        change.start()
        self.addCleanup(change.stop)

    def steam(self, played=True):
        root, library = self.home / '.local/share/Steam', self.home / 'more games/Steam Library'
        (root / 'steamapps').mkdir(parents=True)
        (library / 'steamapps/common/Deus Ex/System').mkdir(parents=True)
        (library / 'steamapps/common/Deus Ex/System/DeusEx.exe').write_bytes(b'')
        (root / 'steamapps/libraryfolders.vdf').write_text('"libraryfolders" { "0" { "path"  "%s" } "1" { "path"  "%s" } }' % (root, library))
        if played:
            proton = root / 'steamapps/common/Proton 9.0 (Beta)'
            (proton / 'files/share/fonts').mkdir(parents=True)
            (proton / 'proton').write_text('')
            data = library / 'steamapps/compatdata/6910'
            (data / 'pfx/drive_c').mkdir(parents=True)
            (data / 'config_info').write_text('9.0-4\n%s/files/share/fonts/\n' % proton)
        return root, library

    def test_steam_finds_the_game_in_another_library_and_its_proton(self):
        root, library = self.steam()
        found = self.m.find_steam()
        self.assertEqual(found['game'], str(library / 'steamapps/common/Deus Ex'))
        self.assertEqual(found['proton'], str(root / 'steamapps/common/Proton 9.0 (Beta)/proton'))
        command, env = self.m.runtime_command(found, ['--run', 'x'])
        self.assertEqual(command, [sys.executable, found['proton'], 'run', str(self.m.APP / 'deusedix-cli.exe'), '--run', 'x'])
        self.assertEqual((env['STEAM_COMPAT_DATA_PATH'], env['STEAM_COMPAT_CLIENT_INSTALL_PATH'], env['SteamAppId']),
                         (str(library / 'steamapps/compatdata/6910'), str(root), '6910'))

    def test_what_is_missing_is_said(self):
        with self.assertRaisesRegex(ValueError, 'Steam was not found'):
            self.m.find_steam()
        self.steam(played=False)
        with self.assertRaisesRegex(ValueError, 'has not run with Proton yet'):
            self.m.find_steam()

    def test_install_without_options_is_steam_and_with_a_prefix_is_wine(self):
        self.steam()
        self.assertEqual(self.m.main(['configure']), 0)
        self.assertEqual(json.loads(self.m.CONFIG.read_text())['mode'], 'steam')
        (self.home / 'pfx/drive_c').mkdir(parents=True)
        self.assertEqual(self.m.main(['configure', '--prefix', str(self.home / 'pfx'), '--game', '/games/Deus Ex']), 0)
        self.assertEqual(json.loads(self.m.CONFIG.read_text())['mode'], 'wine')

    def test_closing_waits_for_the_backend(self):
        class Ended:
            def poll(self): return 0
        self.m.STATUS.write_text(json.dumps(dict(session='a', state='closed')))
        self.m.wait_closed(Ended(), 'a', seconds=5)
        self.m.STATUS.write_text(json.dumps(dict(session='a', state='closing')))
        with patch.object(self.m.time, 'sleep', side_effect=lambda _: self.m.STATUS.write_text(json.dumps(dict(session='a', state='closed')))) as slept:
            self.m.wait_closed(Ended(), 'a', seconds=5)
        self.assertEqual(slept.call_count, 1)


if __name__ == '__main__':
    unittest.main()
