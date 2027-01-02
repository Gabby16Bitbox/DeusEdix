"""The page's line in the log (server.client_line): the graphics card, a 3D view lost."""
import sys
import unittest
from pathlib import Path

KIT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(KIT), str(KIT / 'editor')]
import server  # noqa: E402


class ClientReport(unittest.TestCase):
    def test_it_is_one_short_line(self):
        self.assertEqual(server.client_line(dict(kind='graphics', text='A card')), 'graphics: A card')
        self.assertEqual(server.client_line(dict(kind='view', text='a\r\nb\x1b[31m')), 'view: a  b [31m')
        self.assertEqual(len(server.client_line(dict(kind='view', text='x' * 999))), 306)

    def test_anything_else_is_refused(self):
        for body in (None, [], dict(kind='other', text='x'), dict(kind='view'), dict(kind='view', text=3)):
            self.assertEqual(server.client_line(body), '')


if __name__ == '__main__':
    unittest.main()
