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
  let bundle = null;
  let records = {};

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
    return Number(match[1]);
  }

  function clamp(value, min, max) {
    let number = Number(value);
    if (!Number.isFinite(number)) number = min;
    if (number < min) number = min;
    if (number > max) number = max;
    return number;
  }

  function nearlyEqual(a, b, eps) {
    return Math.abs(Number(a) - Number(b)) <= (eps == null ? 1e-9 : eps);
  }

  function gcd(a, b) {
    let x = Math.abs(Math.round(a));
    let y = Math.abs(Math.round(b));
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
      if (width > 0 && height > 0) return width / height;
    }
    const numeric = Number(raw);
    return numeric > 0 ? numeric : 2 / 3;
  }

  function calcRecord11(inputs) {
    const p = params(11);
    const expr = formula(11);
    const base = Number(p.BASE_STAT);
    const rider = Number(p.RIDER_P);
    const gcdMin = Number(p.GCD_MIN_s);
    const capPct = Number(p.HASTE_CAP_pct);
    const capStat = Number(p.HASTE_CAP_STAT);
    const floor = Number(p.CD_FLOOR_s);
    const damageBase = formulaNumber(expr, /D = ([0-9.]+) \+ S_dmg/);
    const multiCoeff = formulaNumber(expr, /E_H = 1 \+ ([0-9.]+) \* S_multi/);
    const cdBase = Number(inputs.CD_base);
    const dSDmg = Number(inputs.dS_dmg);
    const dSMulti = Number(inputs.dS_multi);
    const dSHaste = Number(inputs.dS_haste);
    const cBonus = Number(inputs.c_bonus);
    const sDmg = base + dSDmg;
    const sMulti = base + dSMulti;
    const sHaste = base + dSHaste;
    const cap = capPct / 100;
    const cHaste = Math.min(cap, cap * (sHaste / capStat));
    let cdEff;
    const hasteImmune = cdBase < floor;
    if (hasteImmune) {
      cdEff = Math.max(gcdMin, cdBase);
    } else {
      cdEff = Math.max(gcdMin, Math.max(floor, cdBase * (1 - cHaste - cBonus)));
    }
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
      peak_DPS: dps,
      haste_immune: hasteImmune,
      haste_cap_hit: sHaste >= capStat,
      floor_reached: !hasteImmune && nearlyEqual(cdEff, floor, 1e-9),
    };
  }

  function multiStrikeChance(k, live) {
    const floor = Number(live.floor);
    const start = Number(live.start);
    const decay = Number(live.decay);
    return Math.max(floor, start * Math.pow(decay, Number(k) - 1));
  }

  function unitCost(nS, nH, auraA, auraB) {
    const p = params(12);
    return (
      Number(p.small_unit_cost) * nS +
      Number(p.heavy_unit_cost) * nH +
      (auraA ? Number(p.aura_A_cost) : 0) +
      (auraB ? Number(p.aura_B_cost) : 0)
    );
  }

  function unitDps(nS, nH, auraA, auraB) {
    const p = params(12);
    const raw = Number(p.small_unit_dps) * nS + Number(p.heavy_unit_dps) * nH;
    const multA = auraA ? Number(p.aura_A_mult) : 1;
    const multB = auraB ? Number(p.aura_B_mult) : 1;
    return raw * multA * multB;
  }

  function searchBest(budget, allowA, allowB) {
    const p = params(12);
    const maxS = Math.floor(budget / Number(p.small_unit_cost));
    const maxH = Math.floor(budget / Number(p.heavy_unit_cost));
    let best = {
      n_S: 0,
      n_H: 0,
      Aura_A: false,
      Aura_B: false,
      spent: 0,
      unspent: budget,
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
            if (spent > budget) continue;
            const dps = unitDps(nS, nH, auraA, auraB);
            if (dps > best.total_DPS + 1e-12) {
              best = {
                n_S: nS,
                n_H: nH,
                Aura_A: auraA,
                Aura_B: auraB,
                spent: spent,
                unspent: budget - spent,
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
    const g0 = Number(inputs.G0);
    const tTrig = Number(inputs.T_trig);
    const eps = Number(inputs.eps);
    const strictG = tTrig;
    const earlyG = tTrig + eps;
    const strictCdr = (1 - tTrig / g0) * 100;
    const earlyCdr = (1 - earlyG / g0) * 100;
    return {
      G0_s: g0,
      T_trig_s: tTrig,
      eps_s: eps,
      strict_zero_drop_G_s: strictG,
      strict_zero_drop_CDR_pct: strictCdr,
      grace_early_accept_zero_drop_G_s: earlyG,
      grace_early_accept_zero_drop_CDR_pct: earlyCdr,
      grace_queue_zero_drop_CDR_pct: strictCdr,
    };
  }

  function calcRecord12(inputs) {
    const budget = Number(inputs.B);
    const nS = Math.round(Number(inputs.n_S));
    const nH = Math.round(Number(inputs.n_H));
    const auraA = Boolean(inputs.Aura_A);
    const auraB = Boolean(inputs.Aura_B);
    const spent = unitCost(nS, nH, auraA, auraB);
    const dps = unitDps(nS, nH, auraA, auraB);
    const bestAny = searchBest(budget, true, true);
    const bestRaw = searchBest(budget, false, false);
    const bestA = searchBest(budget, true, false);
    const bestB = searchBest(budget, false, true);
    const trigger = calcTrigger(inputs);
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
    const n = Math.round(Number(inputs.N));
    const width = Number(inputs.canvas_w);
    const height = Number(inputs.canvas_h);
    const margin = Number(inputs.margin);
    const gap = Number(inputs.gap);
    const aspect = Number(inputs.aspect);
    const usableW = width - 2 * margin;
    const usableH = height - 2 * margin;
    let best = null;
    for (let cols = 1; cols <= n; cols += 1) {
      const rows = Math.ceil(n / cols);
      const cellW = (usableW - (cols - 1) * gap) / cols;
      const cellH = (usableH - (rows - 1) * gap) / rows;
      if (cellW <= 0 || cellH <= 0) continue;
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
    return best;
  }

  function csPerSecond() {
    const tickMs = Number(params(13).gif_tick_unit_ms);
    return 1000 / tickMs;
  }

  function calcGif(fps) {
    const rate = Number(fps);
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
    const tickMs = Number(params(13).gif_tick_unit_ms);
    const framesIn60 = rate * 60;
    const actualMs = tick * tickMs * framesIn60;
    return {
      fps_label: String(rate),
      ideal_cs: ideal,
      tick_d_cs: tick,
      fps_actual: tick > 0 ? hundred / tick : 0,
      drift_60s_ms: actualMs - 60000,
      drift_pct: ((actualMs - 60000) / 60000) * 100,
      zero_drift_schedule_cs: schedule,
      schedule_period_frames: period,
      schedule_sum_cs: sum,
      schedule_mean_fps: period > 0 ? (period * hundred) / sum : 0,
    };
  }

  function calcRecord13(inputs) {
    const packing = calcPacking(inputs);
    const gif = calcGif(inputs.fps);
    return Object.assign({}, packing, gif);
  }

  function alphaForTier(tier, base, decay) {
    return base / (1 + decay * (tier - 1));
  }

  function dampedPower(tier, subStage) {
    const p = params(14);
    const stages = Number(p.substages_per_tier);
    const basePower = Number(p.base_power);
    const alphaBase = Number(p.damped_alpha_base);
    const decay = Number(p.damped_decay_k);
    let total = 0;
    for (let prior = 1; prior < tier; prior += 1) {
      total += stages * alphaForTier(prior, alphaBase, decay);
    }
    total += (subStage - 1) * alphaForTier(tier, alphaBase, decay);
    return basePower * Math.exp(total);
  }

  function geometricPower(tier, ratio) {
    const p = params(14);
    return Number(p.base_power) * Math.pow(Number(ratio), Number(tier) - 1);
  }

  function locateProgress(step) {
    const p = params(14);
    const width1 = Number(p.tier1_width_steps);
    const growth = Number(p.tier_width_growth);
    const stages = Number(p.substages_per_tier);
    let remaining = Number(step);
    let tier = 1;
    while (true) {
      const width = width1 * Math.pow(growth, tier - 1);
      if (remaining < width || tier > 40) {
        const progress = width <= 0 ? 0 : remaining / width;
        const subStage = Math.min(stages, Math.floor(progress * stages) + 1);
        return { tier: tier, sub_stage: subStage, tier_progress: progress };
      }
      remaining -= width;
      tier += 1;
    }
  }

  function calcRecord14(inputs) {
    const tier = Math.round(Number(inputs.k));
    const ratio = Number(inputs.r);
    const subStage = Math.round(Number(inputs.s));
    const geometric = geometricPower(tier, ratio);
    const damped = dampedPower(tier, subStage);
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

  function presets() {
    requireBundle();
    const r11 = workedExamples(11);
    const r12 = workedExamples(12);
    const r13 = workedExamples(13);
    const r14 = workedExamples(14);
    const p13 = params(13);
    return {
      11: r11.map(function (example) {
        return {
          label: example.label,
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
            inputs: {
              B: example.output.B,
              n_S: example.output.n_S,
              n_H: example.output.n_H,
              Aura_A: example.output.Aura_A,
              Aura_B: example.output.Aura_B,
              G0: Number(params(12).base_cooldown_s),
              T_trig: Number(params(12).trigger_interval_s),
              eps: Number(params(12).grace_window_s),
            },
            output: example.output,
          };
        }
        const budgetPreset = r12.filter(function (item) {
          return item.output && item.output.B === 400;
        })[0];
        return {
          label: example.label,
          inputs: {
            B: budgetPreset.output.B,
            n_S: budgetPreset.output.n_S,
            n_H: budgetPreset.output.n_H,
            Aura_A: budgetPreset.output.Aura_A,
            Aura_B: budgetPreset.output.Aura_B,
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
          inputs: {
            k: example.output.tier,
            r: ratio,
            s: example.output.sub_stage,
          },
          output: example.output,
        };
      }),
    };
  }

  function matchesPreset(id, inputs) {
    const list = presets()[id] || [];
    for (let i = 0; i < list.length; i += 1) {
      const preset = list[i].inputs;
      let ok = true;
      const keys = Object.keys(preset);
      for (let k = 0; k < keys.length; k += 1) {
        const key = keys[k];
        const left = inputs[key];
        const right = preset[key];
        if (typeof right === "boolean") {
          if (Boolean(left) !== right) ok = false;
        } else if (!nearlyEqual(left, right, 1e-4)) {
          ok = false;
        }
      }
      if (ok) return list[i];
    }
    if (id === "12") {
      const trigger = list.filter(function (item) {
        return item.output.strict_zero_drop_CDR_pct != null;
      })[0];
      if (
        trigger &&
        nearlyEqual(inputs.G0, trigger.inputs.G0, 1e-6) &&
        nearlyEqual(inputs.T_trig, trigger.inputs.T_trig, 1e-6) &&
        nearlyEqual(inputs.eps, trigger.inputs.eps, 1e-6) &&
        nearlyEqual(inputs.B, 400, 1e-6) &&
        Number(inputs.n_S) === 0 &&
        Number(inputs.n_H) === 4 &&
        !inputs.Aura_A &&
        inputs.Aura_B
      ) {
        return trigger;
      }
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
        "=LET(BASE," +
        p.BASE_STAT +
        ",RIDER," +
        p.RIDER_P +
        ",CAP," +
        Number(p.HASTE_CAP_pct) / 100 +
        ",CAPSTAT," +
        p.HASTE_CAP_STAT +
        ",FLOOR," +
        p.CD_FLOOR_s +
        ",GCD," +
        p.GCD_MIN_s +
        ",CD,B2,DMG,B3,MULTI,B4,HASTE,B5,BONUS,B6,Sdmg,BASE+DMG,Smulti,BASE+MULTI,Shaste,BASE+HASTE,Ch,MIN(CAP,CAP*Shaste/CAPSTAT),CDeff,IF(CD<FLOOR,MAX(GCD,CD),MAX(GCD,MAX(FLOOR,CD*(1-Ch-BONUS)))),D," +
        damageBase +
        "+Sdmg,EH,1+" +
        multiCoeff +
        "*Smulti,(D*EH+RIDER*EH)/CDeff)"
      );
    }
    if (id === "12") {
      const p = params(12);
      return (
        "=LET(nS,B2,nH,B3,A,B4,B,B5,(" +
        p.small_unit_dps +
        "*nS+" +
        p.heavy_unit_dps +
        "*nH)*IF(A," +
        p.aura_A_mult +
        ",1)*IF(B," +
        p.aura_B_mult +
        ",1))"
      );
    }
    if (id === "13") {
      return "=LET(N,B2,W,B3,H,B4,M,B5,G,B6,A,B7,COLS,B8,ROWS,CEILING(N/COLS,1),CELLW,(W-2*M-(COLS-1)*G)/COLS,CELLH,(H-2*M-(ROWS-1)*G)/ROWS,CARDH,MIN(CELLH,CELLW/A),CARDW,A*CARDH,N*CARDW*CARDH/(W*H)*100)";
    }
    const p = params(14);
    return "=LET(BASE," + p.base_power + ",K,B2,R,B3,BASE*R^(K-1))";
  }

  function formatNumber(value, digits) {
    return Number(value).toLocaleString("en-US", {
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
        "s floor, so this ability is haste-immune and stays at CD_eff " +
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
        "s cooldown floor is reached. Further haste or CDR will not reduce CD_eff below " +
        formatNumber(result.CD_eff, 3) +
        "s."
      );
    }
    return (
      "Peak DPS is " +
      formatNumber(result.peak_DPS, 2) +
      " at CD_eff " +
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
      "H). Strict/queued zero-drop needs " +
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
      "]."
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

  function syncPair(rangeId, numberId, integer) {
    const range = $(rangeId);
    const number = $(numberId);
    if (!range || !number) return;
    const min = Number(range.min);
    const max = Number(range.max);
    const apply = function (source) {
      let value = clamp(source.value, min, max);
      if (integer) value = Math.round(value);
      range.value = String(value);
      number.value = String(value);
    };
    range.addEventListener("input", function () {
      apply(range);
      refreshAll(true);
    });
    number.addEventListener("input", function () {
      apply(number);
      refreshAll(true);
    });
    number.addEventListener("change", function () {
      apply(number);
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
    pill.className = verified ? "pill verified" : "pill custom";
    pill.textContent = verified ? "Verified Preset" : "Custom What-If (Client-Side Preview)";
    if (reset) reset.hidden = verified;
  }

  function applyPreset(id, preset) {
    const inputs = preset.inputs;
    if (id === "11") {
      $("c11-cd").value = inputs.CD_base;
      $("c11-cd-num").value = inputs.CD_base;
      $("c11-dmg").value = inputs.dS_dmg;
      $("c11-dmg-num").value = inputs.dS_dmg;
      $("c11-multi").value = inputs.dS_multi;
      $("c11-multi-num").value = inputs.dS_multi;
      $("c11-haste").value = inputs.dS_haste;
      $("c11-haste-num").value = inputs.dS_haste;
      $("c11-bonus").value = inputs.c_bonus;
      $("c11-bonus-num").value = inputs.c_bonus;
    } else if (id === "12") {
      $("c12-budget").value = inputs.B;
      $("c12-budget-num").value = inputs.B;
      $("c12-ns").value = inputs.n_S;
      $("c12-ns-num").value = inputs.n_S;
      $("c12-nh").value = inputs.n_H;
      $("c12-nh-num").value = inputs.n_H;
      $("c12-aura-a").checked = Boolean(inputs.Aura_A);
      $("c12-aura-b").checked = Boolean(inputs.Aura_B);
      $("c12-g0").value = inputs.G0;
      $("c12-g0-num").value = inputs.G0;
      $("c12-ttrig").value = inputs.T_trig;
      $("c12-ttrig-num").value = inputs.T_trig;
      $("c12-eps").value = inputs.eps;
      $("c12-eps-num").value = inputs.eps;
    } else if (id === "13") {
      $("c13-w").value = inputs.canvas_w;
      $("c13-w-num").value = inputs.canvas_w;
      $("c13-h").value = inputs.canvas_h;
      $("c13-h-num").value = inputs.canvas_h;
      $("c13-n").value = inputs.N;
      $("c13-n-num").value = inputs.N;
      $("c13-margin").value = inputs.margin;
      $("c13-margin-num").value = inputs.margin;
      $("c13-gap").value = inputs.gap;
      $("c13-gap-num").value = inputs.gap;
      $("c13-aspect").value = inputs.aspect;
      $("c13-aspect-num").value = inputs.aspect;
      $("c13-fps").value = inputs.fps;
      $("c13-fps-num").value = inputs.fps;
    } else if (id === "14") {
      $("c14-k").value = inputs.k;
      $("c14-k-num").value = inputs.k;
      $("c14-r").value = inputs.r;
      $("c14-r-num").value = inputs.r;
      $("c14-s").value = inputs.s;
      $("c14-s-num").value = inputs.s;
    }
  }

  const lastPreset = { 11: 0, 12: 1, 13: 0, 14: 0 };

  function refreshAll(fromUser) {
    if (!bundle || typeof document === "undefined") return;
    const inputs = currentInputs();
    const live = {
      floor: Number(($("c11-k") && $("c11-k").getAttribute("data-ms-floor")) || 0),
      start: Number(($("c11-k") && $("c11-k").getAttribute("data-ms-start")) || 0),
      decay: Number(($("c11-k") && $("c11-k").getAttribute("data-ms-decay")) || 0),
    };
    const r11 = calcRecord11(inputs[11]);
    const extra = multiStrikeChance(inputs[11].k, live);
    setText("c11-readout", formatNumber(r11.peak_DPS, 2) + " DPS");
    setText("c11-detail", "CD_eff " + formatNumber(r11.CD_eff, 3) + "s · extra-hit k=" + inputs[11].k + " " + formatNumber(extra * 100, 2) + "%");
    setText("c11-verdict", verdict11(r11));
    setPill("11", Boolean(matchesPreset("11", inputs[11])));

    const r12 = calcRecord12(inputs[12]);
    setText("c12-readout", formatNumber(r12.total_DPS, 0) + " DPS");
    setText(
      "c12-detail",
      r12.n_S + "S + " + r12.n_H + "H · spent " + formatNumber(r12.spent, 0) + " · unspent " + formatNumber(r12.unspent, 0)
    );
    setText("c12-verdict", verdict12(r12));
    setPill("12", Boolean(matchesPreset("12", inputs[12])));

    const r13 = calcRecord13(inputs[13]);
    setText("c13-readout", formatNumber(r13.utilization_canvas_pct, 2) + "%");
    setText(
      "c13-detail",
      r13.cols + "×" + r13.rows + " · " + formatNumber(r13.card_w, 2) + " × " + formatNumber(r13.card_h, 0) + " px · [" + r13.zero_drift_schedule_cs.join(",") + "]"
    );
    setText("c13-verdict", verdict13(r13));
    setPill("13", Boolean(matchesPreset("13", inputs[13])));

    const r14 = calcRecord14(inputs[14]);
    setText("c14-readout", formatNumber(r14.geometric, 0));
    setText("c14-detail", "damped " + formatNumber(r14.damped, 2) + " · " + formatNumber(r14.ratio_geo_over_damped, 2) + "×");
    setText("c14-verdict", verdict14(r14));
    setPill("14", Boolean(matchesPreset("14", inputs[14])));

    ["11", "12", "13", "14"].forEach(function (id) {
      setText("c" + id + "-formula", spreadsheetFormula(id));
    });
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
        applyPreset(id, list[lastPreset[id]] || list[0]);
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
        lastPreset[id] = index;
        applyPreset(id, presets()[id][index]);
        refreshAll(false);
      });
    }
  }

  function mount() {
    if (typeof document === "undefined" || !$("calculators")) return;
    fetch(BUNDLE_URL, { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("Could not load the signed math bundle.");
        return response.json();
      })
      .then(function (data) {
        loadBundle(data);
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
        applyPreset("13", presets()["13"][0]);
        applyPreset("14", presets()["14"][0]);
        refreshAll(false);
      })
      .catch(function () {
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
    presets: presets,
    spreadsheetFormula: spreadsheetFormula,
    multiStrikeChance: multiStrikeChance,
    mount: mount,
  };
  return api;
});
