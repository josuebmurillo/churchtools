"""Control de acceso por módulo.

Las reglas reproducen el comportamiento del antiguo gateway: cada prefijo de ruta
de un módulo puede exigir un permiso concreto. La ruta se evalúa relativa al módulo
(por ejemplo ``/songs/3`` para ``/api/music/songs/3``).
"""

from fastapi import Header, HTTPException, Request

PROTECTED_MODULE_PERMISSIONS: dict[str, dict[str, str]] = {
    "ministries": {"*": "admin:ministerios"},
    "calendar": {"*": "admin:calendario"},
    "consejeria": {"*": "admin:consejerias"},
    "reports": {"*": "admin:metricas"},
    "vendors": {"*": "admin:proveedores"},
    "events": {"*": "volunteers:eventos"},
    "volunteers": {
        "/volunteer-roles": "volunteers:eventos",
        "/shifts": "volunteers:turnos",
        "/shift-assignments": "volunteers:asignaciones",
    },
    "music": {
        "/songs": "music:canciones",
        "/repertoires": "music:setlist",
        "/repertoire-songs": "music:setlist",
    },
}


def required_permission(module: str, relative_path: str) -> str | None:
    if relative_path == "/health":
        return None
    rules = PROTECTED_MODULE_PERMISSIONS.get(module)
    if not rules:
        return None
    for prefix, permission in rules.items():
        if prefix == "*":
            return permission
        if relative_path == prefix or relative_path.startswith(f"{prefix}/"):
            return permission
    return None


def module_guard(module: str):
    """Dependencia FastAPI que aplica los permisos del módulo a todas sus rutas."""

    def guard(request: Request, authorization: str | None = Header(default=None)) -> None:
        relative_path = request.url.path[len(f"/api/{module}") :] or "/"
        permission = required_permission(module, relative_path)
        if permission is None:
            return
        if not authorization:
            raise HTTPException(status_code=401, detail="Authentication required")
        # Import diferido: el módulo de seguridad depende de core.db, no de este archivo.
        from app.modules.security.router import permission_names_from_authorization

        if permission not in permission_names_from_authorization(authorization):
            raise HTTPException(status_code=403, detail=f"Permission required: {permission}")

    return guard
