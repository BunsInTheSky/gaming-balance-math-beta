# Verified Gaming & Balance Math Beta

This repository hosts a public, read-only static site of tested gaming and balance calculations. The published records are protected by an Ed25519 digital signature, so anyone can check that the signed data has not changed.

Public site: https://bunsinthesky.github.io/gaming-balance-math-beta/

Version 2 seals the full PUBLIC_SAFE VERIFIED formulas, parameters, bounds, player tips, and worked examples for records 11-14 in `data/math_bundle.json`. Charts and the ASR LIVE 0.8.30 summary are static reference context outside that signature.

## Site files

- `index.html` — player overview with the signed records table, charts, seal check, and copy-paste JSON builder
- `llms.txt` — a short guide for people and AI assistants
- `openapi.json` — OpenAPI 3.1 description of the public files and a preview suggestion endpoint
- `public-key.txt` — Ed25519 public key in PEM format
- `data/math_bundle.json` — the signed math bundle
- `schemas/intake_schema.json` — draft 2020-12 schema for the static suggestion-box payload
- `scripts/build_site.py` — deterministic generator for `index.html` and `llms.txt`

Hosting these static files lets visitors read the pages and check the signature independently. GitHub Pages serves the static files only. The preview `POST /api/suggest` path in `openapi.json` is not hosted on this site.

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

Verify the Ed25519 signature over the canonical manifest first. If that fails, the result is `SIGNATURE INVALID`. If the signature is valid but the snapshot digest does not match, the result is `SNAPSHOT DIGEST MISMATCH`.

## Enable GitHub Pages

1. Open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose branch **main** and folder **/(root)**.
4. Save. After GitHub finishes publishing, the site is available at the Pages URL for this repository.

The empty `.nojekyll` file tells GitHub Pages to serve these files directly without Jekyll processing.

## Local $0 Blind-AI Gate

```
python3 -m pip install cryptography
python3 scripts/verify_beta_site.py
```

The same 5-check gate runs on every push and pull request.
