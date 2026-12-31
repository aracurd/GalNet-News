<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/logo/galnet-news.svg">
    <img src="design/logo/galnet-news-light.svg" alt="GalNet News" width="322" height="80">
  </picture>
</h1>

<p align="center"><strong>Live news, tactical maps and faction intelligence for X4: Foundations</strong></p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#requirements">Requirements</a> ·
  <a href="#install">Install</a> ·
  <a href="galnet/README.md">Player guide</a> ·
  <a href="galnet/README.md#optional-ai-editor">Optional AI editor</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

GalNet News turns events in your [X4: Foundations](https://www.egosoft.com/games/x4/info_en.php) game into a live front page. Follow a battle from the first attack to the last retreat, see which sectors changed hands and find stations short of the wares in your hold.

Open it in a browser on a second screen, a tablet or the Steam overlay. Your news history follows your saves. GalNet News reads the game without issuing orders or changing your save.

Under **Economy**, **Wares** shows what stations are missing, who makes it and what those factories wait for. **Factories** compares the production lines of each faction and their use of energy, minerals, gases and scrap. **Trade balance** shows recorded sales and purchases between factions.

## Screenshots

**A third Argon wave reaches Hatikvah’s Choice I.** Nearly six hours into the battle, 16 Argon warships face a single Xenon ship. The front page traces all three waves and shows what each side lost.

[![GalNet News 1.16 front page with a battle timeline, ship losses and Hatikvah’s Choice I highlighted on the map](design/screenshots/reports.png)](design/screenshots/reports.png)

These screenshots show GalNet News 1.16 replaying recorded game data. Select any image to see it at full size.

| Fleets | Wars |
| --- | --- |
| [![Combat ships by size and faction, with the Xenon fleet trend and its largest concentrations](design/screenshots/strength.png)](design/screenshots/strength.png) | [![Zyarth and Xenon losses, replacements and the sectors where they fought](design/screenshots/wars.png)](design/screenshots/wars.png) |
| Compare fleet sizes, including docked ships, and see where the largest forces are gathering. | Follow a war across sectors and compare how quickly each side replaces its losses. |
| **Wares** | **Factories** |
| [![Advanced Electronics shortages at 19 stations and the factions producing the ware](design/screenshots/opportunities.png)](design/screenshots/opportunities.png) | [![Operating status of 2,500 production lines and the Teladi factories short of Sunrise Flowers](design/screenshots/factories.png)](design/screenshots/factories.png) |
| Find stations short of Advanced Electronics and see which factories can supply them. | See how a shortage of Sunrise Flowers holds up production of Medical Supplies and Nostrop Oil. |
| **Trade balance** | **Faction profiles** |
| [![Faction trade balances and the Teladi Company’s trading partners](design/screenshots/trade-balance.png)](design/screenshots/trade-balance.png) | [![Teladi Company profile with fleet and shortage trends, wars and territory](design/screenshots/profile.png)](design/screenshots/profile.png) |
| Compare purchases and sales at average ware prices, then check who trades with whom. | Track changes in the Teladi fleet and economy alongside the faction’s wars and territory. |
| **Galaxy map** | **Sector map** |
| [![Galaxy map with faction colors, report markers and Argon Prime selected](design/screenshots/galaxy.png)](design/screenshots/galaxy.png) | [![Argon Prime with visible ships, seven known stations, gates and a highway](design/screenshots/sector.png)](design/screenshots/sector.png) |
| Find a sector, check who holds it and open its reports. | Zoom into Argon Prime to see the ships and stations your sensors picked up. |

### Your fleets and stations

**Fleet** follows your own ships and stations live. If one of your fleets comes under attack, the page highlights it and the ship under fire, and the other pages show a warning. The checklist button above the list lets you select several fleets and see them together. The page remembers the selection. Your stations stay hidden there until you press the crossed-out station button. **Stations** also has its own page. Both pages leave out defence platforms until you press the shield button. These screenshots come from a running game.

| Fleet health | Station production |
| --- | --- |
| [![Fleet 1 with two groups, shield and hull bars and order icons. Three of its five ships are damaged](design/screenshots/fleet.png)](design/screenshots/fleet.png) | [![Fate Refined Goods Complex I with its wares, stock levels and running production lines](design/screenshots/station.png)](design/screenshots/station.png) |
| Find damaged ships and see what each one is doing. Select a group to collapse it, show its ships as cards, or turn on compact mode in the top bar to fit more on the screen. | Follow wares from resources to products and see what holds a line up. |
| **Station ships** | **Station construction** |
| [![Seven miners and two traders that work for Bright Promise Refined Goods Complex III](design/screenshots/station-ships.png)](design/screenshots/station-ships.png) | [![Hatikvah’s Choice I Scrap Processing Factory I waiting for Claytronics and Hull Parts, with 23 of 32 modules built](design/screenshots/station-build.png)](design/screenshots/station-build.png) |
| Check the miners and traders that work for a station. | See which modules are planned and which resources the current one still needs. |

The original GalNet News 1.16 does not have the Fleet page. Use a [release of this fork](https://github.com/aracurd/GalNet-News/releases), such as `GalNet-1.16-fleet.1.zip`.

## Requirements

| | |
| --- | --- |
| Game | X4: Foundations **9.00, build 634655**. Tested with the Steam version on Windows. |
| System | Windows 10 or 11, 64-bit |
| Mod loader | [X4Native](https://github.com/eg3r/X4Native) by eg3r, built for the same game build |
| Game setting | Protected UI Mode **off** |

> **Use X4Native for X4 9.00 build 634655.** The June 2026 X4Native release targets build 611726 and may be incompatible with 634655. We tested GalNet News with X4Native built for 634655. Use the unofficial build supplied with GalNet News or a matching official release from eg3r when available.

DLCs are optional.

## Install

1. Download the `GalNet` ZIP file and `X4Native-900-634655-for-GalNet.zip` from the newest [release](https://github.com/aracurd/GalNet-News/releases). Skip the second file if you already have X4Native for build 634655.
2. Close X4.
3. In Steam, right-click **X4: Foundations** and select **Manage > Browse local files**. Open the `extensions` folder. Create it if it does not exist.
4. Extract both ZIP files into `extensions`. **Extract All** in Windows suggests a new folder named after the ZIP file. Remove that last part, so that the path ends with `extensions`. These two files must exist afterwards:

   ```text
   X4 Foundations\extensions\x4native\content.xml
   X4 Foundations\extensions\galnet_bridge\content.xml
   ```

   If you see `extensions\GalNet-1.16\galnet_bridge` instead, move `galnet_bridge` up into `extensions`. X4 does not look any deeper.
5. Start X4 and open **Settings > Extensions**. **X4Native** and **GalNet News** must be on. Set **Protected UI Mode** to **Off**. X4 warns you about this, because the setting protects your PC from harmful mods. X4Native cannot load with it, so turn it off only if you trust the mods you use.
6. Quit X4, start it again and load a game.
7. Open <http://localhost:8474/> in a browser on the same PC and bookmark it. In the Steam overlay, press Shift+Tab and use its web browser.

**Live** at the top means that GalNet News receives your game. The first reports appear after a few minutes, because GalNet News reports changes from the moment you start it. Fleet counts and trade risk take longer to fill in.

## Troubleshooting

**The page does not open.** The GalNet News program starts together with the game, so the page only exists while X4 runs. If X4 is running, go through this list:

1. Is **Protected UI Mode** off, and did you restart X4 afterwards?
2. Are both extensions on and in the right folders? See step 4 above.
3. Does the game build match? Check the X4 start menu. GalNet News 1.16 and the supplied X4Native build target 9.00 build 634655.
4. Did Windows or your antivirus block a file? See below.
5. Is another program using port 8474? Set the Windows environment variable `GALNET_PORT` to another number, such as `8480`, restart Steam and X4, and use that number in the address.

**The page says No game yet.** Load a save and let the clock run for a few seconds.

**The page shows Stale.** The game has not sent anything for ten seconds. This is normal on loading screens and after you quit.

**The logs tell you more.** Attach them when you report a problem.

| Log | Shows |
| --- | --- |
| `Documents\Egosoft\X4\<number>\x4native\x4native.log` | Whether X4Native loaded. If this file does not exist, check Protected UI Mode and step 4. |
| `Documents\Egosoft\X4\<number>\x4native\galnet_bridge\galnet_bridge.log` | Whether GalNet News started with the game. If you see `incompatible SDK or missing game function`, check that X4Native and GalNet News both target your game build. |
| `%LOCALAPPDATA%\GalNet\companion.log` | Problems with the page or the history |

**Smart App Control.** This Windows 11 feature can block programs that are not signed and that Microsoft does not know yet. GalNet News and X4Native are not signed. It is often on for new PCs. See **Windows Security > App & browser control > Smart App Control**. If it blocks a file, please report which one, and leave the protection on. Windows [offers no exception for a single app](https://support.microsoft.com/windows/smart-app-control-faq-285ea03d-fa88-4d56-882e-6698afdb7003), and turning it off lowers the protection of the whole PC.

**Antivirus.** `GalNet.exe` is a Python program packed with PyInstaller. Some scanners distrust every program made this way. You can compare your download with `SHA256SUMS.txt` from the release, or [build it yourself](#build-from-source).

**X4 won't start after an update.** Check whether GalNet News and X4Native support the new build. With X4 closed, temporarily move `extensions\x4native` and `extensions\galnet_bridge` outside the game folder and try starting X4 again. Other mods that depend on X4Native will also be unavailable during this check.

**The history cannot be opened.** Close X4. Make sure that the disk has free space. If the log still reports an error, move all files that start with `galnet.sqlite3` from `%LOCALAPPDATA%\GalNet` to another folder. GalNet News then starts a new history. Keep the files together if you want to use them again.

## Phone and tablet

Turn on **Phone and tablet access** for GalNet News under **Settings > Extensions**, then restart X4. Windows asks whether `GalNet.exe` may use your network. Allow private networks only. GalNet News shows the address for your phone under your situation, below the map. It is off by default, and you should leave it off on networks that you share with strangers. [More about this](galnet/README.md#phones-and-tablets)

On an Android tablet, [GalNet Tablet](https://github.com/aracurd/galnet-tablet) shows the page full screen and reconnects when the game starts. You can download it from its [releases](https://github.com/aracurd/galnet-tablet/releases).

## Update

1. Close X4.
2. Delete `extensions\galnet_bridge`.
3. Extract the new version. If the release has a new X4Native file, replace `extensions\x4native` in the same way.

Your history is in `%LOCALAPPDATA%\GalNet` and stays.

## Uninstall

Close X4 and delete `extensions\galnet_bridge`. Also delete `extensions\x4native` if no other mod needs it, and turn Protected UI Mode on again. Your saves keep working. GalNet News stores nothing in them.

The folder `%LOCALAPPDATA%\GalNet` holds your news history. Keep it if you may come back to GalNet News. Deleting it cannot be undone.

## Privacy

GalNet News runs offline by default. It reads the running game and your X4 saves, and keeps its history in `%LOCALAPPDATA%\GalNet`. Only your own PC can open the page unless you turn on access for phones and tablets.

## Optional AI editor

**Off by default.** GalNet writes every report locally. You can opt into Claude Code or Codex CLI for research and rewriting on the default front page. You can compare each edit with its original. A separate Ollama option supports local models.

Enabling a hosted editor sends game evidence, including custom names and intelligence, to your provider. Requests use your account and may incur charges. [Connect Claude Code or Codex CLI, check that it works, or turn it off](galnet/README.md#optional-ai-editor).

## How it works

The [guide](galnet/README.md) explains every page, the rules behind the reports and the known limits. In short, the mod reads the game with X4's Mission Director and a small C++ library that X4Native loads. It hands the readings to `GalNet.exe`, which writes the reports and serves the page. The work inside the game is spread over many frames.

## Build from source

You need Windows, PowerShell 7, Git, Python 3.11 or newer (64-bit), Node.js 22 or newer, and Visual Studio 2022 or newer with the C++ tools. You also need the game, because X4Native's build looks for it.

1. Set your game folder in `config.json`.
2. Run the following from the repository folder.

```powershell
./tools/Build-Release.ps1
```

This downloads X4Native and PyInstaller, builds everything, runs the tests and writes the ZIP files to `build/release`. See [Data and checks](galnet/README.md#data-and-checks) for single steps.

To publish a release on GitHub, open **Actions > Release > Run workflow** on `main` and tick **Pre-release** if you want one. It builds everything from source, runs the tests and numbers the release itself. Pull requests run the same build without publishing.

## Report a problem

Open an issue with your X4 version and build, the three logs above and what you were doing. The logs contain folder names from your PC, which can include your Windows user name. Remove it if you want.

## License

GalNet News is available under the [MIT License](LICENSE). See [CREDITS.md](CREDITS.md) for the projects it uses.

X4: Foundations belongs to Egosoft. GalNet News is a fan project and is not affiliated with or endorsed by Egosoft.
