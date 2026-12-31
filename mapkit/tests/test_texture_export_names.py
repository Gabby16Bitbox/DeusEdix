"""Texture export from the game's host with short file names: a deep project folder plus a long texture name went over
the host's 260-character path limit, the files were never written and imported models showed white (4 Dec 2026)."""
import ast
import json
from pathlib import Path
import re
import tempfile
import types
import unittest

from PIL import Image

source = Path(__file__).resolve().parents[1] / 'editor/data.py'
tree = ast.parse(source.read_text(encoding='utf-8'))
names = {'_safe', 'export_textures', '_preview_raw', '_preview_bmp'}
namespace = dict(Path=Path, json=json, re=re)
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names],
                        type_ignores=[]), str(source), 'exec'), namespace)
export = namespace['export_textures']

LONG = 'DXP_25c749fa6df8474a8ff722a93624793bModels.Skins.UCM_free_sci_fi_flying_car_cyber_%d'


class Host:
    """Stands in for the host: writes what OBJ EXPORT / UC_TEXDUMP ask for, under Output\\tex of its folder."""
    def __init__(self, folder, dump=True):
        self.folder, self.dump, self.files = folder, dump, []

    def batch(self, cmds, timeout=0):
        for c in cmds:
            m = re.search(r'\.\.\\Output\\tex\\([^"\s]+)', c)
            self.files.append(m.group(1))
            if c.startswith('UC_TEXDUMP') and self.dump:
                (self.folder / 'Output' / 'tex' / m.group(1)).write_bytes(
                    json.dumps(dict(width=4, height=4)).encode() + b'\n' + bytes((200, 60, 20, 255)) * 16)


class ShortNames(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.out = self.root / 'cache'

    def test_long_texture_names_are_written_as_short_files_and_converted(self):
        host = Host(self.root / 'run')
        (host.folder / 'Output').mkdir(parents=True)
        textures = {LONG % i: (0, 0) for i in range(3)}
        textures['none'] = (0, 0)
        info = export(host, textures, self.out, log=lambda *a: None)
        self.assertTrue(host.files)
        self.assertTrue(all(len(f) <= 12 for f in host.files), host.files)
        for i in range(3):
            png = info[LONG % i]['png']
            self.assertEqual(png, 'tex/%s.png' % (LONG % i))
            self.assertEqual(Image.open(self.out / png).convert('RGBA').getpixel((0, 0)), (200, 60, 20, 255))

    def test_a_texture_with_no_picture_is_reported(self):
        host = Host(self.root / 'run', dump=False)
        (host.folder / 'Output').mkdir(parents=True)
        said = []
        info = export(host, {LONG % 0: (0, 0)}, self.out, log=said.append)
        self.assertIsNone(info[LONG % 0]['png'])
        self.assertTrue(any('no picture' in s and LONG % 0 in s for s in said), said)


if __name__ == '__main__':
    unittest.main()
