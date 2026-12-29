# Verified Gaming & Balance Math Beta

This repository hosts a public, read-only static site of tested gaming and balance calculations. The published records are protected by an Ed25519 digital signature, so anyone can check that the signed data has not changed.

Public site: https://bunsinthesky.github.io/gaming-balance-math-beta/

Version 4 seals the full PUBLIC_SAFE VERIFIED formulas, parameters, bounds, player tips, and worked examples for records 11-14 in `data/math_bundle.json`. Charts and the ASR LIVE 0.8.30 summary are static reference context outside that signature.

Headline gameplay numbers:

- Record 11: Peak DPS `367.69` (effective cooldown `3.564s`, base stat `109`, damage allocation `128`, multi-hit allocation `153`). `S_i = 109 + dS_i`.
- Record 12: Budget `400` optimal `1,508 DPS` (`4 Heavy + Aura B`); `200` optimal `620 DPS`; never-miss cooldown reduction `33.33%` (strict timing / queued-until-ready) / `25%` (early-accept grace window). Early-accept fires inside a 0.25s grace window and resets from trigger time. Queued-until-ready waits until the ability is ready and still needs 33.33% CDR.
- Record 13: `12` cards (`6x2`), `298.67 × 448 px`, `77.43%` canvas; zero-drift `24 FPS` `[4, 4, 4, 4, 4, 5]` hundredths of a second / centiseconds.
- Record 14: Geometric `24,300` (Tier 6, `r=3`) vs. damped `9,318.09` at Tier 6; geometric `195,312,500` (Tier 10, `r=5`). Geometric vs. damped scaling means unbounded exponential jumps vs. curves that slow down at high tiers. Tiers and sub-stages are 1-indexed.

## Site files

- `index.html` — player overview with headline numbers, interactive calculators, charts, formulas, and a developer seal drawer
- `llms.txt` — a short guide for people and AI assistants
- `openapi.json` — OpenAPI 3.1 description of the public static GET files
- `public-key.txt` — Ed25519 public key in PEM format
- `data/math_bundle.json` — the signed math bundle
- `assets/calculators.js` — deferred client-side calculators that load constants and presets from the signed bundle
- `schemas/intake_schema.json` — draft 2020-12 schema for quarantined suggestion-box payloads
- `intake_config.json` — public live intake Worker URLs, status codes, and quarantine rules
- `scripts/build_site.py` — deterministic generator for `index.html` and `llms.txt`
- `scripts/test_calculators.js` — Node preset-parity and calculator security gate
- `scripts/test_suggestion_box.js` — Node gate for the live quarantined suggestion flow

Hosting these static files lets visitors read the pages and check the signature independently. GitHub Pages serves the static files only. Every path in `openapi.json` is a real static GET file.

## Quarantined suggestion intake

The public site can submit suggestions to the live intake Worker. Accepted payloads stay quarantined and unverified pending review. They are never auto-merged into Verified formulas.

- Health check: `GET https://gaming-balance-math-beta-intake.gaming-balance-math-beta.workers.dev/api/health`
- Suggestion intake: `POST https://gaming-balance-math-beta-intake.gaming-balance-math-beta.workers.dev/api/suggest`
- Schema: `schemas/intake_schema.json`
- Config: `intake_config.json`

Send `Content-Type: application/json` with the schema fields. A valid payload returns HTTP `201` with `status: "QUARANTINED"` and a `receipt_id`. Invalid or empty payloads return HTTP `422`. The Worker rate-limits to 10 submissions per hour per IP and returns HTTP `429` when that limit is reached. Browser submissions from `https://bunsinthesky.github.io` are allowed by CORS.

## Rebuild and check generated pages

```
python3 scripts/build_site.py
python3 scripts/build_site.py --check
```

`--check` regenerates `index.html` and `llms.txt` in memory and exits non-zero if either file differs by even 1 byte.

## Pinned Ed25519 public key

This is the exact public key from `public-key.txt`. It is a second $0 verification reference:

```
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAW+pWstuL+b0jZTEGxjDeH06K/OIo+/7vYzzSemeGJng=
-----END PUBLIC KEY-----
```

Pinning this key in the repository protects against a tampered static page that swaps `public-key.txt`. It does not protect against compromise of the GitHub account itself.

The Ed25519 signature signs only the canonicalized `manifest` sub-object, not the whole envelope. `manifest.sha256["snapshot.json"]` hashes the canonicalized embedded `snapshot` object, not a separate file.

Verify the Ed25519 signature over the canonical manifest first. If that fails, the result is `SIGNATURE INVALID`. If the signature is valid but the snapshot digest does not match, the result is `SNAPSHOT DIGEST MISMATCH`.

Runnable Python verification snippet:

```python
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
```

## Enable GitHub Pages

1. Open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose branch **main** and folder **/(root)**.
4. Save. After GitHub finishes publishing, the site is available at the Pages URL for this repository.

The empty `.nojekyll` file tells GitHub Pages to serve these files directly without Jekyll processing.

## Local $0 Blind-AI Gate

```
python3 -m pip install cryptography
python3 scripts/build_site.py --check
node scripts/test_calculators.js
node scripts/test_suggestion_box.js
python3 scripts/verify_beta_site.py
```

The same gate runs on every push and pull request.
