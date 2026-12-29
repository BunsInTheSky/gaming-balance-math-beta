# Verified Gaming & Balance Math Beta

This repository hosts a public, read-only static site of tested gaming and balance calculations. The published records are protected by an Ed25519 digital signature, so anyone can check that the signed data has not changed.

Public site: https://bunsinthesky.github.io/gaming-balance-math-beta/

Version 1 seals the verification hashes in `data/math_bundle.json`. Explanatory charts and summaries are static reference context. Full signed formula parameters are planned for a follow-up release.

## Site files

- `index.html` — human overview with charts, a static record table, and the calculation cards
- `llms.txt` — a short guide for people and AI assistants
- `openapi.json` — OpenAPI 3.1 description of the public files and preview endpoints
- `public-key.txt` — Ed25519 public key in PEM format
- `data/math_bundle.json` — the signed math bundle

Hosting these static files lets visitors read the pages and check the signature independently. The verification and suggestion endpoints described in `llms.txt` and `openapi.json` belong to a separate preview server. GitHub Pages serves the static files only.

## Pinned Ed25519 public key

This is the exact public key from `public-key.txt`. It is a second $0 verification reference:

```
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAW+pWstuL+b0jZTEGxjDeH06K/OIo+/7vYzzSemeGJng=
-----END PUBLIC KEY-----
```

Pinning this key in the repository protects against a tampered static page that swaps `public-key.txt`. It does not protect against compromise of the GitHub account itself.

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

The same check runs on every push and pull request.
