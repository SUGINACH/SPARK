#!/usr/bin/env python3
"""Generate golden reference fixtures for the SPARK engine from independent libraries.

The engine never depends on these libraries; they are used only to produce expected values
(docs/product/02 §5.5, docs/product/04 §9). Re-run after upgrading a reference library and review
the diff like code.

Requirements (test-only): pyluach, astral, numpy, numpy-financial; Python >= 3.9 (zoneinfo + tzdata).
Usage:  python3 -I tools/golden/scripts/generate_fixtures.py   (from the repository root)
"""
from __future__ import annotations

import datetime as dt
import json
import pathlib
import sys
from importlib.metadata import version as pkg_version
from zoneinfo import ZoneInfo

import numpy as np
import numpy_financial as npf
from astral import LocationInfo
from astral.sun import sun
from pyluach import dates, hebrewcal

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / "tools" / "golden" / "fixtures"
TZ = ZoneInfo("Asia/Jerusalem")
FIRST_YEAR, LAST_YEAR = 2020, 2035


def write(name: str, payload: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / name
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # one row per line keeps diffs reviewable
    text = text.replace("],[", "],\n[")
    path.write_text(text + "\n", encoding="utf-8")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size:,} bytes)")


def days(first: dt.date, last: dt.date):
    d = first
    while d <= last:
        yield d
        d += dt.timedelta(days=1)


def hebrew_dates() -> None:
    rows = []
    for d in days(dt.date(FIRST_YEAR, 1, 1), dt.date(LAST_YEAR, 12, 31)):
        h = dates.GregorianDate(d.year, d.month, d.day).to_heb()
        rows.append([d.isoformat(), h.year, h.month, h.day])
    write(
        "hebrew-dates.json",
        {
            "description": f"Gregorian to Hebrew date, every day {FIRST_YEAR}-{LAST_YEAR}",
            "library": f"pyluach {pkg_version('pyluach')}",
            "monthNumbering": "Nisan=1 ... Adar=12 (Adar I in leap years), Adar II=13",
            "columns": ["isoDate", "hebrewYear", "hebrewMonth", "hebrewDay"],
            "leapYears": [y for y in range(5780, 5797) if hebrewcal.Year(y).leap],
            "rows": rows,
        },
    )


def holidays() -> None:
    rows = []
    yom_tov = []
    for d in days(dt.date(FIRST_YEAR, 1, 1), dt.date(LAST_YEAR, 12, 31)):
        h = dates.GregorianDate(d.year, d.month, d.day).to_heb()
        festival = h.festival(israel=True, include_working_days=True, prefix_day=True)
        fast = h.fast_day()
        if festival or fast:
            rows.append([d.isoformat(), festival, fast])
        non_working = h.festival(israel=True, include_working_days=False)
        if non_working in ("Rosh Hashana", "Yom Kippur", "Shavuos", "Shmini Atzeres") or (
            non_working == "Succos" and h.day == 15
        ) or (non_working == "Pesach" and h.day in (15, 21)):
            yom_tov.append(d.isoformat())
    write(
        "holidays-israel.json",
        {
            "description": f"Festivals and fasts (Israel custom), {FIRST_YEAR}-{LAST_YEAR}. Modern national days are not covered by pyluach.",
            "library": f"pyluach {pkg_version('pyluach')}",
            "columns": ["isoDate", "festival", "fastDay"],
            "yomTov": yom_tov,
            "rows": rows,
        },
    )


LOCATIONS = {
    "tel-aviv": (32.0853, 34.7818),
    "jerusalem": (31.7683, 35.2137),
    "eilat": (29.5577, 34.9519),
}


def sun_times() -> None:
    out = {}
    for key, (lat, lon) in LOCATIONS.items():
        loc = LocationInfo(key, "IL", "Asia/Jerusalem", lat, lon)
        rows = []
        for d in days(dt.date(2026, 1, 1), dt.date(2026, 12, 31)):
            s = sun(loc.observer, date=d, tzinfo=TZ)
            rows.append([d.isoformat(), s["sunrise"].strftime("%H:%M:%S"), s["sunset"].strftime("%H:%M:%S")])
        out[key] = {"lat": lat, "lon": lon, "rows": rows}
    write(
        "sun-2026.json",
        {
            "description": "Sunrise and sunset, local wall-clock time (Asia/Jerusalem), sea level, 2026",
            "library": f"astral {pkg_version('astral')} (zenith 90.833 incl. refraction)",
            "columns": ["isoDate", "sunrise", "sunset"],
            "locations": out,
        },
    )


def dst() -> None:
    utc = dt.timezone.utc
    rows = []
    for year in range(2020, 2041):
        t = dt.datetime(year, 1, 1, tzinfo=utc)
        prev = t.astimezone(TZ).utcoffset()
        changes = []
        while t.year == year:
            t2 = t + dt.timedelta(hours=1)
            off = t2.astimezone(TZ).utcoffset()
            if off != prev:
                changes.append(t2)
                prev = off
            t = t2
        if len(changes) != 2:
            sys.exit(f"unexpected number of DST changes in {year}: {changes}")
        start, end = changes
        rows.append(
            [
                year,
                start.isoformat().replace("+00:00", "Z"),
                end.isoformat().replace("+00:00", "Z"),
                start.astimezone(TZ).date().isoformat(),
                end.astimezone(TZ).date().isoformat(),
            ]
        )
    write(
        "dst-asia-jerusalem.json",
        {
            "description": "DST transitions for Asia/Jerusalem (first UTC instant with the new offset)",
            "library": "Python zoneinfo (IANA tzdata)",
            "columns": ["year", "dstStartUtc", "dstEndUtc", "dstStartLocalDate", "dstEndLocalDate"],
            "rows": rows,
        },
    )


def finance() -> None:
    rng = np.random.default_rng(20261210)
    pmt_cases = []
    for _ in range(40):
        rate = float(round(rng.uniform(0.0, 0.15), 6))
        nper = int(rng.integers(1, 31))
        pv = float(round(rng.uniform(1_000, 5_000_000), 2))
        pmt = float(npf.pmt(rate, nper, pv))
        per = int(rng.integers(1, nper + 1))
        ipmt = float(npf.ipmt(rate, per, nper, pv))
        ppmt = float(npf.ppmt(rate, per, nper, pv))
        pmt_cases.append([rate, nper, pv, pmt, per, ipmt, ppmt])

    flow_cases = []
    while len(flow_cases) < 40:
        years = int(rng.integers(5, 27))
        invest = -float(round(rng.uniform(10_000, 2_000_000), 2))
        flows = [invest] + [
            float(round(-invest * rng.uniform(-0.02, 0.25), 2)) for _ in range(years)
        ]
        irr = float(npf.irr(flows))
        if not np.isfinite(irr):
            continue
        rate = float(round(rng.uniform(0.0, 0.12), 4))
        npv = float(npf.npv(rate, flows))
        fin, reinv = float(round(rng.uniform(0.02, 0.1), 4)), float(round(rng.uniform(0.0, 0.08), 4))
        mirr = float(npf.mirr(flows, fin, reinv))
        flow_cases.append({"flows": flows, "rate": rate, "npv": npv, "irr": irr, "financeRate": fin, "reinvestRate": reinv, "mirr": mirr})

    doc04 = {
        "pmt": {"rate": 0.07, "nper": 10, "pv": 100000, "expected": float(npf.pmt(0.07, 10, 100000))},
        "irr": {"flows": [-100000] + [15000] * 10, "expected": float(npf.irr([-100000] + [15000] * 10))},
        "npv": {"rate": 0.035, "flows": [-100000] + [15000] * 10, "expected": float(npf.npv(0.035, [-100000] + [15000] * 10))},
    }
    write(
        "finance.json",
        {
            "description": "Financial functions. NPV convention: flows[0] at t=0 (undiscounted), as numpy-financial. PMT/IPMT/PPMT: payment at period end, fv=0.",
            "library": f"numpy-financial {pkg_version('numpy-financial')}, numpy {np.__version__}",
            "pmtColumns": ["rate", "nper", "pv", "pmt", "per", "ipmt", "ppmt"],
            "pmt": pmt_cases,
            "flows": flow_cases,
            "doc04": doc04,
        },
    )


if __name__ == "__main__":
    hebrew_dates()
    holidays()
    sun_times()
    dst()
    finance()
