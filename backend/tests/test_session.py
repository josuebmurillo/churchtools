"""Renovación de sesión y cuentas desactivadas."""

from datetime import timedelta

from helpers import create_user, login_headers

import app.modules.security.router as security


def test_refresh_returns_a_new_working_token(client):
    user = create_user("sesion")
    headers = login_headers(client, user["username"])
    refreshed = client.post("/api/security/auth/refresh", headers=headers)
    assert refreshed.status_code == 200, refreshed.text
    new_headers = {"Authorization": f"Bearer {refreshed.json()['access_token']}"}
    assert client.get("/api/security/auth/me", headers=new_headers).json()["username"] == user["username"]


def test_expired_or_missing_token_is_not_refreshed(client):
    user = create_user("vencido")
    expired = security.create_access_token({"sub": str(user["id"])}, timedelta(minutes=-1))
    expired_headers = {"Authorization": f"Bearer {expired}"}
    assert client.post("/api/security/auth/refresh", headers=expired_headers).status_code == 401
    assert client.post("/api/security/auth/refresh").status_code == 401


def test_deactivated_account_stops_working_immediately(client):
    user = create_user("desactivada")
    headers = login_headers(client, user["username"])
    with security.SessionLocal() as db:
        db.get(security.UserModel, user["id"]).active = False
        db.commit()
    assert client.get("/api/security/auth/me", headers=headers).status_code == 401
    assert client.post("/api/security/auth/refresh", headers=headers).status_code == 401
    assert client.get("/api/people/people", headers=headers).status_code == 401
