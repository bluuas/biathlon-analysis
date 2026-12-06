/* RR loader – reads a RaceResult live event (as used by protiming.ch) or a CSV in the browser and
   turns it into one normalised model. Shared by the analysis page and the speaker dashboard.
   Plain script: defines the global `RR`. Also loadable in node (module.exports) for testing.

   Model:
   { title, eventId, source:'event'|'csv', fetchedAt, eventOver,
     races:[{ slug, label, short, nShoot, tp:[pointKey…], points:[{name,kind,n}], noPenLine,
              athletes:[{ id, bib, name, year, club, cat, status, sh:[misses…], startTod (sec of day|null),
                          t:{pointKey:sec}, raw:{pointName:sec}, flags:[…] }] }] }
   pointKey: lap{n}_pass, lap{n}_pass2 … (1st, 2nd … split on lap n) | s{n}_in | s{n}_out |
             pen{n}_exit (first passage after shooting n) | finish.  race.tp = the keys in course order.   */
(function (root) {
  "use strict";
  const UA = {};
  function secs(t) {                       // '23:13,8' | '1:02:03.4' | '10:30:01,0' -> seconds
    t = String(t == null ? "" : t).trim();
    if (!/^[\d:]+([.,]\d+)?$/.test(t)) return null;
    let v = 0;
    for (const p of t.replace(",", ".").split(":")) v = v * 60 + parseFloat(p);
    return Math.round(v * 10) / 10;
  }
  function classify(name) {                // timing-point name -> {kind, n}
    const s = String(name);
    let m;
    if (/^start/i.test(s)) return { kind: "start" };
    if (/^(ziel|finish|arriv)/i.test(s)) return { kind: "finish" };
    if ((m = s.match(/schie(?:ss|ß)en\s*(\d+)\s*(ein|aus)/i)) || (m = s.match(/(?:range|shoot\w*|tir)\s*(\d+)\s*(in|out|ein|aus)/i)))
      return { kind: /^(ein|in)$/i.test(m[2]) ? "in" : "out", n: +m[1] };
    return { kind: "pass" };
  }
  function parseInput(str) {               // event id, my.raceresult.com/<id>/… link -> {eventId} ; else null
    str = String(str || "").trim();
    let m;
    if (/^\d{4,8}$/.test(str)) return { eventId: str };
    if ((m = str.match(/raceresult\.com\/(\d{4,8})/i))) return { eventId: m[1] };
    if ((m = str.match(/[?&#](?:eventid|event|id)=(\d{4,8})/i))) return { eventId: m[1] };
    return null;
  }
  async function getJSON(url, params) {
    const q = params ? "?" + Object.entries(params).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&") : "";
    const r = await fetch(url + q, { cache: "no-store", headers: UA });
    if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
    const txt = await r.text();
    try { return JSON.parse(txt); } catch (e) { throw new Error("Unexpected answer from timing server: " + txt.slice(0, 80)); }
  }
  /* --- low-level access ---------------------------------------------------------------- */
  async function getConfig(eventId, page) {      // -> {eventId, page, key, server, title, eventOver, lists:[{name,label,contest,slug}]}
    let cfg = null, lastErr;
    for (const pg of page ? [page] : ["live", "results"]) {
      try { cfg = await getJSON("https://my.raceresult.com/" + eventId + "/" + pg + "/config", { lang: "de" }); page = pg; break; }
      catch (e) { lastErr = e; }
    }
    if (!cfg) throw new Error("Event " + eventId + " not found or has no public live page (" + (lastErr && lastErr.message) + ")");
    const lists = ((cfg.TabConfig && cfg.TabConfig.Lists) || []).map(l => ({
      name: l.Name, label: l.ShowAs || l.Name.split("|").pop(), contest: l.Contest || "0", slug: l.Name.split("|").pop() }));
    return { eventId: String(eventId), page, key: cfg.key, server: "https://" + (cfg.server || "my.raceresult.com"),
             title: cfg.eventname || "Event " + eventId, eventOver: !!cfg.EventOver, lists };
  }
  function fieldIndex(F) {
    const find = re => F.findIndex(f => re.test(f));
    return { bib: find(/^BIB$/i), id: find(/^ID$/i), rank: find(/RANK/i), name: find(/AnzeigeName|DisplayName|^LFNAME$|^FLNAME$|NAME/i),
             year: find(/^YEAR$|YOB/i), club: find(/^CLUB$/i), shoot: find(/Schiessen|Shoot/i),
             selName: find(/^SelectorName$/i), time: find(/SELECTORTIMETEXT/i), isNew: find(/neuZeit/i) };
  }
  function flatten(data, cat, out) {             // {group:{group:[rows]}} -> [{cat,row}]
    out = out || [];
    if (Array.isArray(data)) { for (const r of data) out.push({ cat: cat || "", row: r }); }
    else if (data && typeof data === "object") for (const k of Object.keys(data)) flatten(data[k], String(k).replace(/^#\d+_/, ""), out);
    return out;
  }
  /* one list at one timing point (selectorId omitted = the "latest result" view the public page shows) */
  async function fetchList(cfg, list, selectorId) {
    const p = { key: cfg.key, listname: list.name, page: cfg.page, contest: list.contest, r: "all", l: 0 };
    if (selectorId != null) p.selectorResult = selectorId;
    const d = await getJSON(cfg.server + "/" + cfg.eventId + "/" + cfg.page + "/list", p);
    const ix = fieldIndex(d.DataFields || []);
    const rows = flatten(d.data).map(({ cat, row }) => rowInfo(ix, row, cat));
    const selectors = ((d.list && d.list.SelectorResults) || []).filter(s => s.ResultID !== -1).map(s => ({ id: s.ResultID, name: s.ShowAs }));
    return { rows, selectors, interval: d.LiveUpdateInterval || 10 };
  }
  function rowInfo(ix, r, cat) {
    const g = i => (i >= 0 && r[i] != null ? String(r[i]) : "");
    const shTxt = g(ix.shoot);
    return { id: g(ix.id) || g(ix.bib), bib: parseInt(g(ix.bib), 10) || 0, name: g(ix.name), year: g(ix.year), club: g(ix.club), cat,
             status: g(ix.rank), sh: shTxt ? shTxt.split(/\s*-\s*/).map(x => (/^\d+$/.test(x.trim()) ? +x : null)) : [],
             point: g(ix.selName), timeText: g(ix.time), time: secs(g(ix.time)), isNew: g(ix.isNew) !== "" };
  }
  async function pool(items, n, fn) {
    const out = new Array(items.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
    return out;
  }
  /* --- normalisation ------------------------------------------------------------------- */
  /* The "Durchlauf N" labels are only a passage counter on one timing line, so their meaning shifts with
     every missed read. Derive the position on the course from chronology instead. Works on partial
     (mid-race) data too. Layout assumed: passage line once per lap out on the course and again right
     after the penalty loop. */
  function normalise(raw, points, nShoot) {
    const t = {}, flags = [], passes = [];
    for (const p of points) {
      const v = raw[p.name]; if (v == null) continue;
      if (p.kind === "finish") t.finish = v;
      else if (p.kind === "in") t["s" + p.n + "_in"] = v;
      else if (p.kind === "out") t["s" + p.n + "_out"] = v;
      else if (p.kind === "pass") passes.push(v);
    }
    passes.sort((a, b) => a - b);
    const seen = {};
    for (const x of passes) {
      let k = 0;
      for (let n = 1; n <= nShoot; n++) if (t["s" + n + "_out"] != null && t["s" + n + "_out"] <= x) k = n;
      const c = (seen[k] = (seen[k] || 0) + 1);
      // k = shootings completed before this passage; first passage after a shooting = line behind the penalty loop
      const j = k === 0 ? c : c - 1;                       // j-th lap split within lap k+1 (0 = penalty-loop exit)
      t[j === 0 ? "pen" + k + "_exit" : "lap" + (k + 1) + "_pass" + (j > 1 ? j : "")] = x;
    }
    if (t.finish != null && nShoot && t.lap1_pass == null) flags.push("no lap-1 passage");
    return { t, flags };
  }
  function pointOrder(nShoot) {
    const o = [];
    const laps = n => ["", 2, 3, 4].map(j => "lap" + n + "_pass" + j);
    for (let n = 1; n <= nShoot; n++) o.push(...laps(n), "s" + n + "_in", "s" + n + "_out", "pen" + n + "_exit");
    o.push(...laps(nShoot + 1), "finish");
    return o;
  }
  function median(a) { a = a.filter(v => v != null).sort((x, y) => x - y); if (!a.length) return null; const m = (a.length - 1) / 2; return (a[Math.floor(m)] + a[Math.ceil(m)]) / 2; }
  /* rawRace: {slug,label,points:[{name}], athletes:[{…, raw:{pointName:sec}, startTod}]} */
  function buildRace(rr) {
    const points = rr.points.map(p => Object.assign({ name: p.name }, classify(p.name)));
    const nShoot = Math.max(0, ...points.filter(p => p.kind === "in" || p.kind === "out").map(p => p.n),
                            ...rr.athletes.map(a => (a.sh || []).length));
    const athletes = rr.athletes.map(a => {
      const n = normalise(a.raw, points, nShoot);
      const sh = (a.sh || []).slice(); while (sh.length < nShoot) sh.push(null);
      return Object.assign({}, a, { sh, t: n.t, flags: n.flags });
    }).sort((a, b) => a.bib - b.bib);
    // is there really a timing line right after the penalty loop? (clean shooters reach it within seconds)
    const z = [];
    for (const a of athletes) for (let n = 1; n <= nShoot; n++)
      if (a.sh[n - 1] === 0 && a.t["pen" + n + "_exit"] != null && a.t["s" + n + "_out"] != null) z.push(a.t["pen" + n + "_exit"] - a.t["s" + n + "_out"]);
    const noPenLine = nShoot > 0 && z.length >= 2 && median(z) > 45;
    if (noPenLine) for (const a of athletes) {           // treat every passage as a lap split instead
      const ps = points.filter(p => p.kind === "pass").map(p => a.raw[p.name]).filter(v => v != null).sort((x, y) => x - y);
      for (const k of Object.keys(a.t)) if (/^(lap|pen)/.test(k)) delete a.t[k];
      const seen = {};
      for (const x of ps) { let k = 0; for (let n = 1; n <= nShoot; n++) if (a.t["s" + n + "_out"] != null && a.t["s" + n + "_out"] <= x) k = n;
        const c = (seen[k] = (seen[k] || 0) + 1); a.t["lap" + (k + 1) + "_pass" + (c > 1 ? c : "")] = x; }
      for (let n = 1; n <= nShoot; n++) if (a.t["s" + n + "_out"] != null) a.t["pen" + n + "_exit"] = a.t["s" + n + "_out"];
    }
    const cnt = {}, timed = athletes.filter(a => a.t.finish != null).length;
    for (const a of athletes) for (const k in a.t) cnt[k] = (cnt[k] || 0) + 1;
    const started = athletes.filter(a => Object.keys(a.t).length).length;
    const tp = pointOrder(nShoot).filter(k => k === "finish" || (cnt[k] || 0) > Math.max(timed, started) / 2);
    // a passage that most athletes do not have is a stray read (or an extra loop) – flag it, keep it out of the timeline
    for (const a of athletes) if (Object.keys(a.t).some(k => !tp.includes(k)) && started > 3) a.flags.push("extra passage read");
    return { slug: rr.slug, label: rr.label, short: rr.short || rr.label, nShoot, tp, points, noPenLine, athletes };
  }
  /* --- full event ---------------------------------------------------------------------- */
  async function loadList(cfg, list, onProgress) {
    const first = await fetchList(cfg, list);
    if (!first.selectors.length) return null;                   // list has no split selector -> not usable
    const ath = new Map();
    for (const r of first.rows) ath.set(r.id, { id: r.id, bib: r.bib, name: r.name, year: r.year, club: r.club, cat: r.cat, status: r.status, sh: r.sh, raw: {}, startTod: null });
    let done = 0;
    await pool(first.selectors, 6, async s => {
      const d = await fetchList(cfg, list, s.id);
      const isStart = classify(s.name).kind === "start";
      for (const r of d.rows) { const a = ath.get(r.id); if (!a || r.time == null) continue; if (isStart) a.startTod = r.time; else a.raw[s.name] = r.time; }
      if (onProgress) onProgress(list, ++done, first.selectors.length);
    });
    return buildRace({ slug: list.slug, label: list.label, points: first.selectors.filter(s => classify(s.name).kind !== "start"), athletes: [...ath.values()] });
  }
  async function loadEvent(eventId, opts) {
    opts = opts || {};
    const cfg = await getConfig(eventId, opts.page);
    const races = [];
    let li = 0;
    for (const list of cfg.lists) {
      li++;
      const race = await loadList(cfg, list, (l, d, n) => opts.onProgress && opts.onProgress({ list: l.label, listIndex: li, lists: cfg.lists.length, done: d, total: n }));
      if (race && race.athletes.length) races.push(race);
    }
    if (!races.length) throw new Error("This event has no result lists with split times.");
    shortLabels(races);
    return { title: cfg.title, eventId: cfg.eventId, source: "event", fetchedAt: new Date().toISOString(), eventOver: cfg.eventOver, races };
  }
  function shortLabels(races) {
    for (const r of races) { const m = String(r.slug || "").match(/(\d+(?:[.,]\d+)?)\s*km/i); r.short = m && !r.label.includes(m[1] + " km") ? m[1] + " km · " + r.label : r.label; }
  }
  /* --- CSV ----------------------------------------------------------------------------- */
  const CSV_FIXED = ["race", "category", "bib", "name", "year", "club", "status", "start"];
  function fmtRaw(v) { if (v == null) return ""; const neg = v < 0; v = Math.abs(v); const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = (v % 60).toFixed(1);
    return (neg ? "-" : "") + (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + s.padStart(4, "0"); }
  function toCSV(model) {
    const nS = Math.max(...model.races.map(r => r.nShoot)), pts = [];
    for (const r of model.races) for (const p of r.points) if (!pts.includes(p.name)) pts.push(p.name);
    const esc = v => { v = v == null ? "" : String(v); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = [...CSV_FIXED, ...Array.from({ length: nS }, (_, i) => "shoot" + (i + 1)), ...pts];
    const lines = [head.map(esc).join(",")];
    for (const r of model.races) for (const a of r.athletes)
      lines.push([r.label, a.cat, a.bib, a.name, a.year, a.club, a.status, fmtRaw(a.startTod), ...Array.from({ length: nS }, (_, i) => (a.sh[i] == null ? "" : a.sh[i])), ...pts.map(p => fmtRaw(a.raw[p]))].map(esc).join(","));
    return lines.join("\n") + "\n";
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, "");
    const firstLine = text.split(/\r?\n/, 1)[0];
    const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : (firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",");
    const rows = []; let row = [], cur = "", q = false;
    for (let i = 0; i < text.length; i++) { const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some(x => x !== "")) rows.push(row); row = []; }
      else cur += c; }
    row.push(cur); if (row.some(x => x !== "")) rows.push(row);
    return rows;
  }
  function fromCSV(text, title) {
    const rows = parseCSV(text); if (rows.length < 2) throw new Error("The CSV file is empty.");
    const head = rows[0].map(h => h.trim()), low = head.map(h => h.toLowerCase());
    const col = n => low.indexOf(n);
    if (col("name") < 0 || col("bib") < 0) throw new Error('CSV needs at least the columns "bib" and "name" plus one column per timing point (see the downloadable example).');
    const shootCols = low.map((h, i) => (/^shoot\d+$/.test(h) ? i : -1)).filter(i => i >= 0).sort((a, b) => +low[a].slice(5) - +low[b].slice(5));
    const ptCols = head.map((h, i) => i).filter(i => !CSV_FIXED.includes(low[i]) && !shootCols.includes(i));
    const byRace = new Map();
    rows.slice(1).forEach((r, n) => {
      const g = k => (col(k) >= 0 ? (r[col(k)] || "").trim() : "");
      const label = g("race") || "Race";
      if (!byRace.has(label)) byRace.set(label, { slug: label, label, used: new Set(), athletes: [] });
      const race = byRace.get(label), raw = {};
      for (const i of ptCols) { const v = secs(r[i]); if (v != null) { raw[head[i]] = v; race.used.add(i); } }
      race.athletes.push({ id: label + "#" + (g("bib") || n), bib: parseInt(g("bib"), 10) || 0, name: g("name"), year: g("year"), club: g("club"), cat: g("category") || label,
        status: g("status"), sh: shootCols.map(i => (/^\d+$/.test((r[i] || "").trim()) ? +r[i] : null)), startTod: secs(g("start")), raw });
    });
    const races = [...byRace.values()].map(rc => {
      const race = buildRace({ slug: rc.slug, label: rc.label, points: ptCols.filter(i => rc.used.has(i)).map(i => ({ name: head[i] })), athletes: rc.athletes });
      // without a status column: rank finishers by time
      if (col("status") < 0) { const fin = race.athletes.filter(a => a.t.finish != null).sort((a, b) => a.t.finish - b.t.finish); fin.forEach((a, i) => (a.status = String(i + 1))); }
      return race;
    });
    shortLabels(races);
    return { title: title || "Imported results", eventId: null, source: "csv", fetchedAt: new Date().toISOString(), eventOver: true, races };
  }
  const RR = { secs, classify, parseInput, getConfig, fetchList, loadList, loadEvent, normalise, buildRace, pointOrder, toCSV, fromCSV, parseCSV, fmtRaw, setHeaders: h => Object.assign(UA, h) };
  root.RR = RR;
  if (typeof module !== "undefined" && module.exports) module.exports = RR;
})(typeof window !== "undefined" ? window : globalThis);
