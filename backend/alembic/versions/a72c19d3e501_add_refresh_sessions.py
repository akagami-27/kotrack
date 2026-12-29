"""Add revocable browser refresh sessions."""
from alembic import op
import sqlalchemy as sa
revision = "a72c19d3e501"
down_revision = "e41b7c92a603"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("refresh_sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_refresh_sessions_user_id", "refresh_sessions", ["user_id"])

def downgrade():
    op.drop_table("refresh_sessions")
