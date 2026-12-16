from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentTenantUser, Database
from app.models import Customer, Deal
from app.schemas import DealCreate, DealPage, DealRead, DealStage, DealUpdate

router = APIRouter(prefix="/deals", tags=["deals"])
SALES_ROLES = {"admin", "manager", "sales"}


def require_sales_role(role: str) -> None:
    if role not in SALES_ROLES:
        raise HTTPException(status_code=403, detail="Your role cannot access deal records.")


def get_deal(db: Database, organization_id: str, deal_id: str) -> Deal:
    deal = db.scalar(
        select(Deal).where(Deal.id == deal_id, Deal.organization_id == organization_id)
    )
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found.")
    return deal


def validate_customer(db: Database, organization_id: str, customer_id: str | None) -> None:
    if customer_id is None:
        return
    customer = db.scalar(
        select(Customer.id).where(
            Customer.id == customer_id,
            Customer.organization_id == organization_id,
        )
    )
    if customer is None:
        raise HTTPException(status_code=404, detail="Customer not found in this workspace.")


@router.get("", response_model=DealPage)
def list_deals(
    current: CurrentTenantUser,
    db: Database,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    search: str | None = Query(default=None, max_length=160),
    stage: DealStage | None = None,
    sort_by: Literal["name", "amount", "closing_date", "created_at"] = "created_at",
    sort_order: Literal["asc", "desc"] = "desc",
) -> DealPage:
    require_sales_role(current.membership.role)
    filters = [Deal.organization_id == current.organization.id]
    if search:
        filters.append(Deal.name.ilike(f"%{search.strip()}%"))
    if stage:
        filters.append(Deal.stage == stage)

    total = db.scalar(select(func.count()).select_from(Deal).where(*filters)) or 0
    sort_column = getattr(Deal, sort_by)
    ordering = sort_column.asc() if sort_order == "asc" else sort_column.desc()
    items = list(
        db.scalars(
            select(Deal)
            .where(*filters)
            .order_by(ordering, Deal.id)
            .offset(offset)
            .limit(limit)
        )
    )
    return DealPage(items=items, total=total, limit=limit, offset=offset)


@router.post("", response_model=DealRead, status_code=status.HTTP_201_CREATED)
def create_deal(payload: DealCreate, current: CurrentTenantUser, db: Database) -> Deal:
    require_sales_role(current.membership.role)
    validate_customer(db, current.organization.id, payload.customer_id)
    deal = Deal(organization_id=current.organization.id, **payload.model_dump(by_alias=False))
    db.add(deal)
    try:
        db.commit()
        db.refresh(deal)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to save this deal.") from None
    return deal


@router.get("/{deal_id}", response_model=DealRead)
def read_deal(deal_id: str, current: CurrentTenantUser, db: Database) -> Deal:
    require_sales_role(current.membership.role)
    return get_deal(db, current.organization.id, deal_id)


@router.patch("/{deal_id}", response_model=DealRead)
def update_deal(
    deal_id: str,
    payload: DealUpdate,
    current: CurrentTenantUser,
    db: Database,
) -> Deal:
    require_sales_role(current.membership.role)
    deal = get_deal(db, current.organization.id, deal_id)
    changes = payload.model_dump(exclude_unset=True, by_alias=False)
    if "customer_id" in changes:
        validate_customer(db, current.organization.id, changes["customer_id"])
    for key, value in changes.items():
        setattr(deal, key, value)
    try:
        db.commit()
        db.refresh(deal)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to update this deal.") from None
    return deal


@router.delete("/{deal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deal(deal_id: str, current: CurrentTenantUser, db: Database) -> Response:
    require_sales_role(current.membership.role)
    deal = get_deal(db, current.organization.id, deal_id)
    db.delete(deal)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
