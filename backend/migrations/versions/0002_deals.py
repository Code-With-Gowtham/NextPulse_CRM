"""Add tenant-scoped deals.

Revision ID: 0002_deals
Revises: 0001_initial
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_deals"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "deals",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "organization_id",
            sa.String(36),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "customer_id",
            sa.String(36),
            sa.ForeignKey("customers.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("stage", sa.String(32), nullable=False),
        sa.Column("probability", sa.Integer(), nullable=False),
        sa.Column("closing_date", sa.Date(), nullable=True),
        sa.Column("owner", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_deals_organization_id", "deals", ["organization_id"])
    op.create_index("ix_deals_customer_id", "deals", ["customer_id"])
    op.create_index("ix_deals_org_stage", "deals", ["organization_id", "stage"])
    op.create_index("ix_deals_org_closing_date", "deals", ["organization_id", "closing_date"])


def downgrade() -> None:
    op.drop_index("ix_deals_org_closing_date", table_name="deals")
    op.drop_index("ix_deals_org_stage", table_name="deals")
    op.drop_index("ix_deals_customer_id", table_name="deals")
    op.drop_index("ix_deals_organization_id", table_name="deals")
    op.drop_table("deals")
