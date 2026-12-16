from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.deps import CurrentTenantUser, Database
from app.api.helpers import get_active_workspace_member, require_sales_role
from app.core.audit import record_event
from app.models import Customer, Deal, Lead
from app.schemas import LeadConversionRead, LeadConversionRequest, LeadCreate, LeadRead, LeadUpdate

router = APIRouter(prefix="/leads", tags=["leads"])


def get_lead(db: Database, organization_id: str, lead_id: str) -> Lead:
    lead = db.scalar(
        select(Lead).where(Lead.id == lead_id, Lead.organization_id == organization_id)
    )
    if lead is None:
        raise HTTPException(status_code=404, detail="Lead not found.")
    return lead


@router.get("", response_model=list[LeadRead])
def list_leads(current: CurrentTenantUser, db: Database) -> list[Lead]:
    require_sales_role(current.membership.role, "lead")
    return list(
        db.scalars(
            select(Lead)
            .where(Lead.organization_id == current.organization.id)
            .order_by(Lead.created_at.desc(), Lead.name)
        )
    )


@router.post("", response_model=LeadRead, status_code=status.HTTP_201_CREATED)
def create_lead(payload: LeadCreate, current: CurrentTenantUser, db: Database) -> Lead:
    require_sales_role(current.membership.role, "lead")
    values = payload.model_dump(by_alias=False)
    values["email"] = str(payload.email).lower()
    owner = get_active_workspace_member(db, current.organization.id, payload.owner_id)
    if owner:
        values["assigned_to"] = owner.name
    lead = Lead(
        organization_id=current.organization.id,
        **values,
    )
    db.add(lead)
    try:
        db.flush()
        record_event(db, current, "created", "lead", lead.id, {"name": lead.name})
        db.commit()
        db.refresh(lead)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A lead with this email already exists in this workspace.") from None
    return lead


@router.get("/{lead_id}", response_model=LeadRead)
def read_lead(lead_id: str, current: CurrentTenantUser, db: Database) -> Lead:
    require_sales_role(current.membership.role, "lead")
    return get_lead(db, current.organization.id, lead_id)


@router.patch("/{lead_id}", response_model=LeadRead)
def update_lead(
    lead_id: str,
    payload: LeadUpdate,
    current: CurrentTenantUser,
    db: Database,
) -> Lead:
    require_sales_role(current.membership.role, "lead")
    lead = get_lead(db, current.organization.id, lead_id)
    changes = payload.model_dump(exclude_unset=True, by_alias=False)
    if "email" in changes and changes["email"] is not None:
        changes["email"] = str(changes["email"]).lower()
    if "owner_id" in changes:
        owner = get_active_workspace_member(db, current.organization.id, changes["owner_id"])
        changes["assigned_to"] = owner.name if owner else ""
    if "score" in changes and changes["score"] is not None:
        score = changes["score"]
        changes["temperature"] = "Hot" if score >= 80 else "Warm" if score >= 50 else "Cold"
    for key, value in changes.items():
        setattr(lead, key, value)
    record_event(db, current, "updated", "lead", lead.id, {"fields": sorted(changes)})
    try:
        db.commit()
        db.refresh(lead)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A lead with this email already exists in this workspace.") from None
    return lead


@router.delete("/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lead(lead_id: str, current: CurrentTenantUser, db: Database) -> Response:
    require_sales_role(current.membership.role, "lead")
    lead = get_lead(db, current.organization.id, lead_id)
    record_event(db, current, "deleted", "lead", lead.id, {"name": lead.name})
    db.delete(lead)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{lead_id}/convert", response_model=LeadConversionRead)
def convert_lead(
    lead_id: str,
    payload: LeadConversionRequest,
    current: CurrentTenantUser,
    db: Database,
) -> LeadConversionRead:
    require_sales_role(current.membership.role, "lead")
    lead = get_lead(db, current.organization.id, lead_id)
    if lead.converted_customer_id:
        customer = db.scalar(
            select(Customer).where(
                Customer.id == lead.converted_customer_id,
                Customer.organization_id == current.organization.id,
            )
        )
        deal = db.scalar(
            select(Deal).where(
                Deal.id == lead.converted_deal_id,
                Deal.organization_id == current.organization.id,
            )
        ) if lead.converted_deal_id else None
        if customer is None:
            raise HTTPException(status_code=409, detail="The previously converted customer is no longer available.")
        return LeadConversionRead(lead=lead, customer=customer, deal=deal)
    if lead.status == "Lost":
        raise HTTPException(status_code=409, detail="A lost lead cannot be converted.")
    existing_customer = db.scalar(
        select(Customer.id).where(
            Customer.organization_id == current.organization.id,
            Customer.email == lead.email,
        )
    )
    if existing_customer:
        raise HTTPException(status_code=409, detail="A customer with this lead's email already exists.")

    owner = get_active_workspace_member(db, current.organization.id, lead.owner_id)
    customer = Customer(
        organization_id=current.organization.id,
        owner_id=lead.owner_id,
        name=lead.name,
        email=lead.email,
        phone=lead.phone,
        company=lead.company,
        industry=lead.industry,
        location=lead.location,
        assigned_to=owner.name if owner else lead.assigned_to,
        created_at=lead.created_at,
    )
    deal = None
    try:
        db.add(customer)
        db.flush()
        lead.converted_customer_id = customer.id
        lead.status = "Converted"

        if payload.create_deal:
            deal_name = payload.deal_name or f"{lead.company} opportunity"
            deal = Deal(
                organization_id=current.organization.id,
                customer_id=customer.id,
                owner_id=lead.owner_id,
                name=deal_name[:160],
                owner=owner.name if owner else lead.assigned_to,
                amount=payload.deal_amount,
            )
            db.add(deal)
            db.flush()
            lead.converted_deal_id = deal.id

        record_event(
            db,
            current,
            "converted",
            "lead",
            lead.id,
            {"customer_id": customer.id, "deal_id": deal.id if deal else None},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This lead could not be converted because its data conflicts with existing records.") from None

    db.refresh(lead)
    db.refresh(customer)
    if deal:
        db.refresh(deal)
    return LeadConversionRead(lead=lead, customer=customer, deal=deal)
