"""The report of a run that ended by itself (crash_report.py): sessions of real processes, Windows' records as the
likely reason, the player's name out of the file."""
import json
import os
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path
from unittest import mock

KIT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(KIT), str(KIT / 'editor')]
import crash_report as report  # noqa: E402

NOW = 1_800_000_000
RUN = dict(started=NOW - 120, seen=NOW, stage='page ready', version='1.2.3')
CRASH = ("<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Application Error'/>"
         "<EventID Qualifiers='0'>1000</EventID><TimeCreated SystemTime='2027-01-15T08:00:03.1234567Z'/></System><EventData>"
         "<Data>DeusEdix.exe</Data><Data>1.2.3.0</Data><Data>0</Data><Data>nvwgf2umx.dll</Data><Data>32.0</Data><Data>0</Data>"
         "<Data>c0000005</Data><Data>0001</Data></EventData></Event>")


def event(source, id, at=NOW, text='DeusEdix.exe', log='Application', data=()):
    return dict(log=log, source=source, id=id, at=at, text=text, data=list(data))


class Verdict(unittest.TestCase):
    def test_windows_own_record_of_a_crash_is_read(self):
        events = report.parse_events(CRASH + '<Event x></Event>' + CRASH, 'Application')
        self.assertEqual((len(events), events[0]['source'], events[0]['id'], int(events[0]['at'])), (2, 'Application Error', 1000, NOW + 3))
        self.assertEqual(report.verdict(RUN, events), ('crash', 'It crashed in nvwgf2umx.dll, code 0xC0000005 (it read or wrote memory that was not its own).'))

    def test_the_causes(self):
        for cause, events in (('antivirus', [event('Defender', 1116, log=report.DEFENDER)]),
                              ('antivirus', [event('CodeIntegrity', 3077, log=report.INTEGRITY)]),
                              ('hang', [event('Application Hang', 1002)]),
                              ('crash', [event('.NET Runtime', 1026)]),
                              ('graphics', [event('nvlddmkm', 153, NOW - 20, log='System')]),
                              ('quiet', [event('User32', 1074, NOW + 5, log='System')]),
                              ('power', [event('Microsoft-Windows-Kernel-Power', 41, NOW + 9000, log='System')]),
                              ('memory', [event('Microsoft-Windows-Resource-Exhaustion-Detector', 2004, log='System')])):
            self.assertEqual(report.verdict(RUN, events)[0], cause, events)

    def test_the_crash_of_another_deusedix_is_not_this_runs(self):
        crash = lambda pid: event('Application Error', 1000, text='AppName=DeusEdix.exe; ProcessId=0x%x' % pid)
        old = event('Application Error', 1000, data=['DeusEdix.exe', '', '', 'x.dll', '', '', 'c0000005', '', '1f4'])     # Windows 10
        net = event('.NET Runtime', 1026)
        run = dict(RUN, pid=500, projects=[dict(pid=600)])
        self.assertEqual([report.verdict(run, e)[0] for e in ([crash(500)], [crash(600)], [old], [net], [crash(700), net], [crash(700)])],
                         ['crash', 'crash', 'crash', 'crash', 'outside', 'outside'])

    def test_a_shutdown_hours_later_is_not_the_reason(self):
        self.assertEqual(report.verdict(RUN, [event('User32', 1074, NOW + 7200, log='System')])[0], 'outside')

    def test_what_the_run_itself_knew(self):
        self.assertEqual(report.verdict(dict(RUN, memory=dict(free=90, commit_free=5000)), [])[0], 'memory')
        self.assertEqual(report.verdict(dict(RUN, expected='update'), [])[0], 'quiet')
        self.assertEqual(report.verdict(RUN, [], 'the browser stopped')[0], 'engine')
        self.assertEqual(report.verdict(dict(RUN, exit=dict(code=0xC0000409)), [])[0], 'crash')
        cause, sentence = report.verdict(dict(RUN, exit=dict(code=1)), [])
        self.assertEqual(cause, 'outside')
        self.assertIn('exit code 1', sentence)
        self.assertIn('page ready', sentence)                  # it had not finished starting
        self.assertNotIn('page ready', report.verdict(dict(RUN, opened=True), [])[1])

    def test_other_programs_are_left_out(self):
        self.assertFalse(report.about_us(event('Application Error', 1000, text='Other.exe')))
        self.assertTrue(report.about_us(event('Application Error', 1000, text='msedgewebview2.exe')))


class Copied(unittest.TestCase):
    def test_a_project_gets_the_module_its_server_loads(self):
        import projects
        self.assertIn('crash_report.py', projects.PYTHON)


class Files(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.logs, self.reports = Path(folder.name) / 'logs', Path(folder.name) / 'reports'
        for patch in (mock.patch.dict(os.environ, DEUSEDIX_REPORTS=str(self.reports)), mock.patch.object(report, 'CURRENT', None),
                      mock.patch.object(report, 'windows_events', lambda *a: []), mock.patch.object(report, 'computer', lambda: ['a PC'])):
            patch.start()
            self.addCleanup(patch.stop)
        os.environ.pop(report.ENV, None)

    def run_one(self, rest):
        """A real process that begins a run, then does the rest."""
        code = 'import os, sys, time\nsys.path.insert(0, %r)\nimport crash_report\nbox = crash_report.begin(%r, "1.2.3")\n' % (str(KIT), str(self.logs))
        return subprocess.Popen([sys.executable, '-c', code + textwrap.dedent(rest)], stdout=subprocess.PIPE, text=True)

    def until(self, ready):
        for _ in range(80):
            if ready():
                return
            time.sleep(.1)
        self.fail('it took too long')

    def sessions(self):
        return sorted(p.name for p in (self.logs / 'sessions').glob('*'))

    def test_a_run_that_closes_leaves_nothing(self):
        p = self.run_one('box.stage("editor opened")\nbox.close()\nos._exit(0)')
        p.communicate(timeout=20)
        self.assertEqual((self.sessions(), report.review(self.logs), report.latest()['report']), ([], None, None))

    def test_a_run_ended_from_outside_gets_a_report(self):
        p = self.run_one('box.stage("server on port 1")\nbox.did("/api/edits")\nprint("up", flush=True)\ntime.sleep(60)')
        p.stdout.readline()
        self.assertEqual(report.unfinished(self.logs), [])     # still open: another DeusEdix leaves it alone
        pid = int(self.sessions()[0].split('-')[0])
        p.kill()
        p.communicate()
        self.until(lambda: not report.born(pid))
        (self.logs / 'launcher.log').write_text('2027-01-01 10:00:00 server on port 1\n', encoding='utf-8')
        cause, _sentence = report.review(self.logs)
        found = report.latest()
        self.assertEqual((cause, found['state'], found['report']['seen'], self.sessions()), ('outside', 'done', False, []))
        for part in ('Version: 1.2.3', 'It had got to: server on port 1', 'a PC', '2027-01-01 10:00:00 server on port 1'):
            self.assertIn(part, found['report']['text'])
        report.seen()
        self.assertTrue(report.latest()['report']['seen'])
        self.assertIsNone(report.review(self.logs))            # said once

    @unittest.skipUnless(report.WINDOWS, 'the exit code of another process')
    def test_the_open_project_sees_how_the_program_ended(self):
        project = self.logs.parent / 'project.py'
        project.write_text('import sys, time\nsys.path.insert(0, %r)\nimport crash_report as c\nc.join("project.log")\n'
                           'c.did("/api/build_start")\nprint("up", flush=True)\ntime.sleep(3)\n' % str(KIT))
        p = self.run_one('''
            import subprocess
            subprocess.Popen([sys.executable, %r], stdout=subprocess.PIPE).stdout.readline()
            os._exit(7)''' % str(project))
        p.wait(timeout=20)
        self.until(lambda: any(name.endswith('.exit') for name in self.sessions()))
        run = report.unfinished(self.logs)[0]
        p.stdout.close()
        self.assertEqual((run['exit']['code'], run['projects'][0]['log'], run['projects'][0]['did'][0][1]), (7, 'project.log', '/api/build_start'))

    def test_a_project_that_stops_by_itself_is_said_at_once(self):
        import project_server
        box = report.begin(self.logs, '1.2.3')
        self.addCleanup(setattr, report, 'CURRENT', None)
        self.addCleanup(box.close)
        supervisor = project_server.Supervisor(lambda: False)
        for ending, expected in ((True, None), (False, 'exit code 3')):          # asked to close: nothing to say
            worker = dict(process=subprocess.Popen([sys.executable, '-c', 'raise SystemExit(3)']))
            if ending:
                worker['_ending'] = True
            with mock.patch.object(project_server.settings, 'APP_ROOT', self.logs.parent), mock.patch('builtins.print'):
                supervisor._watch(worker, self.logs / 'project-server.log')
            found = report.latest()['report']
            self.assertEqual(found and expected in found['text'] and found['seen'], None if ending else False)
        self.assertIn('works on the open project stopped', found['sentence'])

    def test_the_last_things_asked_are_kept_once_each(self):
        box = report.begin(self.logs, '1.2.3')
        self.addCleanup(setattr, report, 'CURRENT', None)
        self.addCleanup(box.close)
        for path in ('/api/edits', '/api/edits', '/api/build_status', '/api/client_report', '/api/build_start'):
            report.asked(path)
        self.assertEqual([what for _at, what in box._did], ['/api/edits', '/api/build_start'])

    def test_a_session_cut_short_by_a_power_cut_still_counts(self):
        (self.logs / 'sessions').mkdir(parents=True)
        (self.logs / 'sessions' / '999999-1.json').write_bytes(b'\0' * 200)
        self.assertEqual(report.unfinished(self.logs)[0]['stage'], 'unknown')

    def test_ten_reports_are_kept_and_the_players_own_files_too(self):
        self.reports.mkdir()
        (self.reports / 'my notes.txt').write_text('x')
        for i in range(14):
            (self.reports / ('DeusEdix problem 2026-01-%02d 101010.txt' % (i + 1))).write_text('x')
        report.write_report(self.logs, [RUN], 'x', [])
        self.assertEqual((len(list(self.reports.glob('DeusEdix problem *'))), (self.reports / 'my notes.txt').exists()), (report.KEEP, True))

    def test_no_names_in_the_report(self):
        with mock.patch.dict(os.environ, USERPROFILE='C:\\Users\\Ann.Lee', USERNAME='Ann.Lee', COMPUTERNAME='ANN-PC'):
            text = report.redact('C:\\Users\\ann.lee\\x C:/Users/Ann.Lee/y ' + json.dumps('C:\\Users\\Ann.Lee\\z') + ' by Ann.Lee on ann-pc')
        self.assertNotIn('ann', text.lower())
        self.assertIn('%USERPROFILE%\\x', text)


if __name__ == '__main__':
    unittest.main()
