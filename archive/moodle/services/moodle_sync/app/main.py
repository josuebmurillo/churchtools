import os
from typing import Any

import requests
from fastapi import FastAPI, HTTPException

app = FastAPI(title="Moodle Sync Service", version="0.1.0")

SECURITY_BASE_URL = os.getenv("SECURITY_BASE_URL", "http://security:8000").rstrip("/")
SECURITY_ADMIN_IDENTIFIER = os.getenv("SECURITY_ADMIN_IDENTIFIER", "admin@iglesia.com")
SECURITY_ADMIN_PASSWORD = os.getenv("SECURITY_ADMIN_PASSWORD", "Admin2026")
MOODLE_BASE_URL = os.getenv("MOODLE_BASE_URL", "http://moodle:8080").rstrip("/")
MOODLE_WS_TOKEN = os.getenv("MOODLE_WS_TOKEN", "").strip()
MOODLE_DEFAULT_PASSWORD = os.getenv("MOODLE_DEFAULT_PASSWORD", "TempPass2026!")
AUTO_SYNC_ON_STARTUP = os.getenv("AUTO_SYNC_ON_STARTUP", "false").lower() == "true"


def moodle_rest_url() -> str:
    return f"{MOODLE_BASE_URL}/webservice/rest/server.php"


def security_login() -> str:
    response = requests.post(
        f"{SECURITY_BASE_URL}/auth/login",
        json={"identifier": SECURITY_ADMIN_IDENTIFIER, "password": SECURITY_ADMIN_PASSWORD},
        timeout=15,
    )
    if response.status_code != 200:
        raise HTTPException(status_code=502, detail=f"No se pudo autenticar contra security ({response.status_code})")
    body = response.json()
    token = body.get("access_token")
    if not token:
        raise HTTPException(status_code=502, detail="Security no devolvio access_token")
    return token


def get_security_users() -> list[dict[str, Any]]:
    token = security_login()
    response = requests.get(
        f"{SECURITY_BASE_URL}/users",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )
    if response.status_code != 200:
        raise HTTPException(status_code=502, detail=f"No se pudo listar usuarios de security ({response.status_code})")
    users = response.json()
    if not isinstance(users, list):
        raise HTTPException(status_code=502, detail="Formato inesperado al listar usuarios")
    return users


def moodle_call(function_name: str, payload: dict[str, Any]) -> Any:
    if not MOODLE_WS_TOKEN:
        raise HTTPException(
            status_code=503,
            detail=(
                "MOODLE_WS_TOKEN no configurado. Crea un token de Web Services en Moodle "
                "y configuralo en docker-compose o variable de entorno."
            ),
        )

    data: dict[str, Any] = {
        "wstoken": MOODLE_WS_TOKEN,
        "wsfunction": function_name,
        "moodlewsrestformat": "json",
    }
    data.update(payload)

    response = requests.post(moodle_rest_url(), data=data, timeout=40)
    if response.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Moodle devolvio HTTP {response.status_code}")

    body = response.json()
    if isinstance(body, dict) and body.get("exception"):
        message = body.get("message") or body.get("errorcode") or "Error en Moodle API"
        raise HTTPException(status_code=502, detail=f"Moodle API error: {message}")
    return body


def moodle_get_user_by_field(field: str, value: str) -> dict[str, Any] | None:
    result = moodle_call(
        "core_user_get_users_by_field",
        {
            "field": field,
            "values[0]": value,
        },
    )
    if isinstance(result, list) and result:
        return result[0]
    return None


def build_moodle_user_payload(user: dict[str, Any]) -> dict[str, Any]:
    username = str(user.get("username", "")).strip()
    email = str(user.get("email", "")).strip().lower()
    active = bool(user.get("active", True))

    if not username or not email:
        raise HTTPException(status_code=400, detail=f"Usuario invalido para sync: {user.get('id')}")

    return {
        "username": username,
        "email": email,
        "firstname": username,
        "lastname": "ChurchTools",
        "auth": "manual",
        "suspended": 0 if active else 1,
    }


def sync_one_user(user: dict[str, Any]) -> str:
    moodle_user = build_moodle_user_payload(user)

    existing = moodle_get_user_by_field("email", moodle_user["email"])
    if not existing:
        existing = moodle_get_user_by_field("username", moodle_user["username"])

    if existing:
        moodle_call(
            "core_user_update_users",
            {
                "users[0][id]": existing["id"],
                "users[0][username]": moodle_user["username"],
                "users[0][email]": moodle_user["email"],
                "users[0][firstname]": moodle_user["firstname"],
                "users[0][lastname]": moodle_user["lastname"],
                "users[0][suspended]": moodle_user["suspended"],
            },
        )
        return "updated"

    moodle_call(
        "core_user_create_users",
        {
            "users[0][username]": moodle_user["username"],
            "users[0][password]": MOODLE_DEFAULT_PASSWORD,
            "users[0][email]": moodle_user["email"],
            "users[0][firstname]": moodle_user["firstname"],
            "users[0][lastname]": moodle_user["lastname"],
            "users[0][auth]": moodle_user["auth"],
            "users[0][suspended]": moodle_user["suspended"],
        },
    )
    return "created"


def sync_users() -> dict[str, Any]:
    users = get_security_users()
    created = 0
    updated = 0

    for user in users:
        result = sync_one_user(user)
        if result == "created":
            created += 1
        elif result == "updated":
            updated += 1

    return {
        "total_security_users": len(users),
        "created": created,
        "updated": updated,
    }


@app.on_event("startup")
def run_startup_sync() -> None:
    if not AUTO_SYNC_ON_STARTUP:
        return
    # Best effort sync on startup; failures can be retried with /sync/users
    try:
        sync_users()
    except Exception:
        pass


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "moodle-sync"}


@app.post("/sync/users")
def sync_users_endpoint() -> dict[str, Any]:
    return sync_users()
