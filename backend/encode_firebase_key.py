"""Safe local CLI helper to Base64-encode a Firebase serviceAccountKey.json for Render.

Usage:
    python backend/encode_firebase_key.py
    python backend/encode_firebase_key.py path/to/serviceAccountKey.json

Never commit the output or paste it into git commits, pull requests, or chat logs.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional

REQUIRED_FIELDS = ("project_id", "client_email", "private_key")


def _find_key_file(cli_arg: Optional[str]) -> Optional[Path]:
    if cli_arg:
        candidate = Path(cli_arg).expanduser()
        return candidate if candidate.is_file() else None

    script_dir = Path(__file__).resolve().parent
    repo_root = script_dir.parent
    candidates: List[Path] = [
        Path("backend/serviceAccountKey.json"),
        Path("serviceAccountKey.json"),
        script_dir / "serviceAccountKey.json",
        repo_root / "serviceAccountKey.json",
    ]
    for path in candidates:
        if path.is_file():
            return path
    return None


def _round_trip_verify(encoded_b64: str, expected: Dict[str, Any]) -> None:
    """Verify the Base64 string decodes identically through firebase_manager's loader."""
    script_dir = Path(__file__).resolve().parent
    if str(script_dir) not in sys.path:
        sys.path.insert(0, str(script_dir))

    decoded_dict: Optional[Dict[str, Any]] = None
    try:
        from firebase_manager import parse_service_account_json

        decoded_dict, source = parse_service_account_json(encoded_b64)
        if decoded_dict is None or "base64" not in source:
            raise ValueError(f"firebase_manager loader rejected encoded payload ({source}).")
    except ImportError:
        raw = base64.b64decode(encoded_b64, validate=True).decode("utf-8")
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("Decoded payload is not a JSON object.")
        decoded_dict = parsed

    for field in REQUIRED_FIELDS:
        exp_val = str(expected[field]).replace("\\n", "\n") if field == "private_key" else expected[field]
        got_val = decoded_dict.get(field)
        if got_val != exp_val:
            raise ValueError(f"Round-trip verification mismatch for field '{field}'.")


def main(argv: List[str]) -> int:
    if len(argv) > 2 or (len(argv) == 2 and argv[1] in {"-h", "--help"}):
        print("Usage: python backend/encode_firebase_key.py [path/to/serviceAccountKey.json]")
        return 0 if (len(argv) == 2 and argv[1] in {"-h", "--help"}) else 2

    cli_arg = argv[1] if len(argv) == 2 else None
    key_path = _find_key_file(cli_arg)
    if key_path is None:
        target = cli_arg or "backend/serviceAccountKey.json or ./serviceAccountKey.json"
        print(f"ERROR: Firebase service account key file not found ({target}).", file=sys.stderr)
        return 1

    try:
        raw_text = key_path.read_bytes().decode("utf-8-sig")
        parsed = json.loads(raw_text)
    except Exception as exc:
        print(f"ERROR: Could not read/parse JSON from {key_path}: {type(exc).__name__}", file=sys.stderr)
        return 1

    if not isinstance(parsed, dict):
        print(f"ERROR: Expected a JSON object in {key_path}.", file=sys.stderr)
        return 1

    missing = [
        field
        for field in REQUIRED_FIELDS
        if not isinstance(parsed.get(field), str) or not parsed[field].strip()
    ]
    if missing:
        print(
            f"ERROR: Missing or empty required Firebase credential fields: {', '.join(missing)}.",
            file=sys.stderr,
        )
        return 1

    encoded_b64 = base64.b64encode(raw_text.encode("utf-8")).decode("ascii")

    try:
        _round_trip_verify(encoded_b64, parsed)
    except Exception as exc:
        print(f"ERROR: Round-trip verification failed: {exc}", file=sys.stderr)
        return 1

    project_id = parsed["project_id"].strip()
    inferred_db_url = f"https://{project_id}-default-rtdb.firebaseio.com"

    print(f"Verified Firebase service account key: {key_path}")
    print(f"Project ID: {project_id}")
    print("Round-trip Base64 verification: OK")
    print()
    print("=== PASTE INTO RENDER ENVIRONMENT VARIABLES ===")
    print(f"FIREBASE_DATABASE_URL={inferred_db_url}")
    print(f"FIREBASE_SERVICE_ACCOUNT_JSON={encoded_b64}")
    print("===============================================")
    print()
    print("SECURITY REMINDER: Do NOT commit these values to git or paste them into chat/PRs.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
