from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Membership, User

SALES_ROLES = {"admin", "manager", "sales"}


def require_sales_role(role: str, record_type: str) -> None:
    if role not in SALES_ROLES:
        raise HTTPException(status_code=403, detail=f"Your role cannot access {record_type} records.")


def get_active_workspace_member(
    db: Session,
    organization_id: str,
    user_id: str | None,
) -> User | None:
    if user_id is None:
        return None
    member = db.scalar(
        select(User)
        .join(Membership, Membership.user_id == User.id)
        .where(
            User.id == user_id,
            User.active.is_(True),
            Membership.organization_id == organization_id,
            Membership.active.is_(True),
        )
    )
    if member is None:
        raise HTTPException(status_code=422, detail="Owner must be an active member of this workspace.")
    return member
