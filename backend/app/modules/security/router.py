import hashlib
import os
import re
import secrets
from datetime import datetime, timedelta
from functools import lru_cache
from typing import Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from passlib.context import CryptContext
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Boolean, Column, Integer, String, func
from sqlalchemy.orm import declarative_base

from app.core.db import DATABASE_URL, SessionLocal, engine
from app.modules.security.login_throttle import login_throttle

router = APIRouter()

MODULE_ROLE_DEFINITIONS = {
    "admin": "Acceso al modulo de administracion",
    "music": "Acceso al modulo de musicos",
    "volunteers": "Acceso al modulo de voluntarios",
    # Músico con permisos de administración: además de lo de un músico, arma el rol mensual.
    "music_admin": "Musicos con permisos de administracion (crea el rol mensual)",
}

MODULE_PERMISSION_DEFINITIONS = {
    "admin:resumen": "Acceso al resumen de administracion",
    "admin:usuarios": "Acceso al modulo de usuarios",
    "admin:ministerios": "Acceso al modulo de ministerios",
    "admin:voluntarios": "Acceso al modulo de voluntarios",
    "admin:seguimiento": "Acceso al modulo de seguimiento",
    "admin:consejerias": "Acceso al modulo de consejerias",
    "admin:calendario": "Acceso al modulo de calendario",
    "admin:metricas": "Acceso al modulo de metricas",
    "admin:mapa": "Acceso al modulo de mapa",
    "admin:proveedores": "Acceso al modulo de proveedores",
    "admin:personas": "Crear, editar y borrar personas y grupos",
    "admin:comunicados": "Publicar anuncios y notificaciones",
    "music:general": "Acceso al modulo general de musica",
    "music:ensayo": "Acceso al modulo de ensayo",
    "music:setlist": "Acceso al modulo de setlist",
    "music:canciones": "Acceso al modulo de canciones",
    "music:disponibilidad": "Marcar los dias no disponibles",
    "music:rol": "Crear el rol mensual de musicos",
    "volunteers:eventos": "Acceso al modulo de eventos de voluntarios",
    "volunteers:turnos": "Acceso al modulo de turnos",
    "volunteers:asignaciones": "Acceso al modulo de asignaciones",
}

# Permisos que trae cada rol al crearse. Se asignan una sola vez, si el rol no tiene ninguno;
# después se cambian en Usuarios sin que el arranque los pise.
ROLE_DEFAULT_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "music": ("music:general", "music:ensayo", "music:setlist", "music:disponibilidad"),
    "music_admin": (
        "music:general",
        "music:ensayo",
        "music:setlist",
        "music:canciones",
        "music:disponibilidad",
        "music:rol",
    ),
}

SECRET_KEY = os.getenv("SECURITY_SECRET_KEY") or "change-me"
if SECRET_KEY == "change-me" and not DATABASE_URL.startswith("sqlite"):
    # Con la clave de ejemplo cualquiera podría fabricar una sesión de administrador.
    raise RuntimeError("Define SECURITY_SECRET_KEY antes de arrancar con una base de datos real.")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("SECURITY_TOKEN_EXPIRE_MINUTES", "60"))

pwd_context = CryptContext(schemes=["argon2"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


Base = declarative_base()


class UserModel(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, nullable=True)
    username = Column(String, nullable=False)
    email = Column(String, nullable=False)
    password_hash = Column(String, nullable=False)
    active = Column(Boolean, nullable=False, default=True)


class RoleModel(Base):
    __tablename__ = "roles"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(String, nullable=True)


class PermissionModel(Base):
    __tablename__ = "permissions"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(String, nullable=True)


class UserRoleModel(Base):
    __tablename__ = "user_roles"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, nullable=False, index=True)
    role_id = Column(Integer, nullable=False)


class RolePermissionModel(Base):
    __tablename__ = "role_permissions"
    id = Column(Integer, primary_key=True, index=True)
    role_id = Column(Integer, nullable=False, index=True)
    permission_id = Column(Integer, nullable=False)


class UserPermissionModel(Base):
    __tablename__ = "user_permissions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, nullable=False, index=True)
    permission_id = Column(Integer, nullable=False)


class InvitationModel(Base):
    """Invitación de un solo uso para crear una cuenta. Solo se guarda el hash del código."""

    __tablename__ = "invitations"
    id = Column(Integer, primary_key=True, index=True)
    code_hash = Column(String, nullable=False, unique=True, index=True)
    email = Column(String, nullable=True)
    role_ids = Column(String, nullable=False, default="")
    permission_ids = Column(String, nullable=False, default="")
    created_by_user_id = Column(Integer, nullable=True)
    created_at = Column(String, nullable=False)
    expires_at = Column(String, nullable=False)
    used_at = Column(String, nullable=True)
    used_by_user_id = Column(Integer, nullable=True)
    revoked = Column(Boolean, nullable=False, default=False)


def init_db():
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        role_map: dict[str, RoleModel] = {}
        for role_name, description in MODULE_ROLE_DEFINITIONS.items():
            role = db.query(RoleModel).filter(func.lower(RoleModel.name) == role_name).first()
            if not role:
                role = RoleModel(name=role_name, description=description)
                db.add(role)
                db.commit()
                db.refresh(role)
            role_map[role_name] = role

        permission_map: dict[str, PermissionModel] = {}
        for permission_name, description in MODULE_PERMISSION_DEFINITIONS.items():
            permission = (
                db.query(PermissionModel).filter(func.lower(PermissionModel.name) == permission_name).first()
            )
            if not permission:
                permission = PermissionModel(name=permission_name, description=description)
                db.add(permission)
                db.commit()
                db.refresh(permission)
            permission_map[permission_name] = permission

        for role_name, defaults in ROLE_DEFAULT_PERMISSIONS.items():
            role = role_map[role_name]
            if not db.query(RolePermissionModel).filter_by(role_id=role.id).first():
                db.add_all(
                    RolePermissionModel(role_id=role.id, permission_id=permission_map[name].id)
                    for name in defaults
                )
                db.commit()

        # La cuenta principal recibe los permisos nuevos que traiga cada versión. Solo cuenta si ya es
        # administradora: llamarse "admin" no da permisos (la primera cuenta los recibe al crearse).
        bootstrap_admin = (
            db.query(UserModel)
            .join(UserRoleModel, UserRoleModel.user_id == UserModel.id)
            .filter(UserRoleModel.role_id == role_map["admin"].id)
            .filter(
                (func.lower(UserModel.email) == "admin@iglesia.com")
                | (func.lower(UserModel.username) == "admin")
            )
            .order_by(UserModel.id)
            .first()
        )
        if bootstrap_admin:
            bootstrap_role_ids = [role_map["admin"].id, role_map["music"].id]
            existing_bootstrap_roles = {
                role_link.role_id
                for role_link in db.query(UserRoleModel).filter_by(user_id=bootstrap_admin.id).all()
            }
            missing_bootstrap_roles = [
                role_id for role_id in bootstrap_role_ids if role_id not in existing_bootstrap_roles
            ]
            if missing_bootstrap_roles:
                db.add_all(
                    UserRoleModel(user_id=bootstrap_admin.id, role_id=role_id)
                    for role_id in missing_bootstrap_roles
                )
                db.commit()
            current_permission_ids = {
                link.permission_id
                for link in db.query(UserPermissionModel).filter_by(user_id=bootstrap_admin.id).all()
            }
            missing_permission_ids = [
                permission.id
                for permission in permission_map.values()
                if permission.id not in current_permission_ids
            ]
            if missing_permission_ids:
                db.add_all(
                    UserPermissionModel(user_id=bootstrap_admin.id, permission_id=permission_id)
                    for permission_id in missing_permission_ids
                )
                db.commit()


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


@lru_cache(maxsize=1)
def _dummy_hash() -> str:
    return hash_password(secrets.token_urlsafe(16))


MIN_PASSWORD_LENGTH = 8


def validate_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"La contraseña debe tener al menos {MIN_PASSWORD_LENGTH} caracteres.",
        )


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def _find_user(db, column, value: str) -> Optional[UserModel]:
    """Sin distinguir mayúsculas; si hubiera dos cuentas parecidas, gana la escrita igual."""
    rows = (
        db.query(UserModel).filter(func.lower(column) == value.strip().lower()).order_by(UserModel.id).all()
    )
    return next((row for row in rows if getattr(row, column.key) == value.strip()), rows[0] if rows else None)


def get_user_by_username(db, username: str) -> Optional[UserModel]:
    return _find_user(db, UserModel.username, username)


def get_user_by_email(db, email: str) -> Optional[UserModel]:
    return _find_user(db, UserModel.email, email)


# Nombres que alguien podría usar para hacerse pasar por la administración.
RESERVED_USERNAMES = frozenset({"admin", "administrador", "administracion", "administración", "root"})
RESERVED_EMAILS = frozenset({"admin@iglesia.com"})


def clean_username(username: str, email: str) -> str:
    """El usuario no puede parecer el correo de otra persona: también se entra con el correo."""
    name = username.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Escribe un nombre de usuario.")
    if "@" in name and name.lower() != email.strip().lower():
        raise HTTPException(
            status_code=400, detail="El nombre de usuario no puede ser un correo distinto al tuyo."
        )
    return name


def person_id_for_email(db, email: str) -> Optional[int]:
    """Ficha con ese correo exacto, si es una sola y ninguna cuenta la usa.

    Solo se llama con correos que escribió un administrador. El que escribe quien se registra no
    prueba que la ficha sea suya.
    """
    from app.modules.people.router import PersonModel

    rows = db.query(PersonModel.id).filter(func.lower(PersonModel.email) == email.strip().lower()).all()
    if len(rows) != 1:
        return None
    person_id = rows[0][0]
    taken = db.query(UserModel.id).filter(UserModel.person_id == person_id).first()
    return None if taken else person_id


def validate_person_link(db, person_id: Optional[int], user_id: Optional[int] = None) -> None:
    from app.modules.people.router import PersonModel

    if person_id is None:
        return
    if not db.get(PersonModel, person_id):
        raise HTTPException(status_code=404, detail="Esa ficha de persona no existe.")
    owner = db.query(UserModel).filter(UserModel.person_id == person_id).first()
    if owner and owner.id != user_id:
        raise HTTPException(
            status_code=409, detail=f"Esa ficha ya está vinculada a la cuenta {owner.username}."
        )


def ensure_another_admin(db, user_id: int) -> None:
    """Impide dejar la plataforma sin ninguna cuenta de administración activa."""
    other = (
        db.query(UserModel.id)
        .join(UserRoleModel, UserRoleModel.user_id == UserModel.id)
        .join(RoleModel, RoleModel.id == UserRoleModel.role_id)
        .filter(func.lower(RoleModel.name) == "admin", UserModel.active.is_(True), UserModel.id != user_id)
        .first()
    )
    if not other:
        raise HTTPException(
            status_code=409,
            detail="Es la única cuenta de administración activa. Da ese acceso a otra persona primero.",
        )


def get_current_user(token: str = Depends(oauth2_scheme)) -> UserModel:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="La sesión no es válida. Vuelve a entrar.")
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="La sesión no es válida. Vuelve a entrar.") from exc
    with SessionLocal() as db:
        user = db.get(UserModel, int(user_id))
        if not user:
            raise HTTPException(status_code=401, detail="Esa cuenta no existe.")
        if not user.active:
            # Una cuenta desactivada deja de funcionar ya, no cuando vence su token.
            raise HTTPException(
                status_code=401, detail="Tu cuenta está desactivada. Habla con un administrador."
            )
        return user


def is_admin_user(db, user_id: int) -> bool:
    return (
        db.query(UserRoleModel)
        .join(RoleModel, UserRoleModel.role_id == RoleModel.id)
        .filter(UserRoleModel.user_id == user_id)
        .filter(func.lower(RoleModel.name) == "admin")
        .first()
        is not None
    )


def get_admin_user(current_user: UserModel = Depends(get_current_user)) -> UserModel:
    with SessionLocal() as db:
        if not is_admin_user(db, current_user.id):
            raise HTTPException(status_code=403, detail="Solo un administrador puede hacer esto.")
    return current_user


def get_user_roles(db, user_id: int) -> list[RoleModel]:
    return (
        db.query(RoleModel)
        .join(UserRoleModel, UserRoleModel.role_id == RoleModel.id)
        .filter(UserRoleModel.user_id == user_id)
        .order_by(RoleModel.name.asc())
        .all()
    )


def get_role_permissions(db, role_id: int) -> list[PermissionModel]:
    return (
        db.query(PermissionModel)
        .join(RolePermissionModel, RolePermissionModel.permission_id == PermissionModel.id)
        .filter(RolePermissionModel.role_id == role_id)
        .order_by(PermissionModel.name.asc())
        .all()
    )


def validate_role_ids(db, role_ids: list[int]) -> list[int]:
    unique_role_ids = list(dict.fromkeys(role_ids))
    if not unique_role_ids:
        return []
    roles = db.query(RoleModel).filter(RoleModel.id.in_(unique_role_ids)).all()
    found_ids = {role.id for role in roles}
    missing_role_ids = [role_id for role_id in unique_role_ids if role_id not in found_ids]
    if missing_role_ids:
        raise HTTPException(status_code=404, detail="Uno o más roles no existen.")
    return unique_role_ids


def sync_user_roles(db, user_id: int, role_ids: list[int]) -> None:
    unique_role_ids = validate_role_ids(db, role_ids)
    db.query(UserRoleModel).filter(UserRoleModel.user_id == user_id).delete()
    if unique_role_ids:
        db.add_all(UserRoleModel(user_id=user_id, role_id=role_id) for role_id in unique_role_ids)


def validate_permission_ids(db, permission_ids: list[int]) -> list[int]:
    unique_permission_ids = list(dict.fromkeys(permission_ids))
    if not unique_permission_ids:
        return []
    permissions = db.query(PermissionModel).filter(PermissionModel.id.in_(unique_permission_ids)).all()
    found_ids = {permission.id for permission in permissions}
    missing_permission_ids = [
        permission_id for permission_id in unique_permission_ids if permission_id not in found_ids
    ]
    if missing_permission_ids:
        raise HTTPException(status_code=404, detail="Uno o más permisos no existen.")
    return unique_permission_ids


def sync_user_permissions(db, user_id: int, permission_ids: list[int]) -> None:
    unique_permission_ids = validate_permission_ids(db, permission_ids)
    db.query(UserPermissionModel).filter(UserPermissionModel.user_id == user_id).delete()
    if unique_permission_ids:
        db.add_all(
            UserPermissionModel(user_id=user_id, permission_id=permission_id)
            for permission_id in unique_permission_ids
        )


def build_user_public(db, user: UserModel) -> dict:
    roles = get_user_roles(db, user.id)
    direct_permissions = (
        db.query(PermissionModel)
        .join(UserPermissionModel, UserPermissionModel.permission_id == PermissionModel.id)
        .filter(UserPermissionModel.user_id == user.id)
        .order_by(PermissionModel.name.asc())
        .all()
    )
    role_permissions: list[PermissionModel] = []
    if roles:
        role_ids = [role.id for role in roles]
        role_permissions = (
            db.query(PermissionModel)
            .join(RolePermissionModel, RolePermissionModel.permission_id == PermissionModel.id)
            .filter(RolePermissionModel.role_id.in_(role_ids))
            .order_by(PermissionModel.name.asc())
            .all()
        )
    permissions_by_id: dict[int, PermissionModel] = {
        permission.id: permission for permission in direct_permissions
    }
    for permission in role_permissions:
        permissions_by_id.setdefault(permission.id, permission)
    return {
        "id": user.id,
        "person_id": user.person_id,
        "username": user.username,
        "email": user.email,
        "active": user.active,
        "roles": roles,
        "permissions": list(
            sorted(permissions_by_id.values(), key=lambda permission: permission.name.lower())
        ),
    }


def build_users_public(db, users: list[UserModel]) -> list[dict]:
    """Lo mismo que ``build_user_public`` para una lista, con un número fijo de consultas."""
    roles = {role.id: role for role in db.query(RoleModel).all()}
    permissions = {permission.id: permission for permission in db.query(PermissionModel).all()}
    role_permissions: dict[int, set[int]] = {}
    for link in db.query(RolePermissionModel).all():
        role_permissions.setdefault(link.role_id, set()).add(link.permission_id)
    user_ids = [user.id for user in users]
    user_roles: dict[int, set[int]] = {}
    for link in db.query(UserRoleModel).filter(UserRoleModel.user_id.in_(user_ids)).all():
        user_roles.setdefault(link.user_id, set()).add(link.role_id)
    user_permissions: dict[int, set[int]] = {}
    for link in db.query(UserPermissionModel).filter(UserPermissionModel.user_id.in_(user_ids)).all():
        user_permissions.setdefault(link.user_id, set()).add(link.permission_id)

    result = []
    for user in users:
        role_ids = user_roles.get(user.id, set())
        granted = set(user_permissions.get(user.id, set()))
        for role_id in role_ids:
            granted |= role_permissions.get(role_id, set())
        result.append(
            {
                "id": user.id,
                "person_id": user.person_id,
                "username": user.username,
                "email": user.email,
                "active": user.active,
                "roles": sorted((roles[i] for i in role_ids if i in roles), key=lambda r: r.name),
                "permissions": sorted(
                    (permissions[i] for i in granted if i in permissions), key=lambda p: p.name.lower()
                ),
            }
        )
    return result


class UserCreate(BaseModel):
    person_id: Optional[int] = None
    username: str
    email: str
    password: str
    active: bool = True
    role_ids: list[int] = Field(default_factory=list)
    permission_ids: list[int] = Field(default_factory=list)


class UserUpdate(BaseModel):
    person_id: Optional[int] = None
    username: str
    email: str
    password: Optional[str] = None
    active: bool = True
    role_ids: list[int] = Field(default_factory=list)
    permission_ids: list[int] = Field(default_factory=list)


class User(UserCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class UserPublic(BaseModel):
    id: int
    person_id: Optional[int] = None
    username: str
    email: str
    active: bool
    roles: list["Role"] = Field(default_factory=list)
    permissions: list["Permission"] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class LoginRequest(BaseModel):
    identifier: str
    password: str


class RoleCreate(BaseModel):
    name: str
    description: Optional[str] = None


class Role(RoleCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class PermissionCreate(BaseModel):
    name: str
    description: Optional[str] = None


class Permission(PermissionCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


@router.get("/health")
def health():
    return {"status": "ok", "service": "security"}


@router.get("/users", response_model=list[UserPublic])
def list_users(current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        users = db.query(UserModel).order_by(UserModel.username.asc()).all()
        return build_users_public(db, users)


@router.post("/users", response_model=UserPublic)
def create_user(payload: UserCreate, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        if get_user_by_username(db, payload.username) or get_user_by_email(db, payload.email):
            raise HTTPException(status_code=400, detail="Ya existe una cuenta con ese usuario o correo.")
        validate_password(payload.password)
        validate_role_ids(db, payload.role_ids)
        validate_permission_ids(db, payload.permission_ids)
        validate_person_link(db, payload.person_id)
        user = UserModel(
            person_id=payload.person_id or person_id_for_email(db, payload.email),
            username=clean_username(payload.username, payload.email),
            email=payload.email.strip(),
            password_hash=hash_password(payload.password),
            active=payload.active,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        sync_user_roles(db, user.id, payload.role_ids)
        sync_user_permissions(db, user.id, payload.permission_ids)
        db.commit()
        return build_user_public(db, user)


@router.get("/users/{user_id}", response_model=UserPublic)
def get_user(user_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        user = db.get(UserModel, user_id)
        if not user:
            raise HTTPException(status_code=404, detail="Esa cuenta no existe.")
        return build_user_public(db, user)


@router.put("/users/{user_id}", response_model=UserPublic)
def update_user(user_id: int, payload: UserUpdate, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        user = db.get(UserModel, user_id)
        if not user:
            raise HTTPException(status_code=404, detail="Esa cuenta no existe.")
        validate_role_ids(db, payload.role_ids)
        validate_permission_ids(db, payload.permission_ids)
        username = clean_username(payload.username, payload.email)
        validate_person_link(db, payload.person_id, user_id)
        existing_username = (
            db.query(UserModel).filter(func.lower(UserModel.username) == username.lower()).first()
        )
        if existing_username and existing_username.id != user_id:
            raise HTTPException(status_code=400, detail="Ese nombre de usuario ya existe.")
        existing_email = (
            db.query(UserModel).filter(func.lower(UserModel.email) == payload.email.lower()).first()
        )
        if existing_email and existing_email.id != user_id:
            raise HTTPException(status_code=400, detail="Ese correo ya está en uso.")
        if payload.password:
            validate_password(payload.password)
            user.password_hash = hash_password(payload.password)
        if is_admin_user(db, user_id):
            admin_role_ids = {
                role_id for (role_id,) in db.query(RoleModel.id).filter(func.lower(RoleModel.name) == "admin")
            }
            if not payload.active or not admin_role_ids & set(payload.role_ids):
                ensure_another_admin(db, user_id)
        user.person_id = payload.person_id
        user.username = username
        user.email = payload.email.strip()
        user.active = payload.active
        sync_user_roles(db, user_id, payload.role_ids)
        sync_user_permissions(db, user_id, payload.permission_ids)
        db.commit()
        db.refresh(user)
        return build_user_public(db, user)


@router.delete("/users/{user_id}")
def delete_user(user_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        user = db.get(UserModel, user_id)
        if not user:
            raise HTTPException(status_code=404, detail="Esa cuenta no existe.")
        if user_id == current_user.id:
            raise HTTPException(status_code=409, detail="No puedes eliminar tu propia cuenta.")
        if is_admin_user(db, user_id):
            ensure_another_admin(db, user_id)
        db.query(UserRoleModel).filter_by(user_id=user_id).delete()
        db.query(UserPermissionModel).filter_by(user_id=user_id).delete()
        db.delete(user)
        db.commit()
        return {"deleted": True, "id": user_id}


@router.get("/roles")
def list_roles(current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        return db.query(RoleModel).order_by(RoleModel.name.asc()).all()


@router.post("/roles", response_model=Role)
def create_role(payload: RoleCreate, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        role = RoleModel(**payload.dict())
        db.add(role)
        db.commit()
        db.refresh(role)
        return role


@router.get("/roles/{role_id}", response_model=Role)
def get_role(role_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        role = db.get(RoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        return role


@router.put("/roles/{role_id}", response_model=Role)
def update_role(role_id: int, payload: RoleCreate, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        role = db.get(RoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        if role.name.lower() in MODULE_ROLE_DEFINITIONS and payload.name.lower() != role.name.lower():
            raise HTTPException(status_code=409, detail="Ese rol lo usa la plataforma y no cambia de nombre.")
        for key, value in payload.dict().items():
            setattr(role, key, value)
        db.commit()
        db.refresh(role)
        return role


@router.delete("/roles/{role_id}")
def delete_role(role_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        role = db.get(RoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        if role.name.lower() in MODULE_ROLE_DEFINITIONS:
            raise HTTPException(
                status_code=409, detail="Ese rol lo usa la plataforma y no se puede eliminar."
            )
        db.query(UserRoleModel).filter_by(role_id=role_id).delete()
        db.query(RolePermissionModel).filter_by(role_id=role_id).delete()
        db.delete(role)
        db.commit()
        return {"deleted": True, "id": role_id}


@router.get("/permissions")
def list_permissions(current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        return db.query(PermissionModel).order_by(PermissionModel.name.asc()).all()


@router.get("/roles/{role_id}/permissions")
def list_role_permissions(role_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        role = db.get(RoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        return get_role_permissions(db, role_id)


@router.post("/permissions", response_model=Permission)
def create_permission(payload: PermissionCreate, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        permission = PermissionModel(**payload.dict())
        db.add(permission)
        db.commit()
        db.refresh(permission)
        return permission


@router.get("/permissions/{permission_id}", response_model=Permission)
def get_permission(permission_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        permission = db.get(PermissionModel, permission_id)
        if not permission:
            raise HTTPException(status_code=404, detail="Ese permiso no existe.")
        return permission


@router.put("/permissions/{permission_id}", response_model=Permission)
def update_permission(
    permission_id: int, payload: PermissionCreate, current_user: UserModel = Depends(get_admin_user)
):
    with SessionLocal() as db:
        permission = db.get(PermissionModel, permission_id)
        if not permission:
            raise HTTPException(status_code=404, detail="Ese permiso no existe.")
        for key, value in payload.dict().items():
            setattr(permission, key, value)
        db.commit()
        db.refresh(permission)
        return permission


@router.delete("/permissions/{permission_id}")
def delete_permission(permission_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        permission = db.get(PermissionModel, permission_id)
        if not permission:
            raise HTTPException(status_code=404, detail="Ese permiso no existe.")
        db.query(UserPermissionModel).filter_by(permission_id=permission_id).delete()
        db.query(RolePermissionModel).filter_by(permission_id=permission_id).delete()
        db.delete(permission)
        db.commit()
        return {"deleted": True, "id": permission_id}


@router.post("/users/{user_id}/roles/{role_id}")
def add_user_role(user_id: int, role_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        user = db.get(UserModel, user_id)
        role = db.get(RoleModel, role_id)
        if not user or not role:
            raise HTTPException(status_code=404, detail="La cuenta o el rol no existen.")
        existing = db.query(UserRoleModel).filter_by(user_id=user_id, role_id=role_id).first()
        if existing:
            return {"added": True, "user_id": user_id, "role_id": role_id}
        link = UserRoleModel(user_id=user_id, role_id=role_id)
        db.add(link)
        db.commit()
        return {"added": True, "user_id": user_id, "role_id": role_id}


@router.delete("/users/{user_id}/roles/{role_id}")
def remove_user_role(user_id: int, role_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        link = db.query(UserRoleModel).filter_by(user_id=user_id, role_id=role_id).first()
        if link:
            role = db.get(RoleModel, role_id)
            if role and role.name.lower() == "admin":
                ensure_another_admin(db, user_id)
            db.delete(link)
            db.commit()
        return {"deleted": True, "user_id": user_id, "role_id": role_id}


@router.post("/roles/{role_id}/permissions/{permission_id}")
def add_role_permission(role_id: int, permission_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        role = db.get(RoleModel, role_id)
        permission = db.get(PermissionModel, permission_id)
        if not role or not permission:
            raise HTTPException(status_code=404, detail="El rol o el permiso no existen.")
        existing = (
            db.query(RolePermissionModel).filter_by(role_id=role_id, permission_id=permission_id).first()
        )
        if existing:
            return {"added": True, "role_id": role_id, "permission_id": permission_id}
        link = RolePermissionModel(role_id=role_id, permission_id=permission_id)
        db.add(link)
        db.commit()
        return {"added": True, "role_id": role_id, "permission_id": permission_id}


@router.delete("/roles/{role_id}/permissions/{permission_id}")
def remove_role_permission(
    role_id: int, permission_id: int, current_user: UserModel = Depends(get_admin_user)
):
    with SessionLocal() as db:
        link = db.query(RolePermissionModel).filter_by(role_id=role_id, permission_id=permission_id).first()
        if link:
            db.delete(link)
            db.commit()
        return {"deleted": True, "role_id": role_id, "permission_id": permission_id}


# --- Invitaciones -------------------------------------------------------------------------------
# Las cuentas se crean de dos formas: un admin las crea (POST /users) o un admin envía una
# invitación de un solo uso y la persona crea su cuenta con ese código. El registro libre solo
# existe para la primera cuenta de una instalación nueva, que queda como administradora.

INVITATION_DEFAULT_DAYS = 7
INVITATION_MAX_DAYS = 30
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _now() -> datetime:
    return datetime.utcnow()


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.strip().encode()).hexdigest()


def _id_list(raw: str) -> list[int]:
    return [int(item) for item in raw.split(",") if item.strip().isdigit()]


def invitation_status(invitation: InvitationModel) -> str:
    if invitation.revoked:
        return "revocada"
    if invitation.used_at:
        return "usada"
    if invitation.expires_at < _now().isoformat():
        return "vencida"
    return "pendiente"


def build_invitation_public(db, invitation: InvitationModel) -> dict:
    role_ids = _id_list(invitation.role_ids)
    permission_ids = _id_list(invitation.permission_ids)
    roles = db.query(RoleModel).filter(RoleModel.id.in_(role_ids)).all() if role_ids else []
    permissions = (
        db.query(PermissionModel).filter(PermissionModel.id.in_(permission_ids)).all()
        if permission_ids
        else []
    )
    used_by = db.get(UserModel, invitation.used_by_user_id) if invitation.used_by_user_id else None
    return {
        "id": invitation.id,
        "email": invitation.email,
        "roles": [{"id": role.id, "name": role.name} for role in roles],
        "permissions": [{"id": permission.id, "name": permission.name} for permission in permissions],
        "created_at": invitation.created_at,
        "expires_at": invitation.expires_at,
        "used_at": invitation.used_at,
        "used_by": used_by.username if used_by else None,
        "status": invitation_status(invitation),
    }


class InvitationCreate(BaseModel):
    email: Optional[str] = None
    role_ids: list[int] = Field(default_factory=list)
    permission_ids: list[int] = Field(default_factory=list)
    expires_in_days: int = INVITATION_DEFAULT_DAYS


class RegisterRequest(BaseModel):
    username: str
    email: str
    password: str
    person_id: Optional[int] = None
    invitation_code: Optional[str] = None


def find_usable_invitation(db, code: Optional[str]) -> InvitationModel:
    if not code or not code.strip():
        raise HTTPException(status_code=403, detail="Se necesita una invitación para crear una cuenta")
    invitation = db.query(InvitationModel).filter(InvitationModel.code_hash == _hash_code(code)).first()
    if not invitation:
        raise HTTPException(status_code=404, detail="La invitación no existe")
    status = invitation_status(invitation)
    if status != "pendiente":
        raise HTTPException(status_code=410, detail=f"La invitación ya no es válida ({status})")
    return invitation


def has_any_user(db) -> bool:
    return db.query(UserModel.id).first() is not None


@router.post("/invitations")
def create_invitation(payload: InvitationCreate, current_user: UserModel = Depends(get_admin_user)):
    days = max(1, min(payload.expires_in_days, INVITATION_MAX_DAYS))
    email = (payload.email or "").strip().lower() or None
    with SessionLocal() as db:
        if email and get_user_by_email(db, email):
            raise HTTPException(status_code=400, detail="Ya existe una cuenta con ese correo")
        validate_role_ids(db, payload.role_ids)
        validate_permission_ids(db, payload.permission_ids)
        code = secrets.token_urlsafe(18)
        now = _now()
        invitation = InvitationModel(
            code_hash=_hash_code(code),
            email=email,
            role_ids=",".join(str(item) for item in sorted(set(payload.role_ids))),
            permission_ids=",".join(str(item) for item in sorted(set(payload.permission_ids))),
            created_by_user_id=current_user.id,
            created_at=now.isoformat(timespec="seconds"),
            expires_at=(now + timedelta(days=days)).isoformat(timespec="seconds"),
            revoked=False,
        )
        db.add(invitation)
        db.commit()
        db.refresh(invitation)
        # El código se devuelve una sola vez; en la base solo queda su hash.
        return {**build_invitation_public(db, invitation), "code": code}


@router.get("/invitations")
def list_invitations(current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        rows = db.query(InvitationModel).order_by(InvitationModel.id.desc()).all()
        return [build_invitation_public(db, row) for row in rows]


@router.delete("/invitations/{invitation_id}")
def revoke_invitation(invitation_id: int, current_user: UserModel = Depends(get_admin_user)):
    with SessionLocal() as db:
        invitation = db.get(InvitationModel, invitation_id)
        if not invitation:
            raise HTTPException(status_code=404, detail="La invitación no existe")
        if invitation.used_at:
            raise HTTPException(
                status_code=400, detail="La invitación ya se usó; desactiva la cuenta en su lugar"
            )
        invitation.revoked = True
        db.commit()
        return {"revoked": True, "id": invitation_id}


@router.get("/auth/setup-status")
def setup_status():
    """Público: indica si la instalación todavía no tiene ninguna cuenta (primer arranque)."""
    with SessionLocal() as db:
        return {"needs_setup": not has_any_user(db)}


@router.get("/auth/invitations/{code}")
def check_invitation(code: str):
    """Público: valida un código de invitación antes de mostrar el formulario de registro."""
    with SessionLocal() as db:
        invitation = find_usable_invitation(db, code)
        public = build_invitation_public(db, invitation)
        return {
            "email": public["email"],
            "roles": [role["name"] for role in public["roles"]],
            "expires_at": public["expires_at"],
        }


@router.post("/auth/register", response_model=UserPublic)
def register(payload: RegisterRequest):
    with SessionLocal() as db:
        first_account = not has_any_user(db)
        invitation = None if first_account else find_usable_invitation(db, payload.invitation_code)
        email = payload.email.strip()
        if not EMAIL_PATTERN.match(email):
            raise HTTPException(status_code=400, detail="Escribe un correo válido.")
        if invitation and invitation.email and invitation.email != email.lower():
            raise HTTPException(status_code=400, detail="Esta invitación es para otro correo")
        if get_user_by_username(db, payload.username) or get_user_by_email(db, email):
            raise HTTPException(status_code=400, detail="Ya existe una cuenta con ese usuario o correo.")
        username = clean_username(payload.username, email)
        if not first_account and (username.lower() in RESERVED_USERNAMES or email.lower() in RESERVED_EMAILS):
            raise HTTPException(status_code=400, detail="Ese usuario está reservado. Elige otro.")
        validate_password(payload.password)
        user = UserModel(
            # El vínculo con una ficha lo decide un administrador: a mano en Usuarios, o al escribir
            # el correo en la invitación. El correo que teclea quien se registra no cuenta.
            person_id=person_id_for_email(db, email) if invitation and invitation.email else None,
            username=username,
            email=email,
            password_hash=hash_password(payload.password),
            active=True,
        )
        db.add(user)
        db.flush()  # id sin confirmar: si algo falla abajo, no queda una cuenta a medias
        if first_account:
            # Instalación nueva: la primera cuenta administra todo.
            admin_roles = db.query(RoleModel).filter(func.lower(RoleModel.name).in_(["admin", "music"])).all()
            all_permissions = db.query(PermissionModel).all()
            sync_user_roles(db, user.id, [role.id for role in admin_roles])
            sync_user_permissions(db, user.id, [permission.id for permission in all_permissions])
        elif invitation:
            sync_user_roles(db, user.id, _id_list(invitation.role_ids))
            sync_user_permissions(db, user.id, _id_list(invitation.permission_ids))
            # Marcar la invitación solo si sigue libre: dos registros a la vez con el mismo código no
            # pueden crear dos cuentas.
            claimed = (
                db.query(InvitationModel)
                .filter(
                    InvitationModel.id == invitation.id,
                    InvitationModel.used_at.is_(None),
                    InvitationModel.revoked.is_(False),
                )
                .update(
                    {"used_at": _now().isoformat(timespec="seconds"), "used_by_user_id": user.id},
                    synchronize_session=False,
                )
            )
            if claimed != 1:
                db.rollback()
                raise HTTPException(status_code=410, detail="La invitación ya no es válida (usada)")
        db.commit()
        return build_user_public(db, user)


@router.post("/auth/login", response_model=Token)
def login(payload: LoginRequest):
    with SessionLocal() as db:
        identifier = payload.identifier.strip()
        user = get_user_by_username(db, identifier) or get_user_by_email(db, identifier)
        # Con cuenta se cuenta por cuenta: alternar usuario y correo no da más intentos.
        throttle_key = f"id:{user.id}" if user else f"name:{identifier.lower()}"
        wait = login_throttle.seconds_to_wait(throttle_key)
        if wait:
            raise HTTPException(
                status_code=429,
                detail=f"Demasiados intentos. Espera {wait} segundos y vuelve a probar.",
                headers={"Retry-After": str(wait)},
            )
        # Se verifica siempre una contraseña: la demora no revela si la cuenta existe.
        valid = verify_password(payload.password, user.password_hash if user else _dummy_hash())
        if not user or not valid:
            login_throttle.failed(throttle_key)
            raise HTTPException(status_code=401, detail="Correo/usuario o contraseña incorrectos.")
        login_throttle.succeeded(throttle_key)
        if not user.active:
            raise HTTPException(
                status_code=403, detail="Tu cuenta está desactivada. Habla con un administrador."
            )
        token = create_access_token({"sub": str(user.id)})
        return Token(access_token=token)


@router.post("/auth/refresh", response_model=Token)
def refresh_token(current_user: UserModel = Depends(get_current_user)):
    """Entrega un token nuevo a quien tiene uno vigente. El frontend lo pide mientras la persona usa
    la app, así la sesión no se corta en medio de un ensayo. Un token vencido no se renueva."""
    return Token(access_token=create_access_token({"sub": str(current_user.id)}))


@router.get("/auth/me", response_model=UserPublic)
def me(current_user: UserModel = Depends(get_current_user)):
    with SessionLocal() as db:
        user = db.get(UserModel, current_user.id)
        return build_user_public(db, user)


def permission_names_from_authorization(authorization: str) -> set[str]:
    """Devuelve los permisos (en minúsculas) del usuario autenticado por el encabezado Bearer.

    Lo usa el guardia de permisos del monolito; reproduce la validación de ``get_current_user``.
    """
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Inicia sesión para continuar.")
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="Inicia sesión para continuar.") from exc
    if not user_id:
        raise HTTPException(status_code=401, detail="Inicia sesión para continuar.")
    with SessionLocal() as db:
        user = db.get(UserModel, int(user_id))
        if not user or not user.active:
            raise HTTPException(status_code=401, detail="Inicia sesión para continuar.")
        # Una sola consulta: esto corre en cada petición protegida.
        direct = db.query(UserPermissionModel.permission_id).filter_by(user_id=user.id)
        by_role = (
            db.query(RolePermissionModel.permission_id)
            .join(UserRoleModel, UserRoleModel.role_id == RolePermissionModel.role_id)
            .filter(UserRoleModel.user_id == user.id)
        )
        rows = db.query(PermissionModel.name).filter(
            PermissionModel.id.in_(direct) | PermissionModel.id.in_(by_role)
        )
        return {name.strip().lower() for (name,) in rows if name}
