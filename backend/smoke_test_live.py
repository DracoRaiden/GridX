"""Live production smoke-test verifier for Echo-Grid on Render (stdlib-only).

Usage:
    python backend/smoke_test_live.py https://your-service.onrender.com [https://your-frontend.vercel.app]

Runs 8 live end-to-end assertions (with Render cold-start wake retries) and finishes
with a clean POST /api/sim/reset so Firebase RTDB is left at 06:00 for judges.
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple

WAKE_MAX_ATTEMPTS = 6
WAKE_RETRY_DELAY_SEC = 8
DEFAULT_TIMEOUT_SEC = 45

REQUIRED_BILL_KEYS = {
    "utility_provider",
    "billing_month",
    "peak_units_kwh",
    "off_peak_units_kwh",
    "exported_solar_kwh",
    "total_bill_pkr",
    "effective_tariff_pkr",
    "net_billing_loss_pkr",
    "estimated_echogrid_monthly_savings_pkr",
    "recommended_guardrails",
    "summary",
}
REQUIRED_VOICE_KEYS = {
    "transcript",
    "action_taken",
    "reply",
    "updated_guardrails",
}


def _http_request(
    method: str,
    url: str,
    *,
    json_body: Optional[Dict[str, Any]] = None,
    form_body: Optional[Dict[str, str]] = None,
    headers: Optional[Dict[str, str]] = None,
    timeout: int = DEFAULT_TIMEOUT_SEC,
) -> Tuple[int, Dict[str, str], bytes]:
    req_headers: Dict[str, str] = {"User-Agent": "EchoGrid-LiveSmokeTest/1.0"}
    if headers:
        req_headers.update(headers)

    data: Optional[bytes] = None
    if json_body is not None:
        data = json.dumps(json_body).encode("utf-8")
        req_headers["Content-Type"] = "application/json"
    elif form_body is not None:
        data = urllib.parse.urlencode(form_body).encode("utf-8")
        req_headers["Content-Type"] = "application/x-www-form-urlencoded"

    req = urllib.request.Request(url, data=data, headers=req_headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = int(resp.getcode())
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            body = resp.read()
            return status, resp_headers, body
    except urllib.error.HTTPError as exc:
        resp_headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        body = exc.read() if exc.fp is not None else b""
        return int(exc.code), resp_headers, body


def _parse_json(body: bytes, context: str) -> Dict[str, Any]:
    try:
        parsed = json.loads(body.decode("utf-8"))
    except Exception as exc:
        preview = body.decode("utf-8", errors="replace")[:200]
        raise AssertionError(f"{context}: invalid JSON ({type(exc).__name__}): {preview}") from exc
    if not isinstance(parsed, dict):
        raise AssertionError(f"{context}: expected JSON object, got {type(parsed).__name__}")
    return parsed


def _wake_render_service(base_url: str) -> bool:
    health_url = f"{base_url}/health"
    print(f"[WAKE] Pinging {health_url} (up to {WAKE_MAX_ATTEMPTS} attempts, every {WAKE_RETRY_DELAY_SEC}s)...")
    for attempt in range(1, WAKE_MAX_ATTEMPTS + 1):
        try:
            code, _, _ = _http_request("GET", health_url, timeout=20)
            if code == 200:
                print(f"[WAKE] Service awake on attempt {attempt}/{WAKE_MAX_ATTEMPTS} (HTTP 200).")
                return True
            print(f"[WAKE] Attempt {attempt}/{WAKE_MAX_ATTEMPTS}: HTTP {code} — waiting {WAKE_RETRY_DELAY_SEC}s...")
        except Exception as exc:
            print(
                f"[WAKE] Attempt {attempt}/{WAKE_MAX_ATTEMPTS}: {type(exc).__name__}: {exc} "
                f"— waiting {WAKE_RETRY_DELAY_SEC}s..."
            )
        if attempt < WAKE_MAX_ATTEMPTS:
            time.sleep(WAKE_RETRY_DELAY_SEC)
    print("[WAKE] Service did not return HTTP 200 within cold-start retry window.")
    return False


def _print_summary_table(results: List[Tuple[str, bool, str]]) -> None:
    print()
    print("=" * 92)
    print(f"{'CHECK':<34} | {'STATUS':<6} | DETAILS")
    print("-" * 92)
    for name, passed, detail in results:
        tag = "PASS" if passed else "FAIL"
        print(f"{name:<34} | {tag:<6} | {detail}")
    print("=" * 92)
    passed_count = sum(1 for _, ok, _ in results if ok)
    print(f"RESULT: {passed_count}/{len(results)} checks passed.")


def main(argv: List[str]) -> int:
    if len(argv) < 2 or len(argv) > 3 or argv[1] in {"-h", "--help"}:
        print(
            "Usage: python backend/smoke_test_live.py https://your-service.onrender.com "
            "[https://your-frontend.vercel.app]"
        )
        return 0 if (len(argv) >= 2 and argv[1] in {"-h", "--help"}) else 2

    base_url = argv[1].strip().rstrip("/")
    if not (base_url.startswith("http://") or base_url.startswith("https://")):
        print("ERROR: Render service URL must start with http:// or https://", file=sys.stderr)
        return 2

    cors_origin = (argv[2].strip().rstrip("/") if len(argv) == 3 else "http://localhost:3000")
    print(f"Target Render API : {base_url}")
    print(f"CORS Test Origin  : {cors_origin}")
    print()

    awake = _wake_render_service(base_url)
    if not awake:
        print("ERROR: Target service did not wake up. Verify the Render URL and logs.", file=sys.stderr)
        return 1

    results: List[Tuple[str, bool, str]] = []

    def run_check(name: str, fn: Callable[[], str]) -> None:
        try:
            detail = fn()
            results.append((name, True, detail))
        except Exception as exc:
            results.append((name, False, str(exc)))

    # 1. GET / and HEAD /health
    def check_1_root_and_head() -> str:
        code_root, _, body_root = _http_request("GET", f"{base_url}/")
        assert code_root == 200, f"GET / returned HTTP {code_root}"
        root_json = _parse_json(body_root, "GET /")
        assert root_json.get("status") == "ok", f"GET / unexpected status: {root_json}"
        assert root_json.get("service") == "echogrid-api", f"GET / unexpected service: {root_json}"

        code_head, _, _ = _http_request("HEAD", f"{base_url}/health")
        assert code_head == 200, f"HEAD /health returned HTTP {code_head}"
        return "GET / -> 200 ok, HEAD /health -> 200"

    # 2. GET /health live integrations
    def check_2_health_live() -> str:
        code, _, body = _http_request("GET", f"{base_url}/health")
        assert code == 200, f"GET /health returned HTTP {code}"
        data = _parse_json(body, "GET /health")
        assert data.get("status") == "ok", f"status={data.get('status')}"
        assert data.get("firebase_connected") is True, (
            f"firebase_connected={data.get('firebase_connected')} (expected True)"
        )
        assert data.get("groq_configured") is True, (
            f"groq_configured={data.get('groq_configured')} (expected True)"
        )
        return "status=ok, firebase_connected=True, groq_configured=True"

    # 3. CORS preflight check
    def check_3_cors_preflight() -> str:
        code, headers, _ = _http_request(
            "OPTIONS",
            f"{base_url}/api/sim/tick",
            headers={
                "Origin": cors_origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert code in (200, 204), f"OPTIONS /api/sim/tick returned HTTP {code}"
        acao = headers.get("access-control-allow-origin", "")
        assert acao in {cors_origin, "*"}, (
            f"Missing/mismatched access-control-allow-origin='{acao}' for Origin='{cors_origin}'"
        )
        return f"HTTP {code}, ACAO={acao}"

    # 4. POST /api/sim/reset
    def check_4_sim_reset() -> str:
        code, _, body = _http_request("POST", f"{base_url}/api/sim/reset", json_body={})
        assert code == 200, f"POST /api/sim/reset returned HTTP {code}"
        data = _parse_json(body, "POST /api/sim/reset")
        assert data.get("sim_time") == "06:00", f"Expected sim_time='06:00', got {data.get('sim_time')}"
        return "HTTP 200, sim_time=06:00"

    # 5. POST /api/sim/tick (step_delta=14 -> 13:00 daytime trade)
    def check_5_sim_tick() -> str:
        code, _, body = _http_request("POST", f"{base_url}/api/sim/tick", json_body={"step_delta": 14})
        assert code == 200, f"POST /api/sim/tick returned HTTP {code}"
        data = _parse_json(body, "POST /api/sim/tick")
        assert data.get("sim_time") == "13:00", f"Expected sim_time='13:00', got {data.get('sim_time')}"
        trade = data.get("active_trade")
        assert isinstance(trade, dict), "Missing active_trade object"
        kwh = float(trade.get("kwh", 0.0))
        assert kwh > 0.0, f"Expected cleared daytime P2P trade kwh > 0, got {kwh}"
        assert trade.get("approved_by_guardian") is True, "Expected approved_by_guardian=True at 13:00"
        clearing = round(float(trade["clearing_price_pkr"]), 2)
        split_sum = round(
            float(trade["seller_net_pkr"])
            + float(trade["society_fee_pkr"])
            + float(trade["platform_fee_pkr"]),
            2,
        )
        assert split_sum == clearing, f"Rupee split mismatch: {split_sum} != {clearing}"
        return f"13:00 trade={kwh:.2f} kWh @ Rs {clearing:.1f} (split verified)"

    # 6. POST /api/sim/scenario (KUNDA_THEFT -> CLEAR)
    def check_6_kunda_scenario() -> str:
        code_on, _, body_on = _http_request(
            "POST", f"{base_url}/api/sim/scenario", json_body={"type": "KUNDA_THEFT"}
        )
        assert code_on == 200, f"KUNDA_THEFT returned HTTP {code_on}"
        data_on = _parse_json(body_on, "POST /api/sim/scenario (KUNDA_THEFT)")
        assert data_on.get("active_scenario") == "KUNDA_THEFT", (
            f"Expected active_scenario='KUNDA_THEFT', got {data_on.get('active_scenario')}"
        )

        code_off, _, body_off = _http_request(
            "POST", f"{base_url}/api/sim/scenario", json_body={"type": "CLEAR"}
        )
        assert code_off == 200, f"CLEAR returned HTTP {code_off}"
        data_off = _parse_json(body_off, "POST /api/sim/scenario (CLEAR)")
        assert data_off.get("active_scenario") == "NONE", (
            f"Expected active_scenario='NONE', got {data_off.get('active_scenario')}"
        )
        return "KUNDA_THEFT -> active, CLEAR -> NONE"

    # 7. POST /api/agent/bill-scan & POST /api/agent/voice-command
    def check_7_multimodal_agents() -> str:
        code_bill, _, body_bill = _http_request(
            "POST",
            f"{base_url}/api/agent/bill-scan",
            form_body={"sample_id": "pesco_1"},
        )
        assert code_bill == 200, f"bill-scan returned HTTP {code_bill}"
        bill_json = _parse_json(body_bill, "POST /api/agent/bill-scan")
        missing_bill = REQUIRED_BILL_KEYS - set(bill_json.keys())
        assert not missing_bill, f"bill-scan missing keys: {sorted(missing_bill)}"

        code_voice, _, body_voice = _http_request(
            "POST",
            f"{base_url}/api/agent/voice-command",
            form_body={"text": "Meri battery 40 percent rakho"},
        )
        assert code_voice == 200, f"voice-command returned HTTP {code_voice}"
        voice_json = _parse_json(body_voice, "POST /api/agent/voice-command")
        missing_voice = REQUIRED_VOICE_KEYS - set(voice_json.keys())
        assert not missing_voice, f"voice-command missing keys: {sorted(missing_voice)}"
        assert isinstance(voice_json.get("updated_guardrails"), dict), "updated_guardrails must be a dict"
        assert voice_json.get("reply_language") == "ur", (
            f"Expected reply_language='ur', got {voice_json.get('reply_language')!r}"
        )
        tts_provider = voice_json.get("tts_provider")
        audio_b64 = voice_json.get("audio_base64")
        has_audio = isinstance(audio_b64, str) and len(audio_b64) > 0
        assert has_audio or tts_provider == "browser-fallback", (
            f"Expected non-empty audio_base64 or browser-fallback, got provider={tts_provider!r}"
        )
        return (
            f"bill={bill_json.get('utility_provider')} "
            f"(save Rs {bill_json.get('estimated_echogrid_monthly_savings_pkr')}), "
            f"voice={voice_json.get('action_taken')} "
            f"(lang={voice_json.get('reply_language')}, tts={tts_provider})"
        )

    # 8. Live Open-Meteo Weather & City Switch (GET /api/weather + POST /api/sim/location)
    def check_8_weather_and_location() -> str:
        code_w, _, body_w = _http_request("GET", f"{base_url}/api/weather?city=swabi")
        assert code_w == 200, f"GET /api/weather?city=swabi returned HTTP {code_w}"
        w_json = _parse_json(body_w, "GET /api/weather?city=swabi")
        assert w_json.get("city") == "swabi", f"Expected city='swabi', got {w_json.get('city')}"
        assert w_json.get("source") in {"open-meteo-live", "synthetic-fallback"}, (
            f"Unexpected weather source: {w_json.get('source')}"
        )

        code_lhr, _, body_lhr = _http_request(
            "POST",
            f"{base_url}/api/sim/location",
            json_body={"city": "lahore", "use_live_weather": True},
        )
        assert code_lhr == 200, f"POST /api/sim/location (lahore) returned HTTP {code_lhr}"
        lhr_json = _parse_json(body_lhr, "POST /api/sim/location (lahore)")
        assert lhr_json.get("city") == "lahore", f"Expected city='lahore', got {lhr_json.get('city')}"

        code_swb, _, body_swb = _http_request(
            "POST",
            f"{base_url}/api/sim/location",
            json_body={"city": "swabi", "use_live_weather": True},
        )
        assert code_swb == 200, f"POST /api/sim/location (swabi) returned HTTP {code_swb}"
        swb_json = _parse_json(body_swb, "POST /api/sim/location (swabi)")
        assert swb_json.get("city") == "swabi", f"Expected city='swabi', got {swb_json.get('city')}"

        return (
            f"swabi peak={w_json.get('peak_irradiance_wm2')} W/m² "
            f"({w_json.get('source')}), lahore -> swabi switch OK"
        )

    run_check("1. Root & HEAD /health", check_1_root_and_head)
    run_check("2. Live /health telemetry", check_2_health_live)
    run_check("3. CORS preflight", check_3_cors_preflight)
    run_check("4. Simulation reset", check_4_sim_reset)
    run_check("5. Daytime P2P tick (13:00)", check_5_sim_tick)
    run_check("6. KUNDA_THEFT -> CLEAR", check_6_kunda_scenario)
    run_check("7. Bill-scan & voice-command", check_7_multimodal_agents)
    run_check("8. Live weather & city switch", check_8_weather_and_location)

    # Final cleanup reset so Firebase RTDB is left clean at 06:00 for judges
    def check_cleanup_reset() -> str:
        code, _, body = _http_request("POST", f"{base_url}/api/sim/reset", json_body={})
        assert code == 200, f"Final reset returned HTTP {code}"
        data = _parse_json(body, "Final POST /api/sim/reset")
        assert data.get("sim_time") == "06:00", f"Expected final sim_time='06:00', got {data.get('sim_time')}"
        return "Firebase RTDB cleanly reset to 06:00"

    run_check("Cleanup: Final reset (06:00)", check_cleanup_reset)

    _print_summary_table(results)
    return 0 if all(ok for _, ok, _ in results) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
