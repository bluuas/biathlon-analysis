#!/usr/bin/env python3
"""Build the static site and (optionally) offline snapshots.

  site/index.html                      – analysis page; loads any event by number/link or a CSV in the browser
  <slug>-analysis.html (project root)  – self-contained snapshot for every data/model-*.json (for email)
"""
import json, pathlib, re
ROOT = pathlib.Path(__file__).resolve().parent.parent
tpl = (ROOT / "src" / "template.html").read_text()
loader = (ROOT / "src" / "rr-loader.js").read_text()
assert "/*LOADER*/" in tpl and "/*DATA*/null" in tpl
page = tpl.replace("/*LOADER*/", loader)
(ROOT / "site").mkdir(exist_ok=True)
out = ROOT / "site" / "index.html"
out.write_text(page.replace("/*DATA*/null", "null"))
print(out, f"{out.stat().st_size/1024:.0f} kB")
SUB = {"437781": ("Biathlon Lenzerheide", "Sprint, Saturday 5 December 2026 · split times, shooting and ski performance")}
for f in sorted((ROOT / "data").glob("model-*.json")):
    model = json.loads(f.read_text())
    if model.get("eventId") in SUB:
        model["title"], model["subtitle"] = SUB[model["eventId"]]
    payload = json.dumps(model, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    slug = re.sub(r"[^a-z0-9]+", "-", model["title"].lower()).strip("-")
    dest = ROOT / f"{slug}-analysis.html"
    dest.write_text(page.replace("/*DATA*/null", payload))
    print(dest, f"{dest.stat().st_size/1024:.0f} kB")
