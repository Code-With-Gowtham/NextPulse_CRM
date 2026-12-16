from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import aliased

from app.api.deps import CurrentTenantUser, Database
from app.models import AuditEvent, User
from app.schemas import AuditEventRead

router = APIRouter(prefix="/audit-events", tags=["audit"])


@router.get("", response_model=list[AuditEventRead])
def list_audit_events(
    current: CurrentTenantUser,
    db: Database,
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[AuditEventRead]:
    if current.membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only workspace administrators can view audit history.")
    actor = aliased(User)
    rows = db.execute(
        select(AuditEvent, actor.name)
        .outerjoin(actor, actor.id == AuditEvent.actor_id)
        .where(AuditEvent.organization_id == current.organization.id)
        .order_by(AuditEvent.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return [
        AuditEventRead(
            id=event.id,
            actor_name=actor_name,
            action=event.action,
            entity_type=event.entity_type,
            entity_id=event.entity_id,
            details=event.details,
            created_at=event.created_at,
        )
        for event, actor_name in rows
    ]
