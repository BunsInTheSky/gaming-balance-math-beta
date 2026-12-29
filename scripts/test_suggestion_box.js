#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const llms = fs.readFileSync(path.join(ROOT, "llms.txt"), "utf8");
const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, "schemas", "intake_schema.json"), "utf8"));
const config = JSON.parse(fs.readFileSync(path.join(ROOT, "intake_config.json"), "utf8"));

const SUGGEST_URL = "https://gaming-balance-math-beta-intake.gaming-balance-math-beta.workers.dev/api/suggest";
const HEALTH_URL = "https://gaming-balance-math-beta-intake.gaming-balance-math-beta.workers.dev/api/health";

let failed = 0;

function fail(message) {
  failed += 1;
  console.error("FAIL: " + message);
}

function pass(message) {
  console.log("PASS: " + message);
}

function assert(condition, message) {
  if (condition) pass(message);
  else fail(message);
}

assert(html.includes(SUGGEST_URL), "index.html wires the live suggest URL");
assert(html.includes("QUARANTINED"), "index.html labels submissions as QUARANTINED");
assert(html.includes("never auto-merged into Verified formulas"), "index.html says suggestions are never auto-merged");
assert(html.includes("Do not include personal information (no names, emails, or private details)."), "index.html reminds submitters not to include personal information");
assert(html.includes('id="submit-suggest"'), "index.html has a live submit button");
assert(html.includes('id="suggest-result"'), "index.html has a suggestion receipt region");
assert(!html.includes("no live POST endpoint"), "index.html no longer claims there is no live POST endpoint");
assert(llms.includes(SUGGEST_URL) && llms.includes(HEALTH_URL), "llms.txt documents the live intake Worker");
assert(llms.includes("QUARANTINED") && llms.includes("receipt_id"), "llms.txt documents quarantined receipts");
assert(readme.includes(SUGGEST_URL), "README.md documents the live suggest URL");
assert(String(schema.description || "").includes(SUGGEST_URL), "intake schema documents the live suggest URL");
assert(config.suggest && config.suggest.url === SUGGEST_URL, "intake_config.json points at the live suggest URL");
assert(config.health && config.health.url === HEALTH_URL, "intake_config.json points at the live health URL");
assert(config.suggest.success_body_status === "QUARANTINED", "intake_config.json records QUARANTINED success status");
assert(!html.includes("eval(") && !html.includes("new Function") && !html.includes(".innerHTML"), "suggestion page script avoids eval, new Function, and innerHTML");

const scriptMatch = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
if (!scriptMatch) {
  fail("index.html is missing the inline page script");
  console.error("Suggestion box gate failed.");
  process.exit(1);
}

function makeEl(id) {
  return {
    id: id,
    value: "",
    disabled: false,
    hidden: false,
    textContent: "",
    className: "",
    listeners: {},
    children: [],
    getAttribute: function () { return null; },
    addEventListener: function (type, fn) { this.listeners[type] = fn; },
    select: function () {},
    replaceChildren: function () {
      this.children = Array.prototype.slice.call(arguments);
      this.textContent = this.children.map(function (child) { return child.textContent || ""; }).join(" ");
    },
  };
}

const elements = {};
function ensure(id) {
  if (!elements[id]) elements[id] = makeEl(id);
  return elements[id];
}

[
  "version", "entry_id", "input", "expected", "observed", "test_ref",
  "json-preview", "copy-json", "submit-suggest", "builder-status", "suggest-result",
  "authentic", "tamper-snapshot", "tamper-manifest", "verify-result",
].forEach(ensure);

ensure("version").value = "4.0.0";
ensure("entry_id").value = "12";
ensure("input").value = "1/3";
ensure("expected").value = "25%";
ensure("observed").value = "1:2";
ensure("test_ref").value = "q8_unit_aura_trigger_cd.py";

let fetchImpl = async function () {
  throw new Error("fetch was not stubbed");
};
const fetchCalls = [];

const sandbox = {
  console: console,
  setTimeout: setTimeout,
  navigator: {},
  window: { isSecureContext: false },
  document: {
    getElementById: function (id) { return ensure(id); },
    createElement: function () { return { textContent: "" }; },
    execCommand: function () { return true; },
  },
  fetch: function (url, options) {
    fetchCalls.push({ url: url, options: options || {} });
    return fetchImpl(url, options);
  },
};
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(scriptMatch[1], sandbox);

function jsonResponse(status, body, headers) {
  const headerMap = headers || {};
  return {
    status: status,
    ok: status >= 200 && status < 300,
    headers: {
      get: function (name) {
        const key = String(name);
        return headerMap[key] || headerMap[key.toLowerCase()] || null;
      },
    },
    json: async function () { return body; },
  };
}

async function clickSubmit() {
  const button = ensure("submit-suggest");
  if (!button.listeners.click) throw new Error("submit button has no click handler");
  await button.listeners.click();
  await new Promise(function (resolve) { setTimeout(resolve, 0); });
}

(async function () {
  fetchImpl = async function () {
    return jsonResponse(201, { ok: true, status: "QUARANTINED", receipt_id: "receipt-test-201" });
  };
  fetchCalls.length = 0;
  await clickSubmit();
  const posted = fetchCalls[0];
  assert(posted && posted.url === SUGGEST_URL, "submit posts to the live Worker URL");
  assert(posted && posted.options.method === "POST", "submit uses HTTP POST");
  assert(posted && posted.options.headers && posted.options.headers["Content-Type"] === "application/json", "submit sends application/json");
  const payload = posted ? JSON.parse(posted.options.body) : {};
  assert(payload.version === "4.0.0" && payload.input === "1/3" && payload.test_ref === "q8_unit_aura_trigger_cd.py", "submit sends the schema payload");
  assert(ensure("suggest-result").textContent.includes("QUARANTINED") && ensure("suggest-result").textContent.includes("receipt-test-201"), "201 shows QUARANTINED and the receipt_id");
  assert(ensure("suggest-result").className.includes("good"), "201 marks the receipt as successful");

  fetchImpl = async function () {
    return jsonResponse(422, { ok: false, error: "input is required." });
  };
  await clickSubmit();
  assert(ensure("suggest-result").textContent.includes("VALIDATION ERROR") && ensure("suggest-result").textContent.includes("input is required."), "422 shows the validation error");
  assert(ensure("suggest-result").className.includes("bad"), "422 marks the receipt as failed");

  fetchImpl = async function () {
    return jsonResponse(429, { ok: false, error: "Too many requests." }, { "Retry-After": "120" });
  };
  await clickSubmit();
  assert(ensure("suggest-result").textContent.includes("RATE LIMITED") && ensure("suggest-result").textContent.includes("10 submissions per hour"), "429 shows the rate-limit message");
  assert(ensure("suggest-result").textContent.includes("120"), "429 includes Retry-After when present");

  fetchImpl = async function () {
    throw new Error("offline");
  };
  await clickSubmit();
  assert(ensure("suggest-result").textContent.includes("NETWORK ERROR"), "network failures show a recoverable error");

  ensure("input").value = "";
  if (ensure("input").listeners.input) ensure("input").listeners.input();
  fetchCalls.length = 0;
  await clickSubmit();
  assert(fetchCalls.length === 0, "client-side validation blocks empty payloads before POST");
  assert(ensure("builder-status").textContent.includes("input is required"), "empty input stays on the page with a validation message");

  if (failed) {
    console.error("Suggestion box gate failed with " + failed + " error(s).");
    process.exit(1);
  }
  console.log("All suggestion box checks passed.");
})().catch(function (err) {
  console.error("FAIL: suggestion box test threw " + err.stack);
  process.exit(1);
});
