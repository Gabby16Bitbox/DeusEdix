#!/usr/bin/env python3
"""DeusEdix Linux compatibility preview: native browser, Wine/Bottles backend.

Python 3.9+, standard library only. Configure once, then launch. No .NET,
Wine component installation, global Wine shutdown, or game setting edits here.
"""
import argparse
from contextlib import contextmanager
import json
import os
import posixpath
from pathlib import Path, PureWindowsPath
import re
import secrets
import shlex
import shutil
import signal
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit
import urllib.request
import webbrowser

APP=Path(__file__).resolve().parents[1]
CONFIG=APP/'linux/config.json'
STATUS=APP/'linux/session.json'
STOP=APP/'linux/stop.json'


def clean(value):
    if not isinstance(value,str) or not value or any(ord(c)<32 for c in value):raise ValueError('Paths and names must be nonempty and contain no control characters.')
    return value


def windows_path(value):
    value=clean(str(value))
    if re.match(r'^[A-Za-z]:[\\/]',value):return str(PureWindowsPath(value))
    # Wine and Bottles normally expose the host filesystem through Z:.
    # Keep arguments separate, including spaces, Unicode and shell characters.
    absolute=posixpath.normpath(value) if value.startswith('/') else str(Path(value).expanduser().resolve())
    return 'Z:'+absolute.replace('/','\\')


def read_json(path):
    try:
        value=json.loads(Path(path).read_text('utf-8'))
        return value if isinstance(value,dict) else {}
    except (OSError,ValueError):return {}


def write_json(path,value):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix('.tmp');temp.write_text(json.dumps(value,indent=2),encoding='utf-8');temp.replace(path)


def local_url(value):
    try:
        url=urlsplit(value)
        return url.scheme=='http' and url.hostname=='127.0.0.1' and url.username is None and url.password is None and url.path=='/' and not url.query and not url.fragment and 1024<=url.port<=65535
    except (ValueError,TypeError,AttributeError):return False


def healthy(url):
    if not local_url(url):return False
    try:
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url,timeout=2) as response:return response.status==200 and b'DeusEdix' in response.read(512000)
    except OSError:return False


# ---- Steam: the game's own Proton prefix, so that Steam's copy finds Steam
STEAM_FOLDERS=('~/.steam/steam','~/.local/share/Steam','~/.steam/debian-installation',
               '~/.var/app/com.valvesoftware.Steam/.local/share/Steam','~/.var/app/com.valvesoftware.Steam/data/Steam')
APPS=('6910','397550')  # Deus Ex: GOTY; Deus Ex: Revision (both install in common/Deus Ex)


def steam_roots():
    out=[]
    for folder in STEAM_FOLDERS:
        path=Path(folder).expanduser()
        if (path/'steamapps').is_dir() and all(path.resolve()!=other.resolve() for other in out):out.append(path)
    return out


def steam_libraries(root):
    out=[root]
    try:text=(root/'steamapps/libraryfolders.vdf').read_text('utf-8',errors='replace')
    except OSError:return out
    for value in re.findall(r'"path"\s+"([^"]+)"',text):
        path=Path(value.replace('\\\\','\\'))
        if path.is_dir() and all(path.resolve()!=other.resolve() for other in out):out.append(path)
    return out


def proton_of(data):
    """The Proton that Steam last ran this game with, from the prefix's own notes."""
    try:lines=(data/'config_info').read_text('utf-8',errors='replace').splitlines()
    except OSError:return None
    for line in lines:
        if not line.startswith('/'):continue
        for part in Path(line).parents:
            if (part/'proton').is_file():return part/'proton'
    return None


def find_steam():
    """Deus Ex as Steam for Linux installed it: its folder, its prefix and its Proton. A ValueError says what is missing."""
    roots=steam_roots()
    if not roots:raise ValueError('Steam was not found. For a GOG copy use --prefix (Wine) or --bottle (Bottles) with --game.')
    found=None
    for root in roots:
        for library in steam_libraries(root):
            game=library/'steamapps/common/Deus Ex'
            if not (game/'System/DeusEx.exe').is_file():continue
            found=found or game
            for app in APPS:
                data=library/'steamapps/compatdata'/app
                proton=proton_of(data) if (data/'pfx/drive_c').is_dir() else None
                if proton:return dict(mode='steam',steam=str(root),app=app,data=str(data),proton=str(proton),game=str(game))
    if found:raise ValueError('Deus Ex is installed in '+str(found)+' but has not run with Proton yet. Start it once from Steam, close it, then run install.sh again.')
    raise ValueError('Deus Ex is not installed in Steam for Linux. Install it and start it once, or use --prefix/--bottle with --game for a GOG copy.')


def runtime_command(config,args):
    exe=APP/'deusedix-cli.exe'
    if not exe.is_file():raise ValueError('The package is incomplete: deusedix-cli.exe is missing. Extract the entire ZIP first.')
    if config.get('mode')=='wine':
        prefix=Path(clean(config['prefix'])).expanduser().resolve()
        if not (prefix/'drive_c').is_dir():raise ValueError('Select an existing 64-bit Wine prefix used for Deus Ex. No new prefix was created.')
        wine=shutil.which(clean(config.get('wine','wine')))
        if not wine:raise ValueError('Wine was not found. Configure --wine with its executable, or use --bottle.')
        env=os.environ.copy();env['WINEPREFIX']=str(prefix)
        return [wine,str(exe),*args],env
    if config.get('mode')=='steam':
        proton,data=Path(clean(config['proton'])),Path(clean(config['data']))
        if not proton.is_file():raise ValueError('This Proton is no longer installed: '+str(proton)+'. Start Deus Ex once from Steam, then run install.sh again.')
        if not (data/'pfx/drive_c').is_dir():raise ValueError('The Proton prefix of Deus Ex is missing: '+str(data)+'. Start the game once from Steam.')
        env=os.environ.copy()
        env.update(STEAM_COMPAT_DATA_PATH=str(data),STEAM_COMPAT_CLIENT_INSTALL_PATH=clean(config['steam']),SteamAppId=config['app'],SteamGameId=config['app'])
        return [sys.executable,str(proton),'run',str(exe),*args],env
    if config.get('mode')!='bottles':raise ValueError('Run ./install.sh first.')
    bottle=clean(config['bottle'])
    if config.get('flatpak'):
        flatpak=shutil.which('flatpak')
        if not flatpak:raise ValueError('Flatpak was not found.')
        # Per-launch access to these selected folders; no persistent override
        # and no blanket home/host filesystem permission.
        folders=[str(APP)]
        game=config.get('game','')
        if game.startswith('/'):folders.append(posixpath.normpath(game))
        command=[flatpak,'run',*[('--filesystem='+str(p)) for p in dict.fromkeys(folders)],'--command=bottles-cli','com.usebottles.bottles']
    else:
        bottles=shutil.which('bottles-cli')
        if not bottles:raise ValueError('bottles-cli was not found. Use configure --flatpak for the Flatpak edition.')
        command=[bottles]
    # Bottles passes this string into a POSIX runner command. shlex quoting is
    # intentional here, rather than Windows list2cmdline or shell=True.
    return [*command,'run','-b',bottle,'-e',str(exe),'-a',shlex.join(args)],os.environ.copy()


def copy_output(stream,log):
    # Under Wine the frozen Python stops at once ("can't initialize sys standard
    # streams") when its output is a file. It gets a pipe, and this writes the log.
    for block in iter(lambda:stream.read1(65536),b''):log.write(block);log.flush()


def wait_closed(process,session,seconds=60):
    """Until the backend says it has closed (a second Ctrl+C stops waiting)."""
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        state=read_json(STATUS)
        if state.get('session')==session and state.get('state') in ('closed','error','probe'):return
        if state.get('session')!=session and process.poll() is not None:return
        time.sleep(.25)


def interrupted(*_):
    raise KeyboardInterrupt                                  # a closed terminal, a logout: as Ctrl+C


def desktop_quote(value):
    value=clean(str(value)).replace('%','%%')
    return '"'+''.join('\\'+c if c in '\\"`$' else c for c in value)+'"'


def desktop_entry():
    folder=Path(os.environ.get('XDG_DATA_HOME',str(Path.home()/'.local/share')))/'applications'
    folder.mkdir(parents=True,exist_ok=True)
    path=folder/'deusedix-linux-preview.desktop'
    icon=str(APP/'linux/deusedix.png').replace('\\','\\\\')
    path.write_text('[Desktop Entry]\nType=Application\nName=DeusEdix (Linux preview)\nComment=Deus Ex map editor via Wine/Bottles\nExec=python3 '+desktop_quote(APP/'linux/deusedix_linux.py')+' launch\nIcon='+icon+'\nTerminal=true\nCategories=Development;Graphics;\n',encoding='utf-8')
    return path


def configure(args):
    if args.steam or not (args.bottle or args.prefix):
        config=find_steam()
        print('Deus Ex from Steam:',config['game'],'| Proton:',Path(config['proton']).parent.name)
    elif args.bottle:
        config=dict(mode='bottles',bottle=clean(args.bottle),flatpak=args.flatpak or not bool(shutil.which('bottles-cli')))
    else:
        prefix=Path(args.prefix).expanduser().resolve()
        if not (prefix/'drive_c').is_dir():raise ValueError('The selected Wine prefix does not exist or has no drive_c folder.')
        config=dict(mode='wine',prefix=str(prefix),wine=clean(args.wine))
    if args.game:config['game']=clean(args.game)
    write_json(CONFIG,config)
    if args.desktop:print('Desktop shortcut:',desktop_entry())
    print('Configured. Start the editor with ./start.sh or python3 linux/deusedix_linux.py launch')
    return 0


@contextmanager
def launch_lock():
    import fcntl
    path=APP/'linux/launch.lock';path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('a') as lock:
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            yield False;return
        try:yield True
        finally:fcntl.flock(lock,fcntl.LOCK_UN)


def launch(args):
    config=read_json(CONFIG)
    if not config:raise ValueError('Run ./install.sh first (Steam), or ./install.sh --prefix/--bottle ... --game ... for a GOG copy.')
    with launch_lock() as owned:
        if not owned:
            state=read_json(STATUS)
            if state.get('state')=='ready' and healthy(state.get('url')):
                print(state['url'])
                if not args.no_browser:webbrowser.open(state['url'])
                return 0
            raise ValueError('DeusEdix is starting or shutting down. Wait for it to finish.')
        session=secrets.token_hex(16)
        service_args=['--run',windows_path(APP/'linux/windows_service.py'),'--session',session,'--status',windows_path(STATUS),'--stop',windows_path(STOP)]
        if config.get('game'):service_args+=['--game',windows_path(config['game'])]
        if args.probe:service_args+=['--probe']
        command,env=runtime_command(config,service_args)
        logs=APP/'logs';logs.mkdir(exist_ok=True)
        print('Starting DeusEdix without Mono/.NET. Logs:',logs/'linux-backend.log',flush=True)
        with (logs/'linux-backend.log').open('ab') as log:
            process=subprocess.Popen(command,cwd=APP,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            reader=threading.Thread(target=copy_output,args=(process.stdout,log),daemon=True);reader.start()
            started=time.monotonic();opened=False
            try:
                while True:
                    state=read_json(STATUS)
                    if state.get('session')==session:
                        phase=state.get('state')
                        if phase=='error':raise ValueError(state.get('error','The editor could not start.'))
                        if phase=='probe':print(json.dumps(state,indent=2));return 0
                        if phase=='ready' and not opened:
                            url=state.get('url')
                            if not healthy(url):
                                if time.monotonic()-started>args.timeout:raise ValueError('The backend started but its local address is unreachable. Check the bottle network sandbox.')
                            else:
                                opened=True;print('DeusEdix:',url,flush=True)
                                if not args.no_browser and not webbrowser.open(url):print('Open this address manually in the Linux browser.')
                        if phase=='closed':return 0
                    # bottles-cli can return while Wine is still starting: its
                    # exit alone is not evidence that the backend is ready/dead.
                    if not opened and time.monotonic()-started>args.timeout:
                        raise ValueError('Startup timed out. See logs/linux-backend.log. Check the bottle name, 64-bit runner and Z: mapping; Flatpak/dedicated sandbox must allow this application folder and local networking.')
                    code=process.poll()
                    if code not in (None,0) and not opened:raise ValueError('Wine/Bottles could not launch DeusEdix (exit '+str(code)+'). See logs/linux-backend.log.')
                    time.sleep(.5)
            except (KeyboardInterrupt,Exception):
                # Ask this service to close, without killing the bottle or any
                # unrelated game. The backend waits for active jobs to retire:
                # so does this, or the project's own server was left running.
                write_json(STOP,dict(session=session))
                print('Closing DeusEdix...',flush=True)
                wait_closed(process,session)
                raise


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    setup=sub.add_parser('configure')
    mode=setup.add_mutually_exclusive_group()
    mode.add_argument('--steam',action='store_true',help='Steam for Linux: find Deus Ex, its Proton and its prefix (the default)')
    mode.add_argument('--bottle');mode.add_argument('--prefix')
    setup.add_argument('--flatpak',action='store_true')
    setup.add_argument('--wine',default='wine')
    setup.add_argument('--game',help='Deus Ex folder: Windows path in this bottle or an absolute Linux path')
    setup.add_argument('--desktop',action='store_true')
    run=sub.add_parser('launch')
    run.add_argument('--no-browser',action='store_true')
    run.add_argument('--probe',action='store_true',help='Check the frozen runtime without opening the editor or importing Mono/.NET')
    run.add_argument('--timeout',type=float,default=90)
    args=parser.parse_args(argv)
    for name in ('SIGHUP','SIGTERM'):
        if hasattr(signal,name):signal.signal(getattr(signal,name),interrupted)
    try:return configure(args) if args.command=='configure' else launch(args)
    except KeyboardInterrupt:print('DeusEdix is closed.');return 130
    except (OSError,ValueError) as exc:print('DeusEdix:',exc,file=sys.stderr);return 1


if __name__=='__main__':raise SystemExit(main())
