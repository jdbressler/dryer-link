# Dryer Link

Dryer Link puts a GE clothes dryer on your home network. See what it is doing, and stop it, from Home Assistant
or any browser. It works out by itself what each dryer can report.

<img src="docs/screens.webp" width="780" alt="Three phone screens. Setup: Let's connect your dryer, in four short steps. Setup: Check finished, with what this dryer reports. The status page: 34 minutes left, with Extended Tumble and Stop.">

*The pages' built-in preview, against a pretend dryer.*

This repository is the firmware. It runs on the OnionStraws Rev 2.2 "mod1" board (the open-hardware mulcmu design
with an ESP32-C3-WROOM-02), which plugs into the RJ45 service port on the back of the dryer and is powered from it.
Below, "the module" is that board with this firmware on it. The pages its owner sees call it Dryer Link, which is
a placeholder name.

**Status, 2026-11-29: version 0.2.0 compiles and passes its tests on a computer. It has not yet run on a module.**
See "What is tested" below.

## Setting one up

For the person who owns the dryer. It takes about five minutes, and nothing on the dryer starts or changes.

1. Connect Dryer Link to the RJ45 port on the back of the dryer with its cable. Both ends click in. The dryer
   powers it.
2. On your phone, join the Wi-Fi network whose name starts with `dryer-link-`. It has no password, and the setup
   page opens by itself. If it does not, open `http://192.168.4.1` in the phone's browser.
3. Follow the four steps on the page: plug in, check the dryer, join your Wi-Fi, finish.
4. Afterwards, add Dryer Link in Home Assistant (Settings, Devices & services, where it is waiting), or open
   `http://dryer-link-xxxxxx.local` in a browser on your Wi-Fi. The last screen of the setup page shows the exact
   name.

To change Wi-Fi or erase everything, unplug Dryer Link's cable and plug it back in five times in a row, a few
seconds apart. It opens its setup Wi-Fi again.

## What it does

1. On first power-up the module opens a setup Wi-Fi, named like the module: `dryer-link-xxxxxx`. It has no
   password.
2. Joining it with a phone opens a walkthrough of four steps: plug in, check the dryer, join your
   Wi-Fi, finish. It:
   - finds the dryer on either of GE's two buses (the older GEA2 or the newer GEA3),
   - reads what kind of appliance it is, and stops politely if it is not a dryer,
   - learns which data points this dryer has, in about 2 minutes (a full scan of about 12 is under Help),
   - then shows the door's reading live, for the owner to try if they like; nothing has to be passed,
   - offers the owner a password of their own for the module, which nobody has to take,
   - joins the home Wi-Fi as the last tap, because that closes the setup Wi-Fi and with it the page. What to
     do afterwards is on the screen before that tap.
3. Entities for things this dryer does not have are hidden, and those data points are never polled.
4. Home Assistant finds the module on its own and assigns its own encryption key when it is added.
   With or without Home Assistant, the module serves its own status page at `http://dryer-link-xxxxxx.local`:
   what the dryer is doing, Stop and Extended Tumble, a newer version when there is one, and the module's own
   health. It asks for a login only if the owner chose a password (user `admin`, that password).
5. The module keeps itself up to date: it fetches new releases of this repository by itself.
6. It reports its own health to its owner, and to nobody else (see "Health of the module").

It never sends a start command. What it can write is listed under "What it writes to the dryer".

## Things an installer should know

- **No password out of the box, and no label.** Every module is flashed alike and nothing has to be handed over
  with it. The setup Wi-Fi is open and the status page asks for no login, until the owner chooses a password on
  the walkthrough's last screen ("Dryer Link password"; 8 to 63 characters, no spaces). From then on the status
  page asks for `admin` and that password, and the setup Wi-Fi needs it whenever it opens again. It can be
  chosen, changed or removed in the walkthrough and, afterwards, on the status page.
- **Setup window.** The setup Wi-Fi closes 30 minutes after power-up if the module has not been set up. Home
  Assistant can add the module only during the first 30 minutes after a start. In both cases: unplug the module's
  cable for ten seconds and plug it back in.
- **The end of the walkthrough.** When the module joins the home Wi-Fi it closes its setup Wi-Fi, and the phone
  closes the page with it. So the last screen ("One tap left") says what to do next before the owner taps Join.
  A page that stays open says "You should be connected". The green light on the module is on once it has joined.
  If the setup Wi-Fi shows up again, the module did not join. Most often the Wi-Fi password was mistyped.
- **A door that does not report.** After the check the page shows the door's reading live. If the owner opens the
  door and nothing changes, "Hide the door reading" hides it, so it never shows a stuck reading. Not trying it
  hides nothing.
- **A restart after setup is normal.** A few seconds after joining Wi-Fi the module restarts once, to apply what it
  learned (ESPHome only allows entities to be hidden while a device starts).
- **Updates install themselves** when the dryer is not running, paused or waiting on a delayed start. The module
  restarts once for each. Until then the status page shows the newer version with an "Install now" button, and
  Home Assistant lists it among its updates.
- **Full reset.** Unplug and replug the module five times, each within ten seconds of the last. It forgets its Wi-Fi,
  what it learned, and its owner's password. That is also the way out of a forgotten password.
- **Moved to another dryer?** The module notices the different model, learns it again on its own and restarts once.

## Build and flash

Needs ESPHome 2026.10.2. No `secrets.yaml` is used.

```sh
./flash.sh            # release firmware: wipes the module and flashes it
./flash.sh --test     # the same with the test build
./flash.sh --keep     # firmware only: the module keeps its Wi-Fi details, what it learned, and its owner's password
```

The board has no USB port. Flashing goes through the J2 header with a 3.3 V USB-serial adapter (3v3, GND, TX to TX,
RX to RX, hold SW2 while plugging in). Every module gets the same firmware and nothing else.

The test build can afterwards be updated over Wi-Fi:

```sh
esphome upload dryer-link-test.yaml --device dryer-link-xxxxxx.local
```

## Publishing a release

1. Raise `version:` in `dryer-link.yaml` and push to `main`.
2. Try that firmware on a module of your own.
3. On GitHub: Actions, "Build", "Run workflow". Type the version and, if you like, one line on what is new,
   written for the owner ("Rejoins your Wi-Fi sooner after the router restarts."). Run.
4. When the run reaches "publish" it waits: open it, "Review deployments", check `github-pages`, approve.

The workflow runs the tests, builds the firmware, puts it at the update address
(`https://jdbressler.github.io/dryer-link/firmware/manifest.json`, GitHub Pages), fetches it back the way a module
does, and makes a GitHub release. The line from step 3 is what the status page shows with the newer version, and
it comes first in the release's notes, which "Release notes" on the status page opens.

The approval in step 4 is there because a push alone must never be able to publish: the repository's
`github-pages` environment only deploys after the account owner approves.

Modules check the address shortly after start-up and every 4 hours, and install a version that differs from their
own when the dryer is quiet. A release that fails to install is retried after 5 minutes, then 20, then 80, and so
on up to once a day.

**A module runs whatever version the update address offers.** A module flashed with a version that has not been
published (newer or older) replaces itself with the published one. So publish before flashing the release build, or
use the test build, which never installs by itself.

**The update address is built into every module.** If the repository or the account is renamed, modules in the
field stop finding updates. Before many modules are out, consider serving the manifest from a domain of your own.

## Health of the module

These show up under "Diagnostic" on the module's page in Home Assistant. The status page shows the first things to
look at (dryer answering, Wi-Fi, time since the last restart, software) and the rest under "All readings".

| Reading | What it means |
|---------|---------------|
| Module Temperature | The chip's own sensor, -40 to 125 °C. It reads the chip, which runs warmer than the air around it and is not the hottest part on the board. Good for a trend and an alarm threshold, not as a precise thermometer. |
| Last Restart Reason | `power-on event` is normal. `brownout` means the supply sagged (cable, connector, the dryer's supply, the regulator). `exception/panic` or a watchdog means the firmware crashed. A software restart names what asked for it. |
| Uptime | Drops to zero at every restart; frequent drops are restarts nobody asked for. |
| Free Memory | Should settle and stay level. Falling steadily over days is a leak. |
| Loop Time | The longest pass of the main loop in the last minute. Rising means the module is struggling. |
| Bus Checksum Errors | Damaged messages on the dryer cable since the last restart. The bus is shared with the dryer's own traffic, so an occasional one is expected; a rising rate points at the cable, the connector or the bus chips. |
| Bus Requests Unanswered | Questions the dryer never answered, after repeats, since the last restart. |
| Bus Connected, WiFi Signal | Whether the dryer is answering, and how strong the Wi-Fi is at the dryer. |

What normal looks like on a real module has not been measured yet, so no alarm values are built in. The simplest
alarm needs none: a Home Assistant automation that notifies when the module has been unavailable for 15 minutes.

The board cannot measure its supply voltage (nothing connects the supply to a measuring pin; IO0 and IO1 are free
for that in a later board revision). Sagging power shows up only as `brownout` restarts.

**Nothing about a module leaves the home.** All of the above goes to the owner's Home Assistant, over its encrypted
local connection, and to the module's own status page. There is no account, no cloud service and no check-in. The
one connection a module makes to the internet is the update check: a plain download from this repository's GitHub
Pages that carries no module name, no serial number and no readings. GitHub's servers see the home's public address,
as any website does; the repository's owner gets no record of it.

## Security

- The firmware is the same on every module and is public, so it contains no passwords and no keys.
- **Setup Wi-Fi:** open until the owner chooses a password. It is up until the module is on Wi-Fi, at most 30
  minutes after a start. During that time anyone within Wi-Fi range of the dryer can join it and use the
  walkthrough, and the home Wi-Fi password is typed in over it without encryption. No module is given a password
  when it is made: one shared by every module would be public, since the firmware is, and would protect nothing.
  Once the owner has chosen a password, the setup Wi-Fi is WPA2 with that password whenever it opens again
  (after a full reset it is open again).
- **On the home network** the release firmware serves the status page, ESPHome's web addresses behind it (the
  live readings, Stop, Extended Tumble, Restart, Install), Home Assistant's encrypted connection, and nothing
  else. None of the web addresses has a login until the owner chooses a password; then all of them do. The
  walkthrough and its commands are not reachable there, and nothing can push firmware to a module.
- **Other websites.** A page from some other website, open in a browser on the home network, is refused by the
  module (the rule ESPHome applies to its own addresses). The owner's password changes only for a request that
  carries a header the module's own pages add, which a link, a picture or another site's script cannot send. It
  travels over the home Wi-Fi in a plain web request, like a router's own settings page.
- **Updates** are fetched by the module over HTTPS with the certificate checked, and the download is compared with
  the checksum in the release's manifest. If a new version does not start, the bootloader returns to the previous
  one. The firmware is not signed: whoever can publish to this repository's GitHub Pages can update every module.
  Protect the GitHub account accordingly (two-factor sign-in, no shared access).
- **Home Assistant adoption** is ESPHome's: for 30 minutes after a start, the first Home Assistant (or anyone else
  on the same network who speaks the protocol) to connect sets the key. After that only the key holder gets in.
- The **test build** (`dryer-link-test.yaml`) accepts firmware from anyone on the same network, has no login, and
  answers the walkthrough's commands on the home network. It must not be installed for a customer.

## What it writes to the dryer

- **Stop**, when the owner presses it (0x2040 = 0), if the dryer has that data point.
- **Extended Tumble**, when the owner switches it (0x201B, or 0x2051 on newer dryers), if the dryer has it.
- **While learning, once per option:** the value Extended Tumble already has is read and written straight back,
  unchanged. A dryer that does not acknowledge that write does not accept writes, and the switch is left out
  instead of being offered and doing nothing. (A GFD48GSSK0WW answers reads of 0x201B but has been documented as
  read-only.) Stop cannot be checked that way, because writing it would stop a cycle.

Finding the dryer and watching the door only read. No start command exists in the firmware; on the
GTD65GBSJ3WS every start command is acknowledged and ignored.

## Adding something a dryer may have

Add the entity to `dryer-link.yaml` with an `id`, then add a line to `dryer_link: features:` with the data point's
code, the words the walkthrough should use for it, and that `id`. A dryer that does not answer for the code will not
show the entity. For an option the owner can switch, add `write_check:` with the code a change is written to.
Copy the line into `FEATURES` in `tests/host/sim.cpp` too; `tools/check_features.py` fails the build if they differ.
The status page lists a reading it does not know under "All readings", by the entity's name. To give it a place
of its own, add it to `status.html`.

## Files

| Path | What it is |
|------|------------|
| `dryer-link.yaml` | The device configuration: pins, entities, the list of features a dryer may have, the version. |
| `dryer-link-test.yaml` | Test build: the same plus network upload, no login, debug logging. Not for customers. |
| `components/dryer_link/` | The component that finds and learns the dryer, serves the walkthrough and installs updates. |
| `components/dryer_link/setup.html` | The walkthrough page, served on the setup Wi-Fi. Opened as a plain file it runs against a pretend dryer, with controls to pick what happens. |
| `components/dryer_link/status.html` | The status page, served on the home network. Opens as a plain file the same way. |
| `components/dryer_link/pictures/` | The pages' pictures: renders of the board and the case. The build writes into each page the ones it shows. |
| `components/gea/` | The bus component, vendored from mguaylam/esphome-gea with additions (see its `CHANGES-dryer-link.md`). |
| `flash.sh`, `tools/flash_module.py` | Flash a module through the USB-serial adapter. |
| `tools/release.py` | Checks a built firmware, writes the update manifest, and checks the update address. |
| `tools/status_preview.py` | Shows the status page in a browser without a module: a stand-in that answers the way ESPHome's web server does. |
| `tools/gen_scan_table.py`, `tools/check_features.py` | Regenerate the list of codes the scan asks for; check the tests use the firmware's feature list. |
| `tests/host/` | Runs the real components on a computer against pretend dryers. |
| `tests/tools/` | Tests the flash tool. |
| `.github/workflows/build.yml` | Tests on every push; builds and publishes a release when started by hand. |
| `DESIGN.md` | Decisions, how it works, what is known about other GE dryers, and what is not done. |
| `docs/` | The picture at the top of this page. |
| `LICENSE`, `NOTICE` | The MIT license, and what in this repository comes from other projects. |

## What is tested

On a computer, on every push:

- `tests/host/build.sh`, then `build/sim --test`: the real bus component and the real `dryer_link` component,
  compiled for the computer, against pretend dryers: a dryer like the GTD65GBSJ3WS, a washer, a dryer
  that does not report its type, two boards on one bus, a dryer on the newer bus, the cable coming out during
  learning, a collision on the wire, flash that cannot be written, a module moved to a different dryer, a dryer like
  the GFD48GSSK0WW, an older dryer as GE documents them, a board that ignores broadcasts, newer-bus appliances that
  answer only at their own address, refuse a subscription or answer "busy", the owner's password (chosen, changed,
  removed, stored damaged, forgotten), what is served on the setup Wi-Fi and what on the home network, who is
  let in there (the login, another website's page, a password change without the page's header), and self-update
  with its waiting rules.
- `tests/tools/test_flash_module.py`: the commands the flash tool gives the flashing program, and that it writes
  the firmware and nothing else.

By hand, in `tests/host` (needs Playwright):

- `node walk.js`: the real walkthrough page in a phone-sized browser, clicked through from the first screen to the
  last against the firmware's own logic, including a join that fails on a wrong Wi-Fi password, a page that is closed
  and reopened, a door that is never tried, one that is hidden and one that then moves, the owner choosing a
  password, and what the module serves once it is on the home network.
- `node status-walk.js`: the status page against its built-in pretend dryer: every state it shows
  (running, finished, paused with the door open, delayed start, idle, a dryer that stopped answering, a dryer with
  more to report), the controls, the update and its installation, a lost connection, the password, and phone,
  small-phone and computer sizes.
- `node status-live.js`: the status page as a module serves it, against `tools/status_preview.py`: that
  it reads ESPHome's event stream, that its buttons reach the right addresses, and how it behaves once a password
  is set. The stand-in was written from ESPHome 2026.10.2's source, not captured from a module.

Not tested anywhere yet:

- Anything on a real module: the setup Wi-Fi, with and without a password, how phones open the page (now about 140 kB,
  because of its pictures), the join to Wi-Fi, Home Assistant adoption, an update fetched from GitHub.
- The status page on a real module and a real phone: that ESPHome's event stream feeds it as the stand-in does,
  the browser's login box once a password is set (a module uses "Digest" login, the stand-in the simpler "Basic"),
  and how it holds up next to Home Assistant's own connection on the module's small memory.
- Whether the three lights can be seen through the printed case. The page points at them.
- A real dryer's timing. The pretend dryers use the frame format captured from a GTD65GBSJ3WS, but they are pretend.
- The newer bus (GEA3) against a real appliance. Nobody involved has such a dryer.
- Any GE dryer other than a GTD65GBSJ3WS. What is known about others comes from public sources (see DESIGN.md).

## Credits

- Bus component: [mguaylam/esphome-gea](https://github.com/mguaylam/esphome-gea), MIT, (c) 2024 mguaylam.
- Board: [mulcmu/esphome-ge-laundry-uart](https://github.com/mulcmu/esphome-ge-laundry-uart), MIT, (c) 2021 mulcmu.
- Data-point numbers and value tables: [GEAppliances/erd-definitions](https://github.com/GEAppliances/erd-definitions),
  BSD 3-Clause, (c) 2024 GE Appliances.
- The pictures on the two pages are renders of the board and its case. Part models: the
  [KiCad libraries](https://www.kicad.org/libraries/license/), CC BY-SA 4.0 with the KiCad exception. Case: after
  mulcmu's, MIT.

Dryer Link's own code is under the MIT license (`LICENSE`), (c) 2026 Snow Wood Tech. What comes from other
projects keeps its own license (`NOTICE`).
This project is not affiliated with or endorsed by GE Appliances.
