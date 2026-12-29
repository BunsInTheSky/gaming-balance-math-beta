#!/usr/bin/env python3
"""Run the $0 Blind-AI Gate checks for the public static site."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.serialization import load_pem_public_key

ROOT = Path(__file__).resolve().parents[1]
PAGES_BASE = "https://bunsinthesky.github.io/gaming-balance-math-beta/"
PATH_SCAN_FILES = ("index.html", "llms.txt", "openapi.json")
ROOT_PATHS = (
    "/data/math_bundle.json",
    "/public-key.txt",
    "/llms.txt",
    "/openapi.json",
)
ATTR_PATTERNS = (
    'href="/',
    'src="/',
    "fetch('/",
    'fetch("/',
)


def repo_files() -> list[Path]:
    try:
        listed = subprocess.check_output(
            ["git", "ls-files", "-co", "--exclude-standard"],
            cwd=ROOT,
            text=True,
        )
        files = [ROOT / line for line in listed.splitlines() if line]
        if files:
            return files
    except (OSError, subprocess.CalledProcessError):
        pass
    files = []
    for path in ROOT.rglob("*"):
        if ".git" in path.parts or not path.is_file():
            continue
        files.append(path)
    return files


def check_root_paths() -> bool:
    ok = True
    for name in PATH_SCAN_FILES:
        text = (ROOT / name).read_text(encoding="utf-8")
        for pattern in ATTR_PATTERNS:
            if pattern in text:
                print(f"FAIL: {name} contains leading-slash root path pattern {pattern}")
                ok = False
        stripped = text.replace(PAGES_BASE, "")
        for root_path in ROOT_PATHS:
            for match in re.finditer(re.escape(root_path), stripped):
                start = match.start()
                if start > 0 and stripped[start - 1] == ".":
                    continue
                print(f"FAIL: {name} contains unprefixed root path {root_path}")
                ok = False
                break
    if ok:
        print("PASS: no broken root-relative paths")
    return ok


def check_static_records() -> bool:
    bundle = json.loads((ROOT / "data" / "math_bundle.json").read_text(encoding="utf-8"))
    rows = bundle["snapshot"]["tables"]["verifications"]
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    llms = (ROOT / "llms.txt").read_text(encoding="utf-8")
    ok = True
    if not rows:
        print("FAIL: data/math_bundle.json has no verification records")
        return False
    for row in rows:
        record_id = str(row["id"])
        token = re.compile(rf"(?<![0-9]){re.escape(record_id)}(?![0-9])")
        if not token.search(html):
            print(f"FAIL: record ID {record_id} is missing from raw index.html")
            ok = False
        if not token.search(llms):
            print(f"FAIL: record ID {record_id} is missing from llms.txt")
            ok = False
        digest = row.get("verification_hash", "")
        if digest and digest not in html:
            print(f"FAIL: verification hash for record {record_id} is missing from raw index.html")
            ok = False
        if digest and digest not in llms:
            print(f"FAIL: verification hash for record {record_id} is missing from llms.txt")
            ok = False
    if ok:
        print("PASS: raw HTML and llms.txt list every verified record ID")
    return ok


def check_signature_and_readme_pin() -> bool:
    bundle_bytes = (ROOT / "data" / "math_bundle.json").read_bytes()
    key_bytes = (ROOT / "public-key.txt").read_bytes()
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    bundle = json.loads(bundle_bytes.decode("utf-8"))
    public_key = load_pem_public_key(key_bytes)
    signature = bundle["signature"]
    padding = "=" * ((4 - len(signature) % 4) % 4)
    signature_bytes = base64.urlsafe_b64decode(signature + padding)
    manifest = json.dumps(
        bundle["manifest"],
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    snapshot = json.dumps(
        bundle["snapshot"],
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    ok = True
    try:
        public_key.verify(signature_bytes, manifest)
    except InvalidSignature:
        print("FAIL: Ed25519 signature on data/math_bundle.json did not verify")
        ok = False
    snapshot_hash = hashlib.sha256(snapshot).hexdigest()
    if snapshot_hash != bundle["manifest"]["sha256"]["snapshot.json"]:
        print("FAIL: snapshot SHA-256 does not match the signed manifest")
        ok = False
    key_text = key_bytes.decode("utf-8").strip()
    if key_text not in readme:
        print("FAIL: README.md does not pin the exact public key from public-key.txt")
        ok = False
    if ok:
        print("PASS: Ed25519 signature verified and README.md pins the public key")
    return ok


def check_hygiene() -> bool:
    private_markers = (
        "-----BEGIN " + "PRIVATE KEY-----",
        "-----BEGIN " + "RSA PRIVATE KEY-----",
        "-----BEGIN " + "OPENSSH PRIVATE KEY-----",
        "-----BEGIN " + "EC PRIVATE KEY-----",
        "-----BEGIN " + "ENCRYPTED PRIVATE KEY-----",
    )
    local_markers = (
        "C:" + "\\" + "Users" + "\\",
        "/" + "workspace" + "/",
    )
    ok = True
    for path in repo_files():
        relative = path.relative_to(ROOT).as_posix()
        if path.suffix.lower() == ".bak" or path.name.lower().endswith(".bak"):
            print(f"FAIL: backup file is present: {relative}")
            ok = False
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            text = path.read_bytes().decode("utf-8", errors="replace")
        for marker in private_markers:
            if marker in text:
                print(f"FAIL: private-key PEM header found in {relative}")
                ok = False
        for marker in local_markers:
            if marker in text:
                print(f"FAIL: local OS path found in {relative}")
                ok = False
    if ok:
        print("PASS: zero-leak hygiene scan")
    return ok


def main() -> int:
    checks = (
        check_root_paths,
        check_static_records,
        check_signature_and_readme_pin,
        check_hygiene,
    )
    results = [check() for check in checks]
    if all(results):
        print("All Blind-AI Gate checks passed.")
        return 0
    print("Blind-AI Gate failed.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
