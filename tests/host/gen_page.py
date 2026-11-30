#!/usr/bin/env python3
"""Print the setup page as the C array the firmware build embeds (same steps as components/dryer_link/__init__.py)."""
import base64
import gzip
from pathlib import Path

here = Path(__file__).resolve().parent.parent.parent / "components" / "dryer_link"
page = (here / "setup.html").read_text(encoding="utf-8")
assert page.count("const LIVE = false;") == 1 and page.count("{/*PICTURES*/}") == 1
pictures = ", ".join(
    f'{p.stem}: "data:image/webp;base64,{base64.b64encode(p.read_bytes()).decode("ascii")}"'
    for p in sorted((here / "pictures").glob("*.webp"))
)
page = page.replace("{/*PICTURES*/}", "{" + pictures + "}").replace("const LIVE = false;", "const LIVE = true;")
gz = gzip.compress(page.encode("utf-8"), compresslevel=9, mtime=0)
print("#include <cstddef>\n#include <cstdint>")
print(f"extern const uint8_t DRYER_LINK_PAGE_GZ[{len(gz)}] = {{{', '.join(str(b) for b in gz)}}};")
print(f"extern const size_t DRYER_LINK_PAGE_GZ_SIZE = {len(gz)};")
