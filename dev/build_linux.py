"""Build the editor's Linux package (Wine, Proton, Bottles) from Windows, from an installed DeusEdix."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import zipfile

HERE=Path(__file__).resolve().parent
SOURCE=HERE.parent if HERE.name=='dev' else Path.home()/'Documents/Unreal Projects/DeusEdix'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,default=SOURCE)
    parser.add_argument('--installed',type=Path,default=Path(os.environ.get('LOCALAPPDATA',str(Path.home()/'AppData/Local')))/'Programs/DeusEdix')
    parser.add_argument('--version',default='0.1.58')
    parser.add_argument('--payload',type=Path,default=(SOURCE/'build/linux/payload' if HERE.name=='dev' else HERE/'work-latest/payload'))
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    if args.out is None:
        args.out=(SOURCE/'build/linux' if HERE.name=='dev' else HERE/'dist')/('DeusEdix-'+args.version+'-Linux-unstable.zip')
    if args.payload.exists() or args.out.exists():raise SystemExit('Use a fresh payload/output path; existing builds are preserved.')
    frozen=args.installed
    for name in ('deusedix-cli.exe','_internal/python310.dll'):
        if not (frozen/name).is_file():raise SystemExit('Missing frozen Windows runtime: '+str(frozen/name))
    # Snapshot current APPLICATION code through the existing allow-list, never
    # recursively copy a running install (Projects, caches, assets, configs).
    sys.path.insert(0,str(args.source/'mapkit'))
    spec=importlib.util.spec_from_file_location('linux_stage',args.source/'dev/stage.py')
    stage=importlib.util.module_from_spec(spec);spec.loader.exec_module(stage)
    args.payload.mkdir(parents=True)
    kit=args.payload/'tools/mapkit'
    stage.copy_code(args.installed/'tools/mapkit',kit)
    (kit/'editor/config').mkdir(exist_ok=True)          # stage.copy_code fills it
    for name in ('palette.json','logic.json'):
        shutil.copy2(args.installed/'tools/mapkit/editor/config'/name,kit/'editor/config'/name)
    template=args.installed/'tools/mapkit/project-template'
    shutil.copytree(template,kit/'project-template',ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
    shutil.copytree(template/'src',args.payload/'src')
    (kit/'bin').mkdir()
    for name in ('UCMapKitHost.exe','UCEngineBridge.dll','UCEngineBridge.ini','DeusEdixGeometry.dll','DeusEdixNav.dll','DeusEdixNav.u'):
        shutil.copy2(args.installed/'tools/mapkit/bin'/name,kit/'bin'/name)
    shutil.copy2(args.installed/'tools/ue1pkg.py',args.payload/'tools/ue1pkg.py')
    shutil.copytree(args.installed/'docs/guide',args.payload/'docs/guide',ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
    for name in ('README.md','NOTICE.md'):shutil.copy2(args.installed/name,args.payload/name)
    licence=args.source/'LICENSE'                 # the GPL's text goes with the program
    if licence.is_file():shutil.copy2(licence,args.payload/'LICENSE')
    for name in ('DeusEdix.exe','deusedix-cli.exe'):shutil.copy2(frozen/name,args.payload/name)
    shutil.copytree(frozen/'_internal',args.payload/'_internal',ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
    target=args.payload/'linux';target.mkdir()
    support=args.source/'launcher/linux'
    if not support.is_dir():support=HERE/'staged'
    for name in ('deusedix_linux.py','windows_service.py'):
        shutil.copy2(support/name,target/name)
    launcher=(args.source/'launcher/deusedix.py').read_text('utf-8')
    launcher=re.sub(r"VERSION = '[^']*'", "VERSION = '"+args.version+"'",launcher)
    (target/'windows_launcher.py').write_text(launcher,encoding='utf-8')
    shutil.copy2(args.source/'launcher/deusedix-256.png',target/'deusedix.png')
    for name in ('install.sh','start.sh','README-Linux.txt'):
        shutil.copy2(support/name,args.payload/name)
    readme=args.payload/'README-Linux.txt'
    readme.write_text(readme.read_text('utf-8').replace('@BASE_VERSION@',args.version),encoding='utf-8')
    # Reuse the Windows release's original-content/user-data guard.
    spec=importlib.util.spec_from_file_location('linux_asset_guard',args.source/'dev/check_original_assets.py')
    guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
    guard.check_tree(args.payload)
    files={str(p.relative_to(args.payload)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest()
           for p in sorted(args.payload.rglob('*')) if p.is_file()}
    manifest=dict(kind='DeusEdix editor Linux/Wine compatibility preview',baseVersion=args.version,linuxRuntimeTested='Ubuntu 24.04, Wine 9.0, original game (1 Jan 2027)',files=files)
    (target/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(args.out,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
        for p in sorted(args.payload.rglob('*')):
            if not p.is_file():continue
            if p.is_symlink():raise ValueError('Do not distribute symlinks: '+str(p))
            relative=str(p.relative_to(args.payload)).replace('\\','/')
            entry=zipfile.ZipInfo('DeusEdix-Linux-preview/'+relative);entry.create_system=3
            entry.external_attr=(stat.S_IFREG | (0o755 if p.suffix=='.sh' else 0o644))<<16
            entry.compress_type=zipfile.ZIP_DEFLATED
            archive.writestr(entry,p.read_bytes())
    digest=hashlib.sha256(args.out.read_bytes()).hexdigest()
    args.out.with_suffix(args.out.suffix+'.sha256').write_text(digest+'  '+args.out.name+'\n',encoding='ascii')
    print('Packaged editor:',args.out,'bytes:',args.out.stat().st_size,'files:',len(files),flush=True)


if __name__=='__main__':main()
