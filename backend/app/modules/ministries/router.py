from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, Integer, String, func
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import Name, OptionalIsoDate

router = APIRouter()


Base = declarative_base()


class MinistryModel(Base):
    __tablename__ = "ministries"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(String, nullable=True)
    parent_id = Column(Integer, nullable=True)


class TeamModel(Base):
    __tablename__ = "teams"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    ministry_id = Column(Integer, nullable=True, index=True)
    description = Column(String, nullable=True)


class TeamRoleModel(Base):
    __tablename__ = "team_roles"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    level = Column(Integer, nullable=True)
    ministry_id = Column(Integer, nullable=True, index=True)


class TeamMemberModel(Base):
    __tablename__ = "team_members"
    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, nullable=False, index=True)
    team_id = Column(Integer, nullable=False, index=True)
    role_id = Column(Integer, nullable=True)
    fecha_ingreso = Column(String, nullable=True)
    estado = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)


class MinistryCreate(BaseModel):
    name: Name
    description: Optional[str] = None
    parent_id: Optional[int] = None


class Ministry(MinistryCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class TeamCreate(BaseModel):
    name: Name
    ministry_id: Optional[int] = None
    description: Optional[str] = None


class Team(TeamCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class TeamRoleCreate(BaseModel):
    name: Name
    level: Optional[int] = None
    ministry_id: int


class TeamRole(TeamRoleCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class TeamMemberCreate(BaseModel):
    person_id: int
    team_id: int
    role_id: Optional[int] = None
    fecha_ingreso: OptionalIsoDate = None
    estado: Optional[str] = None


class TeamMember(TeamMemberCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


def get_ministry_delete_preview(db, ministry_id: int) -> dict:
    ministry = db.get(MinistryModel, ministry_id)
    if not ministry:
        raise HTTPException(status_code=404, detail="Ese ministerio no existe.")

    team_ids = [team.id for team in db.query(TeamModel).filter_by(ministry_id=ministry_id).all()]
    role_ids = [role.id for role in db.query(TeamRoleModel).filter_by(ministry_id=ministry_id).all()]

    team_members_count = 0
    if team_ids:
        team_members_count = db.query(TeamMemberModel).filter(TeamMemberModel.team_id.in_(team_ids)).count()

    members_with_roles_count = 0
    if role_ids:
        members_with_roles_count = (
            db.query(TeamMemberModel).filter(TeamMemberModel.role_id.in_(role_ids)).count()
        )

    child_ministries_count = db.query(MinistryModel).filter(MinistryModel.parent_id == ministry_id).count()

    return {
        "ministry_id": ministry_id,
        "ministry_name": ministry.name,
        "teams": len(team_ids),
        "team_roles": len(role_ids),
        "team_members": team_members_count,
        "members_with_role_links": members_with_roles_count,
        "child_ministries": child_ministries_count,
        "requires_cascade": bool(
            team_ids or role_ids or team_members_count or members_with_roles_count or child_ministries_count
        ),
    }


def delete_ministry_cascade(db, ministry: MinistryModel, preview: dict) -> dict:
    ministry_id = ministry.id

    teams = db.query(TeamModel).filter_by(ministry_id=ministry_id).all()
    roles = db.query(TeamRoleModel).filter_by(ministry_id=ministry_id).all()
    team_ids = [team.id for team in teams]
    role_ids = [role.id for role in roles]

    members_unassigned = 0
    if role_ids:
        members_unassigned = db.query(TeamMemberModel).filter(TeamMemberModel.role_id.in_(role_ids)).count()
        db.query(TeamMemberModel).filter(TeamMemberModel.role_id.in_(role_ids)).update(
            {TeamMemberModel.role_id: None},
            synchronize_session=False,
        )

    team_members_deleted = 0
    if team_ids:
        team_members_deleted = db.query(TeamMemberModel).filter(TeamMemberModel.team_id.in_(team_ids)).count()
        db.query(TeamMemberModel).filter(TeamMemberModel.team_id.in_(team_ids)).delete(
            synchronize_session=False
        )

    roles_deleted = 0
    if role_ids:
        roles_deleted = (
            db.query(TeamRoleModel).filter(TeamRoleModel.id.in_(role_ids)).delete(synchronize_session=False)
        )

    teams_deleted = 0
    if team_ids:
        teams_deleted = (
            db.query(TeamModel).filter(TeamModel.id.in_(team_ids)).delete(synchronize_session=False)
        )

    child_ministries_detached = (
        db.query(MinistryModel)
        .filter(MinistryModel.parent_id == ministry_id)
        .update(
            {MinistryModel.parent_id: None},
            synchronize_session=False,
        )
    )

    db.delete(ministry)
    db.commit()

    return {
        "deleted": True,
        "id": ministry_id,
        "cascade": True,
        "summary": {
            "teams_deleted": teams_deleted,
            "team_roles_deleted": roles_deleted,
            "team_members_deleted": team_members_deleted,
            "members_unassigned": members_unassigned,
            "child_ministries_detached": child_ministries_detached,
        },
        "preview": preview,
    }


@router.get("/health")
def health():
    return {"status": "ok", "service": "ministries"}


@router.get("/ministries")
def list_ministries():
    with SessionLocal() as db:
        return db.query(MinistryModel).all()


@router.post("/ministries", response_model=Ministry)
def create_ministry(payload: MinistryCreate):
    with SessionLocal() as db:
        if payload.parent_id:
            parent = db.get(MinistryModel, payload.parent_id)
            if not parent:
                raise HTTPException(status_code=404, detail="El ministerio padre no existe.")
        ministry = MinistryModel(**payload.dict())
        db.add(ministry)
        db.commit()
        db.refresh(ministry)
        return ministry


@router.get("/ministries/{ministry_id}", response_model=Ministry)
def get_ministry(ministry_id: int):
    with SessionLocal() as db:
        ministry = db.get(MinistryModel, ministry_id)
        if not ministry:
            raise HTTPException(status_code=404, detail="Ese ministerio no existe.")
        return ministry


@router.put("/ministries/{ministry_id}", response_model=Ministry)
def update_ministry(ministry_id: int, payload: MinistryCreate):
    with SessionLocal() as db:
        ministry = db.get(MinistryModel, ministry_id)
        if not ministry:
            raise HTTPException(status_code=404, detail="Ese ministerio no existe.")
        if payload.parent_id:
            if payload.parent_id == ministry_id:
                raise HTTPException(status_code=400, detail="Un ministerio no puede ser su propio padre.")
            parent = db.get(MinistryModel, payload.parent_id)
            if not parent:
                raise HTTPException(status_code=404, detail="El ministerio padre no existe.")
        for key, value in payload.dict().items():
            setattr(ministry, key, value)
        db.commit()
        db.refresh(ministry)
        return ministry


@router.delete("/ministries/{ministry_id}")
def delete_ministry(ministry_id: int, cascade: bool = Query(default=False)):
    with SessionLocal() as db:
        ministry = db.get(MinistryModel, ministry_id)
        if not ministry:
            raise HTTPException(status_code=404, detail="Ese ministerio no existe.")

        preview = get_ministry_delete_preview(db, ministry_id)
        if preview["requires_cascade"] and not cascade:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": "Ministry has related records",
                    "preview": preview,
                },
            )

        if cascade:
            return delete_ministry_cascade(db, ministry, preview)

        db.delete(ministry)
        db.commit()
        return {"deleted": True, "id": ministry_id, "cascade": False}


@router.get("/ministries/{ministry_id}/delete-preview")
def ministry_delete_preview(ministry_id: int):
    with SessionLocal() as db:
        return get_ministry_delete_preview(db, ministry_id)


@router.get("/teams")
def list_teams():
    with SessionLocal() as db:
        return db.query(TeamModel).all()


@router.post("/teams", response_model=Team)
def create_team(payload: TeamCreate):
    with SessionLocal() as db:
        if payload.ministry_id:
            ministry = db.get(MinistryModel, payload.ministry_id)
            if not ministry:
                raise HTTPException(status_code=404, detail="Ese ministerio no existe.")
        team = TeamModel(**payload.dict())
        db.add(team)
        db.commit()
        db.refresh(team)
        return team


@router.get("/teams/{team_id}", response_model=Team)
def get_team(team_id: int):
    with SessionLocal() as db:
        team = db.get(TeamModel, team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Ese equipo no existe.")
        return team


@router.put("/teams/{team_id}", response_model=Team)
def update_team(team_id: int, payload: TeamCreate):
    with SessionLocal() as db:
        team = db.get(TeamModel, team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Ese equipo no existe.")
        if payload.ministry_id:
            ministry = db.get(MinistryModel, payload.ministry_id)
            if not ministry:
                raise HTTPException(status_code=404, detail="Ese ministerio no existe.")
        for key, value in payload.dict().items():
            setattr(team, key, value)
        db.commit()
        db.refresh(team)
        return team


@router.delete("/teams/{team_id}")
def delete_team(team_id: int):
    with SessionLocal() as db:
        team = db.get(TeamModel, team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Ese equipo no existe.")
        member = db.query(TeamMemberModel).filter_by(team_id=team_id).first()
        if member:
            raise HTTPException(status_code=400, detail="El equipo tiene integrantes; quítalos primero.")
        db.delete(team)
        db.commit()
        return {"deleted": True, "id": team_id}


@router.get("/team-roles")
def list_team_roles():
    with SessionLocal() as db:
        return db.query(TeamRoleModel).all()


@router.post("/team-roles", response_model=TeamRole)
def create_team_role(payload: TeamRoleCreate):
    with SessionLocal() as db:
        ministry = db.get(MinistryModel, payload.ministry_id)
        if not ministry:
            raise HTTPException(status_code=404, detail="Ese ministerio no existe.")
        existing = (
            db.query(TeamRoleModel)
            .filter(func.lower(TeamRoleModel.name) == payload.name.lower())
            .filter(TeamRoleModel.ministry_id == payload.ministry_id)
            .first()
        )
        if existing:
            raise HTTPException(status_code=400, detail="Ya existe un rol con ese nombre.")
        role = TeamRoleModel(**payload.dict())
        db.add(role)
        db.commit()
        db.refresh(role)
        return role


@router.get("/team-roles/{role_id}", response_model=TeamRole)
def get_team_role(role_id: int):
    with SessionLocal() as db:
        role = db.get(TeamRoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        return role


@router.put("/team-roles/{role_id}", response_model=TeamRole)
def update_team_role(role_id: int, payload: TeamRoleCreate):
    with SessionLocal() as db:
        role = db.get(TeamRoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        ministry = db.get(MinistryModel, payload.ministry_id)
        if not ministry:
            raise HTTPException(status_code=404, detail="Ese ministerio no existe.")
        existing = (
            db.query(TeamRoleModel)
            .filter(func.lower(TeamRoleModel.name) == payload.name.lower())
            .filter(TeamRoleModel.ministry_id == payload.ministry_id)
            .first()
        )
        if existing and existing.id != role_id:
            raise HTTPException(status_code=400, detail="Ya existe un rol con ese nombre.")
        for key, value in payload.dict().items():
            setattr(role, key, value)
        db.commit()
        db.refresh(role)
        return role


@router.delete("/team-roles/{role_id}")
def delete_team_role(role_id: int):
    with SessionLocal() as db:
        role = db.get(TeamRoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")

        members_with_role = db.query(TeamMemberModel).filter_by(role_id=role_id).all()
        for member in members_with_role:
            member.role_id = None

        db.delete(role)
        db.commit()
        return {
            "deleted": True,
            "id": role_id,
            "unassigned_members": len(members_with_role),
        }


@router.get("/team-members")
def list_team_members():
    with SessionLocal() as db:
        return db.query(TeamMemberModel).all()


def _require_person(person_id: int) -> None:
    """La persona tiene que existir antes de sumarla a un equipo."""
    from app.modules.people import router as people

    with SessionLocal() as db:
        if not db.get(people.PersonModel, person_id):
            raise HTTPException(status_code=404, detail="Esa persona no existe.")


@router.post("/team-members", response_model=TeamMember)
def create_team_member(payload: TeamMemberCreate):
    _require_person(payload.person_id)
    with SessionLocal() as db:
        team = db.get(TeamModel, payload.team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Ese equipo no existe.")
        if payload.role_id:
            role = db.get(TeamRoleModel, payload.role_id)
            if not role:
                raise HTTPException(status_code=404, detail="Ese rol no existe.")
            if role.ministry_id and team.ministry_id and role.ministry_id != team.ministry_id:
                raise HTTPException(status_code=400, detail="Ese rol es de otro ministerio.")
        existing = (
            db.query(TeamMemberModel).filter_by(team_id=payload.team_id, person_id=payload.person_id).first()
        )
        if existing:
            raise HTTPException(status_code=400, detail="Esa persona ya está en el equipo.")
        member = TeamMemberModel(**payload.dict())
        db.add(member)
        db.commit()
        db.refresh(member)
        return member


@router.get("/team-members/{member_id}", response_model=TeamMember)
def get_team_member(member_id: int):
    with SessionLocal() as db:
        member = db.get(TeamMemberModel, member_id)
        if not member:
            raise HTTPException(status_code=404, detail="Esa persona no está en el equipo.")
        return member


@router.put("/team-members/{member_id}", response_model=TeamMember)
def update_team_member(member_id: int, payload: TeamMemberCreate):
    _require_person(payload.person_id)
    with SessionLocal() as db:
        member = db.get(TeamMemberModel, member_id)
        if not member:
            raise HTTPException(status_code=404, detail="Esa persona no está en el equipo.")
        team = db.get(TeamModel, payload.team_id)
        if not team:
            raise HTTPException(status_code=404, detail="Ese equipo no existe.")
        if payload.role_id:
            role = db.get(TeamRoleModel, payload.role_id)
            if not role:
                raise HTTPException(status_code=404, detail="Ese rol no existe.")
            if role.ministry_id and team.ministry_id and role.ministry_id != team.ministry_id:
                raise HTTPException(status_code=400, detail="Ese rol es de otro ministerio.")
        existing = (
            db.query(TeamMemberModel).filter_by(team_id=payload.team_id, person_id=payload.person_id).first()
        )
        if existing and existing.id != member_id:
            raise HTTPException(status_code=400, detail="Esa persona ya está en el equipo.")
        for key, value in payload.dict().items():
            setattr(member, key, value)
        db.commit()
        db.refresh(member)
        return member


@router.delete("/team-members/{member_id}")
def delete_team_member(member_id: int):
    with SessionLocal() as db:
        member = db.get(TeamMemberModel, member_id)
        if not member:
            raise HTTPException(status_code=404, detail="Esa persona no está en el equipo.")
        db.delete(member)
        db.commit()
        return {"deleted": True, "id": member_id}
