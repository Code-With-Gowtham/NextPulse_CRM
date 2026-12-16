"""Add CRM activities, ownership, invitations, and audit history.

Revision ID: 0003_crm_workflows
Revises: 0002_deals
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_crm_workflows"
down_revision = "0002_deals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("customers") as batch_op:
        batch_op.add_column(sa.Column("owner_id", sa.String(36), nullable=True))
        batch_op.create_foreign_key(
            "fk_customers_owner_id_users", "users", ["owner_id"], ["id"], ondelete="SET NULL"
        )
        batch_op.create_index("ix_customers_owner_id", ["owner_id"])

    with op.batch_alter_table("leads") as batch_op:
        batch_op.add_column(sa.Column("owner_id", sa.String(36), nullable=True))
        batch_op.add_column(sa.Column("converted_customer_id", sa.String(36), nullable=True))
        batch_op.add_column(sa.Column("converted_deal_id", sa.String(36), nullable=True))
        batch_op.create_foreign_key(
            "fk_leads_owner_id_users", "users", ["owner_id"], ["id"], ondelete="SET NULL"
        )
        batch_op.create_foreign_key(
            "fk_leads_converted_customer_id_customers",
            "customers",
            ["converted_customer_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_foreign_key(
            "fk_leads_converted_deal_id_deals",
            "deals",
            ["converted_deal_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_leads_owner_id", ["owner_id"])
        batch_op.create_index("ix_leads_converted_customer_id", ["converted_customer_id"])
        batch_op.create_index("ix_leads_converted_deal_id", ["converted_deal_id"])

    with op.batch_alter_table("deals") as batch_op:
        batch_op.add_column(sa.Column("owner_id", sa.String(36), nullable=True))
        batch_op.create_foreign_key(
            "fk_deals_owner_id_users", "users", ["owner_id"], ["id"], ondelete="SET NULL"
        )
        batch_op.create_index("ix_deals_owner_id", ["owner_id"])

    op.create_table(
        "invitations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "organization_id",
            sa.String(36),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_by_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("role", sa.String(24), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_invitations_org_email", "invitations", ["organization_id", "email"])
    op.create_index("ix_invitations_token_hash", "invitations", ["token_hash"], unique=True)

    op.create_table(
        "activities",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "organization_id",
            sa.String(36),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("entity_type", sa.String(16), nullable=False),
        sa.Column("entity_id", sa.String(36), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column(
            "owner_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_by_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_activities_organization_id", "activities", ["organization_id"])
    op.create_index(
        "ix_activities_org_entity", "activities", ["organization_id", "entity_type", "entity_id"]
    )
    op.create_index(
        "ix_activities_org_due", "activities", ["organization_id", "completed", "due_at"]
    )

    op.create_table(
        "audit_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "organization_id",
            sa.String(36),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "actor_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("entity_type", sa.String(24), nullable=False),
        sa.Column("entity_id", sa.String(36), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_audit_events_org_created", "audit_events", ["organization_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_audit_events_org_created", table_name="audit_events")
    op.drop_table("audit_events")
    op.drop_index("ix_activities_org_due", table_name="activities")
    op.drop_index("ix_activities_org_entity", table_name="activities")
    op.drop_index("ix_activities_organization_id", table_name="activities")
    op.drop_table("activities")
    op.drop_index("ix_invitations_token_hash", table_name="invitations")
    op.drop_index("ix_invitations_org_email", table_name="invitations")
    op.drop_table("invitations")

    with op.batch_alter_table("deals") as batch_op:
        batch_op.drop_index("ix_deals_owner_id")
        batch_op.drop_constraint("fk_deals_owner_id_users", type_="foreignkey")
        batch_op.drop_column("owner_id")

    with op.batch_alter_table("leads") as batch_op:
        batch_op.drop_index("ix_leads_converted_deal_id")
        batch_op.drop_constraint("fk_leads_converted_deal_id_deals", type_="foreignkey")
        batch_op.drop_column("converted_deal_id")
        batch_op.drop_index("ix_leads_converted_customer_id")
        batch_op.drop_constraint("fk_leads_converted_customer_id_customers", type_="foreignkey")
        batch_op.drop_column("converted_customer_id")
        batch_op.drop_index("ix_leads_owner_id")
        batch_op.drop_constraint("fk_leads_owner_id_users", type_="foreignkey")
        batch_op.drop_column("owner_id")

    with op.batch_alter_table("customers") as batch_op:
        batch_op.drop_index("ix_customers_owner_id")
        batch_op.drop_constraint("fk_customers_owner_id_users", type_="foreignkey")
        batch_op.drop_column("owner_id")
