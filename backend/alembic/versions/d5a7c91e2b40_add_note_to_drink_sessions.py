"""Add optional notes to drink sessions."""

from alembic import op
import sqlalchemy as sa


revision = "d5a7c91e2b40"
down_revision = "c93d20a4f712"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("drink_sessions", sa.Column("note", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("drink_sessions", "note")