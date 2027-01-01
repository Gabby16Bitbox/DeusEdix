DeusEdix for Linux - UNSTABLE
Based on DeusEdix @BASE_VERSION@

PLEASE READ: this version is not fully tested, and we cannot test it
ourselves: we have no Linux PC with Steam and the game. The editor was tried
on Ubuntu; playing a map in the game was not. Expect problems, and keep copies
of anything you care about.

Your feedback is what will make it stable. Tell us what works and what does
not, here: https://github.com/Gabby16Bitbox/DeusEdix/issues
Say your distribution, Steam/GOG, your Wine or Proton version, and attach
logs/linux-backend.log (it names your folders: read it first). "It works" is
useful too.

What it is
----------
The editor opens in your Linux web browser. Its engine (Unreal Engine 1, a
Windows program) runs with the Wine or Proton that already runs your game.
No Mono, .NET or Python package is needed.

You need
--------
- Linux x86-64, Python 3.9 or later, a browser with WebGL (Firefox, Chromium).
- Deus Ex: Game of the Year Edition, from Steam or GOG.
  Deus Ex: Revision is optional.

Steam
-----
1. Start Deus Ex once from Steam, then close it (Steam makes its Proton folder).
2. Extract this WHOLE archive into a folder of yours and keep it there.
3. In a terminal, in that folder:

   sh install.sh
   sh start.sh

install.sh finds the game and its Proton by itself. Keep Steam open while you
use Play: Steam's copy of the game asks for it.

GOG, with Wine
--------------
   sh install.sh --prefix "$HOME/.wine-deusex" --game '/path/to/Deus Ex GOTY'
   sh start.sh

Use the prefix the game runs in. It must be a 64-bit one that also runs 32-bit
programs (Debian/Ubuntu: wine, wine64 and wine32:i386). --wine names another
Wine program.

GOG, with Bottles
-----------------
   sh install.sh --bottle "Deus Ex" --flatpak --game 'C:\GOG Games\Deus Ex GOTY'
   sh start.sh

Leave out --flatpak when Bottles is not the Flatpak one. --game is the folder
with System/DeusEx.exe, as the bottle sees it or as a Linux path. With Flatpak
the launcher gives Bottles access to this folder and the game's, for that
launch only.

Using it
--------
- The browser opens by itself; the address is also in the terminal. There is an
  entry in your applications menu too. Do not move the folder after install.sh.
- Close DeusEdix with Ctrl+C in the terminal, or by closing its last page.
- Play opens the game in its own window. Play inside the editor is for Windows.
- The first project and the first map take longer: the previews of the game's
  objects are made once.
- New versions: extract the new archive into another folder and run install.sh
  there. Your projects stay in the Projects folder in here: open them in the
  new one with Open project...

If it does not start
--------------------
   sh start.sh --probe

It should answer "state": "probe". Then look at logs/linux-backend.log and
send it to us (address at the top).
The Z: drive must exist in the prefix (it does unless you removed it).

What was tried
--------------
On Ubuntu 24.04 with Wine 9.0 and the original game: setup, opening the editor,
a new project, a new map, an object, Rebuild, starting the game on the map from
Play, Stop, closing.
Not tried yet: playing on inside the game (Steam was not installed there, so
Steam's copy stopped at its own check), real Proton, Bottles, Revision, other
distributions.

To remove it: delete this folder (your projects are in it: keep them first) and
~/.local/share/applications/deusedix-linux-preview.desktop

DeusEdix is free software (GPL-3.0, see LICENSE). Source:
https://github.com/Gabby16Bitbox/DeusEdix
