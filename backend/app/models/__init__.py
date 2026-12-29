"""
Import every model module here so that:

1. Alembic autogenerate can discover all tables via Base.metadata.
2. SQLAlchemy relationship() string references resolve correctly.
"""

from app.db.base import Base
from app.models.enums import PaymentStatus, UserRole
from app.models.user import User
from app.models.refresh_session import RefreshSession
from app.models.drink_session import DrinkSession
from app.models.session_participant import SessionParticipant
from app.models.payment import Payment
from app.models.session_request import SessionRequest
from app.models.session_request_participant import SessionRequestParticipant
from app.models.password_reset import PasswordResetRequest
from app.models.payment_reconciliation import PaymentReconciliation
from app.models.payment_allocation import PaymentAllocation
from app.models.inter_handler_settlement import InterHandlerSettlement

__all__ = [
    "Base",
    "UserRole",
    "PaymentStatus",
    "User",
    "PasswordResetRequest",
    "DrinkSession",
    "SessionParticipant",
    "Payment",
    "SessionRequest",
    "SessionRequestParticipant",
    "PaymentReconciliation",
    "PaymentAllocation",
    "InterHandlerSettlement",
]
