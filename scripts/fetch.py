#!/usr/bin/env python3
"""Fetch all split-time lists of a RaceResult live event (protiming.ch) into data/raw/."""
import json, sys, time, pathlib, urllib.parse, urllib.request

EVENT = sys.argv[1] if len(sys.argv) > 1 else "437781"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / EVENT
OUT.mkdir(parents=True, exist_ok=True)

def get(url, **params):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))

cfg = get(f"https://my.raceresult.com/{EVENT}/live/config", lang="de")
(OUT / "config.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=1))
server = "https://" + cfg["server"]
print(cfg["eventname"], "| lists:", [l["ShowAs"] for l in cfg["TabConfig"]["Lists"]])

for lst in cfg["TabConfig"]["Lists"]:
    name = lst["Name"]
    slug = name.split("|")[-1]
    base = dict(key=cfg["key"], listname=name, page="live", contest=lst["Contest"], r="all", l=0)
    first = get(f"{server}/{EVENT}/live/list", **base)
    selectors = [s for s in first["list"].get("SelectorResults") or [] if s["ResultID"] != -1]
    bundle = {"list": lst, "DataFields": first["DataFields"], "selectors": selectors,
              "latest": first["data"], "splits": {}}
    for s in selectors:
        time.sleep(0.3)
        d = get(f"{server}/{EVENT}/live/list", **base, selectorResult=s["ResultID"])
        bundle["splits"][str(s["ResultID"])] = d["data"]
        n = sum(len(v) for v in d["data"].values()) if isinstance(d["data"], dict) else len(d["data"])
        print(f"  {slug:12} {s['ShowAs']:16} {n} rows")
    (OUT / f"{slug}.json").write_text(json.dumps(bundle, ensure_ascii=False, indent=1))
