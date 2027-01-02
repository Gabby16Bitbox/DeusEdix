"""What is left when DeusEdix closes by itself: one text file the player can read, and send if they want to.

While it is open, DeusEdix keeps a small file in logs\\sessions (begin): how far its start got, the last things it was
asked, the memory in use. A run that ends as it should deletes it (Session.close). One found at the next start, its
process gone, ended by itself: review() asks Windows what it wrote down about it (a crash, an antivirus, the graphics
driver, a shutdown), says the likely reason in one sentence and writes the report with the last lines of the logs.

The reports stay in %LOCALAPPDATA%\\DeusEdix\\problem reports, so that uninstalling or changing version keeps them.
Nothing is ever sent anywhere, and the player's name is taken out of the paths: a report is often put on a public page.

Only the standard library, and nothing of the editor's: the launcher loads this before everything else. On other systems
than Windows it keeps the sessions and the logs, without Windows' own records.
"""
import collections
import ctypes
import json
import os
import platform
import re
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

WINDOWS = sys.platform == 'win32'
BEAT = 10                       # seconds between two signs of life
KEEP = 10                       # reports kept
ENV = 'DEUSEDIX_SESSION_FILE'   # the app's session file, for the project it opens (another process)
OPENED = 'editor opened'        # the launcher's line once the editor is on screen

CURRENT = None                  # this process's Session
_review = dict(state='idle')


def reports_folder():
    own = os.environ.get('DEUSEDIX_REPORTS')
    return Path(own) if own else Path(os.environ.get('LOCALAPPDATA') or Path.home() / '.local' / 'share') / 'DeusEdix' / 'problem reports'


# ---------------------------------------------------------------- processes
if WINDOWS:
    from ctypes import wintypes
    _k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    _k32.OpenProcess.restype = wintypes.HANDLE
    _k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    _k32.CloseHandle.argtypes = [wintypes.HANDLE]
    _k32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    _k32.WaitForSingleObject.restype = wintypes.DWORD
    _k32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    _k32.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
    _k32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    _k32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    QUERY, SYNCHRONIZE, FOREVER = 0x1000, 0x100000, 0xFFFFFFFF

    class _Entry(ctypes.Structure):
        _fields_ = [('dwSize', wintypes.DWORD), ('cntUsage', wintypes.DWORD), ('pid', wintypes.DWORD),
                    ('heap', ctypes.c_size_t), ('module', wintypes.DWORD), ('threads', wintypes.DWORD),
                    ('parent', wintypes.DWORD), ('priority', wintypes.LONG), ('flags', wintypes.DWORD),
                    ('exe', wintypes.WCHAR * 260)]

    class _Counters(ctypes.Structure):
        _fields_ = [('cb', wintypes.DWORD), ('faults', wintypes.DWORD)] + [
            (name, ctypes.c_size_t) for name in ('peak_set', 'set', 'qpp', 'qp', 'qnpp', 'qnp', 'page', 'peak_page', 'private')]

    class _Memory(ctypes.Structure):
        _fields_ = [('length', wintypes.DWORD), ('load', wintypes.DWORD)] + [
            (name, ctypes.c_ulonglong) for name in ('total', 'free', 'total_page', 'free_page', 'total_virtual', 'free_virtual', 'ext')]

    _k32.Process32FirstW.argtypes = _k32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(_Entry)]
    _k32.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(_Counters), wintypes.DWORD]
    _k32.GlobalMemoryStatusEx.argtypes = [ctypes.POINTER(_Memory)]


def born(pid):
    """When the process with this number started (a number that tells it from a later one with the same pid), or 0
    when there is none any more."""
    if not WINDOWS:
        try:
            os.kill(pid, 0)
            return 1
        except OSError:
            return 0
    handle = _k32.OpenProcess(QUERY | SYNCHRONIZE, False, pid)
    if not handle:
        return 0
    try:
        if _k32.WaitForSingleObject(handle, 0) == 0:          # ended, its number still held by someone
            return 0
        made, *rest = (wintypes.FILETIME() for _ in range(4))
        if not _k32.GetProcessTimes(handle, made, *rest):
            return 1
        return made.dwHighDateTime << 32 | made.dwLowDateTime
    finally:
        _k32.CloseHandle(handle)


def memory(pid):
    """Megabytes: this program, the programs of its window (WebView2, which draws the editor) and what is left."""
    if not WINDOWS:
        return {}
    status = _Memory(length=ctypes.sizeof(_Memory))
    _k32.GlobalMemoryStatusEx(status)
    out = dict(free=status.free >> 20, total=status.total >> 20, commit_free=status.free_page >> 20, app=0, window=0)
    snapshot = _k32.CreateToolhelp32Snapshot(2, 0)
    entry, children, names = _Entry(dwSize=ctypes.sizeof(_Entry)), collections.defaultdict(list), {}
    more = _k32.Process32FirstW(snapshot, entry)
    while more:
        children[entry.parent].append(entry.pid)
        names[entry.pid] = entry.exe.lower()
        more = _k32.Process32NextW(snapshot, entry)
    _k32.CloseHandle(snapshot)
    todo, seen = [pid], set()
    while todo:
        one = todo.pop()
        if one in seen:
            continue
        seen.add(one)
        todo += children.get(one, ())
        handle = _k32.OpenProcess(QUERY, False, one)
        if handle:
            counters = _Counters(cb=ctypes.sizeof(_Counters))
            if _k32.K32GetProcessMemoryInfo(handle, counters, counters.cb):
                out['window' if 'webview' in names.get(one, '') else 'app'] += counters.private >> 20
            _k32.CloseHandle(handle)
    return out


# ---------------------------------------------------------------- a run, while it lasts
class Session:
    def __init__(self, file, role, version, log=None):
        self.file, self._lock, self._over = Path(file), threading.Lock(), threading.Event()
        self._did = collections.deque(maxlen=12)
        self.data = dict(pid=os.getpid(), born=born(os.getpid()), role=role, version=version, started=time.time(),
                         stage='starting', log=str(log or ''))

    def start(self):
        self.write()
        threading.Thread(target=self._live, name='session', daemon=True).start()
        return self

    def _live(self):
        while not self._over.wait(BEAT):
            self.write()

    def write(self):
        with self._lock:
            if self._over.is_set():
                return
            try:
                self.data.update(seen=time.time(), memory=memory(self.data['pid']), did=list(self._did))
                part = self.file.with_suffix('.part')
                part.write_text(json.dumps(self.data), encoding='utf-8')
                os.replace(part, self.file)
            except OSError:                        # a full disk, an antivirus holding the file: the next sign of life
                pass

    def stage(self, text):
        """How far it got: every line of the launcher's log."""
        self.data['stage'] = str(text)[:300]
        if str(text).startswith(OPENED):
            self.data['opened'] = True
        self.write()

    def did(self, what):
        """What it was asked last. Written with the next sign of life, or at once when it may not see one."""
        now = time.time()
        if self._did and self._did[-1][1] == what and now - self._did[-1][0] < 30:
            self._did[-1] = (now, what)
            return
        self._did.append((now, what))
        self.write()

    def expected(self, why):
        """It may be closed from outside now: an update."""
        self.data['expected'] = why
        self.write()

    def close(self):
        with self._lock:
            self._over.set()
            # (the app's own: also what a project it had to end left there)
            for file in (self.file, self.file.with_suffix('.part'), *self.file.parent.glob(self.file.stem + '.project-*'), self.file.with_suffix('.exit')):
                try:
                    file.unlink(missing_ok=True)
                except OSError:
                    pass


def begin(logs, version):
    """The program starts: its session, kept until close()."""
    global CURRENT
    folder = Path(logs) / 'sessions'
    folder.mkdir(parents=True, exist_ok=True)
    CURRENT = Session(folder / ('%d-%d.json' % (os.getpid(), time.time())), 'app', version).start()
    os.environ[ENV] = str(CURRENT.file)
    return CURRENT


def join(log):
    """The project open in DeusEdix (a process of its own) keeps a session next to the app's, and sees how the app ends:
    Windows gives the exit code of a program only to who was watching it."""
    global CURRENT
    app = os.environ.get(ENV)
    if not app or not Path(app).is_file():
        return None
    app = Path(app)
    try:
        about = json.loads(app.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        about = {}
    CURRENT = Session(app.with_name('%s.project-%d.json' % (app.stem, os.getpid())), 'project', about.get('version', ''), log).start()
    if WINDOWS and about.get('pid'):
        handle = _k32.OpenProcess(QUERY | SYNCHRONIZE, False, about['pid'])
        if handle:
            threading.Thread(target=_see_end, args=(handle, app), name='session-app', daemon=True).start()
    return CURRENT


def _see_end(handle, app):
    _k32.WaitForSingleObject(handle, FOREVER)
    code = wintypes.DWORD()
    _k32.GetExitCodeProcess(handle, code)
    _k32.CloseHandle(handle)
    if app.is_file():                                          # it did not close as it should
        app.with_name(app.stem + '.exit').write_text(json.dumps(dict(code=code.value, at=time.time())), encoding='utf-8')


def _logs(given):
    """The app's logs folder: where its session is, when there is one."""
    return CURRENT.file.parents[1] if CURRENT else Path(given)


# what a report does not tell: the page asking how something goes, the assistant's answers, the page's own lines
UNTOLD = re.compile(r'/api/(agent/|client_report|app/problem|project/preferences|.*(status|poll|progress))')


def asked(path):
    """A request that changes something: by its address only, nothing of what it carries."""
    if CURRENT and not UNTOLD.match(path):
        CURRENT.did(path)


def did(what):
    if CURRENT:
        CURRENT.did(what)


# ---------------------------------------------------------------- runs that ended by themselves
def _take(file):
    try:
        data = json.loads(file.read_text(encoding='utf-8'))
    except (OSError, ValueError):                              # cut short by a power cut
        data = None
    try:
        when = file.stat().st_mtime
        file.unlink()
    except OSError:                                            # another DeusEdix took it
        return None
    return data if isinstance(data, dict) else dict(started=when, seen=when, stage='unknown')


def unfinished(logs):
    """The runs that ended without closing, newest first, and their files taken away."""
    folder, out = Path(logs) / 'sessions', []
    for file in sorted(folder.glob('*.json')):
        name = re.fullmatch(r'(\d+)-(\d+)', file.stem)
        if not name or (CURRENT and file == CURRENT.file):
            continue
        try:
            known = json.loads(file.read_text(encoding='utf-8')).get('born')
        except (OSError, ValueError, AttributeError):
            known = None
        alive = born(int(name[1]))
        if alive and (known is None or known == alive):
            continue
        run = _take(file)
        if run is None:
            continue
        run['projects'] = [p for p in (_take(f) for f in folder.glob(file.stem + '.project-*.json')) if p]
        ended = folder / (file.stem + '.exit')
        if ended.is_file():
            run['exit'] = _take(ended)
        out.append(run)
    return sorted(out, key=lambda run: run.get('started') or 0, reverse=True)


# ---------------------------------------------------------------- what Windows wrote down
DEFENDER, INTEGRITY = 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-CodeIntegrity/Operational'
ASKED = {'Application': 'Provider[@Name="Application Error" or @Name="Application Hang" or @Name=".NET Runtime" or @Name="Windows Error Reporting"]',
         'System': '(Provider[@Name="Display" or @Name="nvlddmkm" or @Name="amdwddmg" or @Name="amdkmdag" or @Name="igfx" or '
                   '@Name="Microsoft-Windows-Resource-Exhaustion-Detector"] or EventID=41 or EventID=6008 or EventID=6006 or EventID=1074)',
         DEFENDER: '(EventID=1006 or EventID=1007 or EventID=1116 or EventID=1117 or EventID=1121 or EventID=1123 or EventID=1127 or EventID=1160)',
         INTEGRITY: '(EventID=3033 or EventID=3077 or EventID=3118)'}
GRAPHICS = ('Display', 'nvlddmkm', 'amdwddmg', 'amdkmdag', 'igfx')
POWER = {('Microsoft-Windows-Kernel-Power', 41): 'power', ('EventLog', 6008): 'power', ('EventLog', 6006): 'shutdown', ('User32', 1074): 'shutdown'}


def _utc(when):
    return datetime.fromtimestamp(when, timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')


def parse_events(text, log=''):
    """wevtutil's XML: [{log, source, id, at, text}]."""
    out = []
    for one in re.findall(r'<Event .*?</Event>', text, re.S):
        try:
            root = ET.fromstring(re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', ' ', one))
        except ET.ParseError:
            continue
        name = lambda tag: tag.rsplit('}', 1)[-1]
        found = {name(node.tag): node for node in root.iter()}
        at = found['TimeCreated'].get('SystemTime', '') if 'TimeCreated' in found else ''
        try:
            at = datetime.fromisoformat(re.sub(r'\.(\d{6})\d*Z$', r'.\1+00:00', at).replace('Z', '+00:00')).timestamp()
        except ValueError:
            at = 0
        data = [(node.get('Name') or '', ' '.join((node.text or '').split())) for node in root.iter() if name(node.tag) == 'Data']
        out.append(dict(log=log, source=found['Provider'].get('Name', '') if 'Provider' in found else '',
                        id=int(found['EventID'].text or 0) if 'EventID' in found else 0, at=at,
                        text='; '.join('%s=%s' % (k, v) if k else v for k, v in data if v)[:1500], data=[v for _k, v in data]))
    return out


def windows_events(start, end):
    """What Windows recorded between the two times about DeusEdix, its window, the graphics driver, the memory and the PC."""
    if not WINDOWS:
        return []
    tool, out = Path(os.environ.get('SystemRoot', r'C:\Windows')) / 'System32' / 'wevtutil.exe', []
    for log, asked in ASKED.items():
        query = '*[System[%s and TimeCreated[@SystemTime>="%s" and @SystemTime<="%s"]]]' % (asked, _utc(start), _utc(end))
        try:
            r = subprocess.run([str(tool), 'qe', log, '/q:' + query, '/f:xml', '/rd:true', '/c:60'], capture_output=True,
                               timeout=20, stdin=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
        except (OSError, subprocess.SubprocessError):
            continue
        try:
            text = r.stdout.decode('utf-8')
        except UnicodeDecodeError:
            text = r.stdout.decode('mbcs', 'replace')
        out += parse_events(text, log)
    return [e for e in out if about_us(e)]


def about_us(event):
    """Other programs' crashes are nobody's business here."""
    if event['log'] == 'System':
        return True
    text = event['text'].lower()
    return 'deusedix' in text or (event['log'] == 'Application' and 'msedgewebview2' in text)


CODES = {0xC0000005: 'it read or wrote memory that was not its own', 0xC0000409: 'a library stopped it after an internal error',
         0xC00000FD: 'its stack overflowed', 0xC0000374: 'its memory was damaged', 0xC0000017: 'there was no memory left',
         0xE0434352: 'an error in .NET, which draws the window', 0xC0000135: 'a Windows library is missing',
         0xC0000142: 'a Windows library could not start', 0xC000013A: 'it was closed with its console'}


def code_text(code):
    known = CODES.get(code)
    return ('0x%08X' % code if code > 0xFFFF else str(code)) + (' (%s)' % known if known else '')


def event_pid(event):
    """The process a crash or a hang was of, or None when Windows does not say."""
    named = re.search(r'\bProcessId=(0x[0-9a-fA-F]+|\d+)', event['text'])
    place = {'Application Error': 8, 'Application Hang': 2}.get(event['source'])
    value = named[1] if named else event['data'][place] if place and len(event['data']) > place else ''
    if not re.fullmatch(r'(0x)?[0-9a-fA-F]{1,8}', value):
        return None
    return int(value) if named and value.isdigit() else int(value, 16)


def _ours(run, events):
    """Without the crashes of another DeusEdix open at the same time."""
    pids = {run.get('pid'), *(p.get('pid') for p in run.get('projects') or [])} - {None}
    others = [e for e in events if pids and event_pid(e) not in pids | {None}]
    return [e for e in events if e not in others and not (      # .NET says no number: its crash is in both records
        e['source'] == '.NET Runtime' and any(abs(e['at'] - o['at']) < 5 for o in others))]


def verdict(run, events, engine=''):
    """(cause, one sentence): the likely reason a run ended by itself. cause 'quiet' is no problem of DeusEdix's."""
    seen, started = run.get('seen') or 0, run.get('started') or 0
    if run.get('expected'):
        return 'quiet', 'It was being updated.'
    around = [e for e in _ours(run, events) if started - 5 <= e['at'] <= seen + 90]
    text = lambda e: e['text'].lower()
    for e in around:
        if e['log'] in (DEFENDER, INTEGRITY):
            return 'antivirus', '%s stopped it.' % ('Windows Defender' if e['log'] == DEFENDER else 'Windows (Smart App Control or a security policy)')
    for e in around:
        if e['source'] == 'Application Error' and 'deusedix' in text(e):
            data = e['data'] + [''] * 8
            code = int(data[6], 16) if re.fullmatch(r'(0x)?[0-9a-fA-F]{1,8}', data[6]) else 0
            return 'crash', 'It crashed in %s%s.' % (data[3] or 'an unknown part', ', code ' + code_text(code) if code else '')
    for e in around:
        if e['source'] == '.NET Runtime' and 'deusedix' in text(e):
            return 'crash', 'It crashed in .NET, which draws the window.'
    for e in around:
        if e['source'] == 'Application Hang' and 'deusedix' in text(e):
            return 'hang', 'It stopped answering and was closed.'
    for e in around:
        if e['source'] in GRAPHICS and e['at'] >= seen - 180:
            return 'graphics', 'The graphics driver stopped and started again at that moment.'
    # a PC switched off says so when it is on again; a shutdown says so at once
    power = [e for e in events if (e['source'], e['id']) in POWER and e['at'] >= seen - 60]
    if power:
        first = min(power, key=lambda e: e['at'])
        if POWER[first['source'], first['id']] == 'shutdown' and first['at'] <= seen + 300:
            return 'quiet', 'Windows was shut down or restarted while it was open.'
        if POWER[first['source'], first['id']] == 'power':
            return 'power', 'The PC was switched off or restarted without shutting down.'
    for e in around:
        if e['source'] == 'Microsoft-Windows-Resource-Exhaustion-Detector':
            return 'memory', 'The PC had run out of memory.'
    mem = run.get('memory') or {}
    if mem and min(mem.get('free', 9999), mem.get('commit_free', 9999)) < 400:
        return 'memory', 'The PC had almost no memory left (%d MB).' % min(mem['free'], mem['commit_free'])
    if engine:
        return 'engine', 'The window of DeusEdix (Microsoft Edge WebView2) stopped: %s.' % engine
    code = (run.get('exit') or {}).get('code')
    if code and code > 0xFFFF:
        return 'crash', 'It crashed, code %s.' % code_text(code)
    where = '' if run.get('opened') else ' It had not finished starting: the last thing it did was "%s".' % run.get('stage', '')
    return 'outside', ('Windows recorded no crash, so another program probably closed it: an antivirus, or Task Manager%s.%s'
                       % (' (exit code %s)' % code_text(code) if code is not None else '', where))


# ---------------------------------------------------------------- the report
def redact(text):
    """The player's and the PC's names out of it."""
    home = os.environ.get('USERPROFILE') or str(Path.home())
    for form in (home.replace('\\', '\\\\'), home, home.replace('\\', '/')):
        text = re.sub(re.escape(form), lambda m: '%USERPROFILE%', text, flags=re.I)
    for name, shown in ((os.environ.get('USERNAME') or Path(home).name, '<user>'), (os.environ.get('COMPUTERNAME'), '<pc>')):
        if name and len(name) > 2:
            text = re.sub(r'(?<!\w)%s(?!\w)' % re.escape(name), lambda m: shown, text, flags=re.I)
    return text


def tail(file, lines):
    try:
        with open(file, 'rb') as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 200000))
            return '\n'.join(f.read().decode('utf-8', 'replace').splitlines()[-lines:])
    except OSError:
        return '(no such file)'


def computer():
    """The lines about the PC: what a crash often depends on."""
    out = ['Windows: %s' % platform.version()] if WINDOWS else ['System: %s' % platform.platform()]
    if not WINDOWS:
        return out
    ask = ("$ErrorActionPreference='SilentlyContinue';(Get-CimInstance Win32_OperatingSystem).Caption;"
           "'Processor: '+(Get-CimInstance Win32_Processor|Select-Object -First 1).Name.Trim();"
           "Get-CimInstance Win32_VideoController|ForEach-Object{'Graphics: '+$_.Name+', driver '+$_.DriverVersion};"
           "Get-CimInstance -Namespace root/SecurityCenter2 AntiVirusProduct|ForEach-Object{'Antivirus: '+$_.displayName}")
    try:
        r = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command', ask], capture_output=True, timeout=25,
                           stdin=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
        out += [line.strip() for line in r.stdout.decode('mbcs', 'replace').splitlines() if line.strip()]
    except (OSError, subprocess.SubprocessError):
        out.append('(the processor, graphics card and antivirus could not be asked)')
    return list(dict.fromkeys(out)) + ['Memory: %d MB, %d MB free now' % (lambda m: (m['total'], m['free']))(memory(os.getpid()))]


def _when(at, form='%Y-%m-%d %H:%M:%S'):
    return time.strftime(form, time.localtime(at)) if at else '?'


def _memory_text(mem):
    return ('DeusEdix %(app)d MB, its window %(window)d MB, free %(free)d MB of %(total)d' % mem) if mem and 'app' in mem else 'not known'


def describe(run):
    started, seen = run.get('started') or 0, run.get('seen') or 0
    lines = ['Version: %s' % (run.get('version') or '?'), 'Started: %s' % _when(started),
             'Last sign of life: %s (%s after the start)' % (_when(seen), '%d min %d s' % divmod(max(0, int(seen - started)), 60)),
             'It had got to: %s' % run.get('stage', '?'), 'Memory then: %s' % _memory_text(run.get('memory'))]
    if run.get('exit'):
        lines.append('Exit code: %s at %s' % (code_text(run['exit'].get('code') or 0), _when(run['exit'].get('at'))))
    for project in run.get('projects') or []:
        lines += ['', 'The project open in it: last sign of life %s, memory: %s' % (_when(project.get('seen')), _memory_text(project.get('memory')))]
        lines += ['    %s  %s' % (_when(at, '%H:%M:%S'), what) for at, what in project.get('did') or []]
    return lines


def write_report(logs, runs, sentence, events, title='DeusEdix closed by itself'):
    """The report's file. runs: the newest first (the others, when it would not start again, in a line each)."""
    logs, run = Path(logs), runs[0]
    parts = [title.upper(), '', sentence, '',
             'This file was made on your PC and has not been sent to anyone. Read it before you share it: names of your projects',
             'and maps may be in it.', '', '--- this run', *describe(run)]
    if len(runs) > 1:
        parts += ['', '--- other runs that ended by themselves'] + [
            '%s  lasted %d s, got to: %s' % (_when(r.get('started')), max(0, (r.get('seen') or 0) - (r.get('started') or 0)), r.get('stage', '?'))
            for r in runs[1:12]]
    parts += ['', '--- the PC', *computer(), '', '--- what Windows recorded about it']
    parts += ['%s  %s %s: %s' % (_when(e['at']), e['source'], e['id'], e['text']) for e in sorted(events, key=lambda e: e['at'])[-25:]] or ['nothing']
    files = [(logs / 'launcher.log', 70), (logs / 'editor.log', 70)]
    project = next((p.get('log') for p in run.get('projects') or [] if p.get('log')), None)
    if project:
        files.append((Path(project), 90))
    for file, lines in files:
        parts += ['', '--- %s, last lines' % file.name, tail(file, lines)]
    folder = reports_folder()
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / ('DeusEdix problem %s.txt' % time.strftime('%Y-%m-%d %H%M%S'))
    target.write_text(redact('\n'.join(parts)) + '\n', encoding='utf-8-sig')
    for old in sorted(folder.glob('DeusEdix problem ????-??-?? ??????.txt'))[:-KEEP]:
        try:
            old.unlink()
        except OSError:
            pass
    return target


def _engine(logs, run):
    """What the launcher's log says of the window's engine in that run ('the browser stopped ...')."""
    found = ''
    for line in tail(Path(logs) / 'launcher.log', 400).splitlines():
        m = re.match(r'(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) window engine: (the (?:browser|page|graphics) stopped.*)', line)
        if m and (run.get('started') or 0) - 2 <= time.mktime(time.strptime(m[1], '%Y-%m-%d %H:%M:%S')) <= (run.get('seen') or 0) + 30:
            found = m[2].strip()
    return found


def _remember(**what):
    folder = reports_folder()
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'last.json').write_text(json.dumps(what), encoding='utf-8')


def study(logs, runs):
    """(cause, sentence, file) of the newest of these runs, its report written unless it is nobody's fault."""
    run = runs[0]
    events = windows_events((run.get('started') or 0) - 5, time.time())
    cause, sentence = verdict(run, events, _engine(logs, run))
    if cause == 'quiet':
        return cause, sentence, None
    limit = (run.get('seen') or 0) + 90
    events = [e for e in events if e['at'] <= limit or (e['source'], e['id']) in POWER]
    return cause, sentence, write_report(logs, runs, sentence, events)


def review(logs):
    """At the start: did the last run end by itself? The report, for the Projects page to offer (latest)."""
    _review.update(state='working')
    try:
        runs = unfinished(logs)
        if runs:
            cause, sentence, file = study(logs, runs)
            if file:
                _remember(file=file.name, cause=cause, sentence=sentence, at=runs[0].get('seen'), seen=False)
            return cause, sentence
    finally:
        _review.update(state='done')
    return None


def review_later(logs, say=lambda *a: None):
    def work():
        try:
            found = review(logs)
            if found:
                say('the last run ended by itself:', *found)
        except Exception as exc:                               # a report that cannot be made never stops a start
            say('no report of the last run:', repr(exc))
    _review.update(state='working')
    threading.Thread(target=work, name='review', daemon=True).start()


def project_died(logs, code, log):
    """The project open in DeusEdix stopped, DeusEdix did not: its report at once."""
    app = CURRENT
    if not app:
        return None
    runs = [r for r in (_take(f) for f in app.file.parent.glob(app.file.stem + '.project-*.json')) if r and not born(r.get('pid') or 0)]
    run = dict((runs or [dict(started=app.data['started'], seen=time.time())])[0], stage='a project was open', opened=True,
               exit=dict(code=code & 0xFFFFFFFF, at=time.time()))
    run['projects'] = [dict(run, log=str(log))]
    events = windows_events((run.get('seen') or time.time()) - 60, time.time())
    cause, sentence = verdict(run, events)
    sentence = 'The part of DeusEdix that works on the open project stopped. ' + sentence
    file = write_report(_logs(logs), [run], sentence, events, 'A project stopped by itself')
    _remember(file=file.name, cause=cause, sentence=sentence, at=run.get('seen'), seen=False)
    return file


# ---------------------------------------------------------------- what the editor asks (Help > Problem report..., the Projects page)
def latest():
    """{state: working | done, report: {file, sentence, when, seen, text} or None}"""
    out = dict(state=_review['state'], report=None)
    try:
        last = json.loads((reports_folder() / 'last.json').read_text(encoding='utf-8'))
        file = reports_folder() / Path(last['file']).name
        out['report'] = dict(file=file.name, sentence=str(last.get('sentence', '')), seen=bool(last.get('seen')), when=_when(last.get('at')),
                             text=file.read_text(encoding='utf-8-sig'))
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return out


def seen():
    try:
        file = reports_folder() / 'last.json'
        file.write_text(json.dumps(dict(json.loads(file.read_text(encoding='utf-8')), seen=True)), encoding='utf-8')
    except (OSError, ValueError):
        pass
    return dict(ok=True)


def make(logs, version='', log=None):
    """A report now, for a problem that did not close DeusEdix."""
    data = dict(CURRENT.data, did=list(CURRENT._did)) if CURRENT else dict(version=version, started=time.time(), stage='open')
    data.update(seen=time.time(), memory=memory(data.get('pid') or os.getpid()))
    data['projects'] = [dict(data, log=str(log))] if log else []
    events = windows_events(time.time() - 24 * 3600, time.time())
    events = [e for e in events if e['log'] != 'System' or e['source'] in GRAPHICS]
    sentence = 'Made from Help > Problem report, with DeusEdix open.'
    file = write_report(_logs(logs), [data], sentence, events, 'DeusEdix problem report')
    _remember(file=file.name, cause='asked', sentence=sentence, at=time.time(), seen=True)
    return latest()


def reveal():
    """The report's folder, with the last one selected."""
    last = latest()['report']
    folder = reports_folder()
    folder.mkdir(parents=True, exist_ok=True)
    if WINDOWS:
        target = folder / last['file'] if last else folder
        subprocess.Popen('explorer.exe %s"%s"' % ('/select,' if last else '', target))
    return dict(ok=True, folder=redact(str(folder)))


def from_outside(logs, code=None, began=None, say=print):
    """deusedix-cli --problem-report: after a DeusEdix that did not start (problem-report.cmd saw it end). Without even a
    session of it, it was stopped before its first line."""
    runs = unfinished(logs)
    now = time.time()
    if not runs or (began and (runs[0].get('started') or 0) < began - 5):
        runs.insert(0, dict(started=began or now - 120, seen=now, stage='nothing: not even the first line of its log' if code else 'closed as it should'))
    if code is not None:
        runs[0].setdefault('exit', dict(code=code & 0xFFFFFFFF, at=now))
    events = windows_events((runs[0].get('started') or now) - 24 * 3600 * (began is None) - 5, now)
    cause, sentence = ('asked', 'DeusEdix started and was closed as it should.') if code == 0 and 'closed' in runs[0]['stage'] else \
        verdict(runs[0], events, _engine(logs, runs[0]))
    file = write_report(logs, runs, sentence, events, 'DeusEdix problem report')
    _remember(file=file.name, cause=cause, sentence=sentence, at=now, seen=True)
    say(sentence)
    say(str(file))
    return file
