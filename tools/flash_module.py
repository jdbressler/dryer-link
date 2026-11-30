#!/usr/bin/env python3
"""Flash one Dryer Link module through the USB-serial adapter.

Every module gets the same firmware and nothing else: no password is made up here and nothing is written beside the
firmware. A module's owner may choose a password in the setup walkthrough; until then it has none.

Run it through flash.sh, which builds the firmware first and finds the right Python. Directly:

  python tools/flash_module.py BUILD_DIR [--port PORT] [--keep]

  BUILD_DIR   where ESPHome built the firmware, for example .esphome/build/dryer-link
  --keep      re-flash the firmware only: the module keeps its Wi-Fi details, what it learned and its owner's
              password (without --keep the whole module is wiped and is as new)

Needs the esptool that comes with ESPHome (version 5).
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path


def module_name(mac: str) -> str:
    """The name the module gives itself (and its setup network): dryer-link- plus the last six digits of its MAC."""
    return "dryer-link-" + mac.replace(":", "").lower()[-6:]


def find_port() -> str | None:
    import glob

    ports = sorted(glob.glob("/dev/cu.usbserial*") + glob.glob("/dev/cu.wchusbserial*") + glob.glob("/dev/ttyUSB*"))
    return ports[0] if ports else None


def run_esptool(args: list[str]) -> tuple[int, str]:
    """Runs esptool, showing what it prints and keeping a copy."""
    proc = subprocess.Popen([sys.executable, "-m", "esptool", *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    seen = []
    assert proc.stdout is not None
    for line in proc.stdout:
        sys.stdout.write(line)
        sys.stdout.flush()
        seen.append(line)
    return proc.wait(), "".join(seen)


def main() -> int:
    ap = argparse.ArgumentParser(description="Flash one Dryer Link module.")
    ap.add_argument("build_dir", type=Path)
    ap.add_argument("--port")
    ap.add_argument("--keep", action="store_true", help="firmware only; keep Wi-Fi details, what it learned and the owner's password")
    args = ap.parse_args()

    firmware = args.build_dir / "build" / "firmware.factory.bin"
    if not firmware.is_file():
        print(f"No built firmware in {args.build_dir}. Run flash.sh, which builds it first.")
        return 2

    port = args.port or find_port()
    if port is None:
        print("USB-serial adapter not found. Is it plugged in?")
        return 3

    # The factory image is the bootloader, the partition table, an empty "which slot to start" record and the
    # firmware. The stored settings lie behind it: --keep leaves them alone, a first flash erases the whole chip.
    if args.keep:
        print(f"Flashing the firmware through {port}; the module keeps its settings")
        wipe = []
    else:
        print(f"Wiping and flashing the module through {port}")
        wipe = ["--erase-all"]
    code, out = run_esptool(
        ["--chip", "esp32c3", "--port", port, "--baud", "460800", "write-flash", *wipe,
         "--flash-mode", "keep", "--flash-freq", "keep", "--flash-size", "keep", "0x0", str(firmware)]
    )
    if code != 0:
        return 1
    mac = re.search(r"MAC:\s*([0-9a-fA-F:]{17})", out)
    name = module_name(mac.group(1)) if mac else "the module"
    print(f"\nDone: {name}" + (" has the new firmware and its settings." if args.keep else ". That is also the name of its setup network."))
    return 0


if __name__ == "__main__":
    sys.exit(main())
