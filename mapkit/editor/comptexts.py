"""The emails and bulletins of computers written in the map editor (edits['texts'] = {computer name:
{'loc': [x, y, z], 'emails': [{user, from, to, cc, subject, body}], 'bulletins': [{title, body}]}}).

The game's computers read texts ("ExtString" objects) from a text package (Computers.TextPackage):
the inbox of an account is "<mission>_EmailMenu_<login>" (one <EMAIL=text name,subject,from,to,cc>
line per email), a public terminal's list is its bulletinTag (<FILE=text name,title> lines). Here each
text becomes a hidden UCTextBlock actor of the map (TextName, Text); the editor's runtime makes them into
ExtStrings of the editor's package (settings.PACKAGE) when the map starts, and the editor sets the
computer's TextPackage to it (and a public terminal's bulletinTag).
"""
import hashlib
import re
import sys
from pathlib import Path as _Path

sys.path.insert(0, str(_Path(__file__).resolve().parents[1]))
import settings  # noqa: E402

PACKAGE = settings.PACKAGE
# The game's parser writes "<package>.<text name>" in 64 characters (DDeusExTextParser::OpenText) and never
# checks: a longer one stops the game as the text is opened. One of them is the end of the string, and for a
# female player the game tries "F<package>" first.
FULL_NAME = 63


from gametext import plain, t3d  # noqa: E402  (what the game's fonts have; a T3D string as the engine reads it)


def room():
    """How long the name of a text can be in this project's package."""
    return FULL_NAME - len('F' + PACKAGE + '.')


def short_name(prefix, *parts):
    """A text name that always fits and stays the same from build to build."""
    return prefix + hashlib.sha256('/'.join(str(p) for p in parts).lower().encode()).hexdigest()[:room() - len(prefix)][:16]


def mission(map_name):
    m = re.match(r'(\d\d)_', map_name or '')
    return m.group(1) if m else '00'


def _field(s):
    # a field of an <EMAIL=...> or <FILE=...> line: no commas or angle brackets inside
    return re.sub(r'[,<>]', ' ', str(s or '')).strip()


def body(text, title=''):
    """Plain text with line breaks -> the game's text format (white text, one <P> per line)."""
    lines = str(text or '').replace('\r', '').split('\n')
    out = '<DC=255,255,255>'
    if title:
        out += '<P><B>%s</B><P>' % _field(title)
    for line in lines:
        out += '<P>' + line.replace('<', '(').replace('>', ')')
    return out


def blocks(edits, map_name):
    """The UCTextBlock actors of the map: [{'cls', 'name', 'loc', 'props'}], like edits['added']."""
    texts = edits.get('texts') or {}
    out, inbox = [], {}
    nn = mission(map_name)
    k = 0

    def add(name, text, loc):
        nonlocal k
        k += 1
        text = plain(text)
        quoted = '"%s"' % t3d(text)
        out.append(dict(cls='UCTextBlock', name='UCText%d' % k, loc=list(loc or [0, 0, 0]),
                        props={'TextName': name, 'Text': quoted}))

    for comp, t in sorted(texts.items()):
        loc = t.get('loc') or [0, 0, 0]
        for i, e in enumerate(t.get('emails') or []):
            user = str(e.get('user') or '').strip()
            if not user or not (e.get('subject') or e.get('body')):
                continue
            name = short_name('UCEmail_', map_name, comp, i + 1)
            add(name, body(e.get('body')), loc)
            inbox.setdefault(user.lower(), (user, loc, []))[2].append(
                '<EMAIL=%s,%s,%s,%s,%s>' % (name, _field(e.get('subject')), _field(e.get('from')),
                                            _field(e.get('to') or user), _field(e.get('cc'))))
        files = []
        for i, b in enumerate(t.get('bulletins') or []):
            if not (b.get('title') or b.get('body')):
                continue
            name = short_name('UCBull_', map_name, comp, i + 1)
            add(name, body(b.get('body'), b.get('title')), loc)
            files.append('<FILE=%s,%s>' % (name, _field(b.get('title')) or 'Bulletin'))
        if files:
            add(bulletin_tag(map_name, comp), ''.join(files), loc)
    # one inbox per login (an account shows the same emails on every computer of the mission)
    for user, loc, lines in inbox.values():
        name = '%s_EmailMenu_%s' % (nn, user)
        if len(name) > room():
            raise ValueError("The account %s is too long for the game's email screen: %d letters at most in this project. "
                             'Shorten its user name (Inspector > Computer > Accounts and Emails).' % (user, room() - len(name) + len(user)))
        add(name, ''.join(lines), loc)
    return out


def commands(edits, map_name):
    """What the computers with texts need: to read them from the editor's package, a public terminal its own list."""
    out = []
    for comp, t in sorted((edits.get('texts') or {}).items()):
        if comp in (edits.get('deleted') or []) or not (t.get('emails') or t.get('bulletins')):
            continue
        out.append('UC_PROP %s TextPackage %s' % (comp, PACKAGE))
        if t.get('bulletins'):
            out.append('UC_PROP %s bulletinTag %s' % (comp, bulletin_tag(map_name, comp)))
    return out


def bulletin_tag(map_name, comp):
    return short_name('UCBulls_', map_name, comp)


def report(edits):
    out = []
    for comp, t in sorted((edits.get('texts') or {}).items()):
        n, b = len(t.get('emails') or []), len(t.get('bulletins') or [])
        if n or b:
            out.append('  EDIT texts of %s: %d email(s), %d bulletin(s)' % (comp, n, b))
    return out
