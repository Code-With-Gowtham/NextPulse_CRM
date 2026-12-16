from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select

from app.api.deps import CurrentTenantUser, Database
from app.api.helpers import get_active_workspace_member, require_sales_role
from app.core.audit import record_event
from app.models import Activity, Customer, Deal, Lead, User
from app.schemas import ActivityCreate, ActivityRead, ActivityUpdate

router = APIRouter(prefix="/activities", tags=["activities"])
ENTITY_MODELS = {"customer": Customer, "lead": Lead, "deal": Deal}


def ensure_entity_access(db: Database, current: CurrentTenantUser, entity_type: str, entity_id: str) -> None:
    if entity_type not in ENTITY_MODELS:
        raise HTTPException(status_code=422, detail="Unsupported activity record type.")
    if entity_type != "customer":
        require_sales_role(current.membership.role, entity_type)
    entity = db.scalar(
        select(ENTITY_MODELS[entity_type].id).where(
            ENTITY_MODELS[entity_type].id == entity_id,
            ENTITY_MODELS[entity_type].organization_id == current.organization.id,
        )
    )
    if entity is None:
        raise HTTPException(status_code=404, detail=f"{entity_type.title()} not found.")


def activity_read(db: Database, activity: Activity) -> ActivityRead:
    owner = db.get(User, activity.owner_id) if activity.owner_id else None
    creator = db.get(User, activity.created_by_id) if activity.created_by_id else None
    return ActivityRead(
        id=activity.id,
        entity_type=activity.entity_type,
        entity_id=activity.entity_id,
        kind=activity.kind,
        title=activity.title,
        body=activity.body,
        due_at=activity.due_at,
        completed=activity.completed,
        owner_id=activity.owner_id,
        owner_name=owner.name if owner else None,
        created_by_id=activity.created_by_id,
        created_by_name=creator.name if creator else None,
        created_at=activity.created_at,
    )


@router.get("", response_model=list[ActivityRead])
def list_activities(
    current: CurrentTenantUser,
    db: Database,
    entity_type: str | None = Query(default=None, pattern="^(customer|lead|deal)$"),
    entity_id: str | None = None,
    limit: int = Query(default=100, ge=1, le=200),
) -> list[ActivityRead]:
    if bool(entity_type) != bool(entity_id):
        raise HTTPException(status_code=422, detail="Provide both entity_type and entity_id to filter activities.")
    statement = (
        select(Activity)
        .where(Activity.organization_id == current.organization.id)
        .order_by(Activity.created_at.desc())
        .limit(limit)
    )
    if entity_type and entity_id:
        ensure_entity_access(db, current, entity_type, entity_id)
        statement = statement.where(Activity.entity_type == entity_type, Activity.entity_id == entity_id)
    elif entity_type:
        if entity_type != "customer":
            require_sales_role(current.membership.role, entity_type)
        statement = statement.where(Activity.entity_type == entity_type)
    elif current.membership.role == "support":
        statement = statement.where(Activity.entity_type == "customer")

    return [activity_read(db, activity) for activity in db.scalars(statement)]


@router.post("", response_model=ActivityRead, status_code=status.HTTP_201_CREATED)
def create_activity(payload: ActivityCreate, current: CurrentTenantUser, db: Database) -> ActivityRead:
    ensure_entity_access(db, current, payload.entity_type, payload.entity_id)
    owner = get_active_workspace_member(db, current.organization.id, payload.owner_id)
    activity = Activity(
        organization_id=current.organization.id,
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        kind=payload.kind,
        title=payload.title,
        body=payload.body,
        due_at=payload.due_at,
        owner_id=owner.id if owner else None,
        created_by_id=current.user.id,
    )
    db.add(activity)
    db.flush()
    record_event(db, current, "created", "activity", activity.id, {"entityType": payload.entity_type})
    db.commit()
    db.refresh(activity)
    return activity_read(db, activity)


@router.patch("/{activity_id}", response_model=ActivityRead)
def update_activity(
    activity_id: str,
    payload: ActivityUpdate,
    current: CurrentTenantUser,
    db: Database,
) -> ActivityRead:
    activity = db.scalar(
        select(Activity).where(
            Activity.id == activity_id,
            Activity.organization_id == current.organization.id,
        )
    )
    if activity is None:
        raise HTTPException(status_code=404, detail="Activity not found.")
    ensure_entity_access(db, current, activity.entity_type, activity.entity_id)
    changes = payload.model_dump(exclude_unset=True, by_alias=False)
    if "owner_id" in changes:
        owner = get_active_workspace_member(db, current.organization.id, changes["owner_id"])
        changes["owner_id"] = owner.id if owner else None
    for key, value in changes.items():
        setattr(activity, key, value)
    record_event(db, current, "updated", "activity", activity.id, {"fields": sorted(changes)})
    db.commit()
    db.refresh(activity)
    return activity_read(db, activity)


@router.delete("/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity(activity_id: str, current: CurrentTenantUser, db: Database) -> Response:
    activity = db.scalar(
        select(Activity).where(
            Activity.id == activity_id,
            Activity.organization_id == current.organization.id,
        )
    )
    if activity is None:
        raise HTTPException(status_code=404, detail="Activity not found.")
    ensure_entity_access(db, current, activity.entity_type, activity.entity_id)
    record_event(db, current, "deleted", "activity", activity.id, {"title": activity.title})
    db.delete(activity)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
