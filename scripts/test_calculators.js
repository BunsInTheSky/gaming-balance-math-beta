#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const calc = require(path.join(ROOT, "assets", "calculators.js"));
const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "math_bundle.json"), "utf8"));
const source = fs.readFileSync(path.join(ROOT, "assets", "calculators.js"), "utf8");

const EPS = 1e-4;
let failed = 0;

function fail(message) {
  failed += 1;
  console.error("FAIL: " + message);
}

function pass(message) {
  console.log("PASS: " + message);
}

function nearly(actual, expected, label) {
  if (Math.abs(Number(actual) - Number(expected)) > EPS) {
    fail(label + " drifted: got " + actual + ", expected " + expected);
    return false;
  }
  return true;
}

function exact(actual, expected, label) {
  if (actual !== expected) {
    fail(label + " mismatch: got " + JSON.stringify(actual) + ", expected " + JSON.stringify(expected));
    return false;
  }
  return true;
}

function record(id) {
  return bundle.snapshot.tables.verifications.find(function (row) {
    return String(row.id) === String(id);
  });
}

if (source.includes("eval(") || source.includes("new Function") || source.includes(".innerHTML")) {
  fail("assets/calculators.js contains eval(, new Function, or .innerHTML");
} else {
  pass("static JS security gate");
}

calc.loadBundle(bundle);

const r11 = record(11);
r11.worked_examples.forEach(function (example) {
  const result = calc.calcRecord11({
    CD_base: example.input.CD_base,
    c_bonus: example.input.c_bonus,
    dS_dmg: example.output.dS_dmg,
    dS_multi: example.output.dS_multi,
    dS_haste: example.output.dS_haste,
  });
  let ok = true;
  ok = nearly(result.CD_eff, example.output.CD_eff, example.label + " CD_eff") && ok;
  ok = nearly(result.peak_DPS, example.output.peak_DPS, example.label + " peak_DPS") && ok;
  if (ok) pass("record 11 preset " + example.label);
});

const r12 = record(12);
r12.worked_examples.forEach(function (example) {
  if (example.input.B != null) {
    const result = calc.calcRecord12({
      B: example.output.B,
      n_S: example.output.n_S,
      n_H: example.output.n_H,
      Aura_A: example.output.Aura_A,
      Aura_B: example.output.Aura_B,
      G0: r12.parameters.base_cooldown_s,
      T_trig: r12.parameters.trigger_interval_s,
      eps: r12.parameters.grace_window_s,
    });
    let ok = true;
    ok = exact(result.n_S, example.output.n_S, example.label + " n_S") && ok;
    ok = exact(result.n_H, example.output.n_H, example.label + " n_H") && ok;
    ok = exact(result.Aura_A, example.output.Aura_A, example.label + " Aura_A") && ok;
    ok = exact(result.Aura_B, example.output.Aura_B, example.label + " Aura_B") && ok;
    ok = nearly(result.spent, example.output.spent, example.label + " spent") && ok;
    ok = nearly(result.unspent, example.output.unspent, example.label + " unspent") && ok;
    ok = nearly(result.total_DPS, example.output.total_DPS, example.label + " total_DPS") && ok;
    ok = nearly(result.best_any.total_DPS, example.output.total_DPS, example.label + " optimal DPS") && ok;
    ok = exact(result.best_any.n_S, example.output.n_S, example.label + " optimal n_S") && ok;
    ok = exact(result.best_any.n_H, example.output.n_H, example.label + " optimal n_H") && ok;
    if (ok) pass("record 12 preset " + example.label);
    return;
  }
  const trigger = calc.calcTrigger({
    G0: example.input.G0_s,
    T_trig: example.input.T_trig_s,
    eps: example.input.eps_s,
  });
  let ok = true;
  Object.keys(example.output).forEach(function (key) {
    ok = nearly(trigger[key], example.output[key], example.label + " " + key) && ok;
  });
  if (ok) pass("record 12 preset " + example.label);
});

const r13 = record(13);
const packExample = r13.worked_examples[0];
const gifExample = r13.worked_examples[1];
const canvas = String(packExample.input.canvas).split("x");
const aspectParts = String(r13.parameters.card_aspect_ratio).split(":");
const packed = calc.calcRecord13({
  canvas_w: Number(canvas[0]),
  canvas_h: Number(canvas[1]),
  N: packExample.input.N,
  margin: packExample.input.margin_px,
  gap: packExample.input.gutter_px,
  aspect: Number(aspectParts[0]) / Number(aspectParts[1]),
  fps: gifExample.input.fps,
});
let packOk = true;
packOk = exact(packed.cols, packExample.output.cols, "record 13 cols") && packOk;
packOk = exact(packed.rows, packExample.output.rows, "record 13 rows") && packOk;
packOk = exact(packed.empty_slots, packExample.output.empty_slots, "record 13 empty_slots") && packOk;
packOk = nearly(packed.card_w, packExample.output.card_w, "record 13 card_w") && packOk;
packOk = nearly(packed.card_h, packExample.output.card_h, "record 13 card_h") && packOk;
packOk = nearly(packed.utilization_canvas_pct, packExample.output.utilization_canvas_pct, "record 13 utilization_canvas_pct") && packOk;
packOk = nearly(packed.utilization_usable_pct, packExample.output.utilization_usable_pct, "record 13 utilization_usable_pct") && packOk;
if (packOk) pass("record 13 packing preset");

let gifOk = true;
gifOk = nearly(packed.ideal_cs, gifExample.output.ideal_cs, "record 13 ideal_cs") && gifOk;
gifOk = exact(packed.tick_d_cs, gifExample.output.tick_d_cs, "record 13 tick_d_cs") && gifOk;
gifOk = nearly(packed.fps_actual, gifExample.output.fps_actual, "record 13 fps_actual") && gifOk;
gifOk = nearly(packed.drift_60s_ms, gifExample.output.drift_60s_ms, "record 13 drift_60s_ms") && gifOk;
gifOk = nearly(packed.drift_pct, gifExample.output.drift_pct, "record 13 drift_pct") && gifOk;
gifOk = exact(JSON.stringify(packed.zero_drift_schedule_cs), JSON.stringify(gifExample.output.zero_drift_schedule_cs), "record 13 schedule") && gifOk;
gifOk = exact(packed.schedule_period_frames, gifExample.output.schedule_period_frames, "record 13 period") && gifOk;
gifOk = exact(packed.schedule_sum_cs, gifExample.output.schedule_sum_cs, "record 13 sum") && gifOk;
gifOk = nearly(packed.schedule_mean_fps, gifExample.output.schedule_mean_fps, "record 13 mean fps") && gifOk;
if (gifOk) pass("record 13 GIF preset");

const r14 = record(14);
r14.worked_examples.forEach(function (example) {
  const located = calc.locateProgress(example.input.t);
  let ok = true;
  ok = exact(located.tier, example.output.tier, example.label + " tier") && ok;
  ok = exact(located.sub_stage, example.output.sub_stage, example.label + " sub_stage") && ok;
  ok = nearly(located.tier_progress, example.output.tier_progress, example.label + " tier_progress") && ok;
  const ratios = r14.parameters.geo_ratios;
  ratios.forEach(function (ratio) {
    const key = "geo_r" + Number(ratio).toFixed(1);
    const geo = calc.calcRecord14({ k: example.output.tier, r: ratio, s: example.output.sub_stage });
    ok = nearly(geo.geometric, example.output.models[key].P, example.label + " " + key) && ok;
  });
  const damped = calc.calcRecord14({
    k: example.output.tier,
    r: ratios[1],
    s: example.output.sub_stage,
  });
  ok = nearly(damped.damped, example.output.models.damped_substage.P, example.label + " damped") && ok;
  if (ok) pass("record 14 preset " + example.label);
});

if (failed) {
  console.error("Calculator parity gate failed with " + failed + " error(s).");
  process.exit(1);
}
console.log("All calculator preset parity checks passed.");
