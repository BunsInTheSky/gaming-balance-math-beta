# Verified Gaming & Balance Math Beta

This repository hosts a public, read-only static site of tested gaming and balance calculations. The published records are protected by an Ed25519 digital signature, so anyone can check that the signed data has not changed.

## Site files

- `index.html` — human overview with charts and the calculation records
- `/llms.txt` — a short guide for people and AI assistants
- `/openapi.json` — OpenAPI 3.1 description of the public files and preview endpoints
- `/public-key.txt` — Ed25519 public key in PEM format
- `/data/math_bundle.json` — the signed math bundle

Hosting these static files lets visitors read the pages and check the signature independently. The verification and suggestion endpoints described in `/llms.txt` and `/openapi.json` belong to a separate preview server. GitHub Pages serves the static files only.

## Enable GitHub Pages

1. Open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Choose branch **main** and folder **/(root)**.
4. Save. After GitHub finishes publishing, the site is available at the Pages URL for this repository.

The empty `.nojekyll` file tells GitHub Pages to serve these files directly without Jekyll processing.
