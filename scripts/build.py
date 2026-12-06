#!/usr/bin/env python3
"""Merge raw per-split lists into one athlete-centric dataset: data/results.json + data/results.csv."""
import json, csv, re, sys, pathlib

EVENT = sys.argv[1] if len(sys.argv) > 1 else "437781"
ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / EVENT

def secs(t):
    """'23:13,8' / '1:02:03,4' -> seconds (float); None if not a time."""
    t = (t or "").strip()
    if not re.fullmatch(r"[\d:]+(,\d+)?", t) or not t:
        return None
    parts = t.replace(",", ".").split(":")
    v = 0.0
    for p in parts:
        v = v * 60 + float(p)
    return round(v, 1)

cfg = json.loads((RAW / "config.json").read_text())
races = []
for lst in cfg["TabConfig"]["Lists"]:
    slug = lst["Name"].split("|")[-1]
    b = json.loads((RAW / f"{slug}.json").read_text())
    F = b["DataFields"]
    ix = {k: F.index(k) for k in ("BIB", "ID", "LICENSE", "AnzeigeName", "YEAR", "CLUB", "SELECTORTIMETEXT")}
    i_rank = next(i for i, f in enumerate(F) if "AUTORANK" in f)
    i_shoot = next(i for i, f in enumerate(F) if "Schiessen1" in f)
    points = [{"id": s["ResultID"], "name": s["ShowAs"]} for s in b["selectors"]]
    athletes = {}
    def rows(data):
        for g, rs in data.items():
            cat = re.sub(r"^#\d+_", "", g)
            for r in rs:
                yield cat, r
    for cat, r in rows(b["latest"]):
        sh = [int(x) if x.strip().isdigit() else None for x in r[i_shoot].split(" - ")]
        athletes[r[ix["ID"]]] = {
            "bib": int(r[ix["BIB"]]), "name": r[ix["AnzeigeName"]], "year": r[ix["YEAR"]],
            "club": r[ix["CLUB"]], "license": r[ix["LICENSE"]], "category": cat,
            "status": r[i_rank], "shooting": sh, "splits": {}, "catRank": {},
        }
    for p in points:
        for cat, r in rows(b["splits"][str(p["id"])]):
            a = athletes[r[ix["ID"]]]
            a["splits"][p["name"]] = secs(r[ix["SELECTORTIMETEXT"]])
            a["splits_raw_" + p["name"]] = r[ix["SELECTORTIMETEXT"]]
            a["catRank"][p["name"]] = r[i_rank]
    races.append({"slug": slug, "label": lst["ShowAs"], "points": [p["name"] for p in points],
                  "athletes": sorted(athletes.values(), key=lambda a: a["bib"])})

# --- normalise: the "Durchlauf N" labels are just a passage counter on one timing line, so their
# meaning shifts with every missed read. Re-derive the course position from chronology instead:
#   lap-1 passage | range 1 in/out | penalty-loop exit 1 | [lap-2 passage] | range 2 in/out |
#   penalty-loop exit 2 | [lap-3 passage] | finish
def normalise(a):
    s = a["splits"]
    t = {"start_tod": a["raw_start"], "s1_in": s.get("Schiessen 1 Ein"), "s1_out": s.get("Schiessen 1 Aus"),
         "s2_in": s.get("Schiessen 2 Ein"), "s2_out": s.get("Schiessen 2 Aus"), "finish": s.get("Ziel")}
    flags = []
    if t["finish"] is None or None in (t["s1_in"], t["s1_out"], t["s2_in"], t["s2_out"]):
        return t, (["no times"] if t["finish"] is None else ["incomplete range times"])
    d = sorted(v for k, v in s.items() if k.startswith("Durchlauf") and v is not None)
    pre = [x for x in d if x < t["s1_in"]]
    mid = [x for x in d if t["s1_out"] < x < t["s2_in"]]
    post = [x for x in d if x > t["s2_out"]]
    t["lap1_pass"] = pre[0] if pre else None
    t["pen1_exit"] = mid[0] if mid else None
    t["lap2_pass"] = mid[1] if len(mid) > 1 else None
    t["pen2_exit"] = post[0] if post else None
    t["lap3_pass"] = post[1] if len(post) > 1 else None
    if not pre: flags.append("no lap-1 passage")
    if len(pre) > 1 or len(mid) > 2 or len(post) > 2: flags.append("extra passage read")
    return t, flags

for r in races:
    counts = {}
    for a in r["athletes"]:
        a["raw_start"] = a["splits_raw_Start"] if "splits_raw_Start" in a else None
        a["timeline"], a["flags"] = normalise(a)
        del a["raw_start"]
        for k, v in a["timeline"].items():
            if v is not None: counts[k] = counts.get(k, 0) + 1
    r["timelinePoints"] = [k for k in ("lap1_pass", "s1_in", "s1_out", "pen1_exit", "lap2_pass", "s2_in",
                                       "s2_out", "pen2_exit", "lap3_pass", "finish")
                           if counts.get(k, 0) > len(r["athletes"]) / 2]

out = {"event": cfg["eventname"], "eventId": EVENT, "races": races}
# keep raw strings out of the main json
for r in races:
    for a in r["athletes"]:
        a["raw"] = {k[11:]: a.pop(k) for k in [k for k in a if k.startswith("splits_raw_")]}
(ROOT / "data" / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))

with open(ROOT / "data" / "results.csv", "w", newline="", encoding="utf-8") as f:
    allpts = []
    for r in races:
        for p in r["points"]:
            if p not in allpts: allpts.append(p)
    w = csv.writer(f)
    w.writerow(["race", "category", "bib", "name", "year", "club", "status", "shoot1", "shoot2"] + allpts)
    for r in races:
        for a in r["athletes"]:
            w.writerow([r["label"], a["category"], a["bib"], a["name"], a["year"], a["club"], a["status"],
                        *a["shooting"]] + [a["raw"].get(p, "") for p in allpts])
print("wrote data/results.json, data/results.csv")
