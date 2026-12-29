#!/usr/bin/env python3
"""
Sync personal bodyweight measurements from Withings API into data/bodyweight.json.
Zero external dependencies (Python 3 standard library only).

Secrets & tokens live in gitignored local files:
  - .withings_config.json (client_id, client_secret, redirect_uri)
  - .withings_tokens.json (access_token, refresh_token, expires_at)

Usage:
  1) Print OAuth2 authorization URL (one-time setup):
     python scripts/sync_withings.py auth-url --redirect-uri "https://..."

  2) Exchange the redirected callback URL (or raw code) within 30s and sync:
     python scripts/sync_withings.py exchange "https://.../?code=XYZ&state=..."

  3) Future syncs (auto-refreshes token, no browser needed):
     python scripts/sync_withings.py sync [--since 2026-01-01]
"""

import argparse
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from collections import defaultdict
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = REPO_ROOT / ".withings_config.json"
TOKENS_PATH = REPO_ROOT / ".withings_tokens.json"
OUTPUT_PATH = REPO_ROOT / "data" / "bodyweight.json"

AUTHORIZE_URL = "https://account.withings.com/oauth2_user/authorize2"
TOKEN_URL = "https://wbsapi.withings.net/v2/oauth2"
MEASURE_URL = "https://wbsapi.withings.net/measure"


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        raise SystemExit(
            f"Missing {CONFIG_PATH}. Create it with client_id, client_secret, and redirect_uri."
        )
    return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))


def save_config(cfg: dict) -> None:
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")


def load_tokens() -> dict:
    if not TOKENS_PATH.exists():
        raise SystemExit(
            f"Missing {TOKENS_PATH}. Run 'auth-url' and 'exchange' first to authorize Withings."
        )
    return json.loads(TOKENS_PATH.read_text(encoding="utf-8"))


def save_tokens(tokens: dict) -> None:
    TOKENS_PATH.write_text(json.dumps(tokens, indent=2) + "\n", encoding="utf-8")


def post_form(url: str, params: dict, bearer_token: str | None = None) -> dict:
    body = urllib.parse.urlencode(params).encode("utf-8")
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    if bearer_token:
        headers["Authorization"] = f"Bearer {bearer_token}"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise SystemExit(f"HTTP {e.code} from {url}: {err_body}")

    status = payload.get("status")
    if status != 0:
        raise SystemExit(f"Withings API error (status={status}): {payload.get('error') or payload}")
    return payload.get("body", {})


def extract_code(code_or_url: str) -> str:
    raw = code_or_url.strip()
    if "://" in raw or "code=" in raw:
        parsed = urllib.parse.urlparse(raw)
        qs = urllib.parse.parse_qs(parsed.query)
        if "code" in qs and qs["code"]:
            return qs["code"][0]
    return raw


def refresh_access_token(cfg: dict, tokens: dict) -> dict:
    body = post_form(
        TOKEN_URL,
        {
            "action": "requesttoken",
            "grant_type": "refresh_token",
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "refresh_token": tokens["refresh_token"],
        },
    )
    updated = {
        "userid": body.get("userid", tokens.get("userid")),
        "access_token": body["access_token"],
        "refresh_token": body["refresh_token"],
        "expires_at": int(time.time()) + int(body.get("expires_in", 10800)) - 60,
        "scope": body.get("scope", tokens.get("scope", "user.metrics")),
    }
    save_tokens(updated)
    return updated


def get_valid_access_token(cfg: dict) -> str:
    tokens = load_tokens()
    if time.time() >= float(tokens.get("expires_at", 0)):
        tokens = refresh_access_token(cfg, tokens)
    return tokens["access_token"]


def fetch_and_save_weights(access_token: str, since_date: str | None = None) -> None:
    params = {
        "action": "getmeas",
        "meastypes": "1",  # 1 = Weight (kg)
        "category": "1",   # 1 = Real measurements
    }
    if since_date:
        d = dt.datetime.strptime(since_date, "%Y-%m-%d").replace(tzinfo=dt.timezone.utc)
        params["startdate"] = str(int(d.timestamp()))

    all_groups = []
    offset = 0
    while True:
        req_params = dict(params)
        if offset:
            req_params["offset"] = str(offset)
        body = post_form(MEASURE_URL, req_params, bearer_token=access_token)
        all_groups.extend(body.get("measuregrps", []))
        if body.get("more"):
            offset = int(body.get("offset", 0))
            if not offset:
                break
        else:
            break

    # Group by local-ish YYYY-MM-DD (UTC date from timestamp) and average multiple same-day weigh-ins
    by_day: dict[str, list[float]] = defaultdict(list)
    for grp in all_groups:
        ts = grp.get("date")
        if ts is None:
            continue
        day_str = dt.datetime.fromtimestamp(int(ts), tz=dt.timezone.utc).strftime("%Y-%m-%d")
        for m in grp.get("measures", []):
            if m.get("type") == 1:
                kg = float(m["value"]) * (10 ** int(m["unit"]))
                if 20 < kg < 300:
                    by_day[day_str].append(kg)

    entries = [
        {"date": day, "weight": round(sum(vals) / len(vals), 2)}
        for day, vals in sorted(by_day.items())
    ]

    out = {
        "unit": "kg",
        "source": "withings",
        "sampleData": False,
        "updatedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "entries": entries,
    }
    OUTPUT_PATH.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")

    if entries:
        print(
            f"Synced {len(entries)} weigh-in days ({entries[0]['date']} -> {entries[-1]['date']}, "
            f"latest: {entries[-1]['weight']} kg) to {OUTPUT_PATH}"
        )
    else:
        print(f"No weight measurements returned from Withings. Wrote empty list to {OUTPUT_PATH}.")


def build_auth_url(cfg: dict, redirect_uri: str) -> str:
    query = urllib.parse.urlencode(
        {
            "response_type": "code",
            "client_id": cfg["client_id"],
            "redirect_uri": redirect_uri,
            "scope": "user.metrics",
            "state": "training-buddy",
        }
    )
    return f"{AUTHORIZE_URL}?{query}"


def cmd_auth_url(args: argparse.Namespace) -> None:
    cfg = load_config()
    redirect_uri = args.redirect_uri or cfg.get("redirect_uri")
    if not redirect_uri:
        raise SystemExit("Provide --redirect-uri matching the Callback URL registered in Withings.")
    cfg["redirect_uri"] = redirect_uri
    save_config(cfg)
    print(build_auth_url(cfg, redirect_uri))


def cmd_login(args: argparse.Namespace) -> None:
    cfg = load_config()
    redirect_uri = args.redirect_uri or cfg.get("redirect_uri")
    if not redirect_uri:
        raise SystemExit("Provide --redirect-uri matching the Callback URL registered in Withings.")
    cfg["redirect_uri"] = redirect_uri
    save_config(cfg)

    url = build_auth_url(cfg, redirect_uri)
    print("Opening Withings authorization page in your browser...")
    print(url)
    webbrowser.open(url)
    pasted = input("\nAfter clicking Allow, paste the redirected URL here and press Enter: ").strip()
    if not pasted:
        raise SystemExit("No URL/code entered.")
    args.code_or_url = pasted
    cmd_exchange(args)


def cmd_exchange(args: argparse.Namespace) -> None:
    cfg = load_config()
    redirect_uri = args.redirect_uri or cfg.get("redirect_uri")
    if not redirect_uri:
        raise SystemExit("Provide --redirect-uri matching the Callback URL registered in Withings.")
    cfg["redirect_uri"] = redirect_uri
    save_config(cfg)

    code = extract_code(args.code_or_url)
    body = post_form(
        TOKEN_URL,
        {
            "action": "requesttoken",
            "grant_type": "authorization_code",
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "code": code,
            "redirect_uri": redirect_uri,
        },
    )
    tokens = {
        "userid": body.get("userid"),
        "access_token": body["access_token"],
        "refresh_token": body["refresh_token"],
        "expires_at": int(time.time()) + int(body.get("expires_in", 10800)) - 60,
        "scope": body.get("scope", "user.metrics"),
    }
    save_tokens(tokens)
    print(f"Saved Withings OAuth tokens to {TOKENS_PATH} (gitignored).")
    fetch_and_save_weights(tokens["access_token"], since_date=args.since)


def cmd_sync(args: argparse.Namespace) -> None:
    cfg = load_config()
    token = get_valid_access_token(cfg)
    fetch_and_save_weights(token, since_date=args.since)


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Withings bodyweight data into Training Buddy.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_auth = sub.add_parser("auth-url", help="Print Withings OAuth2 authorization URL.")
    p_auth.add_argument("--redirect-uri", help="Registered Callback URL in Withings Developer Portal")
    p_auth.set_defaults(func=cmd_auth_url)

    p_login = sub.add_parser("login", help="Interactive one-time browser login + immediate token exchange.")
    p_login.add_argument("--redirect-uri", help="Registered Callback URL (optional if already saved)")
    p_login.add_argument("--since", default="2026-01-01", help="Start date YYYY-MM-DD (default: 2026-01-01)")
    p_login.set_defaults(func=cmd_login)

    p_ex = sub.add_parser("exchange", help="Exchange OAuth2 callback code/URL for tokens and sync.")
    p_ex.add_argument("code_or_url", help="Authorization code or full redirected callback URL")
    p_ex.add_argument("--redirect-uri", help="Registered Callback URL (optional if already saved)")
    p_ex.add_argument("--since", default="2026-01-01", help="Start date YYYY-MM-DD (default: 2026-01-01)")
    p_ex.set_defaults(func=cmd_exchange)

    p_sync = sub.add_parser("sync", help="Fetch latest Withings weights using saved refresh token.")
    p_sync.add_argument("--since", default="2026-01-01", help="Start date YYYY-MM-DD (default: 2026-01-01)")
    p_sync.set_defaults(func=cmd_sync)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
