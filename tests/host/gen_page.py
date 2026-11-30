#!/usr/bin/env python3
"""Print the module's two pages as the C arrays the firmware build embeds (same steps as
components/dryer_link/__init__.py: LIVE switched on, and the pictures a page names written into it)."""
import base64
import gzip
import re
from pathlib import Path

here = Path(__file__).resolve().parent.parent.parent / "components" / "dryer_link"
print("#include <cstddef>\n#include <cstdint>")
for name, symbol in (("setup.html", "DRYER_LINK_PAGE_GZ"), ("status.html", "DRYER_LINK_STATUS_GZ")):
    page = (here / name).read_text(encoding="utf-8")
    assert page.count("const LIVE = false;") == 1 and page.count("{/*PICTURES*/}") == 1, name
    names = sorted(set(re.findall(r"\bimg: '(\w+)'", page)))
    pictures = ", ".join(
        f'{n}: "data:image/webp;base64,{base64.b64encode((here / "pictures" / f"{n}.webp").read_bytes()).decode("ascii")}"'
        for n in names
    )
    page = page.replace("{/*PICTURES*/}", "{" + pictures + "}").replace("const LIVE = false;", "const LIVE = true;")
    gz = gzip.compress(page.encode("utf-8"), compresslevel=9, mtime=0)
    print(f"extern const uint8_t {symbol}[{len(gz)}] = {{{', '.join(str(b) for b in gz)}}};")
    print(f"extern const size_t {symbol}_SIZE = {len(gz)};")
