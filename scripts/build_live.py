#!/usr/bin/env python3
"""Inline src/rr-loader.js into src/live.html -> site/live.html (one self-contained file).
   Optional: build_live.py --embed model.json out.html  embeds a saved RR.loadEvent() model (offline replay/tests)."""
import sys, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
html = (ROOT / "src" / "live.html").read_text()
loader = (ROOT / "src" / "rr-loader.js").read_text().replace("</", "<\\/")
assert "/*LOADER*/" in html
html = html.replace("/*LOADER*/", loader)
dest = ROOT / "site" / "live.html"
if len(sys.argv) >= 4 and sys.argv[1] == "--embed":
    data = pathlib.Path(sys.argv[2]).read_text().replace("</", "<\\/")
    html = html.replace("/*EMBED*/null", data)
    dest = pathlib.Path(sys.argv[3])
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(html)
print(dest, f"{dest.stat().st_size/1024:.0f} kB")
