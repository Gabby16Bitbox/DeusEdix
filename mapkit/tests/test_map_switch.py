"""The original game starts on the command line's map only with -hax0r on the line (its UGameEngine::Init, 20 Nov 2026):
settings.game_command adds it to every launch of the original game that names a map, and only there."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import settings  # noqa: E402

OTHER = r'Z:\NotSteam\DeusEx'      # not in a Steam library: the game's own program


class MapSwitch(unittest.TestCase):
    def test_original_game_map_gets_hax0r(self):
        argv, _ = settings.game_command(['01_Map?Mutator=X.Y', 'INI=a,', 'USERINI=b,'], target='vanilla', folder=OTHER)
        self.assertEqual(argv[1:], ['01_Map?Mutator=X.Y', 'INI=a,', 'USERINI=b,', '-hax0r'])

    def test_not_twice(self):
        argv, _ = settings.game_command(['01_Map', '-HAX0R'], target='vanilla', folder=OTHER)
        self.assertEqual(argv[1:], ['01_Map', '-HAX0R'])

    def test_no_map_no_switch(self):
        argv, _ = settings.game_command(['-windowed'], target='vanilla', folder=OTHER)
        self.assertEqual(argv[1:], ['-windowed'])

    def test_revision_unchanged(self):
        argv, _ = settings.game_command(['01_Map', '-windowed'], target='revision', folder=OTHER)
        self.assertEqual(argv[1:], ['01_Map', '-windowed'])

    def test_wine_starts_the_games_own_program(self):
        # Proton's steam.exe starts no games: a Steam copy too starts by itself, in Steam's own environment
        with patch.object(settings, 'on_wine', return_value=True), patch.object(settings, 'from_steam', return_value=True):
            argv, cwd = settings.game_command(['01_Map'], target='vanilla', folder=OTHER)
        self.assertEqual(argv, [OTHER + r'\System\DeusEx.exe', '01_Map', '-hax0r'])
        self.assertEqual(cwd, OTHER + r'\System')


if __name__ == '__main__':
    unittest.main()
