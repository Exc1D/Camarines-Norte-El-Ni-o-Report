#!/usr/bin/env python3
"""
Build public/data/elnino.json from the OCD Region V El Niño situation workbook.

Only the "Camarines Norte" sheet is used.

The sheet is a human-made report, not a table: municipal summaries and barangay
rows are interleaved, several municipalities put municipal-level facts (water
status, needs, totals) on whichever barangay row was handy, and numbers are
often typed as text ("3,746 HH", "3.68 M", "9,832.800.00"). So this script is
deliberately explicit: every municipality has a small spec saying which cells
hold which facts, and every value written to the output carries the cell it was
read from (``src``) so the website can show its provenance.

Run:  python3 scripts/build_data.py
"""
from __future__ import annotations

import difflib
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / "data/raw/General Situation in regard with El Nino Impacts.xlsx"
GEO_DIR = ROOT / "data/geo-src"
OUT = ROOT / "public/data/elnino.json"

wb = openpyxl.load_workbook(XLSX, data_only=True)
ws = wb["Camarines Norte"]


# --------------------------------------------------------------------------- helpers
def raw(ref: str):
    v = ws[ref].value
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def text(ref: str):
    v = raw(ref)
    if v is None:
        return None
    if hasattr(v, "strftime"):
        return v.strftime("%Y-%m-%d")
    s = str(v).replace("\r", "")
    s = re.sub(r"[ \t]+\n", "\n", s)
    return s.strip() or None


def num(ref: str):
    """Parse a number the way a person typed it. Returns None when absent."""
    v = raw(ref)
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return round(float(v), 6)  # no binary artefacts (531.8000000000001) in the published file
    s = str(v).strip()
    mult = 1.0
    if re.search(r"\d\s*M\b", s):
        mult = 1_000_000.0
    m = re.search(r"[\d][\d,\s.]*", s)
    if not m:
        return None
    digits = m.group(0).strip()
    # "526, 203.21" / "11, 400, 000.00" / "15,069 000.5": separators typed with spaces
    digits = re.sub(r"(?<=\d)[,\s]+(?=\d{3}\b)", "", digits)
    digits = digits.replace(",", "").replace(" ", "")
    # "9,832.800.00" -> more than one dot: all but the last are thousands separators
    if digits.count(".") > 1:
        head, _, tail = digits.rpartition(".")
        digits = head.replace(".", "") + "." + tail
    try:
        return round(float(digits) * mult, 6)
    except ValueError:
        return None


def fact(value, src, note=None):
    if value is None:
        return None
    d = {"value": value, "src": src}
    if note:
        d["note"] = note
    return d


def nfact(ref, note=None):
    return fact(num(ref), ref, note)


def tfact(ref, note=None):
    return fact(text(ref), ref, note)


def lines(ref):
    t = text(ref)
    if not t:
        return []
    out = []
    for ln in t.split("\n"):
        ln = re.sub(r"^\s*(?:[-•]|\d+\.)\s*", "", ln).strip(" ;.")
        if ln:
            out.append(ln)
    return out


def sum_facts(rows, col):
    vals = [(r, num(f"{col}{r}")) for r in rows]
    vals = [v for r, v in vals if v is not None]
    if not vals:
        return None
    return fact(sum(vals), f"{col}{rows[0]}:{col}{rows[-1]}", "Sum of barangay rows")


# --------------------------------------------------------------------------- PSGC boundaries
mun_geo = json.loads((GEO_DIR / "cn-municipalities.json").read_text())
MUN_PSGC = {f["properties"]["adm3_en"].upper(): f["properties"]["adm3_psgc"] for f in mun_geo["features"]}
BGY_BY_MUN: dict[int, dict[str, int]] = {}
for p in GEO_DIR.glob("bgysubmuns-municity-5016*.json"):
    g = json.loads(p.read_text())
    for f in g["features"]:
        pr = f["properties"]
        BGY_BY_MUN.setdefault(pr["adm3_psgc"], {})[pr["adm4_en"]] = pr["adm4_psgc"]

ROMAN = {"1": "I", "2": "II", "3": "III", "4": "IV", "5": "V", "6": "VI", "7": "VII", "8": "VIII"}
# Sheet spelling -> official PSGC barangay name, where normalisation alone can't tell.
ALIASES = {
    ("SAN VICENTE", "SILANGAN"): "Poblacion District I",
    ("SAN VICENTE", "KANLURAN"): "Poblacion District II",
    ("CAPALONGA", "CATAGBAGUANGAN"): "Catabaguangan",
    ("CAPALONGA", "LUKBANAN"): "Lucbanan",
    ("SANTA ELENA", "PATAG ILAYA"): "Patag Iraya",
    ("SANTA ELENA", "PULONGGUIT-GUIT"): "Polungguitguit",
}


def norm(s: str) -> str:
    s = s.upper().replace("Ñ", "N")
    s = re.sub(r"\bSTA\.?\s", "SANTA ", s)
    s = re.sub(r"\bSTO\.?\s", "SANTO ", s)
    s = re.sub(r"\bISLAND\b", "", s)
    s = re.sub(r"\b([1-8])\b", lambda m: ROMAN[m.group(1)], s)
    return re.sub(r"[^A-Z]", "", s)


def match_bgy(mun_name: str, sheet_name: str):
    psgc_mun = MUN_PSGC[mun_name]
    official = BGY_BY_MUN[psgc_mun]
    alias = ALIASES.get((mun_name, sheet_name.strip().upper()))
    if alias:
        return alias, official[alias]
    key = norm(sheet_name)
    # Mercedes lists its poblacion barangays as bare roman numerals: "II".."VI"
    if re.fullmatch(r"[IVX]+", key):
        key = norm("Barangay " + key)
    table = {norm(k): k for k in official}
    if key in table:
        return table[key], official[table[key]]
    close = difflib.get_close_matches(key, list(table), n=1, cutoff=0.82)
    if close:
        return table[close[0]], official[table[close[0]]]
    return None, None


def title(s: str) -> str:
    keep = {"I", "II", "III", "IV", "V", "VI", "VII", "VIII"}
    return " ".join(w if w in keep else w.capitalize() for w in s.split())


# --------------------------------------------------------------------------- per-municipality specs
def bgy_rows(start, end, cols, extra=None):
    """Read barangay rows. cols maps output field -> sheet column."""
    out = []
    for r in range(start, end + 1):
        name = text(f"C{r}")
        if not name:
            continue
        b = {"sheetName": name, "row": r}
        for field, col in cols.items():
            v = num(f"{col}{r}")
            if v is not None:
                b[field] = fact(v, f"{col}{r}")
        if extra:
            extra(b, r)
        out.append(b)
    return out


def jp_extra(b, r):
    st = text(f"N{r}")
    if st:
        m = re.search(r"(\d+)\s*%", st)
        b["water"] = fact(st.split("(")[0].strip(), f"N{r}")
        if m:
            b["waterPct"] = fact(float(m.group(1)), f"N{r}", "Supply level relative to normal")
    act = text(f"O{r}")
    if act:
        b["actions"] = fact(act, f"O{r}")


def needs(ref):
    """Split a needs cell into items; recognise '6,000,000 - Item' amounts and section headers."""
    out, section = [], None
    items = [re.sub(r";?\s+and$", "", ln) for ln in lines(ref)]
    amount_rx = r"^([\d,]{5,})\s*-\s*(.+)$"
    budgeted = any(re.match(amount_rx, ln) for ln in items)
    for ln in items:
        m = re.match(amount_rx, ln)
        if m:
            out.append({"item": m.group(2).strip(), "amount": float(m.group(1).replace(",", "")), "section": section, "src": ref})
        elif budgeted and len(ln) < 28 and not re.search(r"\d", ln):
            section = ln
        else:
            out.append({"item": ln, "section": section, "src": ref})
    return out


def health_from(pairs, period=None, total=None):
    items = []
    for ill_ref, n_ref, label in pairs:
        n = num(n_ref) if n_ref else None
        items.append({"illness": label or text(ill_ref), "cases": n, "src": n_ref or ill_ref})
    return {"items": items, "period": period, "total": total}


SPECS = []

# ---- BASUD ---------------------------------------------------------------
SPECS.append(dict(
    name="BASUD",
    declaration=tfact("B8"),
    families=nfact("D8"), individuals=nfact("E8"), farmers=nfact("F8"),
    value=nfact("K8"),
    crops=[
        {"crop": "Rice", "area": "355.16 ha", "areaHa": 355.16, "volume": text("J9"), "value": num("K9"), "src": "I9:K9"},
        {"crop": "High-value crops", "area": "145.92 ha", "areaHa": 145.92, "volume": text("J17"), "value": num("K17"), "src": "I17:K17"},
        {"crop": "Corn", "area": "30.72 ha", "areaHa": 30.72, "volume": text("J24"), "value": num("K24"), "src": "I24:K24"},
        {"crop": "Fisheries", "area": "14.0115 PB", "areaHa": None, "volume": text("J31"), "value": num("K31"), "src": "I31:K31"},
    ],
    area=fact(round(355.16 + 145.92 + 30.72, 2), "I9:I30", "Rice + high-value crops + corn"),
    health=health_from([
        (None, "M9", "Dengue fever"), (None, "M10", "Amoebiasis"),
        (None, "M11", "Giardiasis"), (None, "M13", "Infectious gastroenteritis & colitis"),
    ], period="July–September 2026", total=nfact("M8")),
    water=tfact("N8"),
    actions=[fact(text("O8"), "O8")],
    barangays=bgy_rows(9, 38, {"farmers": "F"}),
))

# ---- CAPALONGA -------------------------------------------------------------
SPECS.append(dict(
    name="CAPALONGA",
    families=nfact("D39"), individuals=nfact("E39"), farmers=nfact("F39"),
    areaNote=tfact("G40"),
    needs=needs("V40"),
    barangays=bgy_rows(40, 61, {"families": "D", "individuals": "E", "farmers": "F"}),
))

# ---- DAET --------------------------------------------------------------------
SPECS.append(dict(
    name="DAET",
    declaration=tfact("B62"),
    individuals=nfact("E62"), farmers=nfact("F62"),
    health=health_from([(None, "M62", "Dengue")], period="September 2026", total=nfact("M62")),
    actions=[fact(x, "O62") for x in lines("O62")],
    barangays=bgy_rows(63, 87, {"individuals": "E", "farmers": "F", "cases": "M"}),
    caseLabel="Dengue cases (Sept.)",
))

# ---- JOSE PANGANIBAN ---------------------------------------------------------
SPECS.append(dict(
    name="JOSE PANGANIBAN",
    families=nfact("D88"), individuals=nfact("E88"), farmers=nfact("F88"),
    health=health_from([(None, "M88", "Dengue")], period="as of November 2, 2026", total=nfact("M88")),
    # the cell stops mid-sentence in the sheet itself; say so, so the cut is not read as ours
    healthNote={**tfact("L88"), "truncated": True},
    water=tfact("N88"),
    issues={"water": tfact("Q88"), "health": tfact("R88")},
    actions=[fact("Water rationing with the Municipal Fire Station and Jose Panganiban Water District", "Q88")],
    needs=needs("V89"),
    barangays=bgy_rows(89, 115, {"families": "D", "individuals": "E", "farmers": "F", "cases": "M"}, jp_extra),
    caseLabel="Dengue cases",
))

# ---- LABO ----------------------------------------------------------------------
SPECS.append(dict(
    name="LABO",
    declaration=tfact("B116"),
    families=nfact("D116"), farmers=nfact("F116"),
    area=nfact("H116", "Partially damaged"),
    crops=[
        {"crop": "Rice", "volume": "3,286.80 MT", "value": 8_225_000.0, "src": "J116:K116"},
        {"crop": "Corn", "volume": "241 MT", "value": 9_832_800.0, "src": "J116:K116"},
    ],
    value=fact(8_225_000.0 + 9_832_800.0, "K116", "Rice ₱8,225,000 + corn ₱9,832,800 (sheet: “9,832.800.00”), municipal-wide"),
    water=tfact("N116"),
    issues={"food": tfact("P116"), "water": fact(text("Q116") + ". " + text("Q118"), "Q116, Q118"),
            "health": tfact("R116"), "energy": tfact("T118"), "others": tfact("U118")},
    needs=needs("V116"),
    barangays=bgy_rows(117, 168, {"families": "D", "farmers": "F", "partialHa": "H"}),
))

# ---- MERCEDES ------------------------------------------------------------------
mer_cases = [x for x in (text("M170") or "").split("\n") if x.strip()]
SPECS.append(dict(
    name="MERCEDES",
    declaration=tfact("B170"),
    families=nfact("D170"), individuals=nfact("E170"), farmers=nfact("F170"),
    affectedBarangays=nfact("C170"),
    areaNote=tfact("G170"),
    health={"items": [{"illness": ill, "cases": float(n), "src": "L170:M170"} for ill, n in
                      zip(["Hypertension", "Asthma", "Gastroenteritis", "Dengue"], mer_cases)],
            "period": "September 1 – October 9, 2026", "total": nfact("M169")},
    water=fact(text("N169").capitalize(), "N169"),
    actions=[fact(x, "O170") for x in lines("O170")],
    issues={"food": tfact("P170"), "water": tfact("Q169"), "energy": tfact("T169")},
    needs=needs("V170"),
    barangays=bgy_rows(171, 194, {"families": "D", "individuals": "E", "farmers": "F"}),
    notes=["The municipal summary for Mercedes sits on the unlabelled row 169, directly above the row naming the municipality."],
))

# ---- PARACALE -------------------------------------------------------------------
SPECS.append(dict(
    name="PARACALE",
    declaration=tfact("B195"),
    families=nfact("D195"), individuals=nfact("E195"), farmers=nfact("F195"),
    needs=needs("V195"),
    barangays=bgy_rows(196, 222, {"farmers": "F"}),
))

# ---- SANTA ELENA ----------------------------------------------------------------
SPECS.append(dict(
    name="SANTA ELENA",
    declaration=tfact("B223"),
    individuals=sum_facts(list(range(223, 242)), "E"),
    farmers=sum_facts(list(range(223, 242)), "F"),
    water=tfact("N223"),
    needs=needs("V223"),
    barangays=bgy_rows(223, 241, {"individuals": "E", "farmers": "F"}),
))

# ---- SAN LORENZO RUIZ -------------------------------------------------------------
SPECS.append(dict(
    name="SAN LORENZO RUIZ",
    declaration=tfact("B243"),
    families=fact(num("D243"), "D243", "Reported as “3,746 HH” (households)"),
    individuals=nfact("E243"),
    farmers=sum_facts(list(range(243, 255)), "F"),
    area=nfact("I253"),
    value=fact(num("K253"), "K253", "Reported as “3.68 M”"),
    water=tfact("N253"),
    actions=[fact(x.strip(), "O253") for x in text("O253").split(",")],
    issues={"water": fact("Monitoring " + text("Q253"), "Q253")},
    needs=needs("V253"),
    barangays=bgy_rows(243, 254, {"farmers": "F"}),
    notes=["Municipal-level facts (area, value loss, water status, needs) are typed on the San Isidro row (253); they are treated as municipal."],
))

# ---- SAN VICENTE ------------------------------------------------------------------
SPECS.append(dict(
    name="SAN VICENTE",
    declaration=tfact("B256"),
    families=sum_facts(list(range(256, 265)), "D"),
    individuals=sum_facts(list(range(256, 265)), "E"),
    farmers=sum_facts(list(range(256, 265)), "F"),
    water=tfact("N264"),
    actions=[tfact("O264")],
    issues={"water": tfact("Q264")},
    needs=needs("V264"),
    barangays=bgy_rows(256, 264, {"families": "D", "individuals": "E", "farmers": "F"}),
))

# ---- TALISAY ------------------------------------------------------------------------
SPECS.append(dict(
    name="TALISAY",
    declaration=tfact("B265"),
    farmers=fact(num("F279"), "F279", "Typed on the Santo Niño row together with municipal-level water status and needs; shown as the municipal total"),
    volume=fact(f'{num("J265"):,.2f} MT', "J265"),
    water=tfact("N279"),
    needs=needs("V265"),
    barangays=[{"sheetName": text(f"C{r}"), "row": r} for r in range(265, 280)],
    notes=["No barangay-level figures are reported for Talisay."],
))

# ---- VINZONS ------------------------------------------------------------------------
SPECS.append(dict(
    name="VINZONS",
    declaration=tfact("B280"),
    farmers=nfact("F280"),
    water=tfact("N280"),
    actions=[tfact("O280")],
    issues={"water": tfact("Q280")},
    needs=needs("V280"),
    barangays=bgy_rows(281, 299, {"farmers": "F"}),
))

# --------------------------------------------------------------------------- needs themes
THEMES = [
    ("water", "Water supply", r"water|tanker|pump|well|rain|poso|jetmatic|purif|container|drum|pail|diversion|catchment|filter|reservoir|disinfect"),
    ("agri", "Agriculture", r"seed|irrigat|farm|fertili|ameliorant|crop|livestock|veterinar|forage|silage|biogas|agricultur|cloud seed|animal|CIS|planting"),
    ("fish", "Fisheries", r"fish|payao|aquacult|aquaponic|hydroponic|cold storage"),
    ("health", "Health & hygiene", r"medic|health|hygiene|PPE|heat"),
    ("livelihood", "Livelihood & cash aid", r"financial|cash|livelihood|income|market|assistance|skills"),
    ("logistics", "Fuel & logistics", r"fuel|truck|lamp|F/NFI|equipment|commodit|rice and other"),
]


def themes_of(item: str):
    tags = [k for k, _, rx in THEMES if re.search(rx, item, re.I)]
    return tags or ["other"]


# --------------------------------------------------------------------------- assemble
def val(f):
    return f["value"] if f else None


municipalities = []
unmatched = []
for spec in SPECS:
    name = spec["name"]
    psgc = MUN_PSGC[name]
    bgys = []
    for b in spec.get("barangays", []):
        official, code = match_bgy(name, b["sheetName"])
        if not code:
            unmatched.append((name, b["sheetName"]))
        b["name"] = official or title(b["sheetName"])
        b["psgc"] = code
        bgys.append(b)
    for n in spec.get("needs", []) or []:
        n["themes"] = themes_of(n["item"] + " " + (n.get("section") or ""))
    m = {
        "id": re.sub(r"[^a-z]+", "-", name.lower()).strip("-"),
        "name": title(name),
        "psgc": psgc,
        **{k: v for k, v in spec.items() if k not in ("name", "barangays")},
        "barangays": bgys,
    }
    # convenient scalar copies for the map
    m["metrics"] = {
        "farmers": val(spec.get("farmers")),
        "individuals": val(spec.get("individuals")),
        "families": val(spec.get("families")),
        "cases": val((spec.get("health") or {}).get("total")),
        "value": val(spec.get("value")),
        "area": val(spec.get("area")),
        "needs": len(spec.get("needs") or []) or None,  # no lines listed is not reported, not zero
        "needsAmount": sum(n.get("amount") or 0 for n in spec.get("needs") or []) or None,
    }
    municipalities.append(m)

if unmatched:
    print("Unmatched barangays:", unmatched, file=sys.stderr)
    sys.exit(1)

# sanity: barangay sums vs. municipal totals (printed, also written to output)
checks = []
for m in municipalities:
    for field in ("farmers", "families", "individuals"):
        tot = m["metrics"].get(field)
        s = sum(val(b.get(field)) or 0 for b in m["barangays"])
        if tot and s and abs(tot - s) > 0.5:
            checks.append({"municipality": m["name"], "field": field, "reported": tot, "barangaySum": s})
for c in checks:
    print("note: barangay sum differs:", c)

data = {
    "meta": {
        "province": "Camarines Norte",
        "region": "Bicol Region (Region V)",
        "asOf": text("B3"),
        "generalSituation": text("B2"),
        "provincialDeclaration": {
            "value": "SP Resolution No. 803-2026 declares the entire province of Camarines Norte under a State of Calamity due to the water crisis and impacts of El Niño (RA 10121), on the recommendation of PDRRMC Resolution No. 9, s. 2026.",
            "src": "O8",
        },
        "source": {
            "title": "General Situation in regard with El Niño Impacts (Camarines Norte sheet)",
            "publisher": "Office of Civil Defense – Region V",
            "file": XLSX.name,
        },
        "themes": [{"id": k, "label": lbl} for k, lbl, _ in THEMES] + [{"id": "other", "label": "Other"}],
        "consistencyNotes": checks,
    },
    "municipalities": municipalities,
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1))
tot = lambda k: sum(m["metrics"][k] or 0 for m in municipalities)
print(f"wrote {OUT.relative_to(ROOT)}: {len(municipalities)} municipalities, "
      f"{sum(len(m['barangays']) for m in municipalities)} barangay rows, "
      f"farmers={tot('farmers'):,.0f} individuals={tot('individuals'):,.0f} "
      f"cases={tot('cases'):,.0f} value=₱{tot('value'):,.2f} needs₱={tot('needsAmount'):,.0f}")
