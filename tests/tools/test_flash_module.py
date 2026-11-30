#!/usr/bin/env python3
"""Checks tools/flash_module.py without a module: the commands it would give esptool, and that it writes the
firmware and nothing else.

  python3 tests/tools/test_flash_module.py
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import flash_module as fm  # noqa: E402

failed = 0
checks = 0


def check(ok, what, detail=""):
    global failed, checks
    checks += 1
    if not ok:
        failed += 1
        print(f"  FAILED: {what}" + (f"\n     got: {detail}" if detail else ""))


# A stand-in for esptool: notes how it was called and prints what the real one prints about the chip.
FAKE_ESPTOOL = r'''
import json, os, sys
json.dump(sys.argv[1:], open(os.path.join(os.environ["FAKE_ESPTOOL_OUT"], "args.json"), "w"))
print("esptool v5.4.0")
print("Connected to ESP32-C3 on /dev/cu.usbserial-0001:")
print("Chip type:          ESP32-C3 (QFN32) (revision v0.4)")
if os.environ.get("FAKE_ESPTOOL_MAC", "1") == "1":
    print("MAC:                24:58:7c:3f:a2:c4")
sys.exit(int(os.environ.get("FAKE_ESPTOOL_EXIT", "0")))
'''


def run_tool(tmp: Path, *args, exit_code=0, mac=True):
    fake = tmp / "fake"
    (fake / "esptool").mkdir(parents=True, exist_ok=True)
    (fake / "esptool" / "__main__.py").write_text(FAKE_ESPTOOL)
    (fake / "esptool" / "__init__.py").write_text("")
    out = tmp / "out"
    if out.exists():
        for f in out.iterdir():
            f.unlink()
    out.mkdir(exist_ok=True)
    env = dict(os.environ, PYTHONPATH=str(fake), FAKE_ESPTOOL_OUT=str(out), FAKE_ESPTOOL_EXIT=str(exit_code), FAKE_ESPTOOL_MAC="1" if mac else "0")
    r = subprocess.run([sys.executable, str(ROOT / "tools" / "flash_module.py"), *args], capture_output=True, text=True, env=env, cwd=tmp)
    return r, out


def main():
    check(fm.module_name("24:58:7C:3F:A2:C4") == "dryer-link-3fa2c4", "module name from its MAC")

    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        build = tmp / "bld" / "build"
        build.mkdir(parents=True)
        (build / "firmware.factory.bin").write_bytes(b"\xe9" + b"\x00" * 1000)
        image = str(Path("bld") / "build" / "firmware.factory.bin")
        before = sorted(p.relative_to(tmp).as_posix() for p in tmp.rglob("*") if "fake" not in p.parts and "out" not in p.parts)

        print("a first flash")
        r, out = run_tool(tmp, "bld", "--port", "/dev/fake")
        check(r.returncode == 0, "exit code", r.stdout + r.stderr)
        args = json.load(open(out / "args.json"))
        check(args[:6] == ["--chip", "esp32c3", "--port", "/dev/fake", "--baud", "460800"], "chip, port and speed", str(args))
        check("write-flash" in args and "--erase-all" in args, "the module is wiped as it is flashed", str(args))
        check(args[-2:] == ["0x0", image], "the firmware image at 0 is the only thing written", str(args))
        check("dryer-link-3fa2c4" in r.stdout, "the module's name is shown", r.stdout)
        check("assword" not in r.stdout + r.stderr, "nothing about a password: a new module has none", r.stdout)

        print("re-flashing with --keep")
        r, out = run_tool(tmp, "bld", "--port", "/dev/fake", "--keep")
        args = json.load(open(out / "args.json"))
        check(r.returncode == 0 and "--erase-all" not in args, "nothing is wiped", str(args))
        check(args[-2:] == ["0x0", image], "only the firmware image is written", str(args))

        print("the chip's address is not in the output")
        r, out = run_tool(tmp, "bld", "--port", "/dev/fake", mac=False)
        check(r.returncode == 0 and "Done" in r.stdout, "still reported as done", r.stdout)

        print("a flash that fails")
        r, out = run_tool(tmp, "bld", "--port", "/dev/fake", exit_code=2)
        check(r.returncode == 1 and "Done" not in r.stdout, "reported as failed", str(r.returncode) + r.stdout)

        print("no firmware built")
        r, out = run_tool(tmp, "nowhere", "--port", "/dev/fake")
        check(r.returncode == 2 and not (out / "args.json").exists(), "stops before touching the module", r.stdout)

        after = sorted(p.relative_to(tmp).as_posix() for p in tmp.rglob("*") if "fake" not in p.parts and "out" not in p.parts)
        check(after == before, "the tool leaves no files behind", str(set(after) - set(before)))

    print(f"{checks} checks, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
