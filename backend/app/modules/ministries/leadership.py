"""Equipos de una persona y de cuáles es líder.

Una persona puede estar en varios equipos, con un rol distinto en cada uno: líder de uno y
voluntaria en otro. Es líder de un equipo si su rol en ese equipo se llama "Líder" o
"Coordinador" (sin importar tildes ni mayúsculas). Quien está dado de baja ("Inactivo") no cuenta.
"""

import unicodedata
from typing import Optional

from app.modules.ministries.router import MinistryModel, TeamMemberModel, TeamModel, TeamRoleModel

LEADER_ROLE_WORDS = ("lider", "coordinador")
INACTIVE_STATES = frozenset({"inactivo", "inactiva", "baja"})


def plain(text: Optional[str]) -> str:
    decomposed = unicodedata.normalize("NFD", text or "")
    return "".join(char for char in decomposed if unicodedata.category(char) != "Mn").lower().strip()


def is_leader_role(role_name: Optional[str]) -> bool:
    name = plain(role_name)
    return any(word in name for word in LEADER_ROLE_WORDS)


def person_teams(db, person_id: int) -> list[dict]:
    """Equipos de la persona con su rol en cada uno y si lo lidera."""
    rows = (
        db.query(TeamMemberModel, TeamModel, TeamRoleModel, MinistryModel)
        .join(TeamModel, TeamModel.id == TeamMemberModel.team_id)
        .outerjoin(TeamRoleModel, TeamRoleModel.id == TeamMemberModel.role_id)
        .outerjoin(MinistryModel, MinistryModel.id == TeamModel.ministry_id)
        .filter(TeamMemberModel.person_id == person_id)
        .all()
    )
    teams: dict[int, dict] = {}
    for member, team, role, ministry in rows:
        if plain(member.estado) in INACTIVE_STATES:
            continue
        leads = is_leader_role(role.name if role else None)
        current = teams.get(team.id)
        if current and current["leads"]:
            continue
        teams[team.id] = {
            "team_id": team.id,
            "team_name": team.name,
            "ministry_id": team.ministry_id,
            "ministry_name": ministry.name if ministry else None,
            "role": role.name if role else None,
            "leads": leads,
        }
    return sorted(teams.values(), key=lambda item: (not item["leads"], plain(item["team_name"])))


def led_team_ids(db, person_id: Optional[int]) -> set[int]:
    if person_id is None:
        return set()
    return {team["team_id"] for team in person_teams(db, person_id) if team["leads"]}
