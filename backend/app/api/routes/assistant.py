from datetime import date, timedelta

from fastapi import APIRouter
from sqlalchemy import func, select

from app.api.deps import CurrentTenantUser, Database
from app.api.helpers import require_sales_role
from app.models import Activity, Customer, Deal, Lead, utc_now
from app.schemas import ChatRequest, ChatResponse, NextBestAction

router = APIRouter(tags=["assistant"])
CLOSED_DEAL_STAGES = {"Closed Won", "Closed Lost"}
CLOSED_LEAD_STATUSES = {"Converted", "Lost"}


@router.get("/insights/next-best-actions", response_model=list[NextBestAction])
def next_best_actions(current: CurrentTenantUser, db: Database) -> list[NextBestAction]:
    today = date.today()
    actions: list[NextBestAction] = []
    customers = db.scalars(
        select(Customer)
        .where(Customer.organization_id == current.organization.id)
        .order_by(Customer.churn_probability.desc())
        .limit(500)
    )
    for customer in customers:
        if customer.churn_probability >= 70 or customer.churn_risk == "High":
            actions.append(
                NextBestAction(
                    entity_type="customer",
                    entity_id=customer.id,
                    entity_name=customer.name,
                    title="Contact at-risk customer",
                    reason=f"Churn risk is {customer.churn_probability}% ({customer.churn_risk}).",
                    priority="high",
                )
            )
        elif customer.next_follow_up_at and customer.next_follow_up_at[:10] <= today.isoformat():
            actions.append(
                NextBestAction(
                    entity_type="customer",
                    entity_id=customer.id,
                    entity_name=customer.name,
                    title="Complete customer follow-up",
                    reason=f"Follow-up date is {customer.next_follow_up_at[:10]}.",
                    priority="medium",
                )
            )

    due_activities = db.scalars(
        select(Activity).where(
            Activity.organization_id == current.organization.id,
            Activity.completed.is_(False),
            Activity.due_at.is_not(None),
            Activity.due_at <= utc_now(),
            Activity.entity_type.in_(
                ["customer"] if current.membership.role == "support" else ["customer", "lead", "deal"]
            ),
        ).limit(500)
    )
    for activity in due_activities:
        entity_model = {"customer": Customer, "lead": Lead, "deal": Deal}[activity.entity_type]
        entity_name = db.scalar(
            select(entity_model.name).where(
                entity_model.id == activity.entity_id,
                entity_model.organization_id == current.organization.id,
            )
        )
        if entity_name:
            actions.append(
                NextBestAction(
                    entity_type=activity.entity_type,
                    entity_id=activity.entity_id,
                    entity_name=entity_name,
                    title=f"Complete overdue {activity.kind}",
                    reason=f"'{activity.title}' was due {activity.due_at.date().isoformat()}.",
                    priority="high",
                )
            )

    if current.membership.role != "support":
        leads = db.scalars(
            select(Lead)
            .where(
                Lead.organization_id == current.organization.id,
                Lead.status.not_in(CLOSED_LEAD_STATUSES),
            )
            .order_by(Lead.score.desc())
            .limit(500)
        )
        for lead in leads:
            is_stale = bool(lead.created_at and lead.created_at[:10] <= (today - timedelta(days=7)).isoformat())
            if lead.score >= 80 or is_stale:
                reason = "High lead score indicates strong buying intent." if lead.score >= 80 else "No recent activity is recorded for this lead."
                actions.append(
                    NextBestAction(
                        entity_type="lead",
                        entity_id=lead.id,
                        entity_name=lead.name,
                        title="Follow up with qualified lead",
                        reason=reason,
                        priority="high" if lead.score >= 80 else "medium",
                    )
                )

        deals = db.scalars(
            select(Deal)
            .where(
                Deal.organization_id == current.organization.id,
                Deal.stage.not_in(CLOSED_DEAL_STAGES),
                Deal.closing_date.is_not(None),
                Deal.closing_date <= today + timedelta(days=14),
            )
            .order_by(Deal.closing_date)
            .limit(500)
        )
        for deal in deals:
            actions.append(
                NextBestAction(
                    entity_type="deal",
                    entity_id=deal.id,
                    entity_name=deal.name,
                    title="Prepare closing plan",
                    reason=f"Target close date is {deal.closing_date.isoformat()}.",
                    priority="high" if deal.closing_date <= today else "medium",
                )
            )

    priority_order = {"high": 0, "medium": 1, "low": 2}
    return sorted(actions, key=lambda action: priority_order[action.priority])[:50]


@router.post("/assistant/chat", response_model=ChatResponse)
def chat(payload: ChatRequest, current: CurrentTenantUser, db: Database) -> ChatResponse:
    prompt = payload.message.casefold()
    organization_id = current.organization.id

    if any(term in prompt for term in ("risk", "churn", "at-risk")):
        count = db.scalar(
            select(func.count(Customer.id)).where(
                Customer.organization_id == organization_id,
                (Customer.churn_probability >= 70) | (Customer.churn_risk == "High"),
            )
        ) or 0
        return ChatResponse(reply=f"There are {count} customers flagged as high churn risk. Review their customer records and schedule a follow-up.")

    if any(term in prompt for term in ("deal", "pipeline", "revenue")):
        if current.membership.role == "support":
            return ChatResponse(reply="Your Support role can access customer records, but not deal pipeline data.")
        require_sales_role(current.membership.role, "deal")
        count = db.scalar(
            select(func.count(Deal.id)).where(
                Deal.organization_id == organization_id,
                Deal.stage.not_in(CLOSED_DEAL_STAGES),
            )
        ) or 0
        return ChatResponse(reply=f"You have {count} open deals in the workspace pipeline. Check the deal board for owners, stages, and target close dates.")

    if "lead" in prompt:
        if current.membership.role == "support":
            return ChatResponse(reply="Your Support role can access customer records, but not lead data.")
        require_sales_role(current.membership.role, "lead")
        count = db.scalar(
            select(func.count(Lead.id)).where(
                Lead.organization_id == organization_id,
                Lead.status.not_in(CLOSED_LEAD_STATUSES),
            )
        ) or 0
        return ChatResponse(reply=f"There are {count} active leads. Prioritize high-score leads and those without recent activity.")

    if any(term in prompt for term in ("task", "activity", "follow-up", "follow up")):
        activity_filters = [
            Activity.organization_id == organization_id,
            Activity.completed.is_(False),
        ]
        if current.membership.role == "support":
            activity_filters.append(Activity.entity_type == "customer")
        open_activities = db.scalar(
            select(func.count(Activity.id)).where(*activity_filters)
        ) or 0
        due_customers = db.scalar(
            select(func.count(Customer.id)).where(
                Customer.organization_id == organization_id,
                Customer.next_follow_up_at != "",
                Customer.next_follow_up_at <= date.today().isoformat(),
            )
        ) or 0
        return ChatResponse(
            reply=(
                f"There are {open_activities} open activities and {due_customers} customer follow-ups due. "
                "Use the Activities page to review due dates and owners."
            )
        )

    return ChatResponse(
        reply=(
            "I can help with CRM summaries. Try asking about at-risk customers, follow-ups, tasks, "
            "leads, or the deal pipeline. Answers use workspace data your role is allowed to see."
        )
    )
