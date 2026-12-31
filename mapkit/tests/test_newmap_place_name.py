"""New map's place name goes into the map script as Python text: "Hell's Kitchen" (an apostrophe) wrote
MissionLocation='"Hell's Kitchen"' and the first build stopped with a SyntaxError (4 Dec 2026). The script must run with
any name typed in the field, and the game must get the name as it was typed (double quotes and line breaks out)."""
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

KIT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(KIT / 'editor'), str(KIT), str(KIT.parent)]
import maplinks  # noqa: E402
import newmap  # noqa: E402
import settings  # noqa: E402


def level_info(location):
    """The DeusExLevelInfo properties of the script New map writes for that place name (run on stand-ins)."""
    with tempfile.TemporaryDirectory(prefix='.newmap-place-', dir=Path(__file__).parent) as temp:
        with patch.object(newmap.kit, 'PROJECT', Path(temp)), patch.object(maplinks, 'all_maps', return_value=[]), \
                patch.object(settings, 'PROJECT_KIND', 'custom', create=True):
            script, _ = newmap.create_empty('Room', 2, (1024, 1024, 256), location=location)
            text = (newmap.maps_folder() / (script + '.py')).read_text(encoding='utf-8')
    placed = []

    class Scene:
        def __init__(self, name):
            pass

        def begin_group(self, *args, **kwargs):
            pass

        def sub(self, *args, **kwargs):
            pass

        def actor(self, cls, loc, **props):
            placed.append((cls, props))

    stand_ins = {'scene': types.SimpleNamespace(Scene=Scene), 'geom': types.SimpleNamespace(Mat=str, box=lambda *a: a)}
    with patch.dict(sys.modules, stand_ins):
        exec(compile(text, 'room.py', 'exec'), {'__name__': 'room', '__file__': str(KIT / 'maps' / 'room.py')})
    return next(props for cls, props in placed if cls == 'DeusExLevelInfo')


class PlaceNameTest(unittest.TestCase):
    def test_an_apostrophe_is_kept_and_the_script_runs(self):
        self.assertEqual(level_info("Hell's Kitchen")['MissionLocation'], '"Hell\'s Kitchen"')

    def test_backslashes_quotes_and_line_breaks(self):
        self.assertEqual(level_info('Pier \\ 14')['MissionLocation'], '"Pier \\ 14"')
        self.assertEqual(level_info('The "Ton" Hotel')['MissionLocation'], '"The Ton Hotel"')
        self.assertEqual(level_info('Battery\nPark')['MissionLocation'], '"Battery Park"')

    def test_a_plain_name_is_as_before(self):
        self.assertEqual(level_info('A loft over the harbour')['MissionLocation'], '"A loft over the harbour"')


if __name__ == '__main__':
    unittest.main()
