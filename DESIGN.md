# Dryer Link: design record

Status 2026-11-29: firmware 0.2.0 written (0.1.1 plus the rebuilt walkthrough, the module's own status page and the owner's optional password, minus the label passwords). It compiles with ESPHome 2026.10.2 and passes its tests on a computer.
It has not yet run on a module or against a real dryer. "Dryer Link" is a placeholder name.

## Decisions (made by the owner)
- Cover both of GE's bus languages on the OnionStraws Rev 2.2 mod1 board: the older one (GEA2) and the newer one (GEA3).
- First boot opens the module's own network, its setup Wi-Fi (`hotspot` in the code and in the status JSON). What
  appears is the walkthrough, not ESPHome's stock Wi-Fi page.
- Learning is the quick check. The full scan is under Help, with its duration stated.
- Nothing hands-on has to be passed. After the check the door's reading is live, for the owner to try.
- The walkthrough has four named steps, and joining Wi-Fi is the last tap.
- Sites may have no Home Assistant: the module also serves a status page. Home Assistant assigns its own key.
- The status page is Dryer Link's own, in the walkthrough's look, with an Install button for updates and the
  owner's password setting. ESPHome's stock page is not served, and is not in the firmware.
- Source in a public GitHub repository (`jdbressler/dryer-link`, MIT, (c) Snow Wood Tech); modules update themselves
  from its releases.
- Secure and easy to use.
- Every module is made alike: no password out of the box and no label to hand over with it. The owner of a module
  may choose a password in the walkthrough. (Before 0.2.0 each module got a password of its own on a printed label.)
- The module reports its own health, locally and only to its owner. No check-in, no fleet view: the maker does not
  learn the status of anyone's module.

## How it works

### Finding the dryer
The module tries, in turn, until something answers:
1. Classic bus (GEA2, 19200 baud, one wire, GPIO5/GPIO10 both inverted): broadcast a read of the appliance type
   (0x0008). GE's definition allows only the board that hosts the public data to answer, so on an appliance with
   several boards this picks the right one.
2. Classic bus again: broadcast a read of the model number (0x0001), which every board has.
3. New bus (GEA3, 230400 baud, GPIO21 out / GPIO20 in): subscribe at 0xC0, where GE puts the main board on every
   GEA3 appliance and where GE's own adapter subscribes. Every other round the subscription goes to the broadcast
   address instead. The module's own address on this bus is 0xE4, the one GE's adapter uses.
4. Classic bus, address by address: ask 0x24, 0x2B, the rest of 0x20-0x2F and 0xC0 directly for the model number,
   in case a board does not answer broadcasts. 0x24 is the address GE documents for its older dryers and the one
   a GFD48GSSK0WW answers at; a GTD65GBSJ3WS is at 0x2B.

A full round takes about 10 seconds. After two rounds with no answer the page says "I can't hear the dryer yet",
and the search continues, so plugging the cable in is enough. Two boards that cannot be told apart are reported, not
guessed.

Then the identity is read: appliance type, model, serial. Type 1 (clothes dryer), 23 (washer-dryer combination) and
46 (laundry center) are accepted. A known other type ends at "This isn't a dryer I know". A type that cannot be read
is accepted if the laundry machine state (0x2000) answers; older dryers and the GFD48GSSK0WW have no type to read.

### Learning
The firmware has a list of features (`dryer_link: features:` in `dryer-link.yaml`): a data point, the words the page
uses for it, and the entities that depend on it.

- Quick check, about 2 minutes: the feature data points, asked up to three times each, then GE's common block
  (0x0000-0x0FFF) and laundry block (0x2000-0x2FFF) of known codes, 517 codes in all, asked once each.
- Full scan, about 10 to 12 minutes on the classic bus: every one of the 2,449 known codes.
- On the new bus the dryer publishes everything it has after the subscription; those count as answered and are not
  asked again. An appliance that refuses the subscription (GE: some allow only one subscriber) is asked code by
  code, and afterwards its entity data points are polled, with a new subscription attempt every 30 seconds.
- "Busy" (a GEA3 answer) is not "I don't have that": the question is repeated up to five times.

Most codes go unanswered by design, so silence proves nothing. Every 100 questions, and before the result is
accepted, the module asks for the model number, which this dryer is known to answer. If that fails, learning stops
without saving and the search starts again. A single-attempt question lost to a collision on the wire is asked once
more.

Last, for each option the owner could switch (`write_check:` in the feature list): the option's value is read
again and written straight back, unchanged. If the dryer does not acknowledge the write, the option is treated as
absent. Reason: a GFD48GSSK0WW answers a read of 0x201B but is documented as accepting no writes, and a switch that
does nothing is worse than no switch. On GEA3 the write's result code decides (0 accepted, 1 no such data point).
On GEA2 there is no result code, only an answer or silence.

What is kept in flash: which features are present, a hash of the model, which bus, and the count of answered codes
no feature uses. The raw values of everything that answered stay in memory for the report (`/dl/report`) until the
next restart.

### Adapting
- A feature whose data point did not answer: its entities are hidden and it is never polled. (An unanswered poll
  holds the classic bus for almost three seconds.)
- ESPHome allows hiding only while the device starts. So the module saves the result and restarts once, a few seconds
  after it gets onto Wi-Fi. During first setup that is after the walkthrough has finished.
- A learned module that finds a different model, or the same dryer on the other bus, learns again on its own (quick
  check) and restarts once.
- A module that was never learned and has no setup Wi-Fi up (nobody can be at the page) does the quick check on its own.
- Value tables come from GE's public definitions plus values seen on a GTD65GBSJ3WS. A value that is not listed shows
  as its number.
- A dryer that has both forms of Extended Tumble (0x201B and 0x2053) shows two switches for the same option in Home
  Assistant. GE says newer dryers keep 0x201B in step with 0x2053. Left as it is until seen on a real dryer.

### Checks
- Door: 0x2012 is read every 0.4 s. Open seen, then closed seen, passes. Nothing within 45 s is "no change seen".
  Leaving a watch that ended that way for anything but another door watch hides the door entity: a door that never
  reports would otherwise read "closed" forever.
- The page starts the door watch by itself when the check is finished and shows the reading. "Hide the door reading"
  stops the watch from that state, which hides the door. "Continue" must not: the owner may never have tried. So
  the page starts the watch once more before stopping it. "Watch again" followed by a door that moves shows the
  door again.
- Power: 0x2000 is read every 0.4 s; any change from its first value passes. The page no longer uses it.

## What the module serves
On the setup Wi-Fi every address returns the walkthrough (that is what makes phones open it). The page's API:

- `GET /dl/status` JSON: `name`, `fw`, `hotspot`, `secured` (the owner has chosen a password), `login` (the status
  page asks for it), `bus {state: searching|found|none|unsupported, lang: classic|new, address}`,
  `dryer {type, model, serial}`, `learn {state: idle|running|done, mode: quick|full, done, total, secs_left, can[],
  controls[], skipped, unknown}`, `check {what: none|door|power, phase: idle|wait1|wait2|ok|timeout}`,
  `caps {door, power}`, `live {state, door}`, `wifi {state: idle|connecting|ok|fail, ssid}`
- `GET /dl/find`, `GET /dl/learn?mode=quick|full`, `GET /dl/check?what=door|power|none`
- `GET /dl/password?new=` sets the owner's password, changes it, or with nothing after `new=` removes it. Anything
  that is not 8 to 63 printable characters without spaces gets a 400 and changes nothing.
- `GET /dl/report` plain text for support
- `GET /wifisave?ssid=&psk=` and ESPHome's own `GET /config.json` (network list)

On the setup Wi-Fi all of that is served, and nothing asks for a login: being on that network is the key.

On the home network the module serves, of its own:

- `GET /` the status page (`status.html`). ESPHome's own page is gone: the module answers `/` itself whatever
  is added to the address, and `js_url: ""` under `web_server:` leaves ESPHome nothing to build its page from
  (without it the firmware would carry about 26 kB of page that nothing could open).
- `GET /dl/status`, of which the page uses `name`, `secured`, `login` and `auto_update` (the module installs
  updates by itself: `auto_update: true` and an update entity configured)
- `GET /dl/password?new=`, only with the header `X-Dryer-Link` (any value), which both pages send
- `GET /dl/report`

and nothing else of the list above. The test build (`setup_on_network: true`) also serves `/setup` and the rest of
`/dl/...` there. Everything else the status page needs is ESPHome's own and untouched: the event stream at
`/events` (every entity and each change, the log), `POST /switch/<name>/turn_on|turn_off`,
`POST /button/<name>/press` and `POST /update/Firmware/install`. So the page shows the entities this dryer has and
no others without knowing the feature list: entities hidden at start-up are not sent.

Two rules apply to the module's own addresses on the home network, before anything is served:

1. A request that names another website in its `Origin` header is refused (403). That is a page from elsewhere,
   open in the owner's browser, reaching for the module. ESPHome applies the same rule to its addresses.
2. If the owner has chosen a password and the build has `status_page_login`, the request must carry the login
   (`admin` and that password, HTTP Digest); otherwise the answer is 401, which makes a browser ask for it.

After a password is saved the status page says what the browser is about to ask for (the user name `admin` and
that password), then reloads itself so that the browser does ask. After one is removed it reloads at once.

When the module joins the home Wi-Fi, ESPHome shuts the setup Wi-Fi at once, and phones close the page when the network goes.
So everything the owner needs afterwards is on the screen before the tap that joins ("One tap left"). A page that
is still open treats five failed requests in a row while joining as the normal ending ("You should be connected")
and says how to confirm it. A failed join brings back the Wi-Fi password screen with the password still in the box.

Each page carries the pictures it names (`img: 'name'` in its `SHOT` table), written into it at build time. The
walkthrough has six WebP renders, about 115 kB, which makes it about 140 kB gzipped; the status page has two and
is about 58 kB. Opened as a plain file a page loads them from `pictures/` instead.

What the status page cannot show, because the module does not know it: how far through a cycle the dryer is (it
reports the time left, not the cycle's length), and when a cycle finished (the module has no clock).

The web server runs on its own task. Everything it shares with the main loop sits behind one lock; requests from the
page only set state, and the main loop does the bus and flash work.

## Security

What is protected, and by what:

| Surface | Release build | Protection |
|---------|---------------|------------|
| Setup Wi-Fi | up until the module is on Wi-Fi, at most 30 minutes after a start | none out of the box; WPA2 once the owner has chosen a password |
| Walkthrough and its `/dl/` commands | setup Wi-Fi only | being within Wi-Fi range during setup; the setup Wi-Fi's password once there is one |
| Status page, `/dl/status`, `/dl/report`, ESPHome's web addresses (port 80) | home network | none out of the box; digest login, user `admin`, once the owner has chosen a password. Another website's page is refused either way |
| `/dl/password` (port 80) | setup Wi-Fi and home network | on the home network: the login as above, and the header only the module's own pages send |
| Home Assistant API (port 6053) | home network | ESPHome: the first client within 30 minutes of a start sets the key; encrypted afterwards |
| Firmware over the network | not possible to push | the module fetches from one HTTPS address, checks the certificate and the checksum |
| Serial header J2 | physical access | none; whoever can open the module owns it |

- **The owner's password.** No module has one when it is made, and `flash.sh` writes nothing but the firmware. The
  owner may choose one on the walkthrough's last screen: 8 to 63 printable characters without spaces, because it
  is also the setup Wi-Fi's WPA2 password. It is stored with the module's other settings (ESPHome preferences: four
  marker bytes, then the text), so firmware updates keep it and the five-restart reset clears it, which is the way
  out of a forgotten one. The firmware reads it at start-up, before Wi-Fi starts, sets it as the setup Wi-Fi's
  password and replaces the placeholder login of the status page with it. A stored value that does not pass the
  same check counts as "no password". When it is chosen, the status page asks for it at once; the setup Wi-Fi the
  owner is on is left as it is, because changing it would cut off their phone, and takes it at the next start.
- **Why none out of the box.** A password of its own for every module has to be printed and handed over with it,
  which was not wanted. One password shared by every module would be in this public repository, would encrypt
  nothing against anyone who looked it up, and is the kind of default that the UK's product security rules (in
  force since April 2024) do not allow. So the honest state of a new module is "open". What that leaves open: while the
  setup Wi-Fi is up (until the module is on Wi-Fi, at most 30 minutes after a start), anyone within Wi-Fi range of the
  dryer can join it, use the walkthrough, including choosing the password, and listen to the home Wi-Fi password
  as it is typed in. And until the owner chooses a password, anyone on the home network can open the status page
  and use its controls.
- **Changing it later** is done on the status page, which asks for the current one first if there is one. The
  address that does it is a plain GET, as on the setup Wi-Fi, so on the home network it also requires the header
  `X-Dryer-Link`. A picture or a link on any website can make the owner's browser fetch an address, but cannot add
  a header; a script from another site can only add one if the module agrees to it in advance, and the module
  answers no such request. The new password travels in the address of a plain web request over the home Wi-Fi,
  which is how the Wi-Fi's own password reaches the module on the setup Wi-Fi too.
- **No secrets in the firmware.** The configuration's `web_server: auth:` carries a placeholder only to compile the
  login in; it never applies, because the firmware overwrites or clears it before the network is up.
- **The password is never served** by the status JSON or the report. ESPHome logs the setup Wi-Fi's password once when
  the setup Wi-Fi starts; the log is reachable only through the module's web addresses (behind that password) and Home
  Assistant. In the test build those have no login, so there the log is open to the home network.
- **Updates are not signed.** Trust is the TLS certificate of the update address plus the checksum in the manifest
  fetched from the same address. Whoever controls this repository's GitHub Pages controls every module. Mitigation:
  two-factor sign-in on the GitHub account; publishing needs a deliberate manual run of the workflow; and the
  `github-pages` environment deploys only from `main` and only after the account owner approves the run. The last
  rule matters because code is pushed with a deploy key kept on a computer: a stolen key can change the code and
  the workflow, but cannot publish.
- **Adoption window.** For 30 minutes after a start, anyone on the home network who speaks ESPHome's API can adopt
  an unadopted module. That is ESPHome's provisioning model; the window is the protection.
- The test build is open on purpose (see README). It must not be installed for a customer.

## Health readings and what leaves the home

Diagnostic entities, no new code: ESPHome's `internal_temperature` (the chip's sensor; the driver switches range by
itself and covers -40 to 125 °C), `debug` (last restart reason, free memory, longest main-loop pass), and two
counters the bus component already kept, `get_crc_errors()` and `get_dropped_requests()`. Scan questions that go
unanswered during learning are not counted as "unanswered"; only polls and commands are. The counters start at zero
at every restart. They are not part of the feature list: they describe the module, not the dryer, so they are never
hidden.

No alarm thresholds are built in, because nothing has been measured on a real module yet. Not measurable on this
board: the supply voltage (IO0 and IO1, the free pins that could measure it, are not connected).

What a module sends beyond the home network, checked in ESPHome 2026.10.2's source: one thing, the update check. It
is an HTTPS GET of the manifest, and of the firmware when one is installed, with ESPHome's generic `User-Agent` and
no other headers, cookies, parameters or body. There is no time server, no MQTT, no cloud API. Home Assistant
connects to the module, not the other way round. GitHub Pages gives a repository's owner no request logs.

## Updates

- `update: platform: http_request` checks `https://jdbressler.github.io/dryer-link/firmware/manifest.json` shortly
  after start-up and every 4 hours. "A different version is offered" means the manifest's `version` is not this
  firmware's `version` (so publishing an older version again rolls every module back).
- `dryer_link` looks every 5 minutes: if a version is offered, the module is on Wi-Fi, nobody is in setup, nothing
  is being learned or checked, and the dryer is not running, paused or in a delayed start, it installs. The module
  restarts into the new version.
- A release can carry one line on what is new, written for the owner (the manifest's `summary`, typed when the
  release is published). The status page shows it with the newer version; without one it shows no line. A release
  that arrives while the page is open is shown without its line and its "Release notes" link until the page loads
  again, because ESPHome sends those two only when a page connects.
- The download is checked against the manifest's md5 before it is used. A new version that fails to start is rolled
  back by the bootloader (ESPHome marks a version good after one minute of running).
- Brake: before each try the module records, in flash, the offered firmware's checksum and a count. While the same
  firmware stays on offer, the next try waits 5 minutes, then 20, 80, 320, up to 24 hours. A different firmware on
  offer starts again at once. If the count cannot be saved, nothing is installed. This keeps a release that never
  takes from rewriting a megabyte of flash every few minutes on every module.
- Hosting: GitHub Pages, deployed by `.github/workflows/build.yml` when it is started by hand with the version typed
  in. GitHub's release downloads were not used because they redirect to long signed addresses, which ESPHome's HTTP
  client needs larger buffers for; ESPHome's documentation recommends Pages for this.
- The firmware trusts the full list of certificate authorities, not ESPHome's shorter default list, so that a change
  of authority at GitHub cannot cut modules off. Checked 2026-11-22: the update address presents a Let's Encrypt
  certificate that chains to ISRG Root X1, which is on the list. The list is as old as the firmware, so publish a
  build on a current ESPHome at least once a year even if nothing else has changed.
- Known limit: a version that starts, runs for a minute, and then cannot reach Wi-Fi or the update address is not
  rolled back and cannot be replaced over the network. Try every release on a module before publishing it.
- Known limit: the update address is fixed in every module. See README, "Publishing a release".

## What is known about GE dryers (2026-11-22)

Measured on the owner's dryer:
- **GTD65GBSJ3WS** (top-load-matching gas dryer): classic bus, address 0x2B. Answers 0x0001 0x0002 0x0008 0x2000
  0x2001 0x2002 0x2007 0x200A 0x200E 0x2010 0x2012 0x201B 0x201C 0x201D 0x2038 0x2039 0x2040 0x2041. Stop and
  Extended Tumble work. Start commands are acknowledged and ignored. The dryer polls 0x6003 at address 0xBF (GE's
  Connect Module) every 5 s. Not checked: the value of its appliance type, and whether it answers a broadcast read
  of it; if it does not, the search falls back to the model number.

From public sources, not measured here:
- **GFD48GSSK0WW** (front-load gas dryer; mguaylam/esphome-gea, `devices/dryer/GFD48GSSK0WW.yaml`): classic bus,
  address 0x24. Answers 0x0001 0x0002 0x2000 0x2001 0x2002 0x2007 0x200A 0x2010 0x2012 0x201B 0x201C and nothing
  else of 2,445 codes scanned; no appliance type; no writable data point found.
- **Older "Hawk" and "Viper" dryers** (GE interface documents as republished in doitaljosh/geabus-documentation):
  classic bus, address 0x24; 0x0001 0x0002 0x2000 0x2001 0x2002 0x2003 (cycle count) 0x2004 (service error codes)
  0x2005 0x2007 0x200A 0x200E 0x200F 0x2010; no appliance type, no door.
- **GE's own adapter** (geappliances/home-assistant-adapter, tiny-gea-api, home-assistant-bridge): GEA3 only; the
  adapter is 0xE4, the appliance 0xC0; it subscribes and falls back to polling. Its compatibility list names GFD,
  GFV, HFD and PFD dryers. A GEA2 dryer does not answer it at all.
- **PFQ97HSPVDS** (Ultrafast Combo; mguaylam/esphome-gea): GEA3; Extended Tumble is read at 0x2053 and written at
  0x2051.

What follows from that, and is covered by pretend dryers in the tests: dryers at 0x24 and 0x2B, with and without an
appliance type, with and without a door on the bus, with and without writable options, on either bus. What does not
follow: that any dryer other than the GTD65GBSJ3WS has been seen working with this firmware.

## Testing
See README, "What is tested". Plan for hardware: a spare module flashed through the adapter and plugged into the
dryer in place of the installed one, which stays untouched as the known-good fallback.

## Not done
- **Hidden Wi-Fi networks.** The walkthrough lets the owner type a network's name, but whether the module then
  joins a hidden network has not been tried.
- **Signed firmware**, and a second update address as a fallback.
- **A trial channel** for releases (publish to a few modules first).
- The final product name.
- Whether the full scan should be startable from the status page.
