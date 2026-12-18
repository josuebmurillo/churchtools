"""Ayudas comunes de las pruebas.

El registro público ya no existe (solo por invitación o creado por un admin), así que las pruebas
crean sus usuarios directamente en la base y luego inician sesión por la API.
"""

import uuid

from sqlalchemy import func

from app.modules.security.router import (
    PermissionModel,
    RoleModel,
    SessionLocal,
    UserModel,
    UserPermissionModel,
    UserRoleModel,
    hash_password,
)

PASSWORD = "clave-segura-123"


def create_user(
    prefix: str = "prueba", permissions: tuple[str, ...] = (), roles: tuple[str, ...] = ()
) -> dict:
    username = f"{prefix}_{uuid.uuid4().hex[:8]}"
    with SessionLocal() as db:
        user = UserModel(
            username=username,
            email=f"{username}@example.org",
            password_hash=hash_password(PASSWORD),
            active=True,
        )
        db.add(user)
        db.flush()
        for name in permissions:
            permission = db.query(PermissionModel).filter(func.lower(PermissionModel.name) == name).first()
            if permission is None:
                permission = PermissionModel(name=name, description="prueba")
                db.add(permission)
                db.flush()
            db.add(UserPermissionModel(user_id=user.id, permission_id=permission.id))
        for name in roles:
            role = db.query(RoleModel).filter(func.lower(RoleModel.name) == name).one()
            db.add(UserRoleModel(user_id=user.id, role_id=role.id))
        db.commit()
        return {"id": user.id, "username": username, "email": user.email}


def login_headers(client, identifier: str, password: str = PASSWORD) -> dict[str, str]:
    response = client.post("/api/security/auth/login", json={"identifier": identifier, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def user_headers(
    client, prefix: str = "prueba", *permissions: str, roles: tuple[str, ...] = ()
) -> dict[str, str]:
    user = create_user(prefix, tuple(permissions), roles)
    return login_headers(client, user["username"])
