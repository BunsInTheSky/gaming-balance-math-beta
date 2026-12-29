(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.BalanceCalculators = api;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        api.mount();
      });
    } else {
      api.mount();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BUNDLE_URL = "./data/math_bundle.json";
  const KEY_URL = "./public-key.txt";
  const UNVERIFIED_PILL = "Unverified in this browser — verify via CLI";
  const TAMPER_PILL = "Signature mismatch — do not trust live presets";
  let bundle = null;
  let records = {};
  let sealState = "unverified";
  const clampNotes = { 11: [], 12: [], 13: [], 14: [] };
  const uiClamped = { 11: false, 12: false, 13: false, 14: false };

  function recordById(source, id) {
    const rows = source.snapshot.tables.verifications;
    for (let i = 0; i < rows.length; i += 1) {
      if (String(rows[i].id) === String(id) || String(rows[i].record_id) === String(id)) {
        return rows[i];
      }
    }
    throw new Error("signed bundle is missing record " + id);
  }

  function loadBundle(next) {
    bundle = next;
    records = {
      11: recordById(bundle, 11),
      12: recordById(bundle, 12),
      13: recordById(bundle, 13),
      14: recordById(bundle, 14),
    };
    return api;
  }

  function requireBundle() {
    if (!bundle) throw new Error("math bundle is not loaded");
    return bundle;
  }

  function params(id) {
    requireBundle();
    return records[id].parameters;
  }

  function formula(id) {
    requireBundle();
    return String(records[id].formula_expr || "");
  }

  function formulaNumber(expr, pattern) {
    const match = expr.match(pattern);
    if (!match) throw new Error("signed formula is missing " + pattern);
    const number = Number(match[1]);
    if (!Number.isFinite(number)) throw new Error("signed formula constant is not finite");
    return number;
  }

  function finiteOr(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function clamp(value, min, max) {
    let number = Number(value);
    if (!Number.isFinite(number)) number = min;
    if (number < min) number = min;
    if (number > max) number = max;
    return number;
  }

  function noteClamp(id, field, raw, used) {
    if (!Number.isFinite(Number(raw)) || Number(raw) !== used) {
      clampNotes[id].push(field);
    }
  }

  function nearlyEqual(a, b, eps) {
    return Math.abs(Number(a) - Number(b)) <= (eps == null ? 1e-9 : eps);
  }

  function gcd(a, b) {
    let x = Math.abs(Math.round(finiteOr(a, 1)));
    let y = Math.abs(Math.round(finiteOr(b, 1)));
    while (y) {
      const next = x % y;
      x = y;
      y = next;
    }
    return x || 1;
  }

  function parseAspect(text) {
    const raw = String(text || "2:3");
    const parts = raw.split(":");
    if (parts.length === 2) {
      const width = Number(parts[0]);
      const height = Number(parts[1]);
      if (width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)) {
        return width / height;
      }
    }
    const numeric = Number(raw);
    return numeric > 0 && Number.isFinite(numeric) ? numeric : 2 / 3;
  }

  function sheetNum(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error("spreadsheet constant is not finite");
    return String(value);
  }

  function calcRecord11(inputs) {
    const p = params(11);
    const expr = formula(11);
    const base = finiteOr(p.BASE_STAT, 109);
    const rider = finiteOr(p.RIDER_P, 25);
    const gcdMin = finiteOr(p.GCD_MIN_s, 0.5);
    const capPct = finiteOr(p.HASTE_CAP_pct, 20);
    const capStat = finiteOr(p.HASTE_CAP_STAT, 200);
    const floor = finiteOr(p.CD_FLOOR_s, 2);
    const damageBase = formulaNumber(expr, /D = ([0-9.]+) \+ S_dmg/);
    const multiCoeff = formulaNumber(expr, /E_H = 1 \+ ([0-9.]+) \* S_multi/);
    const raw = inputs || {};
    const cdBase = clamp(raw.CD_base, 0.5, 10);
    const dSDmg = clamp(raw.dS_dmg, 0, 281);
    const dSMulti = clamp(raw.dS_multi, 0, 281);
    const dSHaste = clamp(raw.dS_haste, 0, 281);
    const cBonus = clamp(raw.c_bonus, 0, 0.5);
    noteClamp(11, "CD_base", raw.CD_base, cdBase);
    noteClamp(11, "dS_dmg", raw.dS_dmg, dSDmg);
    noteClamp(11, "dS_multi", raw.dS_multi, dSMulti);
    noteClamp(11, "dS_haste", raw.dS_haste, dSHaste);
    noteClamp(11, "c_bonus", raw.c_bonus, cBonus);
    const sDmg = base + dSDmg;
    const sMulti = base + dSMulti;
    const sHaste = base + dSHaste;
    const cap = capPct / 100;
    const hasteDenom = capStat > 0 ? capStat : 1;
    const cHaste = Math.min(cap, cap * (sHaste / hasteDenom));
    let cdEff;
    const hasteImmune = cdBase < floor;
    if (hasteImmune) {
      cdEff = Math.max(gcdMin, cdBase);
    } else {
      cdEff = Math.max(gcdMin, Math.max(floor, cdBase * (1 - cHaste - cBonus)));
    }
    if (!Number.isFinite(cdEff) || cdEff <= 0) cdEff = gcdMin > 0 ? gcdMin : 0.5;
    const damage = damageBase + sDmg;
    const expectedHits = 1 + multiCoeff * sMulti;
    const dps = (damage * expectedHits + rider * expectedHits) / cdEff;
    return {
      CD_base: cdBase,
      c_bonus: cBonus,
      dS_dmg: dSDmg,
      dS_multi: dSMulti,
      dS_haste: dSHaste,
      S_dmg: sDmg,
      S_multi: sMulti,
      S_haste: sHaste,
      c_haste: cHaste,
      CD_eff: cdEff,
      peak_DPS: Number.isFinite(dps) ? dps : 0,
      haste_immune: hasteImmune,
      haste_cap_hit: sHaste >= capStat,
      floor_reached: !hasteImmune && nearlyEqual(cdEff, floor, 1e-9),
    };
  }

  function multiStrikeChance(k, live) {
    const source = live || {};
    const floor = clamp(source.floor, 0, 1);
    const start = clamp(source.start, 0, 1);
    const decay = clamp(source.decay, 0, 1);
    const hit = Math.max(1, Math.round(clamp(k, 1, 8)));
    const chance = Math.max(floor, start * Math.pow(decay, hit - 1));
    return Number.isFinite(chance) ? chance : floor;
  }

  function unitCost(nS, nH, auraA, auraB) {
    const p = params(12);
    return (
      finiteOr(p.small_unit_cost, 32) * nS +
      finiteOr(p.heavy_unit_cost, 75) * nH +
      (auraA ? finiteOr(p.aura_A_cost, 60) : 0) +
      (auraB ? finiteOr(p.aura_B_cost, 100) : 0)
    );
  }

  function unitDps(nS, nH, auraA, auraB) {
    const p = params(12);
    const raw = finiteOr(p.small_unit_dps, 100) * nS + finiteOr(p.heavy_unit_dps, 260) * nH;
    const multA = auraA ? finiteOr(p.aura_A_mult, 1.3) : 1;
    const multB = auraB ? finiteOr(p.aura_B_mult, 1.45) : 1;
    const dps = raw * multA * multB;
    return Number.isFinite(dps) ? dps : 0;
  }

  function searchBest(budget, allowA, allowB) {
    const p = params(12);
    const safeBudget = clamp(budget, 0, 600);
    const smallCost = Math.max(finiteOr(p.small_unit_cost, 32), 1);
    const heavyCost = Math.max(finiteOr(p.heavy_unit_cost, 75), 1);
    const maxS = Math.floor(safeBudget / smallCost);
    const maxH = Math.floor(safeBudget / heavyCost);
    let best = {
      n_S: 0,
      n_H: 0,
      Aura_A: false,
      Aura_B: false,
      spent: 0,
      unspent: safeBudget,
      total_DPS: 0,
    };
    const auraAChoices = allowA ? [false, true] : [false];
    const auraBChoices = allowB ? [false, true] : [false];
    for (let nS = 0; nS <= maxS; nS += 1) {
      for (let nH = 0; nH <= maxH; nH += 1) {
        for (let i = 0; i < auraAChoices.length; i += 1) {
          for (let j = 0; j < auraBChoices.length; j += 1) {
            const auraA = auraAChoices[i];
            const auraB = auraBChoices[j];
            const spent = unitCost(nS, nH, auraA, auraB);
            if (spent > safeBudget) continue;
            const dps = unitDps(nS, nH, auraA, auraB);
            if (dps > best.total_DPS + 1e-12) {
              best = {
                n_S: nS,
                n_H: nH,
                Aura_A: auraA,
                Aura_B: auraB,
                spent: spent,
                unspent: safeBudget - spent,
                total_DPS: dps,
              };
            }
          }
        }
      }
    }
    return best;
  }

  function calcTrigger(inputs) {
    const raw = inputs || {};
    const g0 = clamp(raw.G0, 0.5, 10);
    const tTrig = clamp(raw.T_trig, 0.25, 8);
    const eps = clamp(raw.eps, 0, 1);
    noteClamp(12, "G0", raw.G0, g0);
    noteClamp(12, "T_trig", raw.T_trig, tTrig);
    noteClamp(12, "eps", raw.eps, eps);
    const denom = g0 > 0 ? g0 : 0.5;
    const strictG = tTrig;
    const earlyG = tTrig + eps;
    const strictCdr = (1 - tTrig / denom) * 100;
    const earlyCdr = (1 - earlyG / denom) * 100;
    return {
      G0_s: g0,
      T_trig_s: tTrig,
      eps_s: eps,
      strict_zero_drop_G_s: strictG,
      strict_zero_drop_CDR_pct: Number.isFinite(strictCdr) ? strictCdr : 0,
      grace_early_accept_zero_drop_G_s: earlyG,
      grace_early_accept_zero_drop_CDR_pct: Number.isFinite(earlyCdr) ? earlyCdr : 0,
      grace_queue_zero_drop_CDR_pct: Number.isFinite(strictCdr) ? strictCdr : 0,
    };
  }

  function calcRecord12(inputs) {
    const raw = inputs || {};
    const budget = clamp(raw.B, 100, 600);
    const nS = Math.round(clamp(raw.n_S, 0, 18));
    const nH = Math.round(clamp(raw.n_H, 0, 8));
    const auraA = Boolean(raw.Aura_A);
    const auraB = Boolean(raw.Aura_B);
    noteClamp(12, "B", raw.B, budget);
    noteClamp(12, "n_S", raw.n_S, nS);
    noteClamp(12, "n_H", raw.n_H, nH);
    const spent = unitCost(nS, nH, auraA, auraB);
    const dps = unitDps(nS, nH, auraA, auraB);
    const bestAny = searchBest(budget, true, true);
    const bestRaw = searchBest(budget, false, false);
    const bestA = searchBest(budget, true, false);
    const bestB = searchBest(budget, false, true);
    const trigger = calcTrigger(raw);
    return {
      B: budget,
      n_S: nS,
      n_H: nH,
      Aura_A: auraA,
      Aura_B: auraB,
      spent: spent,
      unspent: budget - spent,
      total_DPS: dps,
      over_budget: spent > budget,
      best_any: bestAny,
      best_raw: bestRaw,
      best_aura_A: bestA,
      best_aura_B: bestB,
      trigger: trigger,
    };
  }

  function calcPacking(inputs) {
    const raw = inputs || {};
    const n = Math.round(clamp(raw.N, 1, 30));
    const width = clamp(raw.canvas_w, 640, 3840);
    const height = clamp(raw.canvas_h, 480, 2160);
    const margin = clamp(raw.margin, 0, 80);
    const gap = clamp(raw.gap, 0, 64);
    const aspect = clamp(raw.aspect, 0.4, 1.2);
    noteClamp(13, "N", raw.N, n);
    noteClamp(13, "canvas_w", raw.canvas_w, width);
    noteClamp(13, "canvas_h", raw.canvas_h, height);
    noteClamp(13, "margin", raw.margin, margin);
    noteClamp(13, "gap", raw.gap, gap);
    noteClamp(13, "aspect", raw.aspect, aspect);
    const usableW = width - 2 * margin;
    const usableH = height - 2 * margin;
    let best = null;
    for (let cols = 1; cols <= n; cols += 1) {
      const rows = Math.ceil(n / cols);
      const cellW = (usableW - (cols - 1) * gap) / cols;
      const cellH = (usableH - (rows - 1) * gap) / rows;
      if (!Number.isFinite(cellW) || !Number.isFinite(cellH) || cellW <= 0 || cellH <= 0) continue;
      const cardH = Math.min(cellH, cellW / aspect);
      const cardW = aspect * cardH;
      const area = cardW * cardH;
      const empty = cols * rows - n;
      const candidate = {
        cols: cols,
        rows: rows,
        empty_slots: empty,
        card_w: cardW,
        card_h: cardH,
        cell_w: cellW,
        cell_h: cellH,
      };
      if (
        best == null ||
        area > best.card_w * best.card_h + 1e-12 ||
        (Math.abs(area - best.card_w * best.card_h) <= 1e-12 && empty < best.empty_slots)
      ) {
        best = candidate;
      }
    }
    if (!best) {
      best = { cols: 0, rows: 0, empty_slots: n, card_w: 0, card_h: 0, cell_w: 0, cell_h: 0 };
    }
    const canvasArea = width * height;
    const usableArea = Math.max(usableW, 0) * Math.max(usableH, 0);
    const used = n * best.card_w * best.card_h;
    best.N = n;
    best.canvas = String(Math.round(width)) + "x" + String(Math.round(height));
    best.utilization_canvas_pct = canvasArea > 0 ? (used / canvasArea) * 100 : 0;
    best.utilization_usable_pct = usableArea > 0 ? (used / usableArea) * 100 : 0;
    if (!Number.isFinite(best.utilization_canvas_pct)) best.utilization_canvas_pct = 0;
    if (!Number.isFinite(best.utilization_usable_pct)) best.utilization_usable_pct = 0;
    return best;
  }

  function csPerSecond() {
    const tickMs = finiteOr(params(13).gif_tick_unit_ms, 10);
    return tickMs > 0 ? 1000 / tickMs : 100;
  }

  function calcGif(fps) {
    const rate = Math.round(clamp(fps, 10, 60));
    noteClamp(13, "fps", fps, rate);
    const hundred = csPerSecond();
    const ideal = hundred / rate;
    const tick = Math.round(ideal);
    const divisor = gcd(hundred, rate);
    const period = Math.round(rate / divisor);
    const total = Math.round(hundred / divisor);
    const schedule = [];
    for (let i = 0; i < period; i += 1) {
      schedule.push(Math.floor(((i + 1) * total) / period) - Math.floor((i * total) / period));
    }
    const sum = schedule.reduce(function (acc, item) {
      return acc + item;
    }, 0);
    const tickMs = finiteOr(params(13).gif_tick_unit_ms, 10);
    const framesIn60 = rate * 60;
    const actualMs = tick * tickMs * framesIn60;
    return {
      fps_label: String(rate),
      ideal_cs: Number.isFinite(ideal) ? ideal : 0,
      tick_d_cs: tick,
      fps_actual: tick > 0 ? hundred / tick : 0,
      drift_60s_ms: actualMs - 60000,
      drift_pct: ((actualMs - 60000) / 60000) * 100,
      zero_drift_schedule_cs: schedule,
      schedule_period_frames: period,
      schedule_sum_cs: sum,
      schedule_mean_fps: period > 0 && sum > 0 ? (period * hundred) / sum : 0,
    };
  }

  function calcRecord13(inputs) {
    const packing = calcPacking(inputs);
    const gif = calcGif(inputs && inputs.fps);
    return Object.assign({}, packing, gif);
  }

  function alphaForTier(tier, base, decay) {
    const t = Math.max(1, Math.round(finiteOr(tier, 1)));
    const alphaBase = finiteOr(base, 0.35);
    let decayK = finiteOr(decay, 0.12);
    let denom = 1 + decayK * (t - 1);
    if (!Number.isFinite(denom) || denom <= 0) {
      decayK = 0;
      denom = 1;
    }
    const alpha = alphaBase / denom;
    return Number.isFinite(alpha) ? alpha : 0;
  }

  function dampedPower(tier, subStage, decayOverride) {
    const p = params(14);
    const stages = Math.max(1, Math.round(finiteOr(p.substages_per_tier, 3)));
    const basePower = finiteOr(p.base_power, 100);
    const alphaBase = finiteOr(p.damped_alpha_base, 0.35);
    const decay = decayOverride == null ? finiteOr(p.damped_decay_k, 0.12) : decayOverride;
    const safeTier = Math.max(1, Math.round(clamp(tier, 1, 10)));
    const safeStage = Math.max(1, Math.round(clamp(subStage, 1, stages)));
    let total = 0;
    for (let prior = 1; prior < safeTier; prior += 1) {
      total += stages * alphaForTier(prior, alphaBase, decay);
    }
    total += (safeStage - 1) * alphaForTier(safeTier, alphaBase, decay);
    const power = basePower * Math.exp(total);
    return Number.isFinite(power) ? power : basePower;
  }

  function geometricPower(tier, ratio) {
    const p = params(14);
    const safeTier = Math.max(1, Math.round(clamp(tier, 1, 10)));
    const safeRatio = clamp(ratio, 2, 6);
    const power = finiteOr(p.base_power, 100) * Math.pow(safeRatio, safeTier - 1);
    return Number.isFinite(power) ? power : 0;
  }

  function locateProgress(step) {
    const p = params(14);
    const width1 = finiteOr(p.tier1_width_steps, 20);
    const growth = finiteOr(p.tier_width_growth, 1.15);
    const stages = Math.max(1, Math.round(finiteOr(p.substages_per_tier, 3)));
    let remaining = clamp(step, 0, 10000);
    let tier = 1;
    while (true) {
      const width = width1 * Math.pow(growth, tier - 1);
      if (!Number.isFinite(width) || remaining < width || tier > 40) {
        const progress = width <= 0 || !Number.isFinite(width) ? 0 : remaining / width;
        const subStage = Math.min(stages, Math.floor(progress * stages) + 1);
        return { tier: tier, sub_stage: subStage, tier_progress: Number.isFinite(progress) ? progress : 0 };
      }
      remaining -= width;
      tier += 1;
    }
  }

  function calcRecord14(inputs) {
    const raw = inputs || {};
    const tier = Math.round(clamp(raw.k, 1, 10));
    const ratio = clamp(raw.r, 2, 6);
    const subStage = Math.round(clamp(raw.s, 1, 3));
    noteClamp(14, "k", raw.k, tier);
    noteClamp(14, "r", raw.r, ratio);
    noteClamp(14, "s", raw.s, subStage);
    const geometric = geometricPower(tier, ratio);
    const damped = dampedPower(tier, subStage, raw.damped_decay_k);
    return {
      k: tier,
      r: ratio,
      s: subStage,
      geometric: geometric,
      damped: damped,
      ratio_geo_over_damped: damped > 0 ? geometric / damped : 0,
    };
  }

  function workedExamples(id) {
    requireBundle();
    return records[id].worked_examples || [];
  }

  function signedTriggerInputs() {
    return {
      G0: Number(params(12).base_cooldown_s),
      T_trig: Number(params(12).trigger_interval_s),
      eps: Number(params(12).grace_window_s),
    };
  }

  function presets() {
    requireBundle();
    const r11 = workedExamples(11);
    const r12 = workedExamples(12);
    const r13 = workedExamples(13);
    const r14 = workedExamples(14);
    const p13 = params(13);
    const triggerExample = r12.filter(function (example) {
      return example.input && example.input.G0_s != null;
    })[0];
    return {
      11: r11.map(function (example) {
        return {
          label: example.label,
          kind: "composition",
          inputs: {
            CD_base: example.input.CD_base,
            dS_dmg: example.output.dS_dmg,
            dS_multi: example.output.dS_multi,
            dS_haste: example.output.dS_haste,
            c_bonus: example.input.c_bonus,
            k: 1,
          },
          output: example.output,
        };
      }),
      12: r12.map(function (example) {
        if (example.input.B != null) {
          return {
            label: example.label,
            kind: "composition",
            inputs: {
              B: example.output.B,
              n_S: example.output.n_S,
              n_H: example.output.n_H,
              Aura_A: example.output.Aura_A,
              Aura_B: example.output.Aura_B,
            },
            output: example.output,
          };
        }
        return {
          label: example.label,
          kind: "trigger",
          inputs: {
            G0: example.input.G0_s,
            T_trig: example.input.T_trig_s,
            eps: example.input.eps_s,
          },
          output: example.output,
        };
      }),
      13: [
        {
          label: r13[0].label,
          kind: "composition",
          inputs: (function () {
            const canvas = String(r13[0].input.canvas).split("x");
            return {
              canvas_w: Number(canvas[0]),
              canvas_h: Number(canvas[1]),
              N: r13[0].input.N,
              margin: r13[0].input.margin_px,
              gap: r13[0].input.gutter_px,
              aspect: parseAspect(p13.card_aspect_ratio),
              fps: r13[1].input.fps,
            };
          })(),
          output: Object.assign({}, r13[0].output, r13[1].output),
        },
      ],
      14: r14.map(function (example) {
        const ratios = params(14).geo_ratios || [];
        const ratio = example.output.tier >= 10 ? Number(ratios[ratios.length - 1]) : Number(ratios[1] || ratios[0]);
        return {
          label: example.label,
          kind: "composition",
          inputs: {
            k: example.output.tier,
            r: ratio,
            s: example.output.sub_stage,
          },
          output: example.output,
        };
      }),
      triggerExample: triggerExample,
    };
  }

  function valuesMatch(left, right) {
    if (typeof right === "boolean") return Boolean(left) === right;
    return nearlyEqual(left, right, 1e-4);
  }

  function objectMatches(inputs, preset) {
    const keys = Object.keys(preset);
    for (let i = 0; i < keys.length; i += 1) {
      if (!valuesMatch(inputs[keys[i]], preset[keys[i]])) return false;
    }
    return true;
  }

  function matchesPreset(id, inputs) {
    const list = presets()[id] || [];
    if (id === "12") {
      const triggerOk = list.some(function (item) {
        return item.kind === "trigger" && objectMatches(inputs, item.inputs);
      });
      const composition = list.filter(function (item) {
        return item.kind === "composition" && objectMatches(inputs, item.inputs);
      })[0];
      if (composition && triggerOk) return composition;
      return null;
    }
    for (let i = 0; i < list.length; i += 1) {
      if (objectMatches(inputs, list[i].inputs)) return list[i];
    }
    return null;
  }

  function spreadsheetFormula(id) {
    requireBundle();
    if (id === "11") {
      const p = params(11);
      const expr = formula(11);
      const damageBase = formulaNumber(expr, /D = ([0-9.]+) \+ S_dmg/);
      const multiCoeff = formulaNumber(expr, /E_H = 1 \+ ([0-9.]+) \* S_multi/);
      return (
        "=LET(base_stat," +
        sheetNum(p.BASE_STAT) +
        ",rider_p," +
        sheetNum(p.RIDER_P) +
        ",haste_cap," +
        sheetNum(Number(p.HASTE_CAP_pct) / 100) +
        ",haste_cap_stat," +
        sheetNum(p.HASTE_CAP_STAT) +
        ",cd_floor," +
        sheetNum(p.CD_FLOOR_s) +
        ",gcd_min," +
        sheetNum(p.GCD_MIN_s) +
        ",cd_base,B2,dmg_alloc,B3,multi_alloc,B4,haste_alloc,B5,cdr_bonus,B6,stat_dmg,base_stat+dmg_alloc,stat_multi,base_stat+multi_alloc,stat_haste,base_stat+haste_alloc,haste_frac,MIN(haste_cap,haste_cap*stat_haste/haste_cap_stat),cd_eff,IF(cd_base<cd_floor,MAX(gcd_min,cd_base),MAX(gcd_min,MAX(cd_floor,cd_base*(1-haste_frac-cdr_bonus)))),dmg_total," +
        sheetNum(damageBase) +
        "+stat_dmg,expected_hits,1+" +
        sheetNum(multiCoeff) +
        "*stat_multi,(dmg_total*expected_hits+rider_p*expected_hits)/cd_eff)"
      );
    }
    if (id === "12") {
      const p = params(12);
      return (
        "=LET(small_count,B2,heavy_count,B3,aura_a,B4,aura_b,B5,(" +
        sheetNum(p.small_unit_dps) +
        "*small_count+" +
        sheetNum(p.heavy_unit_dps) +
        "*heavy_count)*IF(aura_a," +
        sheetNum(p.aura_A_mult) +
        ",1)*IF(aura_b," +
        sheetNum(p.aura_B_mult) +
        ",1))"
      );
    }
    if (id === "13") {
      return "=LET(card_count,B2,canvas_w,B3,canvas_h,B4,margin_px,B5,gap_px,B6,aspect_r,B7,col_count,B8,row_count,CEILING(card_count/col_count,1),cell_w,(canvas_w-2*margin_px-(col_count-1)*gap_px)/col_count,cell_h,(canvas_h-2*margin_px-(row_count-1)*gap_px)/row_count,card_h,MIN(cell_h,cell_w/aspect_r),card_w,aspect_r*card_h,card_count*card_w*card_h/(canvas_w*canvas_h)*100)";
    }
    const p = params(14);
    return "=LET(base_power," + sheetNum(p.base_power) + ",tier_k,B2,ratio_r,B3,base_power*ratio_r^(tier_k-1))";
  }

  function formatNumber(value, digits) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "0";
    return number.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function verdict11(result) {
    const p = params(11);
    const freeBudget = Number(params(11).FREE_BUDGET);
    const allocated = result.dS_dmg + result.dS_multi + result.dS_haste;
    if (allocated > freeBudget) {
      return (
        "Allocated points " +
        formatNumber(allocated, 0) +
        " exceed the free budget of " +
        formatNumber(freeBudget, 0) +
        ". Reduce dS_dmg, dS_multi, or dS_haste."
      );
    }
    if (result.haste_immune) {
      return (
        "CD_base " +
        formatNumber(result.CD_base, 1) +
        "s is under the " +
        formatNumber(p.CD_FLOOR_s, 1) +
        "s floor, so this ability is haste-immune and stays at effective cooldown " +
        formatNumber(result.CD_eff, 3) +
        "s."
      );
    }
    if (result.haste_cap_hit) {
      return (
        "S_haste " +
        formatNumber(result.S_haste, 0) +
        " has reached the " +
        formatNumber(p.HASTE_CAP_STAT, 0) +
        " cap (" +
        formatNumber(p.HASTE_CAP_pct, 0) +
        "%). Extra haste points no longer shorten the cooldown."
      );
    }
    if (result.floor_reached) {
      return (
        "The " +
        formatNumber(p.CD_FLOOR_s, 1) +
        "s cooldown floor is reached. Further haste or CDR will not reduce effective cooldown below " +
        formatNumber(result.CD_eff, 3) +
        "s."
      );
    }
    return (
      "Peak DPS is " +
      formatNumber(result.peak_DPS, 2) +
      " at effective cooldown " +
      formatNumber(result.CD_eff, 3) +
      "s. Haste is still below the cap and the cooldown is above the floor."
    );
  }

  function verdict12(result) {
    if (result.over_budget) {
      return (
        "This mix spends " +
        formatNumber(result.spent, 0) +
        " and is over the " +
        formatNumber(result.B, 0) +
        " budget by " +
        formatNumber(result.spent - result.B, 0) +
        "."
      );
    }
    const best = result.best_any;
    const raw = result.best_raw;
    let winner = "raw units";
    if (best.Aura_A && best.Aura_B) winner = "Aura A+B";
    else if (best.Aura_A) winner = "Aura A";
    else if (best.Aura_B) winner = "Aura B";
    const rawNote =
      raw.total_DPS + 1e-9 >= best.total_DPS
        ? "Raw units win at this budget"
        : winner + " wins at this budget";
    return (
      "Unspent budget: " +
      formatNumber(result.unspent, 0) +
      ". Current DPS " +
      formatNumber(result.total_DPS, 0) +
      ". " +
      rawNote +
      " (" +
      formatNumber(best.total_DPS, 0) +
      " DPS with " +
      best.n_S +
      "S + " +
      best.n_H +
      "H). Strict/queued never-miss needs " +
      formatNumber(result.trigger.strict_zero_drop_CDR_pct, 2) +
      "% CDR; early-accept needs " +
      formatNumber(result.trigger.grace_early_accept_zero_drop_CDR_pct, 1) +
      "%."
    );
  }

  function verdict13(result) {
    return (
      result.cols +
      "×" +
      result.rows +
      " layout with " +
      result.empty_slots +
      (result.empty_slots === 1 ? " empty slot, " : " empty slots, ") +
      formatNumber(result.utilization_canvas_pct, 2) +
      "% canvas utilization, cards " +
      formatNumber(result.card_w, 2) +
      " × " +
      formatNumber(result.card_h, 0) +
      " px. Zero-drift " +
      result.fps_label +
      " FPS cadence: [" +
      result.zero_drift_schedule_cs.join(",") +
      "] hundredths of a second."
    );
  }

  function verdict14(result) {
    return (
      "At tier " +
      result.k +
      ", geometric power is " +
      formatNumber(result.ratio_geo_over_damped, 2) +
      "× the damped curve (" +
      formatNumber(result.geometric, 0) +
      " vs " +
      formatNumber(result.damped, 2) +
      ")."
    );
  }

  function $(id) {
    if (typeof document === "undefined") return null;
    return document.getElementById(id);
  }

  function setText(id, value) {
    const node = $(id);
    if (node) node.textContent = value;
  }

  function readNumber(id) {
    const node = $(id);
    return node ? Number(node.value) : 0;
  }

  function readChecked(id) {
    const node = $(id);
    return Boolean(node && node.checked);
  }

  function writePair(rangeId, numberId, value) {
    const range = $(rangeId);
    const number = $(numberId);
    if (range) range.value = String(value);
    if (number) number.value = String(value);
  }

  function syncPair(rangeId, numberId, integer) {
    const range = $(rangeId);
    const number = $(numberId);
    if (!range || !number) return;
    const min = Number(range.min);
    const max = Number(range.max);
    const apply = function (source, fromChange) {
      const raw = source.value;
      let value = clamp(raw, min, max);
      if (integer) value = Math.round(value);
      const cardId = rangeId.slice(1, 3);
      const adjusted = !Number.isFinite(Number(raw)) || Number(raw) !== value;
      if (adjusted) uiClamped[cardId] = true;
      else if (!fromChange) uiClamped[cardId] = false;
      range.value = String(value);
      number.value = String(value);
    };
    range.addEventListener("input", function () {
      apply(range, false);
      refreshAll(true);
    });
    number.addEventListener("input", function () {
      apply(number, false);
      refreshAll(true);
    });
    number.addEventListener("change", function () {
      apply(number, true);
      refreshAll(true);
    });
  }

  function currentInputs() {
    return {
      11: {
        CD_base: readNumber("c11-cd"),
        dS_dmg: readNumber("c11-dmg"),
        dS_multi: readNumber("c11-multi"),
        dS_haste: readNumber("c11-haste"),
        c_bonus: readNumber("c11-bonus"),
        k: readNumber("c11-k"),
      },
      12: {
        B: readNumber("c12-budget"),
        n_S: readNumber("c12-ns"),
        n_H: readNumber("c12-nh"),
        Aura_A: readChecked("c12-aura-a"),
        Aura_B: readChecked("c12-aura-b"),
        G0: readNumber("c12-g0"),
        T_trig: readNumber("c12-ttrig"),
        eps: readNumber("c12-eps"),
      },
      13: {
        canvas_w: readNumber("c13-w"),
        canvas_h: readNumber("c13-h"),
        N: readNumber("c13-n"),
        margin: readNumber("c13-margin"),
        gap: readNumber("c13-gap"),
        aspect: readNumber("c13-aspect"),
        fps: readNumber("c13-fps"),
      },
      14: {
        k: readNumber("c14-k"),
        r: readNumber("c14-r"),
        s: readNumber("c14-s"),
      },
    };
  }

  function setPill(id, verified) {
    const pill = $("c" + id + "-pill");
    const reset = $("c" + id + "-reset");
    if (!pill) return;
    if (sealState === "tampered") {
      pill.className = "pill tamper";
      pill.textContent = TAMPER_PILL;
      if (reset) reset.hidden = true;
      return;
    }
    if (sealState !== "verified") {
      pill.className = "pill unverified";
      pill.textContent = UNVERIFIED_PILL;
      if (reset) reset.hidden = verified;
      return;
    }
    pill.className = verified ? "pill verified" : "pill custom";
    pill.textContent = verified ? "Verified Preset" : "Custom What-If (Client-Side Preview)";
    if (reset) reset.hidden = verified;
  }

  function applyPreset(id, preset) {
    const inputs = preset.inputs || {};
    if (id === "11") {
      writePair("c11-cd", "c11-cd-num", inputs.CD_base);
      writePair("c11-dmg", "c11-dmg-num", inputs.dS_dmg);
      writePair("c11-multi", "c11-multi-num", inputs.dS_multi);
      writePair("c11-haste", "c11-haste-num", inputs.dS_haste);
      writePair("c11-bonus", "c11-bonus-num", inputs.c_bonus);
      writePair("c11-k", "c11-k-num", inputs.k == null ? 1 : inputs.k);
    } else if (id === "12") {
      if (preset.kind === "trigger") {
        writePair("c12-g0", "c12-g0-num", inputs.G0);
        writePair("c12-ttrig", "c12-ttrig-num", inputs.T_trig);
        writePair("c12-eps", "c12-eps-num", inputs.eps);
      } else {
        writePair("c12-budget", "c12-budget-num", inputs.B);
        writePair("c12-ns", "c12-ns-num", inputs.n_S);
        writePair("c12-nh", "c12-nh-num", inputs.n_H);
        if ($("c12-aura-a")) $("c12-aura-a").checked = Boolean(inputs.Aura_A);
        if ($("c12-aura-b")) $("c12-aura-b").checked = Boolean(inputs.Aura_B);
      }
    } else if (id === "13") {
      writePair("c13-w", "c13-w-num", inputs.canvas_w);
      writePair("c13-h", "c13-h-num", inputs.canvas_h);
      writePair("c13-n", "c13-n-num", inputs.N);
      writePair("c13-margin", "c13-margin-num", inputs.margin);
      writePair("c13-gap", "c13-gap-num", inputs.gap);
      writePair("c13-aspect", "c13-aspect-num", inputs.aspect);
      writePair("c13-fps", "c13-fps-num", inputs.fps);
    } else if (id === "14") {
      writePair("c14-k", "c14-k-num", inputs.k);
      writePair("c14-r", "c14-r-num", inputs.r);
      writePair("c14-s", "c14-s-num", inputs.s);
    }
  }

  const lastPreset = { 11: 0, 12: 1, 13: 0, 14: 0 };

  function showClampNote(id) {
    const node = $("c" + id + "-clamped");
    if (!node) return;
    const notes = clampNotes[id] || [];
    if (notes.length || uiClamped[id]) {
      node.hidden = false;
      node.textContent = "Clamped: displayed inputs were adjusted to finite in-range values.";
    } else {
      node.hidden = true;
      node.textContent = "Clamped";
    }
  }

  function refreshAll(fromUser) {
    if (!bundle || typeof document === "undefined") return;
    clampNotes[11] = [];
    clampNotes[12] = [];
    clampNotes[13] = [];
    clampNotes[14] = [];
    try {
      const inputs = currentInputs();
      const live = {
        floor: Number(($("c11-k") && $("c11-k").getAttribute("data-ms-floor")) || 0),
        start: Number(($("c11-k") && $("c11-k").getAttribute("data-ms-start")) || 0),
        decay: Number(($("c11-k") && $("c11-k").getAttribute("data-ms-decay")) || 0),
      };
      const r11 = calcRecord11(inputs[11]);
      writePair("c11-cd", "c11-cd-num", r11.CD_base);
      writePair("c11-dmg", "c11-dmg-num", r11.dS_dmg);
      writePair("c11-multi", "c11-multi-num", r11.dS_multi);
      writePair("c11-haste", "c11-haste-num", r11.dS_haste);
      writePair("c11-bonus", "c11-bonus-num", r11.c_bonus);
      const extra = multiStrikeChance(inputs[11].k, live);
      const safeK = Math.round(clamp(inputs[11].k, 1, 8));
      writePair("c11-k", "c11-k-num", safeK);
      if (safeK !== Number(inputs[11].k) || !Number.isFinite(Number(inputs[11].k))) clampNotes[11].push("k");
      setText("c11-readout", formatNumber(r11.peak_DPS, 2) + " DPS");
      setText("c11-detail", "Effective cooldown " + formatNumber(r11.CD_eff, 3) + "s");
      setText("c11-ms-detail", "extra-hit k=" + safeK + " " + formatNumber(extra * 100, 2) + "%");
      setText("c11-verdict", verdict11(r11));
      setPill("11", Boolean(matchesPreset("11", currentInputs()[11])));
      showClampNote("11");

      const r12 = calcRecord12(inputs[12]);
      writePair("c12-budget", "c12-budget-num", r12.B);
      writePair("c12-ns", "c12-ns-num", r12.n_S);
      writePair("c12-nh", "c12-nh-num", r12.n_H);
      writePair("c12-g0", "c12-g0-num", r12.trigger.G0_s);
      writePair("c12-ttrig", "c12-ttrig-num", r12.trigger.T_trig_s);
      writePair("c12-eps", "c12-eps-num", r12.trigger.eps_s);
      setText("c12-readout", formatNumber(r12.total_DPS, 0) + " DPS");
      setText(
        "c12-detail",
        r12.n_S + "S + " + r12.n_H + "H · spent " + formatNumber(r12.spent, 0) + " · unspent " + formatNumber(r12.unspent, 0)
      );
      setText(
        "c12-trigger-detail",
        "Strict/queued never-miss needs " +
          formatNumber(r12.trigger.strict_zero_drop_CDR_pct, 2) +
          "% CDR; early-accept needs " +
          formatNumber(r12.trigger.grace_early_accept_zero_drop_CDR_pct, 1) +
          "%."
      );
      setText("c12-verdict", verdict12(r12));
      setPill("12", Boolean(matchesPreset("12", currentInputs()[12])));
      showClampNote("12");

      const r13 = calcRecord13(inputs[13]);
      setText("c13-readout", formatNumber(r13.utilization_canvas_pct, 2) + "%");
      setText(
        "c13-detail",
        r13.cols +
          "×" +
          r13.rows +
          " · " +
          formatNumber(r13.card_w, 2) +
          " × " +
          formatNumber(r13.card_h, 0) +
          " px · [" +
          r13.zero_drift_schedule_cs.join(",") +
          "] cs"
      );
      setText("c13-verdict", verdict13(r13));
      setPill("13", Boolean(matchesPreset("13", inputs[13])));
      showClampNote("13");

      const r14 = calcRecord14(inputs[14]);
      writePair("c14-k", "c14-k-num", r14.k);
      writePair("c14-r", "c14-r-num", r14.r);
      writePair("c14-s", "c14-s-num", r14.s);
      setText("c14-readout", formatNumber(r14.geometric, 0));
      setText("c14-detail", "damped " + formatNumber(r14.damped, 2) + " · " + formatNumber(r14.ratio_geo_over_damped, 2) + "×");
      setText("c14-verdict", verdict14(r14));
      setPill("14", Boolean(matchesPreset("14", currentInputs()[14])));
      showClampNote("14");

      ["11", "12", "13", "14"].forEach(function (id) {
        setText("c" + id + "-formula", spreadsheetFormula(id));
      });
    } catch (err) {
      setText("calculators-status", "Live preview hit a calculation error. Static verified numbers remain on this page.");
    }
    if (fromUser) {
      /* status already updated */
    }
  }

  function copyFormula(id) {
    const text = spreadsheetFormula(id);
    const button = $("c" + id + "-copy");
    const done = function () {
      if (!button) return;
      button.textContent = "Copied!";
      setTimeout(function () {
        button.textContent = "Copy as Spreadsheet Formula";
      }, 2000);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        done();
      });
    } else {
      done();
    }
  }

  function bindCard(id) {
    const reset = $("c" + id + "-reset");
    if (reset) {
      reset.addEventListener("click", function () {
        const list = presets()[id];
        uiClamped[id] = false;
        applyPreset(id, list[lastPreset[id]] || list[0]);
        if (id === "12") {
          const trigger = list.filter(function (item) {
            return item.kind === "trigger";
          })[0];
          if (trigger) applyPreset("12", trigger);
        }
        refreshAll(false);
      });
    }
    const copy = $("c" + id + "-copy");
    if (copy) {
      copy.addEventListener("click", function () {
        copyFormula(id);
      });
    }
    const presetButtons = document.querySelectorAll("[data-preset-card='" + id + "']");
    for (let i = 0; i < presetButtons.length; i += 1) {
      presetButtons[i].addEventListener("click", function (event) {
        const index = Number(event.currentTarget.getAttribute("data-preset-index") || 0);
        const chosen = presets()[id][index];
        if (id !== "12" || (chosen && chosen.kind !== "trigger")) lastPreset[id] = index;
        uiClamped[id] = false;
        applyPreset(id, chosen);
        refreshAll(false);
      });
    }
  }

  function skipWs(state) {
    while (state.i < state.s.length && " \t\r\n".indexOf(state.s[state.i]) !== -1) state.i += 1;
  }

  function parseString(state) {
    if (state.s[state.i] !== '"') throw new Error("Expected string");
    state.i += 1;
    let out = "";
    while (state.i < state.s.length) {
      const c = state.s[state.i];
      state.i += 1;
      if (c === '"') return out;
      if (c !== "\\") {
        out += c;
        continue;
      }
      const e = state.s[state.i];
      state.i += 1;
      const map = { n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f" };
      if (e === "u") {
        out += String.fromCharCode(parseInt(state.s.slice(state.i, state.i + 4), 16));
        state.i += 4;
      } else if (Object.prototype.hasOwnProperty.call(map, e)) out += map[e];
      else throw new Error("Bad escape");
    }
    throw new Error("Unterminated string");
  }

  function parseNumberLexeme(state) {
    const start = state.i;
    if (state.s[state.i] === "-") state.i += 1;
    while (state.i < state.s.length && state.s[state.i] >= "0" && state.s[state.i] <= "9") state.i += 1;
    if (state.s[state.i] === ".") {
      state.i += 1;
      while (state.i < state.s.length && state.s[state.i] >= "0" && state.s[state.i] <= "9") state.i += 1;
    }
    if (state.s[state.i] === "e" || state.s[state.i] === "E") {
      state.i += 1;
      if (state.s[state.i] === "+" || state.s[state.i] === "-") state.i += 1;
      while (state.i < state.s.length && state.s[state.i] >= "0" && state.s[state.i] <= "9") state.i += 1;
    }
    return { num: state.s.slice(start, state.i) };
  }

  function parseValue(state) {
    skipWs(state);
    const c = state.s[state.i];
    if (c === "{") {
      state.i += 1;
      const obj = {};
      skipWs(state);
      if (state.s[state.i] === "}") {
        state.i += 1;
        return obj;
      }
      while (true) {
        skipWs(state);
        const key = parseString(state);
        skipWs(state);
        if (state.s[state.i] !== ":") throw new Error("Expected colon");
        state.i += 1;
        obj[key] = parseValue(state);
        skipWs(state);
        const sep = state.s[state.i];
        state.i += 1;
        if (sep === "}") return obj;
        if (sep !== ",") throw new Error("Expected comma");
      }
    }
    if (c === "[") {
      state.i += 1;
      const arr = [];
      skipWs(state);
      if (state.s[state.i] === "]") {
        state.i += 1;
        return arr;
      }
      while (true) {
        arr.push(parseValue(state));
        skipWs(state);
        const sep = state.s[state.i];
        state.i += 1;
        if (sep === "]") return arr;
        if (sep !== ",") throw new Error("Expected comma");
      }
    }
    if (c === '"') return parseString(state);
    if (c === "-" || (c >= "0" && c <= "9")) return parseNumberLexeme(state);
    if (state.s.slice(state.i, state.i + 4) === "true") {
      state.i += 4;
      return true;
    }
    if (state.s.slice(state.i, state.i + 5) === "false") {
      state.i += 5;
      return false;
    }
    if (state.s.slice(state.i, state.i + 4) === "null") {
      state.i += 4;
      return null;
    }
    throw new Error("Invalid JSON");
  }

  function parseJsonTree(text) {
    const state = { s: text, i: 0 };
    const value = parseValue(state);
    skipWs(state);
    if (state.i !== state.s.length) throw new Error("Trailing JSON content");
    return value;
  }

  function escapeAscii(str) {
    let out = '"';
    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      const code = str.charCodeAt(i);
      if (ch === '"') out += '\\"';
      else if (ch === "\\") out += "\\\\";
      else if (ch === "\b") out += "\\b";
      else if (ch === "\f") out += "\\f";
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (code < 0x20 || code > 0x7e) out += "\\u" + code.toString(16).padStart(4, "0");
      else out += ch;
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
      return (
        "{" +
        keys
          .map(function (key) {
            return escapeAscii(key) + ":" + canonicalJson(value[key]);
          })
          .join(",") +
        "}"
      );
    }
    throw new Error("Unsupported JSON value");
  }

  function treeToPlain(value) {
    if (value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "num") && Object.keys(value).length === 1) {
      return Number(value.num);
    }
    if (Array.isArray(value)) return value.map(treeToPlain);
    if (value && typeof value === "object") {
      const out = {};
      const keys = Object.keys(value);
      for (let i = 0; i < keys.length; i += 1) out[keys[i]] = treeToPlain(value[keys[i]]);
      return out;
    }
    return value;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  function b64urlToBytes(text) {
    const pad = "=".repeat((4 - (text.length % 4)) % 4);
    return b64ToBytes((text + pad).replace(/-/g, "+").replace(/_/g, "/"));
  }

  function pemToSpki(pem) {
    const b64 = pem.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", "").replace(/\s+/g, "");
    return b64ToBytes(b64);
  }

  async function sha256Hex(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map(function (item) {
        return item.toString(16).padStart(2, "0");
      })
      .join("");
  }

  function recordsVerified(plain) {
    const rows = (((plain || {}).snapshot || {}).tables || {}).verifications || [];
    if (rows.length < 4) return false;
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i].truth_status !== "VERIFIED") return false;
    }
    return true;
  }

  async function verifyLiveBundle(rawText, pemText) {
    if (!crypto || !crypto.subtle || typeof crypto.subtle.importKey !== "function") {
      return { state: "unverified", reason: "unsupported" };
    }
    const tree = parseJsonTree(rawText);
    const plain = treeToPlain(tree);
    let key;
    try {
      key = await crypto.subtle.importKey("spki", pemToSpki(pemText), { name: "Ed25519" }, false, ["verify"]);
    } catch (err) {
      return { state: "unverified", reason: "unsupported" };
    }
    const encoder = new TextEncoder();
    const signatureOk = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      b64urlToBytes(plain.signature),
      encoder.encode(canonicalJson(tree.manifest))
    );
    if (!signatureOk) return { state: "tampered", reason: "signature" };
    const snapshotHex = await sha256Hex(encoder.encode(canonicalJson(tree.snapshot)));
    const expected = plain.manifest && plain.manifest.sha256 ? plain.manifest.sha256["snapshot.json"] : "";
    if (snapshotHex !== expected) return { state: "tampered", reason: "digest" };
    if (!recordsVerified(plain)) return { state: "unverified", reason: "truth_status" };
    return { state: "verified", bundle: plain };
  }

  function markAllPills() {
    ["11", "12", "13", "14"].forEach(function (id) {
      setPill(id, false);
    });
  }

  function startLiveUi() {
    [
      ["c11-cd", "c11-cd-num", false],
      ["c11-dmg", "c11-dmg-num", true],
      ["c11-multi", "c11-multi-num", true],
      ["c11-haste", "c11-haste-num", true],
      ["c11-bonus", "c11-bonus-num", false],
      ["c11-k", "c11-k-num", true],
      ["c12-budget", "c12-budget-num", true],
      ["c12-ns", "c12-ns-num", true],
      ["c12-nh", "c12-nh-num", true],
      ["c12-g0", "c12-g0-num", false],
      ["c12-ttrig", "c12-ttrig-num", false],
      ["c12-eps", "c12-eps-num", false],
      ["c13-w", "c13-w-num", true],
      ["c13-h", "c13-h-num", true],
      ["c13-n", "c13-n-num", true],
      ["c13-margin", "c13-margin-num", true],
      ["c13-gap", "c13-gap-num", true],
      ["c13-aspect", "c13-aspect-num", false],
      ["c13-fps", "c13-fps-num", true],
      ["c14-k", "c14-k-num", true],
      ["c14-r", "c14-r-num", false],
      ["c14-s", "c14-s-num", true],
    ].forEach(function (pair) {
      syncPair(pair[0], pair[1], pair[2]);
    });
    ["c12-aura-a", "c12-aura-b"].forEach(function (id) {
      const node = $(id);
      if (node) node.addEventListener("change", function () { refreshAll(true); });
    });
    ["11", "12", "13", "14"].forEach(bindCard);
    applyPreset("11", presets()["11"][0]);
    applyPreset("12", presets()["12"][1]);
    applyPreset("12", presets()["12"][2]);
    applyPreset("13", presets()["13"][0]);
    applyPreset("14", presets()["14"][0]);
    refreshAll(false);
  }

  function mount() {
    if (typeof document === "undefined" || !$("calculators")) return;
    sealState = "unverified";
    markAllPills();
    Promise.all([
      fetch(BUNDLE_URL, { cache: "no-store" }).then(function (response) {
        if (!response.ok) throw new Error("Could not load the signed math bundle.");
        return response.text();
      }),
      fetch(KEY_URL, { cache: "no-store" }).then(function (response) {
        if (!response.ok) throw new Error("Could not load the public key.");
        return response.text();
      }),
    ])
      .then(function (parts) {
        return verifyLiveBundle(parts[0], parts[1]).then(function (result) {
          return { result: result, raw: parts[0] };
        });
      })
      .then(function (payload) {
        const result = payload.result;
        if (result.state === "tampered") {
          sealState = "tampered";
          markAllPills();
          setText("calculators-status", "The fetched bundle failed the live signature or digest check.");
          return;
        }
        const data = result.bundle || JSON.parse(payload.raw);
        loadBundle(data);
        sealState = result.state === "verified" ? "verified" : "unverified";
        startLiveUi();
        if (sealState !== "verified") {
          setText(
            "calculators-status",
            "Live preview is running, but this browser could not finish the Ed25519 check. Verify via CLI."
          );
        } else {
          setText("calculators-status", "Live WebCrypto check succeeded. Matching presets can show Verified Preset.");
        }
      })
      .catch(function () {
        sealState = "unverified";
        markAllPills();
        setText("calculators-status", "Live preview needs the signed bundle. Static verified numbers remain on this page.");
      });
  }

  const api = {
    loadBundle: loadBundle,
    calcRecord11: calcRecord11,
    calcRecord12: calcRecord12,
    calcRecord13: calcRecord13,
    calcRecord14: calcRecord14,
    calcTrigger: calcTrigger,
    locateProgress: locateProgress,
    geometricPower: geometricPower,
    dampedPower: dampedPower,
    alphaForTier: alphaForTier,
    presets: presets,
    spreadsheetFormula: spreadsheetFormula,
    multiStrikeChance: multiStrikeChance,
    matchesPreset: matchesPreset,
    applyPreset: applyPreset,
    currentInputs: currentInputs,
    verifyLiveBundle: verifyLiveBundle,
    mount: mount,
  };
  return api;
});
