"""Browser-only DeusEdix backend, run by deusedix-cli.exe --run under Wine.

Uses the existing launcher/server, without importing pywebview, pythonnet or clr.
Linux opens the URL itself; no Wine browser association or Mono is required.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import traceback
import urllib.request


def write_state(path, session, state, **details):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    temporary=path.with_suffix('.tmp')
    temporary.write_text(json.dumps(dict(session=session,state=state,pid=os.getpid(),**details)),encoding='utf-8')
    temporary.replace(path)


def stopped(path, session):
    try:return json.loads(Path(path).read_text('utf-8')).get('session')==session
    except (OSError,ValueError,AttributeError):return False


def launcher():
    path=Path(__file__).with_name('windows_launcher.py')
    spec=importlib.util.spec_from_file_location('deusedix_browser_launcher',path)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module


def serve(args):
    app=launcher()
    # Also makes the unfrozen development smoke test use a private package.
    app.APP=Path(__file__).resolve().parents[1]
    app.KIT=app.APP/'tools/mapkit';app.CONFIG=app.APP/'deusedix.json';app.LOGS=app.APP/'logs'
    app._paths()
    if args.probe:
        return dict(state='probe',version=app.VERSION,python=sys.version,window_libraries_loaded=any(n in sys.modules for n in ('clr','pythonnet','webview')))
    if args.game:
        game=Path(args.game)
        missing=app._check(game)
        if missing:raise ValueError('Not a Deus Ex folder: '+str(game)+'. Select the folder containing System/DeusEx.exe and System/Editor.dll.')
        app._write_config(game)
    game,missing=app._game()
    if missing:raise ValueError('Deus Ex could not be found. Configure --game with its folder in this bottle/prefix (the folder containing System/DeusEx.exe).')
    os.environ['DEUSEDIX_BROWSER_MODE']='1'
    url=app._serve()
    # _serve starts a thread; do not announce readiness on a mere open socket.
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline=time.monotonic()+20
    while True:
        try:
            with opener.open(url,timeout=2) as response:
                if response.status!=200 or b'DeusEdix' not in response.read(512000):raise RuntimeError('The editor home did not answer correctly.')
            break
        except Exception:
            if time.monotonic()>deadline:raise RuntimeError('The editor server did not start. See logs/linux-backend.log.')
            time.sleep(.25)
    import browser_session
    write_state(args.status,args.session,'ready',url=url,version=app.VERSION,game=str(game),window_libraries_loaded=any(n in sys.modules for n in ('clr','pythonnet','webview')))
    seen=False;empty_since=None;started=time.monotonic()
    try:
        while not stopped(args.stop,args.session):
            now=time.monotonic()
            if browser_session.open_pages():seen=True;empty_since=None
            elif seen:
                empty_since=empty_since if empty_since is not None else now
                if now-empty_since>=browser_session.GRACE:break
            elif now-started>args.wait:
                raise RuntimeError('No browser connected. Open '+url+' in the Linux browser, then try again.')
            time.sleep(.5)
    finally:
        write_state(args.status,args.session,'closing',url=url)
        # Never terminate Wine globally: a game/build in the bottle may still be
        # running. Retire only this editor's workers through its normal shutdown.
        while True:
            try:app._shutdown_projects();break
            except Exception as exc:app.trace('Linux browser shutdown waiting:',exc);time.sleep(1)
    return dict(state='closed',url=url)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--session',required=True)
    parser.add_argument('--status',required=True,type=Path)
    parser.add_argument('--stop',required=True,type=Path)
    parser.add_argument('--game')
    parser.add_argument('--probe',action='store_true')
    parser.add_argument('--wait',type=float,default=180)
    args=parser.parse_args()
    if not re.fullmatch('[0-9a-f]{32}',args.session):parser.error('Invalid session identifier.')
    # its own log from here on: the pipe it was started with closes with the terminal,
    # and a print that fails then must not keep the projects' servers from closing
    log=args.status.resolve().parents[1]/'logs/linux-backend.log'
    log.parent.mkdir(parents=True,exist_ok=True)
    sys.stdout=sys.stderr=log.open('a',encoding='utf-8',buffering=1)
    write_state(args.status,args.session,'starting')
    try:
        result=serve(args);state=result.pop('state')
        write_state(args.status,args.session,state,**result)
        return 0
    except Exception as exc:
        traceback.print_exc()
        write_state(args.status,args.session,'error',error=str(exc))
        return 1


if __name__=='__main__':raise SystemExit(main())
