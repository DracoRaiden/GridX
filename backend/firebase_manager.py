"""Thread-safe Firebase Realtime Database manager with offline memory fallback."""

from __future__ import annotations

import base64
import copy
import json
import logging
import os
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, db

from schemas import build_initial_firebase_state

logger = logging.getLogger(__name__)

_REQUIRED_STATE_BRANCHES = ("grid", "houses", "society_metrics", "active_trade")
_STATE_BRANCHES = (*_REQUIRED_STATE_BRANCHES, "dispatch_tickets")
_ALLOWED_HOUSE_KEYS = ("house_a", "house_b", "masjid")
MAX_LOGS_RETAINED: int = 100
MAX_DISPATCH_TICKETS_RETAINED: int = 10
LOG_PRUNE_THRESHOLD: int = 120
_PRUNE_CHECK_INTERVAL: int = 20


def _load_env_files() -> None:
    """Load backend/.env first, then repo-root .env without overriding existing env vars."""
    backend_dir = Path(__file__).resolve().parent
    repo_root = backend_dir.parent
    for env_path in (backend_dir / ".env", repo_root / ".env"):
        if env_path.is_file():
            load_dotenv(dotenv_path=env_path, override=False)


def normalize_service_account_dict(data: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize literal \\n sequences in private_key into real newlines safely."""
    normalized = copy.deepcopy(data)
    private_key = normalized.get("private_key")
    if isinstance(private_key, str) and "\\n" in private_key:
        normalized["private_key"] = private_key.replace("\\n", "\n")
    return normalized


def parse_service_account_json(raw_value: str) -> tuple[Optional[Dict[str, Any]], str]:
    """Parse FIREBASE_SERVICE_ACCOUNT_JSON from Base64 JSON, raw JSON, or escaped-newline JSON."""
    cleaned = raw_value.strip()
    if not cleaned:
        return None, "empty FIREBASE_SERVICE_ACCOUNT_JSON"

    if len(cleaned) >= 2 and cleaned[0] == "'" and cleaned[-1] == "'":
        cleaned = cleaned[1:-1].strip()

    try:
        parsed = json.loads(cleaned, strict=False)
        if isinstance(parsed, str):
            parsed = json.loads(parsed, strict=False)
        if isinstance(parsed, dict):
            return normalize_service_account_dict(parsed), "FIREBASE_SERVICE_ACCOUNT_JSON (raw)"
    except (json.JSONDecodeError, TypeError):
        pass

    try:
        b64_compact = "".join(cleaned.split())
        if len(b64_compact) >= 2 and b64_compact[0] == '"' and b64_compact[-1] == '"':
            b64_compact = b64_compact[1:-1]
        padding = (-len(b64_compact)) % 4
        if padding:
            b64_compact += "=" * padding
        decoded = base64.b64decode(b64_compact, validate=True).decode("utf-8-sig")
        parsed = json.loads(decoded, strict=False)
        if isinstance(parsed, dict):
            return normalize_service_account_dict(parsed), "FIREBASE_SERVICE_ACCOUNT_JSON (base64)"
    except Exception as exc:
        logger.warning("Invalid FIREBASE_SERVICE_ACCOUNT_JSON value (%s).", type(exc).__name__)
        return None, "invalid FIREBASE_SERVICE_ACCOUNT_JSON"

    return None, "invalid FIREBASE_SERVICE_ACCOUNT_JSON"


class FirebaseManager:
    """Thread-safe Firebase RTDB manager supporting Render/Cloud Run JSON, local files, and offline fallback."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.connected: bool = False
        self._memory_store: Dict[str, Any] = {}
        self._log_seq: int = 0
        self._writes_since_prune: int = 0
        self._init_firebase()

    def _resolve_credential_path(self, raw_path: str) -> Optional[Path]:
        candidate = Path(raw_path)
        if candidate.is_absolute():
            return candidate if candidate.is_file() else None

        backend_dir = Path(__file__).resolve().parent
        repo_root = backend_dir.parent
        for base_path in (Path.cwd() / candidate, backend_dir / candidate, repo_root / candidate):
            if base_path.is_file():
                return base_path
        return None

    def _load_service_account(self) -> tuple[Optional[Dict[str, Any]], str]:
        raw_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
        if raw_json:
            return parse_service_account_json(raw_json)

        raw_path = (
            os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH", "").strip()
            or os.getenv("SERVICE_ACCOUNT_PATH", "").strip()
            or "serviceAccountKey.json"
        )
        resolved = self._resolve_credential_path(raw_path)
        if resolved is None:
            return None, f"missing credential file ({raw_path})"

        try:
            with resolved.open("r", encoding="utf-8") as fh:
                parsed = json.load(fh)
            if isinstance(parsed, dict):
                return normalize_service_account_dict(parsed), f"file:{resolved}"
        except Exception as exc:
            logger.warning("Failed to read service account key at %s (%s).", resolved, type(exc).__name__)
            return None, f"unreadable file ({resolved})"

        return None, f"invalid JSON in {resolved}"

    def _init_firebase(self) -> None:
        with self._lock:
            _load_env_files()
            cred_dict, source_desc = self._load_service_account()
            if not cred_dict:
                logger.warning(
                    "Firebase RTDB running in offline in-memory fallback mode (%s).",
                    source_desc,
                )
                self.connected = False
                return

            project_id = cred_dict.get("project_id")
            db_url = os.getenv("FIREBASE_DATABASE_URL", "").strip()
            if not db_url and project_id:
                db_url = f"https://{project_id}-default-rtdb.firebaseio.com"

            if not db_url:
                logger.warning(
                    "FIREBASE_DATABASE_URL missing and project_id absent in %s; using offline memory fallback.",
                    source_desc,
                )
                self.connected = False
                return

            try:
                if not firebase_admin._apps:
                    cred = credentials.Certificate(cred_dict)
                    firebase_admin.initialize_app(cred, {"databaseURL": db_url})
                self.connected = True
                logger.info("Firebase RTDB connected via %s (%s).", source_desc, db_url)
            except Exception as exc:
                logger.warning(
                    "Firebase RTDB initialization failed (%s); falling back to in-memory store: %s",
                    source_desc,
                    exc,
                )
                self.connected = False

    def _build_default_state(self) -> Dict[str, Any]:
        return build_initial_firebase_state().model_dump(by_alias=True)

    def _ensure_initialized_locked(self) -> Dict[str, Any]:
        if self.connected:
            raw = db.reference("/").get()
        else:
            raw = self._memory_store

        if not isinstance(raw, dict) or any(branch not in raw for branch in _REQUIRED_STATE_BRANCHES):
            return self.reset_state(self._build_default_state())

        if not isinstance(raw.get("logs"), dict):
            raw["logs"] = {}
        if not isinstance(raw.get("dispatch_tickets"), list):
            raw["dispatch_tickets"] = []
        return copy.deepcopy(raw)

    def reset_state(self, initial_state: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Overwrite root Firebase state cleanly and write one initial GRID_GUARDIAN INIT log."""
        with self._lock:
            base = copy.deepcopy(initial_state) if initial_state is not None else self._build_default_state()
            root_payload: Dict[str, Any] = {
                branch: copy.deepcopy(base[branch])
                for branch in _STATE_BRANCHES
                if branch in base
            }
            defaults = self._build_default_state()
            for branch in _STATE_BRANCHES:
                if branch not in root_payload:
                    root_payload[branch] = defaults[branch]

            root_payload["logs"] = {}
            self._log_seq = 0
            self._writes_since_prune = 0

            if self.connected:
                db.reference("/").set(root_payload)
            else:
                self._memory_store = copy.deepcopy(root_payload)

            self.append_log(
                "06:00",
                "GRID_GUARDIAN",
                "INIT",
                "Society microgrid initialized.",
            )
            return self.get_state()

    def restore_state(self, snapshot: Dict[str, Any]) -> Dict[str, Any]:
        """Restore a validated full-state snapshot without resetting its logs or user settings."""
        with self._lock:
            root_payload = copy.deepcopy(snapshot)
            for branch in _REQUIRED_STATE_BRANCHES:
                if branch not in root_payload:
                    raise ValueError(f"Snapshot is missing required state branch '{branch}'.")
            root_payload.setdefault("dispatch_tickets", [])
            root_payload.setdefault("logs", {})

            if self.connected:
                db.reference("/").set(root_payload)
            else:
                self._memory_store = root_payload
            return self.get_state()

    def get_state(self) -> Dict[str, Any]:
        """Fetch full current state; auto-initialize if empty or incomplete."""
        with self._lock:
            return self._ensure_initialized_locked()

    def update_state(self, state_patch: Dict[str, Any]) -> None:
        """Update /grid, /houses, /society_metrics, and /active_trade without wiping /logs."""
        with self._lock:
            filtered_patch = {
                branch: copy.deepcopy(state_patch[branch])
                for branch in _STATE_BRANCHES
                if branch in state_patch
            }
            if not filtered_patch:
                return

            if self.connected:
                db.reference("/").update(filtered_patch)
            else:
                self._ensure_initialized_locked()
                for branch, value in filtered_patch.items():
                    self._memory_store[branch] = copy.deepcopy(value)

    def _prune_logs_locked(self) -> int:
        """Keep at most MAX_LOGS_RETAINED latest entries once logs exceed LOG_PRUNE_THRESHOLD."""
        if self.connected:
            self._writes_since_prune += 1
            if self._writes_since_prune < _PRUNE_CHECK_INTERVAL:
                return 0
            self._writes_since_prune = 0
            try:
                keys_map = db.reference("/logs").get(shallow=True)
                if isinstance(keys_map, dict) and len(keys_map) > LOG_PRUNE_THRESHOLD:
                    sorted_keys = sorted(keys_map.keys())
                    stale_keys = sorted_keys[:-MAX_LOGS_RETAINED]
                    if stale_keys:
                        db.reference("/logs").update({k: None for k in stale_keys})
                        return len(stale_keys)
            except Exception as exc:
                logger.warning("Failed to prune old Firebase /logs entries: %s", exc)
            return 0

        logs_dict = self._memory_store.get("logs")
        if isinstance(logs_dict, dict) and len(logs_dict) > LOG_PRUNE_THRESHOLD:
            sorted_keys = sorted(logs_dict.keys())
            stale_keys = sorted_keys[:-MAX_LOGS_RETAINED]
            for key in stale_keys:
                logs_dict.pop(key, None)
            return len(stale_keys)
        return 0

    def append_log(
        self,
        time_str: str,
        agent: str,
        action: str,
        message: str,
        receipt: Optional[Dict[str, Any]] = None,
        transaction: Optional[Dict[str, Any]] = None,
    ) -> str:
        """Push exactly ONE log entry to /logs and prune oldest entries if unbounded."""
        with self._lock:
            entry = {
                "time": str(time_str),
                "agent": str(agent),
                "action": str(action),
                "message": str(message),
            }
            if receipt is not None:
                entry["receipt"] = copy.deepcopy(receipt)
            if transaction is not None:
                entry["transaction"] = copy.deepcopy(transaction)
            if self.connected:
                pushed = db.reference("/logs").push(entry)
                self._prune_logs_locked()
                return str(pushed.key)

            if not self._memory_store:
                defaults = self._build_default_state()
                defaults["logs"] = {}
                self._memory_store = defaults

            if not isinstance(self._memory_store.get("logs"), dict):
                self._memory_store["logs"] = {}

            self._log_seq += 1
            log_key = f"log_{self._log_seq:06d}_{uuid.uuid4().hex[:6]}"
            self._memory_store["logs"][log_key] = entry
            self._prune_logs_locked()
            return log_key

    def update_guardrails(self, house_key: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        """Partially update /houses/{house_key} and return the updated house dictionary."""
        if house_key not in _ALLOWED_HOUSE_KEYS:
            raise ValueError(f"Invalid house_key '{house_key}'. Allowed: {_ALLOWED_HOUSE_KEYS}")

        with self._lock:
            self._ensure_initialized_locked()
            clean_updates = copy.deepcopy(updates)
            if self.connected:
                house_ref = db.reference(f"/houses/{house_key}")
                if clean_updates:
                    house_ref.update(clean_updates)
                updated = house_ref.get()
                return copy.deepcopy(updated if isinstance(updated, dict) else {})

            house_dict = self._memory_store["houses"][house_key]
            house_dict.update(clean_updates)
            return copy.deepcopy(house_dict)


firebase_manager = FirebaseManager()
