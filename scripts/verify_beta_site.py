#!/usr/bin/env python3
"""Run the Blind-AI Gate checks for the public static site."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.serialization import load_pem_public_key

ROOT = Path(__file__).resolve().parents[1]
PAGES_ORIGIN = "https://bunsinthesky.github.io/gaming-balance-math-beta"
REQUIRED_OPENAPI_PATHS = (
    "/data/math_bundle.json",
    "/public-key.txt",
    "/llms.txt",
    "/schemas/intake_schema.json",
    "/assets/calculators.js",
)
RECORD_IDS = ("11", "12", "13", "14")
HEAD_BUDGET = 15000
HEADLINE_NUMBERS = ("367.69", "1,508", "77.43%", "24,300")
STALE_COPY = "planned for a later release"
OPENAPI_METHODS = ("get", "put", "post", "delete", "options", "head", "patch", "trace")
ATTR_PATTERNS = (
    'href="/',
    'src="/',
    "fetch('/",
    'fetch("/',
)
MATH_FIELDS = ("input", "expected", "observed")


def canonical_bytes(value: object) -> bytes:
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    ).encode("utf-8")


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


def load_public_key():
    return load_pem_public_key((ROOT / "public-key.txt").read_bytes())


def decode_signature(signature: str) -> bytes:
    padding = "=" * ((4 - len(signature) % 4) % 4)
    return base64.urlsafe_b64decode(signature + padding)


def verify_bundle_object(bundle: dict, public_key) -> str:
    try:
        public_key.verify(decode_signature(bundle["signature"]), canonical_bytes(bundle["manifest"]))
    except (InvalidSignature, KeyError, ValueError):
        return "SIGNATURE INVALID"
    snapshot_hash = hashlib.sha256(canonical_bytes(bundle["snapshot"])).hexdigest()
    expected = bundle.get("manifest", {}).get("sha256", {}).get("snapshot.json")
    if snapshot_hash != expected:
        return "SNAPSHOT DIGEST MISMATCH"
    return "SIGNATURE VALID"


def flip_first_hex_after(text: str, marker: str) -> str:
    match = re.search(marker, text)
    if not match:
        raise ValueError(f"could not find tamper marker {marker}")
    index = match.end() - 1
    before = text[index]
    after = "1" if before == "0" else "0"
    return text[:index] + after + text[index + 1 :]


def check_1_generator() -> bool:
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build_site.py"), "--check"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    if result.returncode != 0:
        print("FAIL: check 1 generator --check reported a difference")
        return False
    print("PASS: check 1 generator --check")
    return True


def check_2_signature_and_tamper() -> bool:
    bundle_text = (ROOT / "data" / "math_bundle.json").read_text(encoding="utf-8")
    bundle = json.loads(bundle_text)
    public_key = load_public_key()
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    key_text = (ROOT / "public-key.txt").read_text(encoding="utf-8").strip()
    ok = True
    status = verify_bundle_object(bundle, public_key)
    if status != "SIGNATURE VALID":
        print(f"FAIL: authentic bundle status is {status}")
        ok = False
    if key_text not in readme:
        print("FAIL: README.md does not pin the exact public key from public-key.txt")
        ok = False
    snapshot_tampered = json.loads(flip_first_hex_after(bundle_text, r'"verification_hash"\s*:\s*"[0-9a-f]'))
    manifest_tampered = json.loads(flip_first_hex_after(bundle_text, r'"snapshot\.json"\s*:\s*"[0-9a-f]'))
    snapshot_status = verify_bundle_object(snapshot_tampered, public_key)
    manifest_status = verify_bundle_object(manifest_tampered, public_key)
    if snapshot_status != "SNAPSHOT DIGEST MISMATCH":
        print(f"FAIL: snapshot tamper status is {snapshot_status}")
        ok = False
    if manifest_status != "SIGNATURE INVALID":
        print(f"FAIL: manifest tamper status is {manifest_status}")
        ok = False
    if ok:
        print("PASS: check 2 signature, README pin, and 2-state tamper tests")
    return ok


def leading_slash_links(text: str) -> list[str]:
    found = []
    for pattern in ATTR_PATTERNS:
        if pattern in text:
            found.append(pattern)
    stripped = text.replace(PAGES_ORIGIN + "/", "").replace(PAGES_ORIGIN, "")
    for match in re.finditer(r'(?<![A-Za-z0-9._-])/(?:data/math_bundle\.json|public-key\.txt|llms\.txt|openapi\.json|schemas/intake_schema\.json|assets/calculators\.js|api/)', stripped):
        found.append(match.group(0))
    return found


def check_3_head_records_and_links() -> bool:
    html = (ROOT / "index.html").read_bytes()
    llms = (ROOT / "llms.txt").read_text(encoding="utf-8")
    html_text = html.decode("utf-8")
    head = html[:HEAD_BUDGET]
    ok = True
    bundle = json.loads((ROOT / "data" / "math_bundle.json").read_text(encoding="utf-8"))
    rows = {str(row["id"]): row for row in bundle["snapshot"]["tables"]["verifications"]}
    for record_id in RECORD_IDS:
        token = record_id.encode("ascii")
        if token not in head:
            print(f"FAIL: record ID {record_id} is missing from the first {HEAD_BUDGET} bytes of index.html")
            ok = False
        digest = rows[record_id]["verification_hash"].encode("ascii")
        if digest not in html:
            print(f"FAIL: verification hash for record {record_id} is missing from raw index.html")
            ok = False
        if record_id not in llms:
            print(f"FAIL: record ID {record_id} is missing from llms.txt")
            ok = False
    for token in HEADLINE_NUMBERS:
        if token.encode("utf-8") not in head:
            print(f"FAIL: headline number {token} is missing from the first {HEAD_BUDGET} bytes of index.html")
            ok = False
    svg_at = html.find(b"<svg")
    records_at = html.find(b'id="records"')
    if svg_at != -1 and records_at != -1 and records_at > svg_at:
        print("FAIL: signed records table is not above the inline SVG charts")
        ok = False
    if b"<details" not in html or b"For Developers / Verify Digital Seal" not in html:
        print("FAIL: index.html is missing the For Developers / Verify Digital Seal drawer")
        ok = False
    calc_at = html.find(b'id="calculators"')
    details_at = html.find(b"<details")
    if calc_at == -1 or details_at == -1 or not (records_at < calc_at < details_at):
        print("FAIL: Interactive Balance Calculators must sit below the records summary and above the developer drawer")
        ok = False
    if b'<script defer src="./assets/calculators.js"></script>' not in html:
        print("FAIL: index.html is missing deferred assets/calculators.js")
        ok = False
    if b'rel="service-desc"' not in html or b'href="./openapi.json"' not in html:
        print("FAIL: index.html is missing link rel=service-desc for openapi.json")
        ok = False
    if b'rel="alternate"' not in html or b'type="text/plain"' not in html or b'href="./llms.txt"' not in html:
        print("FAIL: index.html is missing link rel=alternate for llms.txt")
        ok = False
    for name, text in (("index.html", html_text), ("llms.txt", llms)):
        broken = leading_slash_links(text)
        if broken:
            print(f"FAIL: {name} contains leading-slash internal links: {broken}")
            ok = False
    required_rel = (
        "./data/math_bundle.json",
        "./public-key.txt",
        "./llms.txt",
        "./openapi.json",
        "./schemas/intake_schema.json",
        "./assets/calculators.js",
    )
    for link in required_rel:
        if link not in html_text:
            print(f"FAIL: index.html is missing relative link {link}")
            ok = False
    if ok:
        print("PASS: check 3 first-15KB records, headline numbers, and relative links")
    return ok


def check_4_openapi() -> bool:
    path = ROOT / "openapi.json"
    try:
        spec = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"FAIL: openapi.json is not valid JSON: {exc}")
        return False
    ok = True
    version = str(spec.get("openapi", ""))
    if not version.startswith("3.1"):
        print(f"FAIL: openapi.json version is {version!r}, expected 3.1")
        ok = False
    servers = spec.get("servers") or []
    if not servers or servers[0].get("url") != PAGES_ORIGIN:
        print("FAIL: openapi.json servers[0].url is not the canonical Pages origin")
        ok = False
    paths = spec.get("paths") or {}
    if not paths:
        print("FAIL: openapi.json has no paths")
        ok = False
    for key in paths:
        if not str(key).startswith("/"):
            print(f"FAIL: openapi.json path key {key!r} does not start with /")
            ok = False
    for required in REQUIRED_OPENAPI_PATHS:
        if required not in paths:
            print(f"FAIL: openapi.json is missing path {required}")
            ok = False
    if "/api/suggest" in paths:
        print("FAIL: openapi.json still advertises phantom path /api/suggest")
        ok = False
    if ok:
        print("PASS: check 4 OpenAPI 3.1 leading-slash path keys")
    return ok


def schema_errors(instance: dict, schema: dict) -> list[str]:
    errors = []
    if schema.get("type") == "object":
        if not isinstance(instance, dict):
            return ["payload must be an object"]
        required = schema.get("required") or []
        for key in required:
            if key not in instance:
                errors.append(f"missing {key}")
        properties = schema.get("properties") or {}
        if schema.get("additionalProperties") is False:
            for key in instance:
                if key not in properties:
                    errors.append(f"extra key {key}")
        for key, value in instance.items():
            if key in properties:
                errors.extend(property_errors(key, value, properties[key], schema))
    return errors


def property_errors(name: str, value: object, prop: dict, root: dict) -> list[str]:
    if "$ref" in prop:
        ref = prop["$ref"]
        if ref.startswith("#/$defs/"):
            prop = root["$defs"][ref.split("/")[-1]]
    errors = []
    if prop.get("type") == "string" and not isinstance(value, str):
        return [f"{name} must be a string"]
    if not isinstance(value, str):
        return errors
    if "minLength" in prop and len(value) < prop["minLength"]:
        errors.append(f"{name} is too short")
    if "maxLength" in prop and len(value) > prop["maxLength"]:
        errors.append(f"{name} is too long")
    if "enum" in prop and value not in prop["enum"]:
        errors.append(f"{name} is not an allowed value")
    if "pattern" in prop and re.search(prop["pattern"], value) is None:
        errors.append(f"{name} failed pattern")
    blocked = prop.get("not", {}).get("anyOf") or []
    for clause in blocked:
        pattern = clause.get("pattern")
        if pattern and re.search(pattern, value) is not None:
            errors.append(f"{name} matched blocked pattern {pattern}")
    return errors


def valid_payload(**overrides) -> dict:
    payload = {
        "version": "3.0.0",
        "entry_id": "12",
        "input": "budget=200",
        "expected": "1/3",
        "observed": "25%",
        "test_ref": "q8_unit_aura_trigger_cd.py",
    }
    payload.update(overrides)
    return payload


def check_5_schema_and_hygiene() -> bool:
    schema = json.loads((ROOT / "schemas" / "intake_schema.json").read_text(encoding="utf-8"))
    ok = True
    if schema.get("$schema") != "https://json-schema.org/draft/2020-12/schema":
        print("FAIL: intake schema is not draft 2020-12")
        ok = False
    if schema.get("additionalProperties") is not False:
        print("FAIL: intake schema must set additionalProperties false")
        ok = False
    required = schema.get("required") or []
    for field in ("version", "input", "expected", "observed", "test_ref"):
        if field not in required:
            print(f"FAIL: intake schema is missing required field {field}")
            ok = False
    positives = [
        valid_payload(input="1/3"),
        valid_payload(expected="25%"),
        valid_payload(observed="1:2"),
    ]
    negatives = [
        valid_payload(input="../secret"),
        valid_payload(expected="https://example.test"),
        valid_payload(observed="%2f"),
        valid_payload(input="<script>"),
        valid_payload(input="x" * 161),
        {**valid_payload(), "extra": "nope"},
    ]
    for payload in positives:
        errors = schema_errors(payload, schema)
        if errors:
            print(f"FAIL: positive fixture rejected: {payload} {errors}")
            ok = False
    for payload in negatives:
        errors = schema_errors(payload, schema)
        if not errors:
            print(f"FAIL: negative fixture accepted: {payload}")
            ok = False
    private_markers = (
        "-----BEGIN " + "PRIVATE KEY-----",
        "-----BEGIN " + "RSA PRIVATE KEY-----",
        "-----BEGIN " + "OPENSSH PRIVATE KEY-----",
        "-----BEGIN " + "EC PRIVATE KEY-----",
        "-----BEGIN " + "ENCRYPTED PRIVATE KEY-----",
    )
    local_markers = (
        "C:" + "\\" + "Users" + "\\",
        "/" + "home" + "/",
        "/" + "Users" + "/",
        "/" + "workspace" + "/",
    )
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
        print("PASS: check 5 intake schema fixtures and PUBLIC_SAFE hygiene")
    return ok


def static_file_for_openapi_path(path_key: str) -> Path | None:
    if path_key == "/":
        candidate = ROOT / "index.html"
        return candidate if candidate.is_file() else None
    relative = path_key.lstrip("/")
    if not relative or relative.endswith("/") or ".." in Path(relative).parts:
        return None
    candidate = ROOT / relative
    return candidate if candidate.is_file() else None


def check_6_stale_copy_ban() -> bool:
    ok = True
    for name in ("index.html", "llms.txt", "README.md"):
        text = (ROOT / name).read_text(encoding="utf-8")
        if STALE_COPY in text.lower():
            print(f"FAIL: {name} contains stale copy {STALE_COPY!r}")
            ok = False
    if ok:
        print("PASS: check 6 stale v1 copy ban")
    return ok


def check_7_openapi_real_file_parity() -> bool:
    spec = json.loads((ROOT / "openapi.json").read_text(encoding="utf-8"))
    paths = spec.get("paths") or {}
    ok = True
    if not paths:
        print("FAIL: openapi.json has no paths")
        return False
    for path_key, item in paths.items():
        if not isinstance(item, dict):
            print(f"FAIL: openapi.json path {path_key!r} is not an object")
            ok = False
            continue
        methods = [method for method in OPENAPI_METHODS if method in item]
        extra = [method for method in methods if method != "get"]
        if extra:
            print(f"FAIL: openapi.json path {path_key} advertises non-GET methods {extra}")
            ok = False
        if "get" not in item:
            print(f"FAIL: openapi.json path {path_key} is missing GET")
            ok = False
        mapped = static_file_for_openapi_path(str(path_key))
        if mapped is None:
            print(f"FAIL: openapi.json path {path_key} does not map to an existing static file")
            ok = False
    if ok:
        print("PASS: check 7 OpenAPI GET paths map to real static files")
    return ok


def check_8_headline_numbers() -> bool:
    html = (ROOT / "index.html").read_bytes()
    head = html[:HEAD_BUDGET]
    ok = True
    for record_id in RECORD_IDS:
        if record_id.encode("ascii") not in head:
            print(f"FAIL: record ID {record_id} is missing from index.html[:{HEAD_BUDGET}]")
            ok = False
    for token in HEADLINE_NUMBERS:
        if token.encode("utf-8") not in head:
            print(f"FAIL: headline number {token} is missing from index.html[:{HEAD_BUDGET}]")
            ok = False
    if ok:
        print("PASS: check 8 first-15KB record IDs and headline gameplay numbers")
    return ok


def extract_llms_python_snippet(text: str) -> str | None:
    match = re.search(r"```python\n(.*?)```", text, flags=re.DOTALL)
    if not match:
        return None
    return match.group(1)


def check_9_llms_verify_snippet() -> bool:
    llms = (ROOT / "llms.txt").read_text(encoding="utf-8")
    snippet = extract_llms_python_snippet(llms)
    if not snippet:
        print("FAIL: llms.txt is missing a fenced Python verification snippet")
        return False
    with tempfile.NamedTemporaryFile("w", suffix=".py", encoding="utf-8", delete=False) as handle:
        handle.write(snippet)
        snippet_path = Path(handle.name)
    try:
        result = subprocess.run(
            [sys.executable, str(snippet_path)],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
    finally:
        snippet_path.unlink(missing_ok=True)
    if result.returncode != 0:
        print("FAIL: llms.txt Python verification snippet exited non-zero")
        if result.stdout:
            sys.stdout.write(result.stdout)
        if result.stderr:
            sys.stderr.write(result.stderr)
        return False
    print("PASS: check 9 llms.txt Python verification snippet")
    return True


def check_10_calculator_security_and_parity() -> bool:
    script = ROOT / "assets" / "calculators.js"
    if not script.is_file():
        print("FAIL: assets/calculators.js is missing")
        return False
    text = script.read_text(encoding="utf-8")
    ok = True
    for banned in ("eval(", "new Function", ".innerHTML"):
        if banned in text:
            print(f"FAIL: assets/calculators.js contains banned token {banned!r}")
            ok = False
    node = subprocess.run(
        ["node", str(ROOT / "scripts" / "test_calculators.js")],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    sys.stdout.write(node.stdout)
    sys.stderr.write(node.stderr)
    if node.returncode != 0:
        print("FAIL: Node calculator preset parity gate failed")
        ok = False
    if ok:
        print("PASS: check 10 calculator security and signed-preset parity")
    return ok


def main() -> int:
    checks = (
        check_1_generator,
        check_2_signature_and_tamper,
        check_3_head_records_and_links,
        check_4_openapi,
        check_5_schema_and_hygiene,
        check_6_stale_copy_ban,
        check_7_openapi_real_file_parity,
        check_8_headline_numbers,
        check_9_llms_verify_snippet,
        check_10_calculator_security_and_parity,
    )
    results = [check() for check in checks]
    if all(results):
        print("All Blind-AI Gate checks passed.")
        return 0
    print("Blind-AI Gate failed.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
