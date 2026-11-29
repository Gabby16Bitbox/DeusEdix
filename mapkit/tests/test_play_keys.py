"""The keys of "When JC presses a key" rules in the Play's copy of the player's settings (live.with_keys): the original
game reads its bindings from [Extension.InputExt], which wins over [Engine.Input] (a tester, 29 Nov 2026)."""
import sys
import unittest
from pathlib import Path

KIT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KIT))
import live  # noqa: E402

ORIGINAL = ('[Engine.Input]\r\nK=\r\nF5=ActivateAugmentation 2\r\nAliases[0]=(Command="Jump",Alias=Jump)\r\n\r\n'
            '[Extension.InputExt]\r\nk=KillerProfile\r\nF5=ActivateAugmentation 2\r\nF6=ActivateAugmentation 3\r\n\r\n'
            '[DeusEx.DeusExPlayer]\r\nbAlwaysRun=True\r\n')


def section(text, name):
    start = text.index('[%s]' % name)
    end = text.find('\r\n[', start + 1)
    return text[start:end if end >= 0 else len(text)].split('\r\n')[1:]


class WithKeys(unittest.TestCase):
    def test_both_sections_of_the_original_game_get_the_key(self):
        text = live.with_keys(ORIGINAL, ['K'])
        for name in ('Engine.Input', 'Extension.InputExt'):
            lines = section(text, name)
            self.assertIn('K=mutate UCKey K', lines, name)
            self.assertFalse([l for l in lines if l.lower().startswith('k=') and l != 'K=mutate UCKey K'], name)
            self.assertIn('F5=ActivateAugmentation 2', lines, name)
        self.assertIn('F6=ActivateAugmentation 3', section(text, 'Extension.InputExt'))
        self.assertIn('Aliases[0]=(Command="Jump",Alias=Jump)', section(text, 'Engine.Input'))
        self.assertIn('bAlwaysRun=True', section(text, 'DeusEx.DeusExPlayer'))

    def test_no_input_ext_section_is_made_where_there_is_none(self):
        text = live.with_keys('[Engine.Input]\r\nK=\r\n', ['K'])
        self.assertNotIn('InputExt', text)
        self.assertIn('K=mutate UCKey K', text)
        made = live.with_keys('[DeusEx.DeusExPlayer]\r\nbAlwaysRun=True\r\n', ['J'])
        self.assertEqual(section(made, 'Engine.Input'), ['J=mutate UCKey J', ''])
        self.assertNotIn('InputExt', made)

    def test_no_keys_leaves_the_text_alone(self):
        self.assertEqual(live.with_keys(ORIGINAL, []), ORIGINAL)


if __name__ == '__main__':
    unittest.main()
