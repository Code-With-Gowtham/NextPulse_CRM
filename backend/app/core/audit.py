from sqlalchemy.orm import Session

from app.api.deps import TenantUser
from app.models import AuditEvent


def record_event(
    db: Session,
    current: TenantUser,
    action: str,
    entity_type: str,
    entity_id: str,
    details: dict[str, object] | None = None,
) -> None:
    db.add(
        AuditEvent(
            organization_id=current.organization.id,
            actor_id=current.user.id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details or {},
        )
    )
