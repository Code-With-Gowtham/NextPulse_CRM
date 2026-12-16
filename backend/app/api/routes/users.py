import hashlib
import secrets
from datetime import timedelta, timezone

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentTenantUser, Database, TenantUser
from app.api.routes.auth import user_read
from app.core.audit import record_event
from app.core.config import settings
from app.core.mailer import EmailDeliveryError, send_workspace_invitation
from app.core.security import create_access_token, hash_password
from app.models import AuditEvent, Invitation, Membership, Organization, User, utc_now
from app.schemas import (
    AssigneeRead,
    AuthResponse,
    InvitationAccept,
    InvitationCreate,
    MembershipUpdate,
    UserCreate,
    UserRead,
)

router = APIRouter(prefix="/users", tags=["users"])


def require_admin(role: str) -> None:
    if role != "admin":
        raise HTTPException(status_code=403, detail="Only workspace administrators can manage users.")


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreate, current: CurrentTenantUser, db: Database) -> UserRead:
    require_admin(current.membership.role)
    email = str(payload.email).lower()
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(name=payload.name, email=email, password_hash=hash_password(payload.password))
    try:
        db.add(user)
        db.flush()
        membership = Membership(
            organization_id=current.organization.id,
            user_id=user.id,
            role=payload.role,
        )
        db.add(membership)
        record_event(db, current, "created", "user", user.id, {"role": payload.role})
        db.commit()
        db.refresh(user)
        db.refresh(membership)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to add this team member.") from None

    return user_read(TenantUser(user=user, membership=membership, organization=current.organization))


@router.get("", response_model=list[UserRead])
def list_users(current: CurrentTenantUser, db: Database) -> list[UserRead]:
    require_admin(current.membership.role)
    rows = db.execute(
        select(User, Membership)
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.organization_id == current.organization.id)
        .order_by(Membership.created_at.asc(), User.name.asc())
    ).all()
    return [
        user_read(TenantUser(user=user, membership=membership, organization=current.organization))
        for user, membership in rows
    ]


@router.get("/directory", response_model=list[AssigneeRead])
def list_assignees(current: CurrentTenantUser, db: Database) -> list[AssigneeRead]:
    rows = db.execute(
        select(User.id, User.name, Membership.role)
        .join(Membership, Membership.user_id == User.id)
        .where(
            Membership.organization_id == current.organization.id,
            Membership.active.is_(True),
            User.active.is_(True),
        )
        .order_by(User.name)
    ).all()
    return [AssigneeRead(id=user_id, name=name, role=role) for user_id, name, role in rows]


@router.post("/invitations", status_code=status.HTTP_202_ACCEPTED)
def create_invitation(
    payload: InvitationCreate,
    current: CurrentTenantUser,
    db: Database,
) -> dict[str, str]:
    require_admin(current.membership.role)
    email = str(payload.email).lower()
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    now = utc_now()
    existing_invitations = db.scalars(
        select(Invitation).where(
            Invitation.organization_id == current.organization.id,
            Invitation.email == email,
            Invitation.accepted_at.is_(None),
        )
    )
    for existing in existing_invitations:
        existing.accepted_at = now

    token = secrets.token_urlsafe(32)
    invitation = Invitation(
        organization_id=current.organization.id,
        created_by_id=current.user.id,
        name=payload.name,
        email=email,
        role=payload.role,
        token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
        expires_at=now + timedelta(hours=settings.invitation_expire_hours),
    )
    db.add(invitation)
    try:
        db.flush()
        send_workspace_invitation(email, payload.name, payload.role, token)
    except EmailDeliveryError as error:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(error)) from error
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to create this invitation.") from None

    record_event(db, current, "invited", "user", invitation.id, {"role": payload.role})
    db.commit()
    return {"status": "sent", "email": email, "expiresAt": invitation.expires_at.isoformat()}


@router.post("/invitations/accept", response_model=AuthResponse)
def accept_invitation(payload: InvitationAccept, db: Database) -> AuthResponse:
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    invitation = db.scalar(select(Invitation).where(Invitation.token_hash == token_hash))
    if invitation is None or invitation.accepted_at is not None:
        raise HTTPException(status_code=400, detail="This invitation is invalid or has already been used.")

    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= utc_now():
        raise HTTPException(status_code=400, detail="This invitation has expired.")
    if db.scalar(select(User.id).where(User.email == invitation.email)) is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        name=invitation.name,
        email=invitation.email,
        password_hash=hash_password(payload.password),
    )
    invitation.accepted_at = utc_now()
    try:
        db.add(user)
        db.flush()
        membership = Membership(
            organization_id=invitation.organization_id,
            user_id=user.id,
            role=invitation.role,
        )
        db.add(membership)
        db.add(
            AuditEvent(
                organization_id=invitation.organization_id,
                actor_id=user.id,
                action="accepted_invitation",
                entity_type="user",
                entity_id=user.id,
                details={"role": invitation.role},
            )
        )
        db.commit()
        db.refresh(user)
        db.refresh(membership)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to accept this invitation.") from None

    organization = db.get(Organization, invitation.organization_id)
    if organization is None:
        raise HTTPException(status_code=409, detail="The invited workspace is no longer available.")
    tenant_user = TenantUser(user=user, membership=membership, organization=organization)
    return AuthResponse(
        access_token=create_access_token(user.id, organization.id),
        user=user_read(tenant_user),
    )


@router.get("/{user_id}", response_model=UserRead)
def get_user(user_id: str, current: CurrentTenantUser, db: Database) -> UserRead:
    require_admin(current.membership.role)
    row = db.execute(
        select(User, Membership)
        .join(Membership, Membership.user_id == User.id)
        .where(
            Membership.organization_id == current.organization.id,
            Membership.user_id == user_id,
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="User not found in this workspace.")
    user, membership = row
    return user_read(TenantUser(user=user, membership=membership, organization=current.organization))


@router.patch("/{user_id}", response_model=UserRead)
def update_user(user_id: str, payload: MembershipUpdate, current: CurrentTenantUser, db: Database) -> UserRead:
    require_admin(current.membership.role)
    membership = db.scalar(
        select(Membership).where(
            Membership.organization_id == current.organization.id,
            Membership.user_id == user_id,
        )
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="User not found in this workspace.")

    changes = payload.model_dump(exclude_unset=True, by_alias=False)
    if "role" in changes and changes["role"] is not None:
        membership.role = changes["role"]
    if "active" in changes and changes["active"] is not None:
        membership.active = changes["active"]

    record_event(db, current, "updated", "user", membership.user_id, {"fields": sorted(changes)})
    db.commit()
    db.refresh(membership)
    return user_read(TenantUser(user=db.get(User, membership.user_id), membership=membership, organization=current.organization))
