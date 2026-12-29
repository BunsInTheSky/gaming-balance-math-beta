#!/usr/bin/env python3
"""Generate index.html and llms.txt deterministically from the signed bundle."""

from __future__ import annotations

import argparse
import html
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUNDLE_PATH = ROOT / "data" / "math_bundle.json"
KEY_PATH = ROOT / "public-key.txt"
INDEX_PATH = ROOT / "index.html"
LLMS_PATH = ROOT / "llms.txt"
PAGES_BASE = "https://bunsinthesky.github.io/gaming-balance-math-beta"
INTAKE_BASE = "https://gaming-balance-math-beta-intake.gaming-balance-math-beta.workers.dev"
INTAKE_SUGGEST = INTAKE_BASE + "/api/suggest"
INTAKE_HEALTH = INTAKE_BASE + "/api/health"
RECORD_IDS = ("11", "12", "13", "14")
HEAD_BUDGET = 15000
HEADLINE_NUMBERS = ("367.69", "1,508", "77.43%", "24,300", "9,318.09")
HEADLINES = {
    "11": (
        "Peak DPS 367.69 (effective cooldown 3.564s, base stat 109, "
        "damage allocation 128, multi-hit allocation 153)"
    ),
    "12": (
        "Budget 400 optimal 1,508 DPS (4 Heavy + Aura B); 200 optimal 620 DPS; "
        "never-miss cooldown reduction 33.33% (strict timing / queued-until-ready) / "
        "25% (early-accept grace window)"
    ),
    "13": (
        "12 cards (6x2), 298.67 × 448 px, 77.43% canvas; zero-drift 24 FPS "
        "[4, 4, 4, 4, 4, 5] hundredths of a second / centiseconds"
    ),
    "14": (
        "Geometric 24,300 (Tier 6, r=3) vs. damped 9,318.09 at Tier 6; "
        "geometric 195,312,500 (Tier 10, r=5)"
    ),
}
FORMULA_SCOPES = {
    "11": "Record 11 DPS formula (does not enforce 281-point budget cap)",
    "12": "Record 12 selected-composition DPS (not optimal search)",
    "13": "Record 13 fixed-column card layout",
    "14": "Record 14 geometric tier power (see calculator for damped comparison)",
}
RECORD_13_SHEET_LEGEND = (
    "Spreadsheet cells: B2=card_count, B3=canvas_w, B4=canvas_h, B5=margin_px, "
    "B6=gap_px, B7 = 2/3 (width/height, not 1.5), B8=col_count. "
    "Sanity check: preset 12 cards on 1920x1080 -> 77.43%."
)
SUGGESTION_PRIVACY_NOTE = (
    "Do not include personal information (no names, emails, or private details)."
)
RECORD_SUBTITLES = {
    "12": "Trigger thresholds: minimum cooldown reduction so fast triggers never miss a cast.",
    "14": "Geometric vs. damped scaling: unbounded exponential jumps vs. curves that slow down at high tiers.",
}
VERIFY_SNIPPET = '''```python
import base64, hashlib, json
from pathlib import Path
from cryptography.hazmat.primitives.serialization import load_pem_public_key
bundle = json.loads(Path("data/math_bundle.json").read_text(encoding="utf-8"))
key = load_pem_public_key(Path("public-key.txt").read_bytes())
sig = bundle["signature"] + "=" * ((4 - len(bundle["signature"]) % 4) % 4)
manifest = json.dumps(bundle["manifest"], sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
key.verify(base64.urlsafe_b64decode(sig), manifest)
snapshot = json.dumps(bundle["snapshot"], sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
assert hashlib.sha256(snapshot).hexdigest() == bundle["manifest"]["sha256"]["snapshot.json"]
print("SIGNATURE VALID")
```'''

CHARTS = (
    {
        "record_id": "14",
        "title": "How much stronger does each upgrade make you?",
        "subtitle": "Geometric vs. damped scaling: unbounded exponential jumps vs. curves that slow down at high tiers",
        "takeaway": "Pure geometric jumps explode late, while damped sub-stage scaling keeps each upgrade meaningful.",
    },
    {
        "record_id": "11",
        "title": "How much faster can your abilities recharge?",
        "subtitle": "Stat allocation, haste cap & 2.0s cooldown floor. BASE_STAT = 109 and S_i = 109 + dS_i",
        "takeaway": "Haste stops helping at 200 stat or a 2.0s cooldown; abilities under 2.0s ignore haste.",
    },
    {
        "record_id": "12",
        "title": "How often does your ability successfully activate?",
        "subtitle": "Units vs. auras & trigger thresholds: minimum cooldown reduction so fast triggers never miss a cast",
        "takeaway": "Strict or queued-until-ready zero-drop needs 33.33% CDR; early-accept needs 25%. Integer rounding needs 34%.",
    },
)


def canonical_bytes(value: object) -> bytes:
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    ).encode("utf-8")


def load_inputs() -> tuple[dict, str]:
    bundle = json.loads(BUNDLE_PATH.read_text(encoding="utf-8"))
    public_key = KEY_PATH.read_text(encoding="utf-8")
    return bundle, public_key


def records_by_id(bundle: dict) -> list[dict]:
    rows = bundle["snapshot"]["tables"]["verifications"]
    indexed = {str(row["id"]): row for row in rows}
    missing = [record_id for record_id in RECORD_IDS if record_id not in indexed]
    if missing:
        raise SystemExit(f"signed bundle is missing record IDs: {', '.join(missing)}")
    return [indexed[record_id] for record_id in RECORD_IDS]


def compact_value(value: object) -> str:
    if isinstance(value, dict):
        return ", ".join(f"{key}={compact_value(item)}" for key, item in value.items())
    if isinstance(value, list):
        return "[" + ", ".join(compact_value(item) for item in value) + "]"
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def glance_example(example: dict) -> str:
    incoming = compact_value(example.get("input", {}))
    outgoing = compact_value(example.get("output", {}))
    label = example.get("label", "worked example")
    return f"{label}: {incoming} -> {outgoing}"


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def record_rows_html(rows: list[dict]) -> str:
    parts = []
    for row in rows:
        record_id = str(row["id"])
        subtitle = RECORD_SUBTITLES.get(record_id, "")
        subtitle_html = f"<div class='q'>{esc(subtitle)}</div>" if subtitle else ""
        parts.append(
            "<tr>"
            f"<td class='id'>{esc(record_id)}</td>"
            "<td>"
            f"<strong>{esc(row['title'])}</strong>"
            f"<div class='q'>{esc(row['player_question'])}</div>"
            f"{subtitle_html}"
            f"<div class='headline'>{esc(HEADLINES[record_id])}</div>"
            "</td>"
            "</tr>"
        )
    return "".join(parts)


def formula_cards_html(rows: list[dict]) -> str:
    parts = []
    for row in rows:
        examples = "".join(
            f"<div class='ex'>{esc(glance_example(example))}</div>"
            for example in row.get("worked_examples", [])
        )
        legend = (
            f"<div class='meta'>{esc(RECORD_13_SHEET_LEGEND)}</div>"
            if str(row["id"]) == "13"
            else ""
        )
        parts.append(
            "<article class='panel formula'>"
            f"<h3>Record {esc(row['id'])}: {esc(row['title'])}</h3>"
            f"<code>{esc(row['formula_expr'])}</code>"
            f"{legend}"
            f"{examples}"
            f"<div class='meta'>Bounds: {esc(row['bounds'])}</div>"
            f"<div class='meta'>Tip: {esc(row['player_tip'])}</div>"
            "</article>"
        )
    return "".join(parts)


def hash_list_html(rows: list[dict]) -> str:
    items = []
    for row in rows:
        items.append(
            "<li>"
            f"Record {esc(row['id'])}: "
            f"<code class='hash'>{esc(row['verification_hash'])}</code>"
            "</li>"
        )
    return "<ul class='hashlist'>" + "".join(items) + "</ul>"


def row_map(rows: list[dict]) -> dict[str, dict]:
    return {str(row["id"]): row for row in rows}


def fmt_fixed(value: object, digits: int) -> str:
    return f"{float(value):,.{digits}f}"


def pair_html(range_id: str, number_id: str, label: str, minimum: str, maximum: str, step: str, value: object) -> str:
    shown = esc(value)
    return (
        f"<label for='{esc(number_id)}'>{esc(label)}</label>"
        "<div class='pair'>"
        f"<input type='range' id='{esc(range_id)}' min='{esc(minimum)}' max='{esc(maximum)}' step='{esc(step)}' value='{shown}'>"
        f"<input type='number' id='{esc(number_id)}' min='{esc(minimum)}' max='{esc(maximum)}' step='{esc(step)}' value='{shown}'>"
        "</div>"
    )


def sheet_num(value: object) -> str:
    number = float(value)
    if not math.isfinite(number):
        raise SystemExit(f"spreadsheet formula constant is not finite: {value!r}")
    if isinstance(value, bool):
        raise SystemExit("spreadsheet formula constant cannot be a boolean")
    if isinstance(value, int):
        return str(value)
    text = str(value)
    if text.endswith(".0"):
        return text
    return text


def formula_preview_11(row: dict) -> str:
    p = row["parameters"]
    expr = row["formula_expr"]
    damage_base = expr.split("D = ", 1)[1].split(" + S_dmg", 1)[0]
    multi_coeff = expr.split("E_H = 1 + ", 1)[1].split(" * S_multi", 1)[0]
    cap = float(p["HASTE_CAP_pct"]) / 100.0
    return (
        f"=LET(base_stat,{sheet_num(p['BASE_STAT'])},rider_p,{sheet_num(p['RIDER_P'])},"
        f"haste_cap,{sheet_num(cap)},haste_cap_stat,{sheet_num(p['HASTE_CAP_STAT'])},"
        f"cd_floor,{sheet_num(p['CD_FLOOR_s'])},gcd_min,{sheet_num(p['GCD_MIN_s'])},"
        f"cd_base,B2,dmg_alloc,B3,multi_alloc,B4,haste_alloc,B5,cdr_bonus,B6,"
        f"stat_dmg,base_stat+dmg_alloc,stat_multi,base_stat+multi_alloc,stat_haste,base_stat+haste_alloc,"
        f"haste_frac,MIN(haste_cap,haste_cap*stat_haste/haste_cap_stat),"
        f"cd_eff,IF(cd_base<cd_floor,MAX(gcd_min,cd_base),MAX(gcd_min,MAX(cd_floor,cd_base*(1-haste_frac-cdr_bonus)))),"
        f"dmg_total,{sheet_num(damage_base)}+stat_dmg,expected_hits,1+{sheet_num(multi_coeff)}*stat_multi,"
        f"(dmg_total*expected_hits+rider_p*expected_hits)/cd_eff)"
    )


def formula_preview_12(row: dict) -> str:
    p = row["parameters"]
    return (
        f"=LET(small_count,B2,heavy_count,B3,aura_a,B4,aura_b,B5,"
        f"({sheet_num(p['small_unit_dps'])}*small_count+{sheet_num(p['heavy_unit_dps'])}*heavy_count)"
        f"*IF(aura_a,{sheet_num(p['aura_A_mult'])},1)*IF(aura_b,{sheet_num(p['aura_B_mult'])},1))"
    )


def formula_preview_13() -> str:
    return (
        "=LET(card_count,B2,canvas_w,B3,canvas_h,B4,margin_px,B5,gap_px,B6,aspect_r,B7,col_count,B8,"
        "row_count,CEILING(card_count/col_count,1),"
        "cell_w,(canvas_w-2*margin_px-(col_count-1)*gap_px)/col_count,"
        "cell_h,(canvas_h-2*margin_px-(row_count-1)*gap_px)/row_count,"
        "card_h,MIN(cell_h,cell_w/aspect_r),card_w,aspect_r*card_h,"
        "card_count*card_w*card_h/(canvas_w*canvas_h)*100)"
    )


def formula_preview_14(row: dict) -> str:
    return (
        f"=LET(base_power,{sheet_num(row['parameters']['base_power'])},"
        f"tier_k,B2,ratio_r,B3,base_power*ratio_r^(tier_k-1))"
    )


def calculator_card(
    record_id: str,
    title: str,
    controls: str,
    readout: str,
    detail: str,
    verdict: str,
    formula: str,
    presets: str,
    extra: str = "",
    formula_note: str = "",
) -> str:
    note_html = (
        f"<p class='small formula-legend' id='c{esc(record_id)}-legend'>{esc(formula_note)}</p>"
        if formula_note
        else ""
    )
    return (
        f"<article class='panel calc' id='calc-{esc(record_id)}'>"
        "<div>"
        f"<h3>Record {esc(record_id)} — {esc(title)}</h3>"
        f"{presets}"
        f"{controls}"
        f"{extra}"
        "</div>"
        "<div>"
        f"<div class='pill unverified' id='c{esc(record_id)}-pill'>Unverified in this browser — verify via CLI</div>"
        f"<div class='readout' id='c{esc(record_id)}-readout'>{esc(readout)}</div>"
        f"<p class='small' id='c{esc(record_id)}-detail'>{esc(detail)}</p>"
        f"<p class='small clamped' id='c{esc(record_id)}-clamped' hidden>Clamped</p>"
        f"<div class='verdict' id='c{esc(record_id)}-verdict'>{esc(verdict)}</div>"
        "<div class='actions'>"
        f"<button type='button' id='c{esc(record_id)}-reset' hidden>Reset to Verified Preset</button>"
        f"<button type='button' id='c{esc(record_id)}-copy'>Copy as Spreadsheet Formula</button>"
        "</div>"
        f"<p class='small formula-scope' id='c{esc(record_id)}-scope'>{esc(FORMULA_SCOPES[record_id])}</p>"
        f"{note_html}"
        f"<code class='formula-preview' id='c{esc(record_id)}-formula'>{esc(formula)}</code>"
        "</div>"
        "</article>"
    )


def record_14_verified_html(row: dict) -> str:
    examples = "".join(
        f"<div class='ex'>{esc(glance_example(example))}</div>"
        for example in row.get("worked_examples", [])
    )
    return (
        "<section id='record-14-verified' class='panel formula' aria-labelledby='record-14-verified-title'>"
        "<h2 id='record-14-verified-title'>Record 14 verified formula, bounds, and headline numbers</h2>"
        "<p class='sub'>Static verified Record 14 details from the signed bundle. These stay readable in the main page text without JavaScript.</p>"
        f"<p class='headline'>{esc(HEADLINES['14'])}</p>"
        f"<code>{esc(row['formula_expr'])}</code>"
        f"<div class='meta'>Bounds: {esc(row['bounds'])}</div>"
        f"{examples}"
        "</section>"
    )


def calculators_html(rows: list[dict]) -> str:
    by_id = row_map(rows)
    r11 = by_id["11"]
    r12 = by_id["12"]
    r13 = by_id["13"]
    r14 = by_id["14"]
    ex11 = r11["worked_examples"][0]
    ex12 = r12["worked_examples"][1]
    pack = r13["worked_examples"][0]
    gif = r13["worked_examples"][1]
    scale = r14["worked_examples"][0]
    canvas = str(pack["input"]["canvas"]).split("x")
    aspect_text = str(r13["parameters"]["card_aspect_ratio"])
    aspect_w, aspect_h = aspect_text.split(":")
    aspect = float(aspect_w) / float(aspect_h)
    geo = scale["output"]["models"]["geo_r3.0"]["P"]
    damped = scale["output"]["models"]["damped_substage"]["P"]
    cards = [
        calculator_card(
            "11",
            "Stat Allocation, Haste Cap & Cooldown Floor",
            "".join(
                [
                    pair_html("c11-cd", "c11-cd-num", "CD_base (s)", "0.5", "10.0", "0.1", ex11["input"]["CD_base"]),
                    pair_html("c11-dmg", "c11-dmg-num", "dS_dmg", "0", "281", "1", ex11["output"]["dS_dmg"]),
                    pair_html("c11-multi", "c11-multi-num", "dS_multi", "0", "281", "1", ex11["output"]["dS_multi"]),
                    pair_html("c11-haste", "c11-haste-num", "dS_haste", "0", "281", "1", ex11["output"]["dS_haste"]),
                    pair_html("c11-bonus", "c11-bonus-num", "c_bonus", "0", "0.50", "0.01", ex11["input"]["c_bonus"]),
                ]
            ),
            f"{fmt_fixed(ex11['output']['peak_DPS'], 2)} DPS",
            f"Effective cooldown {fmt_fixed(ex11['output']['CD_eff'], 3)}s",
            (
                f"Peak DPS is {fmt_fixed(ex11['output']['peak_DPS'], 2)} at effective cooldown "
                f"{fmt_fixed(ex11['output']['CD_eff'], 3)}s. Haste is still below the cap and the cooldown is above the floor."
            ),
            formula_preview_11(r11),
            (
                "<div class='actions'>"
                "<button type='button' data-preset-card='11' data-preset-index='0'>Preset CD_base=4.0s</button>"
                "<button type='button' data-preset-card='11' data-preset-index='1'>Preset CD_base=1.5s</button>"
                "</div>"
            ),
            extra=(
                "<div class='static-ref' id='c11-static-ref'>"
                "<h4>Static Reference (outside signed Record 11)</h4>"
                "<p class='small'>Unsigned Multi-Strike extra-hit helper using 0.15 / 0.75 / 0.70. "
                "These reference numbers are not part of signed Record 11.</p>"
                "<label for='c11-k-num'>Multi-Strike extra-hit k</label>"
                "<div class='pair'>"
                "<input type='range' id='c11-k' min='1' max='8' step='1' value='1' "
                "data-ms-floor='0.15' data-ms-start='0.75' data-ms-decay='0.70'>"
                "<input type='number' id='c11-k-num' min='1' max='8' step='1' value='1'>"
                "</div>"
                "<p class='small' id='c11-ms-detail'>extra-hit k=1 75.00%</p>"
                "</div>"
            ),
        ),
        calculator_card(
            "12",
            "Units vs. Team Auras & Trigger Cooldown Thresholds",
            "".join(
                [
                    pair_html("c12-budget", "c12-budget-num", "Budget B", "100", "600", "1", ex12["output"]["B"]),
                    pair_html("c12-ns", "c12-ns-num", "n_S small units", "0", "18", "1", ex12["output"]["n_S"]),
                    pair_html("c12-nh", "c12-nh-num", "n_H heavy units", "0", "8", "1", ex12["output"]["n_H"]),
                    (
                        "<div class='toggle'>"
                        "<label><input type='checkbox' id='c12-aura-a'> Aura A</label>"
                        "<label><input type='checkbox' id='c12-aura-b' checked> Aura B</label>"
                        "</div>"
                    ),
                ]
            ),
            f"{fmt_fixed(ex12['output']['total_DPS'], 0)} DPS",
            (
                f"{ex12['output']['n_S']}S + {ex12['output']['n_H']}H · spent {ex12['output']['spent']} · "
                f"unspent {ex12['output']['unspent']}"
            ),
            (
                "Unspent budget: 0. Current DPS 1,508. Aura B wins at this budget "
                "(1,508 DPS with 0S + 4H). Strict/queued zero-drop needs 33.33% CDR; early-accept needs 25.0%."
            ),
            formula_preview_12(r12),
            (
                "<div class='actions'>"
                "<button type='button' data-preset-card='12' data-preset-index='0'>Preset Budget=200</button>"
                "<button type='button' data-preset-card='12' data-preset-index='1'>Preset Budget=400</button>"
                "</div>"
            ),
            extra=(
                "<div class='subpanel' id='c12-trigger-panel'>"
                "<h4>Trigger breakpoints</h4>"
                "<p class='small'>Dedicated signed trigger worked example. This panel does not change the unit composition.</p>"
                "<div class='actions'>"
                "<button type='button' data-preset-card='12' data-preset-index='2'>Preset Trigger breakpoints</button>"
                "</div>"
                + pair_html("c12-g0", "c12-g0-num", "Trigger G0 (s)", "0.5", "10.0", "0.05", r12["parameters"]["base_cooldown_s"])
                + pair_html("c12-ttrig", "c12-ttrig-num", "T_trig (s)", "0.25", "8.0", "0.05", r12["parameters"]["trigger_interval_s"])
                + pair_html("c12-eps", "c12-eps-num", "eps (s)", "0.00", "1.00", "0.01", r12["parameters"]["grace_window_s"])
                + "<p class='small' id='c12-trigger-detail'>Strict/queued never-miss needs 33.33% CDR; early-accept needs 25.0%.</p>"
                "</div>"
            ),
        ),
        calculator_card(
            "13",
            "Card Packing Layout & Zero-Drift GIF Timing",
            "".join(
                [
                    pair_html("c13-w", "c13-w-num", "Canvas width", "640", "3840", "1", canvas[0]),
                    pair_html("c13-h", "c13-h-num", "Canvas height", "480", "2160", "1", canvas[1]),
                    pair_html("c13-n", "c13-n-num", "Card count", "1", "30", "1", pack["input"]["N"]),
                    pair_html("c13-margin", "c13-margin-num", "Margin", "0", "80", "1", pack["input"]["margin_px"]),
                    pair_html("c13-gap", "c13-gap-num", "Gap", "0", "64", "1", pack["input"]["gutter_px"]),
                    pair_html(
                        "c13-aspect",
                        "c13-aspect-num",
                        "Aspect ratio B7 = 2/3 (width/height, not 1.5)",
                        "0.40",
                        "1.20",
                        "any",
                        f"{aspect:.10f}",
                    ),
                    pair_html("c13-fps", "c13-fps-num", "Target FPS", "10", "60", "1", gif["input"]["fps"]),
                ]
            ),
            f"{fmt_fixed(pack['output']['utilization_canvas_pct'], 2)}%",
            (
                f"{pack['output']['cols']}×{pack['output']['rows']} · "
                f"{fmt_fixed(pack['output']['card_w'], 2)} × {fmt_fixed(pack['output']['card_h'], 0)} px · "
                f"[{','.join(str(item) for item in gif['output']['zero_drift_schedule_cs'])}]"
            ),
            (
                f"{pack['output']['cols']}×{pack['output']['rows']} layout with {pack['output']['empty_slots']} empty slot{'s' if pack['output']['empty_slots'] != 1 else ''}, "
                f"{fmt_fixed(pack['output']['utilization_canvas_pct'], 2)}% canvas utilization, cards "
                f"{fmt_fixed(pack['output']['card_w'], 2)} × {fmt_fixed(pack['output']['card_h'], 0)} px. "
                f"Zero-drift {gif['output']['fps_label']} FPS cadence: "
                f"[{','.join(str(item) for item in gif['output']['zero_drift_schedule_cs'])}]."
            ),
            formula_preview_13(),
            (
                "<div class='actions'>"
                "<button type='button' data-preset-card='13' data-preset-index='0'>Preset 1920×1080 / 12 cards / 24 FPS</button>"
                "</div>"
            ),
            formula_note=RECORD_13_SHEET_LEGEND,
        ),
        calculator_card(
            "14",
            "Geometric vs. Damped Realm Tier Scaling",
            "".join(
                [
                    pair_html("c14-k", "c14-k-num", "Tier k", "1", "10", "1", scale["output"]["tier"]),
                    pair_html("c14-r", "c14-r-num", "Ratio r", "2", "6", "0.1", 3),
                    pair_html("c14-s", "c14-s-num", "Sub-stage s", "1", "3", "1", scale["output"]["sub_stage"]),
                ]
            ),
            fmt_fixed(geo, 0),
            f"damped {fmt_fixed(damped, 2)} · {fmt_fixed(float(geo) / float(damped), 2)}×",
            (
                f"At tier {scale['output']['tier']}, geometric power is {fmt_fixed(float(geo) / float(damped), 2)}× "
                f"the damped curve ({fmt_fixed(geo, 0)} vs {fmt_fixed(damped, 2)})."
            ),
            formula_preview_14(r14),
            (
                "<div class='actions'>"
                "<button type='button' data-preset-card='14' data-preset-index='0'>Preset Tier 6, r=3</button>"
                "<button type='button' data-preset-card='14' data-preset-index='1'>Preset Tier 10, r=5</button>"
                "</div>"
            ),
        ),
    ]
    return (
        '<section id="calculators" aria-labelledby="calculators-title">'
        '<h2 id="calculators-title">Interactive Balance Calculators</h2>'
        "<p class='sub'>Each card starts on a signed worked-example preset. Moving a slider switches the card to a client-side what-if preview. Constants and presets load from data/math_bundle.json.</p>"
        "<p class='small' id='calculators-status'>Static verified preset values are shown below. Live sliders use the deferred calculator script.</p>"
        f"<div class='calcgrid'>{''.join(cards)}</div>"
        "</section>"
    )


def locate_progress(step: float, growth: float, width1: float) -> tuple[int, int, float]:
    remaining = float(step)
    tier = 1
    while True:
        width = width1 * (growth ** (tier - 1))
        if remaining < width or tier > 40:
            progress = 0.0 if width <= 0 else remaining / width
            sub_stage = min(3, int(progress * 3) + 1)
            return tier, sub_stage, progress
        remaining -= width
        tier += 1


def alpha_for_tier(tier: int, base: float, decay: float) -> float:
    return base / (1.0 + decay * (tier - 1))


def damped_power(tier: int, sub_stage: int, base_power: float, alpha_base: float, decay: float) -> float:
    total = 0.0
    for prior in range(1, tier):
        total += 3.0 * alpha_for_tier(prior, alpha_base, decay)
    total += (sub_stage - 1) * alpha_for_tier(tier, alpha_base, decay)
    return base_power * math.exp(total)


def svg_polyline(points: list[tuple[float, float]], color: str) -> str:
    if not points:
        return ""
    coords = " ".join(f"{x:.2f},{y:.2f}" for x, y in points)
    return (
        f'<polyline fill="none" stroke="{color}" stroke-width="2.5" '
        f'stroke-linejoin="round" points="{coords}"/>'
    )


def chart_svg(chart: dict, body: str, view: str = "0 0 340 222") -> str:
    title = chart["title"]
    desc = f"{chart['title']} {chart['subtitle']}. {chart['takeaway']}"
    return (
        f'<svg viewBox="{view}" role="img" aria-labelledby="c{chart["record_id"]}t c{chart["record_id"]}d">'
        f'<title id="c{chart["record_id"]}t">{esc(title)}</title>'
        f'<desc id="c{chart["record_id"]}d">{esc(desc)}</desc>'
        f"{body}</svg>"
    )


def scaling_chart(row: dict, chart: dict) -> str:
    params = row["parameters"]
    width1 = float(params["tier1_width_steps"])
    growth = float(params["tier_width_growth"])
    base_power = float(params["base_power"])
    alpha_base = float(params["damped_alpha_base"])
    decay = float(params["damped_decay_k"])
    series = {
        "geo2": [],
        "geo3": [],
        "damped": [],
    }
    max_power = base_power
    samples = []
    for step in range(1, 351, 3):
        tier, sub_stage, _progress = locate_progress(step, growth, width1)
        geo2 = base_power * (2.0 ** (tier - 1))
        geo3 = base_power * (3.0 ** (tier - 1))
        damped = damped_power(tier, sub_stage, base_power, alpha_base, decay)
        samples.append((step, geo2, geo3, damped))
        max_power = max(max_power, geo2, geo3, damped)
    log_max = math.log10(max_power)
    log_min = math.log10(base_power)

    def xy(step: float, power: float) -> tuple[float, float]:
        x = 52 + (step - 1) * (266 / 349)
        ratio = 0 if log_max == log_min else (math.log10(max(power, base_power)) - log_min) / (log_max - log_min)
        y = 180 - ratio * 168
        return x, y

    for step, geo2, geo3, damped in samples:
        series["geo2"].append(xy(step, geo2))
        series["geo3"].append(xy(step, geo3))
        series["damped"].append(xy(step, damped))
    body = (
        '<line x1="52" x2="318" y1="180" y2="180" stroke="#34445b"/>'
        '<text x="185" y="216" text-anchor="middle" fill="#dbe4f0" font-size="11">Progression step</text>'
        + svg_polyline(series["geo2"], "#7dd3fc")
        + svg_polyline(series["geo3"], "#c4b5fd")
        + svg_polyline(series["damped"], "#86efac")
    )
    return chart_svg(chart, body)


def haste_chart(row: dict, chart: dict) -> str:
    params = row["parameters"]
    cap = float(params["HASTE_CAP_pct"]) / 100.0
    floor = float(params["CD_FLOOR_s"])
    gcd = float(params["GCD_MIN_s"])

    def cd_eff(cd_base: float, haste_stat: float) -> float:
        c_haste = min(cap, 0.001 * haste_stat)
        if cd_base < floor:
            return max(gcd, cd_base)
        return max(gcd, max(floor, cd_base * (1.0 - c_haste)))

    def xy(stat: float, cooldown: float) -> tuple[float, float]:
        x = 52 + (stat - 109) * (266 / 191)
        y = 180 - (cooldown / 8.0) * 168
        return x, y

    series = {8.0: [], 4.0: [], 1.5: []}
    for stat in range(109, 301, 2):
        for base in series:
            series[base].append(xy(stat, cd_eff(base, stat)))
    body = (
        '<line x1="52" x2="318" y1="180" y2="180" stroke="#34445b"/>'
        '<text x="185" y="216" text-anchor="middle" fill="#dbe4f0" font-size="11">Haste points</text>'
        + svg_polyline(series[8.0], "#7dd3fc")
        + svg_polyline(series[4.0], "#fcd34d")
        + svg_polyline(series[1.5], "#86efac")
    )
    return chart_svg(chart, body)


def trigger_chart(row: dict, chart: dict) -> str:
    params = row["parameters"]
    g0 = float(params["base_cooldown_s"])
    threshold = float(params["trigger_interval_s"])

    def successes(cdr_pct: float) -> int:
        cooldown = g0 * (1.0 - cdr_pct / 100.0)
        hits = 0
        for attempt in range(60):
            fire_at = attempt * threshold
            ready_at = 0.0 if attempt == 0 else math.ceil((fire_at - 1e-12) / cooldown) * cooldown
            if ready_at <= fire_at + 1e-9:
                hits += 1
                # strict timing: ability is ready only when cooldown has elapsed
        # recount with a clean ready clock
        hits = 0
        ready_at = 0.0
        for attempt in range(60):
            fire_at = attempt * threshold
            if ready_at <= fire_at + 1e-9:
                hits += 1
                ready_at = fire_at + cooldown
        return hits

    def xy(cdr: float, hits: int) -> tuple[float, float]:
        x = 52 + cdr * (266 / 50)
        y = 180 - (hits / 60) * 168
        return x, y

    points = [xy(cdr, successes(cdr)) for cdr in range(0, 51)]
    body = (
        '<line x1="52" x2="318" y1="180" y2="180" stroke="#34445b"/>'
        '<text x="185" y="216" text-anchor="middle" fill="#dbe4f0" font-size="11">Cooldown reduction (%)</text>'
        + svg_polyline(points, "#c4b5fd")
    )
    return chart_svg(chart, body)


def charts_html(rows: list[dict]) -> str:
    by_id = {str(row["id"]): row for row in rows}
    builders = {
        "14": scaling_chart,
        "11": haste_chart,
        "12": trigger_chart,
    }
    cards = []
    for chart in CHARTS:
        row = by_id[chart["record_id"]]
        svg = builders[chart["record_id"]](row, chart)
        cards.append(
            '<article class="panel chart">'
            f"<h3>{esc(chart['title'])}</h3>"
            f"<p>{esc(chart['subtitle'])}</p>"
            f"{svg}"
            f"<p>{esc(chart['takeaway'])}</p>"
            "</article>"
        )
    return "".join(cards)


CSS = """
:root{color-scheme:dark;--bg:#0b1220;--panel:#131e30;--line:#2c3c53;--text:#f1f5f9;--muted:#b6c3d5}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
a{color:#bae6fd} .wrap{max-width:1180px;margin:auto;padding:0 20px}
header{border-bottom:1px solid var(--line);background:#0f192a}
.bar{display:flex;justify-content:space-between;gap:12px;padding:14px 0;flex-wrap:wrap}
nav{display:flex;gap:8px;flex-wrap:wrap} nav a{font:600 12px ui-monospace,monospace;text-decoration:none;border:1px solid #40516a;border-radius:7px;padding:7px 9px}
h1{font-size:clamp(32px,5vw,52px);line-height:1.08;margin:0 0 14px} .lead{font-size:18px;color:#d5dfec;max-width:980px}
.hero{padding:28px 0 18px} section{margin:0 0 32px} h2{font-size:26px;margin:0 0 8px} h3{margin:0 0 8px}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px}
.sub,.meta,.small,.q{color:var(--muted)} .grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.tablewrap{overflow-x:auto;-webkit-overflow-scrolling:touch} table{width:100%;border-collapse:collapse;font-size:13px} th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
code,.hash,pre{font-family:ui-monospace,monospace;font-size:12px;overflow-wrap:anywhere} .hash{display:block} pre{white-space:pre-wrap;word-break:break-all;overflow-x:auto} td.id,th.id{white-space:nowrap;width:2.5rem}
.ex{margin-top:6px} button,.button{font:inherit;font-weight:650;border-radius:8px;padding:9px 13px;cursor:pointer;border:1px solid #52647d;background:#1d2c42;color:#fff}
.primary{background:#86efac;border-color:#86efac;color:#052e16} .danger{background:#3f1d25;border-color:#f87171;color:#fecaca}
.actions{display:flex;gap:8px;flex-wrap:wrap} .receipt{margin-top:14px;padding:12px;border-radius:9px;background:#0b1423;border:1px solid var(--line)}
.receipt.good{background:#102f23;border-color:#4ade80} .receipt.bad{background:#451820;border-color:#fb7185}
.amber{background:#241e13;border:1px solid #a77b25} label{display:block;font-weight:650;margin:10px 0 4px}
.key{font:12px ui-monospace,monospace;color:#fde68a;margin-left:6px}
input,select,textarea{width:100%;background:#111827;color:#fff;border:1px solid #64748b;border-radius:8px;padding:9px}
input[type=checkbox]{width:auto} input[type=range]{padding:0}
svg{display:block;width:100%;height:auto;margin:8px 0} footer{border-top:1px solid var(--line);padding:18px 0 28px;color:var(--muted);font-size:13px}
.headline{margin-top:6px;font-weight:650} .formula{margin:0 0 14px} .formula code{display:block;margin:8px 0}
details.seal{margin:0 0 32px;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px}
details.seal summary{cursor:pointer;font-size:22px;font-weight:700} .hashlist{padding-left:18px} .hashlist .hash{display:inline}
.calcgrid{display:grid;gap:14px} .calc{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(220px,.85fr);gap:16px}
.pair{display:grid;grid-template-columns:1fr 92px;gap:8px;align-items:center} .readout{font-variant-numeric:tabular-nums;font-weight:800;font-size:28px;line-height:1.15}
.pill{display:inline-block;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700} .pill.verified{background:#14532d;color:#bbf7d0}
.pill.custom{background:#1e3a8a;color:#bfdbfe} .pill.unverified{background:#334155;color:#e2e8f0} .pill.tamper{background:#7f1d1d;color:#fecaca}
.verdict{margin-top:10px;padding:10px;border-radius:9px;background:#0b1423;border:1px solid var(--line)}
.formula-preview{display:block;margin-top:8px} .formula-legend{margin-top:8px} .toggle{display:flex;gap:12px;flex-wrap:wrap;margin:8px 0} .toggle label{display:flex;gap:6px;align-items:center;font-weight:650}
.static-ref,.subpanel{margin-top:14px;padding:12px;border:1px dashed #64748b;border-radius:10px;background:#0f172a}
.static-ref h4,.subpanel h4{margin:0 0 6px;font-size:15px} .clamped{color:#fde68a;font-weight:700} .formula-scope{margin-top:8px}
noscript .banner, .noscript-banner{display:block;margin:0 0 18px;padding:12px 14px;border-radius:10px;background:#1e293b;border:1px solid #64748b}
@media(max-width:850px){.grid3,.calc{grid-template-columns:1fr} table{font-size:12px}}
@media(max-width:700px){
.records table,.records thead,.records tbody,.records th,.records td,.records tr{display:block;width:100%}
.records caption{display:block;width:auto;text-align:left}
.records thead{display:none}
.records tr{border-bottom:1px solid var(--line);padding:10px 0}
.records td{border:0;padding:4px 0}
.records td.id{font-weight:800}
.records td.id::before{content:"ID "; color:var(--muted); font-weight:650}
p, .small, .lead{overflow-wrap:anywhere}
}
""".strip()


PAGE_JS = r"""
"use strict";
const $ = id => document.getElementById(id);
function show(target, good, title, detail) {
  target.className = "receipt " + (good ? "good" : "bad");
  target.replaceChildren(Object.assign(document.createElement("strong"), {textContent: title}), Object.assign(document.createElement("p"), {textContent: detail}));
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64urlToBytes(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  return b64ToBytes((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
}
function pemToSpki(pem) {
  const b64 = pem.replace(/-----BEGIN PUBLIC KEY-----/, "").replace(/-----END PUBLIC KEY-----/, "").replace(/\s+/g, "");
  return b64ToBytes(b64);
}
async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function skipWs(state) {
  while (state.i < state.s.length && " \t\r\n".includes(state.s[state.i])) state.i++;
}
function parseString(state) {
  if (state.s[state.i] !== '"') throw new Error("Expected string");
  state.i++;
  let out = "";
  while (state.i < state.s.length) {
    const c = state.s[state.i++];
    if (c === '"') return out;
    if (c !== "\\") { out += c; continue; }
    const e = state.s[state.i++];
    const map = {n:"\n", t:"\t", r:"\r", '"':'"', "\\":"\\", "/":"/", b:"\b", f:"\f"};
    if (e === "u") {
      out += String.fromCharCode(parseInt(state.s.slice(state.i, state.i + 4), 16));
      state.i += 4;
    } else if (e in map) out += map[e];
    else throw new Error("Bad escape");
  }
  throw new Error("Unterminated string");
}
function parseNumberLexeme(state) {
  const start = state.i;
  if (state.s[state.i] === "-") state.i++;
  while (state.i < state.s.length && state.s[state.i] >= "0" && state.s[state.i] <= "9") state.i++;
  if (state.s[state.i] === ".") {
    state.i++;
    while (state.i < state.s.length && state.s[state.i] >= "0" && state.s[state.i] <= "9") state.i++;
  }
  if (state.s[state.i] === "e" || state.s[state.i] === "E") {
    state.i++;
    if (state.s[state.i] === "+" || state.s[state.i] === "-") state.i++;
    while (state.i < state.s.length && state.s[state.i] >= "0" && state.s[state.i] <= "9") state.i++;
  }
  return {num: state.s.slice(start, state.i)};
}
function parseValue(state) {
  skipWs(state);
  const c = state.s[state.i];
  if (c === "{") {
    state.i++;
    const obj = {};
    skipWs(state);
    if (state.s[state.i] === "}") { state.i++; return obj; }
    while (true) {
      skipWs(state);
      const key = parseString(state);
      skipWs(state);
      if (state.s[state.i++] !== ":") throw new Error("Expected colon");
      obj[key] = parseValue(state);
      skipWs(state);
      const sep = state.s[state.i++];
      if (sep === "}") return obj;
      if (sep !== ",") throw new Error("Expected comma");
    }
  }
  if (c === "[") {
    state.i++;
    const arr = [];
    skipWs(state);
    if (state.s[state.i] === "]") { state.i++; return arr; }
    while (true) {
      arr.push(parseValue(state));
      skipWs(state);
      const sep = state.s[state.i++];
      if (sep === "]") return arr;
      if (sep !== ",") throw new Error("Expected comma");
    }
  }
  if (c === '"') return parseString(state);
  if (c === "-" || (c >= "0" && c <= "9")) return parseNumberLexeme(state);
  if (state.s.startsWith("true", state.i)) { state.i += 4; return true; }
  if (state.s.startsWith("false", state.i)) { state.i += 5; return false; }
  if (state.s.startsWith("null", state.i)) { state.i += 4; return null; }
  throw new Error("Invalid JSON");
}
function parseJsonTree(text) {
  const state = {s: text, i: 0};
  const value = parseValue(state);
  skipWs(state);
  if (state.i !== state.s.length) throw new Error("Trailing JSON content");
  return value;
}
function escapeAscii(str) {
  let out = '"';
  for (const ch of str) {
    const code = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20 || code > 0x7e) {
      if (code > 0xffff) {
        const cp = code - 0x10000;
        const hi = 0xd800 + (cp >> 10);
        const lo = 0xdc00 + (cp & 0x3ff);
        out += "\\u" + hi.toString(16).padStart(4, "0") + "\\u" + lo.toString(16).padStart(4, "0");
      } else out += "\\u" + code.toString(16).padStart(4, "0");
    } else out += ch;
  }
  return out + '"';
}
function canonicalJson(value) {
  if (value === null) return "null";
  if (value === true) return "true";
  if (value === false) return "false";
  if (typeof value === "string") return escapeAscii(value);
  if (value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "num")) return value.num;
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map(k => escapeAscii(k) + ":" + canonicalJson(value[k])).join(",") + "}";
  }
  throw new Error("Unsupported JSON value");
}
function treeToPlain(value) {
  if (value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "num") && Object.keys(value).length === 1) return Number(value.num);
  if (Array.isArray(value)) return value.map(treeToPlain);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) out[key] = treeToPlain(value[key]);
    return out;
  }
  return value;
}
async function verifyBundleText(text) {
  if (!crypto.subtle) throw new Error("This browser cannot run the in-page seal check.");
  const tree = parseJsonTree(text);
  const bundle = treeToPlain(tree);
  const keyResponse = await fetch("./public-key.txt", {cache: "no-store"});
  if (!keyResponse.ok) throw new Error("Could not load the public key.");
  const key = await crypto.subtle.importKey("spki", pemToSpki(await keyResponse.text()), {name: "Ed25519"}, false, ["verify"]);
  const encoder = new TextEncoder();
  const signatureOk = await crypto.subtle.verify({name: "Ed25519"}, key, b64urlToBytes(bundle.signature), encoder.encode(canonicalJson(tree.manifest)));
  if (!signatureOk) return {status: "SIGNATURE INVALID", caption: "The digital seal does not match the public key."};
  const snapshotHex = await sha256Hex(encoder.encode(canonicalJson(tree.snapshot)));
  const expected = bundle.manifest.sha256["snapshot.json"];
  if (snapshotHex !== expected) return {status: "SNAPSHOT DIGEST MISMATCH", caption: "The seal is valid, but the snapshot file contents were changed."};
  return {status: "SIGNATURE VALID", caption: "The digital seal and snapshot digest both match the published key."};
}
function flipChar(text, index) {
  const before = text[index];
  const after = before === "0" ? "1" : (before === "a" ? "b" : "0");
  return text.slice(0, index) + after + text.slice(index + 1);
}
function tamperSnapshot(text) {
  const match = /"verification_hash"\s*:\s*"([0-9a-f])/.exec(text);
  if (!match) throw new Error("Could not create the snapshot test copy.");
  return flipChar(text, match.index + match[0].length - 1);
}
function tamperManifest(text) {
  const match = /"snapshot\.json"\s*:\s*"([0-9a-f])/.exec(text);
  if (!match) throw new Error("Could not create the manifest test copy.");
  return flipChar(text, match.index + match[0].length - 1);
}
async function runVerify(mode) {
  $("authentic").disabled = true;
  $("tamper-snapshot").disabled = true;
  $("tamper-manifest").disabled = true;
  try {
    const response = await fetch("./data/math_bundle.json", {cache: "no-store"});
    if (!response.ok) throw new Error("Could not load the data.");
    let body = await response.text();
    if (mode === "snapshot") body = tamperSnapshot(body);
    if (mode === "manifest") body = tamperManifest(body);
    const out = await verifyBundleText(body);
    show($("verify-result"), out.status === "SIGNATURE VALID", out.status, out.caption);
  } catch (err) {
    show($("verify-result"), false, "CHECK UNAVAILABLE", err.message);
  } finally {
    $("authentic").disabled = false;
    $("tamper-snapshot").disabled = false;
    $("tamper-manifest").disabled = false;
  }
}
$("authentic").addEventListener("click", () => runVerify("authentic"));
$("tamper-snapshot").addEventListener("click", () => runVerify("snapshot"));
$("tamper-manifest").addEventListener("click", () => runVerify("manifest"));

function mathFieldOk(value) {
  if (!value || value.length > 160) return false;
  const lower = value.toLowerCase();
  if (value.includes("..") || value.includes("//") || value.includes("://") || value.includes("\\") || value.includes("<") || value.includes(">") || value.includes("\n") || value.includes("\r")) return false;
  if (lower.includes("%2e") || lower.includes("%2f")) return false;
  return true;
}
function testRefOk(value) {
  if (!/^[A-Za-z0-9._\/-]{1,120}$/.test(value)) return false;
  if (value.includes("..") || value.includes("//") || value.includes("://") || value.includes("%") || value.includes(":")) return false;
  return true;
}
function currentPayload() {
  const payload = {version: $("version").value.trim()};
  if ($("entry_id").value) payload.entry_id = $("entry_id").value;
  payload.input = $("input").value;
  payload.expected = $("expected").value;
  payload.observed = $("observed").value;
  payload.test_ref = $("test_ref").value.trim();
  return payload;
}
function validatePayload(payload) {
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(payload.version)) return "version must use 1 to 32 letters, digits, dots, underscores, or hyphens.";
  if (payload.entry_id && !["11","12","13","14"].includes(payload.entry_id)) return "entry_id must be 11, 12, 13, or 14.";
  if (!mathFieldOk(payload.input)) return "input is required, at most 160 characters, and cannot include blocked sequences.";
  if (!mathFieldOk(payload.expected)) return "expected is required, at most 160 characters, and cannot include blocked sequences.";
  if (!mathFieldOk(payload.observed)) return "observed is required, at most 160 characters, and cannot include blocked sequences.";
  if (!testRefOk(payload.test_ref)) return "test_ref must be a safe relative reference without .., //, ://, %, or :.";
  return "";
}
function refreshPreview() {
  const payload = currentPayload();
  $("json-preview").value = JSON.stringify(payload, null, 2);
  const error = validatePayload(payload);
  $("copy-json").disabled = Boolean(error);
  $("submit-suggest").disabled = Boolean(error);
  $("builder-status").textContent = error || "Payload matches the intake schema.";
}
["version","entry_id","input","expected","observed","test_ref"].forEach(id => {
  $(id).addEventListener("input", refreshPreview);
  $(id).addEventListener("change", refreshPreview);
});
$("copy-json").addEventListener("click", async () => {
  const payload = currentPayload();
  const error = validatePayload(payload);
  if (error) {
    $("builder-status").textContent = error;
    return;
  }
  const text = JSON.stringify(payload, null, 2);
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      $("json-preview").select();
      document.execCommand("copy");
    }
    $("copy-json").textContent = "Copied!";
    $("builder-status").textContent = "Payload matches the intake schema.";
    setTimeout(() => { $("copy-json").textContent = "Copy JSON Payload"; }, 2000);
  } catch (err) {
    $("builder-status").textContent = "Copy is unavailable in this browser.";
  }
});
const INTAKE_SUGGEST_URL = "https://gaming-balance-math-beta-intake.gaming-balance-math-beta.workers.dev/api/suggest";
function intakeErrorText(data, fallback) {
  if (data && typeof data.error === "string" && data.error.trim()) return data.error.trim();
  return fallback;
}
async function submitSuggestion() {
  const payload = currentPayload();
  const error = validatePayload(payload);
  const result = $("suggest-result");
  if (error) {
    $("builder-status").textContent = error;
    show(result, false, "NOT SUBMITTED", error);
    return;
  }
  $("submit-suggest").disabled = true;
  $("copy-json").disabled = true;
  $("builder-status").textContent = "Submitting a quarantined suggestion…";
  try {
    const response = await fetch(INTAKE_SUGGEST_URL, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload),
      cache: "no-store"
    });
    let data = null;
    try { data = await response.json(); } catch (parseErr) { data = null; }
    if (response.status === 201 && data && data.status === "QUARANTINED" && data.receipt_id) {
      const receipt = String(data.receipt_id);
      show(result, true, "QUARANTINED", "Receipt " + receipt + ". This suggestion is unverified pending review and is never auto-merged into Verified formulas.");
      $("builder-status").textContent = "QUARANTINED receipt " + receipt + ".";
      return;
    }
    if (response.status === 422) {
      const detail = intakeErrorText(data, "The intake Worker rejected this payload as invalid.");
      show(result, false, "VALIDATION ERROR", detail);
      $("builder-status").textContent = "Validation error. See the receipt below.";
      return;
    }
    if (response.status === 429) {
      const retry = response.headers && response.headers.get ? response.headers.get("Retry-After") : "";
      const detail = "Rate limit reached: 10 submissions per hour per IP." + (retry ? " Retry after " + retry + " seconds." : " Try again later.");
      show(result, false, "RATE LIMITED", detail);
      $("builder-status").textContent = "Rate limited. See the receipt below.";
      return;
    }
    const detail = intakeErrorText(data, "The intake Worker returned HTTP " + response.status + ".");
    show(result, false, "SUBMISSION FAILED", detail);
    $("builder-status").textContent = "Submission failed. See the receipt below.";
  } catch (err) {
    const detail = "Could not reach the quarantined intake Worker. Check the network and try again. You can still copy the JSON payload.";
    show(result, false, "NETWORK ERROR", detail);
    $("builder-status").textContent = "Network error. See the receipt below.";
  } finally {
    const blocked = Boolean(validatePayload(currentPayload()));
    $("submit-suggest").disabled = blocked;
    $("copy-json").disabled = blocked;
  }
}
$("submit-suggest").addEventListener("click", () => submitSuggestion());
refreshPreview();
""".strip()


def build_index(bundle: dict, public_key: str) -> str:
    rows = records_by_id(bundle)
    key_block = esc(public_key.strip())
    html_text = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<link rel="service-desc" href="./openapi.json">
<link rel="alternate" type="text/plain" href="./llms.txt">
<title>Verified Gaming &amp; Balance Math Beta</title>
<style>
{CSS}
</style>
</head>
<body>
<header><div class="wrap bar">
<a href="./">Verified Gaming &amp; Balance Math Beta</a>
<nav aria-label="Site files">
<a href="./data/math_bundle.json">./data/math_bundle.json</a>
<a href="./public-key.txt">./public-key.txt</a>
<a href="./llms.txt">./llms.txt</a>
<a href="./openapi.json">./openapi.json</a>
<a href="./schemas/intake_schema.json">./schemas/intake_schema.json</a>
<a href="./intake_config.json">./intake_config.json</a>
<a href="./assets/calculators.js">./assets/calculators.js</a>
</nav>
</div></header>
<main class="wrap">
<noscript>
<p class="banner noscript-banner">JavaScript is off. The static verified numbers and developer hashes on this page remain readable. Interactive sliders require JavaScript.</p>
</noscript>
<div class="hero">
<h1>Game math you can check.</h1>
<p class="lead">See how game upgrades, cooldowns, and ability timing work. Explore tested calculations and verify that the published results haven't been changed.</p>
</div>
<section id="records" aria-labelledby="records-title">
<h2 id="records-title">Headline gameplay numbers</h2>
<p class="sub">These four signed records lead with player-facing results. Geometric vs. damped scaling means unbounded exponential jumps vs. curves that slow down at high tiers. Trigger thresholds are the minimum cooldown reduction so fast triggers never miss a cast.</p>
<div class="panel tablewrap records">
<table>
<caption class="small">Verified records 11-14 from data/math_bundle.json</caption>
<thead><tr><th class="id">ID</th><th>Record and headline numbers</th></tr></thead>
<tbody>
{record_rows_html(rows)}
</tbody>
</table>
</div>
<p class="small" id="bundle-source-note">On-page numbers are rendered from the signed data/math_bundle.json bundle. Verify the raw JSON file via the developer drawer or CLI.</p>
</section>
{record_14_verified_html(row_map(rows)["14"])}
{calculators_html(rows)}
<section aria-labelledby="charts-title">
<h2 id="charts-title">Player questions</h2>
<p class="sub">Static charts drawn from the signed formulas. They help explain the records and are not a second signature.</p>
<div class="grid3">{charts_html(rows)}</div>
</section>
<section id="mechanics" class="panel" aria-labelledby="mechanics-title">
<h2 id="mechanics-title">ASR LIVE 0.8.30 summary</h2>
<p class="sub">Static reference context outside the signed math bundle. Azeroth Survivors Reborn live values checked Dec 29, 2026 ET.</p>
<table>
<thead><tr><th>Stat</th><th>Limit</th></tr></thead>
<tbody>
<tr><td>Cooldown reduction</td><td>80% max</td></tr>
<tr><td>Critical strike chance</td><td>100% max</td></tr>
<tr><td>Damage reduction</td><td>60% max</td></tr>
<tr><td>Haste</td><td>60% max</td></tr>
<tr><td>Echo</td><td>100% max</td></tr>
<tr><td>Multi-Strike</td><td>300% max</td></tr>
</tbody>
</table>
<p>Multi-Strike extra hit k = max(15%, 75% × 0.70^(k − 1)). This live summary is not covered by the math-bundle signature.</p>
</section>
<section id="suggest" class="panel amber" aria-labelledby="suggest-title">
<h2 id="suggest-title">Quarantined Suggestion Box</h2>
<p>Submit a suggestion payload that matches <a href="./schemas/intake_schema.json">./schemas/intake_schema.json</a>. Accepted submissions stay <strong>QUARANTINED</strong> and unverified pending review. They are never auto-merged into Verified formulas.</p>
<p class="small" id="suggest-privacy">{esc(SUGGESTION_PRIVACY_NOTE)}</p>
<p class="small">Live intake: <code>POST {INTAKE_SUGGEST}</code>. Public config: <a href="./intake_config.json">./intake_config.json</a>. GitHub Pages still hosts the static site files. You can also copy the JSON and paste it into a new issue at https://github.com/BunsInTheSky/gaming-balance-math-beta/issues for quarantined review.</p>
<label for="version">Bundle or game version <span class="key">version</span></label>
<input id="version" maxlength="32" value="4.0.0">
<label for="entry_id">Verified record ID, optional <span class="key">entry_id</span></label>
<select id="entry_id">
<option value="">None</option>
<option value="11">11</option>
<option value="12">12</option>
<option value="13">13</option>
<option value="14">14</option>
</select>
<label for="input">What you tried <span class="key">input</span></label>
<input id="input" maxlength="160" value="1/3">
<label for="expected">What you expected <span class="key">expected</span></label>
<input id="expected" maxlength="160" value="25%">
<label for="observed">What you observed <span class="key">observed</span></label>
<input id="observed" maxlength="160" value="1:2">
<label for="test_ref">Test or note reference <span class="key">test_ref</span></label>
<input id="test_ref" maxlength="120" value="q8_unit_aura_trigger_cd.py">
<label for="json-preview">Live JSON preview</label>
<textarea id="json-preview" rows="10" readonly></textarea>
<div class="actions"><button type="button" id="submit-suggest" class="primary">Submit Quarantined Suggestion</button><button type="button" id="copy-json">Copy JSON Payload</button></div>
<p id="builder-status" class="small" role="status">Fill the fields to preview JSON.</p>
<div id="suggest-result" class="receipt" role="status" aria-live="polite">Submit a valid payload to receive a quarantined receipt. Nothing here is treated as Verified.</div>
</section>
<section aria-labelledby="formulas-title">
<h2 id="formulas-title">Signed formulas, bounds, and tips</h2>
<p class="sub">Full signed formula parameters for records 11-14. Record 11 uses BASE_STAT = 109 and S_i = 109 + dS_i. Record 12 early-accept fires inside a 0.25s grace window and resets from trigger time; queued-until-ready waits until the ability is ready and still needs 33.33% CDR. Record 14 tiers and sub-stages are 1-indexed.</p>
{formula_cards_html(rows)}
</section>
<details class="seal" id="verify">
<summary>For Developers / Verify Digital Seal</summary>
<p class="sub">The published bundle is signed. These buttons check a browser copy. Unsigned page text is not treated as signed data. The Ed25519 signature covers only the canonicalized manifest object. Public key:</p>
<pre>{key_block}</pre>
<p class="sub">SHA-256 verification hashes from the signed records:</p>
{hash_list_html(rows)}
<div class="actions">
<button type="button" id="authentic" class="primary">Verify authentic bundle</button>
<button type="button" id="tamper-snapshot" class="danger">Tamper 1 snapshot byte</button>
<button type="button" id="tamper-manifest" class="danger">Tamper 1 manifest byte</button>
</div>
<div id="verify-result" class="receipt" role="status" aria-live="polite">Choose a check to test the signed bundle.</div>
</details>
</main>
<footer><div class="wrap">Verified Gaming &amp; Balance Math Beta. VERIFIED means checked under the recorded conditions.</div></footer>
<script>
{PAGE_JS}
</script>
<script defer src="./assets/calculators.js"></script>
</body>
</html>
"""
    encoded = html_text.encode("utf-8")
    head = encoded[:HEAD_BUDGET]
    missing = [record_id for record_id in RECORD_IDS if record_id.encode("ascii") not in head]
    if missing:
        raise SystemExit(
            "generated index.html does not place record IDs "
            + ", ".join(missing)
            + f" within the first {HEAD_BUDGET} bytes"
        )
    missing_numbers = [token for token in HEADLINE_NUMBERS if token.encode("utf-8") not in head]
    if b"pill verified" in encoded.split(b'id="calculators"', 1)[-1][:4000] and b"pill unverified" not in encoded:
        raise SystemExit("generated index.html starts calculator pills green before verification")
    if encoded.count(b"pill unverified") < 4:
        raise SystemExit("generated index.html must start all calculator pills unverified")
    if missing_numbers:
        raise SystemExit(
            "generated index.html does not place headline numbers "
            + ", ".join(missing_numbers)
            + f" within the first {HEAD_BUDGET} bytes"
        )
    svg_at = encoded.find(b"<svg")
    records_at = encoded.find(b'id="records"')
    if svg_at != -1 and records_at != -1 and records_at > svg_at:
        raise SystemExit("generated index.html places charts before the signed records table")
    if b"<details" not in encoded or b"For Developers / Verify Digital Seal" not in encoded:
        raise SystemExit("generated index.html is missing the developer seal drawer")
    calc_at = encoded.find(b'id="calculators"')
    details_at = encoded.find(b"<details")
    records_at = encoded.find(b'id="records"')
    if calc_at == -1 or details_at == -1 or records_at == -1 or not (records_at < calc_at < details_at):
        raise SystemExit("generated index.html must place calculators below records and above the developer drawer")
    if b'<script defer src="./assets/calculators.js"></script>' not in encoded:
        raise SystemExit("generated index.html is missing the deferred calculators.js script")
    return html_text


def pages_link(label: str, path: str) -> str:
    suffix = "" if path in ("", "/") else path.lstrip("./")
    url = f"{PAGES_BASE}/" if not suffix else f"{PAGES_BASE}/{suffix}"
    return f"[{label}]({url})"


def build_llms(bundle: dict) -> str:
    rows = records_by_id(bundle)
    lines = [
        "# Verified Gaming & Balance Math Beta",
        "",
        "> See how game upgrades, cooldowns, and ability timing work. Explore tested calculations and verify that the published results haven't been changed.",
        "",
        f"Canonical public base URL: {PAGES_BASE}/",
        "",
        "Version 4 seals the full PUBLIC_SAFE VERIFIED formulas, parameters, bounds, player tips, and worked examples for records 11-14.",
        "",
        "## Files",
        "",
        f"- Human overview: {pages_link('index.html', '/')}",
        f"- Signed data: {pages_link('data/math_bundle.json', 'data/math_bundle.json')}",
        f"- Public key: {pages_link('public-key.txt', 'public-key.txt')}",
        f"- Guide: {pages_link('llms.txt', 'llms.txt')}",
        f"- API description: {pages_link('openapi.json', 'openapi.json')}",
        f"- Intake schema: {pages_link('schemas/intake_schema.json', 'schemas/intake_schema.json')}",
        f"- Intake config: {pages_link('intake_config.json', 'intake_config.json')}",
        f"- Calculator script: {pages_link('assets/calculators.js', 'assets/calculators.js')}",
        f"- Repository README: {pages_link('README.md', 'README.md')}",
        "",
        "GitHub Pages hosts these static GET files only. Every path in openapi.json maps to a real hosted file.",
        "",
        "## Verified records",
        "",
    ]
    clarifications = {
        "11": (
            "Headline: Peak DPS 367.69 (effective cooldown 3.564s, base stat 109, "
            "damage allocation 128, multi-hit allocation 153). "
            "BASE_STAT = 109 and S_i = 109 + dS_i."
        ),
        "12": (
            "Headline: Budget 400 optimal 1,508 DPS (4 Heavy + Aura B); 200 optimal 620 DPS; "
            "never-miss cooldown reduction 33.33% (strict timing / queued-until-ready) / "
            "25% (early-accept grace window). "
            "Trigger thresholds are the minimum cooldown reduction so fast triggers never miss a cast. "
            "Early-accept fires when a trigger arrives within 0.25s of ready and resets the cooldown from trigger time t, so 25% CDR can reach zero-drop. "
            "Queued-until-ready buffers the trigger until the ability is ready and resets from ready, so it still needs 33.33% CDR to avoid backlog. "
            "Strict timing also needs 33.33% CDR."
        ),
        "13": (
            "Headline: 12 cards (6x2), 298.67 × 448 px, 77.43% canvas; zero-drift 24 FPS "
            "[4, 4, 4, 4, 4, 5] hundredths of a second / centiseconds. "
            "Spreadsheet B7 (aspect_r) = 2/3 (width/height, not 1.5). "
            "Sanity check: preset 12 cards on 1920x1080 -> 77.43%."
        ),
        "14": (
            "Headline: Geometric 24,300 (Tier 6, r=3) vs. damped 9,318.09 at Tier 6; "
            "geometric 195,312,500 (Tier 10, r=5). "
            "Geometric vs. damped scaling means unbounded exponential jumps vs. curves that slow down at high tiers. "
            "Tiers and sub-stages are 1-indexed: k >= 1 and s in {1, 2, 3}. "
            "Step t=150 maps to tier 6, sub-stage 2. Step t=350 maps to tier 10, sub-stage 1."
        ),
    }
    for row in rows:
        record_id = str(row["id"])
        lines.append(f"### ID {record_id} — {row['title']}")
        lines.append("")
        lines.append(f"- Player question: {row['player_question']}")
        lines.append(f"- {clarifications[record_id]}")
        lines.append(f"- Equation: {row['formula_expr']}")
        lines.append(f"- Bounds: {row['bounds']}")
        lines.append(f"- Player tip: {row['player_tip']}")
        lines.append(f"- verification_hash: {row['verification_hash']}")
        for example in row.get("worked_examples", []):
            lines.append(f"- Worked example: {glance_example(example)}")
        lines.append("")
    lines.extend(
        [
            "## Verify the seal independently",
            "",
            f"1. Download {pages_link('data/math_bundle.json', 'data/math_bundle.json')} and {pages_link('public-key.txt', 'public-key.txt')}.",
            "2. Decode signature using URL-safe base64, restoring any omitted padding.",
            "3. The Ed25519 signature signs only the canonicalized manifest sub-object, not the whole envelope.",
            '4. Serialize that manifest as UTF-8 JSON with sorted keys, compact separators, and ASCII escaping: json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8").',
            "5. Verify the Ed25519 signature over those bytes using the public key. If this fails, report SIGNATURE INVALID: The digital seal does not match the public key.",
            '6. manifest.sha256["snapshot.json"] hashes the canonicalized embedded snapshot object, not a separate file. Serialize snapshot the same way and compare its SHA-256 hex digest with that manifest field. If the signature is valid but the digest differs, report SNAPSHOT DIGEST MISMATCH: The seal is valid, but the snapshot file contents were changed.',
            f"7. The same public key is pinned in {pages_link('README.md', 'README.md')}.",
            "",
            "Runnable Python verification snippet:",
            "",
            VERIFY_SNIPPET,
            "",
            "## Charts and live summary",
            "",
            "- How much stronger does each upgrade make you? Geometric vs. damped scaling: unbounded exponential jumps vs. curves that slow down at high tiers.",
            "- How much faster can your abilities recharge? Stat allocation, haste cap & 2.0s cooldown floor. BASE_STAT = 109 and S_i = 109 + dS_i.",
            "- How often does your ability successfully activate? Trigger thresholds: minimum cooldown reduction so fast triggers never miss a cast.",
            "- The ASR LIVE 0.8.30 summary is static reference context outside the signed math bundle.",
            "- Interactive Balance Calculators on the front page start from signed worked-example presets for records 11-14. Live what-if previews run in the browser from data/math_bundle.json.",
            "",
            "## Suggestion box",
            "",
            f"The human page has a Quarantined Suggestion Box whose fields match {pages_link('schemas/intake_schema.json', 'schemas/intake_schema.json')}:",
            "",
            "- version (required string): minLength: 1, maxLength: 32, allowed pattern ^[A-Za-z0-9._-]{1,32}$. Forbidden sequences: .., //, ://, \\, <>, %2e, %2f, CR/LF.",
            '- entry_id (optional string): allowed values "11", "12", "13", or "14". No minLength or maxLength. Forbidden sequences: .., //, ://, \\, <>, %2e, %2f, CR/LF.',
            "- input (required string): minLength: 1, maxLength: 160, allowed pattern ^[^\\\\<>\\r\\n]{1,160}$. Forbidden sequences: .., //, ://, \\, <>, %2e, %2f, CR/LF. Math punctuation %, :, and / are allowed here.",
            "- expected (required string): minLength: 1, maxLength: 160, allowed pattern ^[^\\\\<>\\r\\n]{1,160}$. Forbidden sequences: .., //, ://, \\, <>, %2e, %2f, CR/LF. Math punctuation %, :, and / are allowed here.",
            "- observed (required string): minLength: 1, maxLength: 160, allowed pattern ^[^\\\\<>\\r\\n]{1,160}$. Forbidden sequences: .., //, ://, \\, <>, %2e, %2f, CR/LF. Math punctuation %, :, and / are allowed here.",
            "- test_ref (required string): minLength: 1, maxLength: 120, allowed pattern ^[A-Za-z0-9._/-]{1,120}$. Forbidden sequences: .., //, ://, \\, <>, %2e, %2f, CR/LF, and also % or :.",
            "",
            f"Live quarantined intake: POST {INTAKE_SUGGEST} with Content-Type application/json. Health check: GET {INTAKE_HEALTH}.",
            f"Public intake config: {pages_link('intake_config.json', 'intake_config.json')}.",
            "A valid submission returns HTTP 201 with status QUARANTINED and a receipt_id. Invalid or empty payloads return HTTP 422. The Worker rate-limits to 10 submissions per hour per IP and returns HTTP 429 when that limit is reached.",
            "Accepted suggestions are quarantined and unverified pending review. They are never auto-merged into Verified formulas.",
            SUGGESTION_PRIVACY_NOTE,
            "GitHub Pages remains read-only static hosting. The live POST endpoint is the separate intake Worker above. Copying the JSON into a repository issue is still available as a fallback for quarantined review.",
            "Browser callers from https://bunsinthesky.github.io are allowed by CORS. AI callers can POST the same JSON schema without a browser Origin header.",
            "",
        ]
    )
    return "\n".join(lines)


def write_if_needed(path: Path, text: str, check: bool) -> bool:
    encoded = text.encode("utf-8")
    if check:
        if not path.exists():
            print(f"FAIL: {path.relative_to(ROOT)} is missing")
            return False
        current = path.read_bytes()
        if current != encoded:
            print(f"FAIL: {path.relative_to(ROOT)} differs from deterministic generator output")
            return False
        print(f"PASS: {path.relative_to(ROOT)} matches generator output")
        return True
    path.write_bytes(encoded)
    print(f"wrote {path.relative_to(ROOT)} ({len(encoded)} bytes)")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Regenerate in memory and fail on any byte difference")
    args = parser.parse_args()
    bundle, public_key = load_inputs()
    index_html = build_index(bundle, public_key)
    llms_txt = build_llms(bundle)
    ok = write_if_needed(INDEX_PATH, index_html, args.check)
    ok = write_if_needed(LLMS_PATH, llms_txt, args.check) and ok
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
