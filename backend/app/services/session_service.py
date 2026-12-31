
"""
Business logic for drink sessions.

This module is responsible for:

- Creating sessions
- Updating sessions
- Deleting sessions
- Validating session ownership
- Enforcing the 3-day user modification rule
- Recalculating total_cost
- Recalculating participant amount_owed
- Protecting existing payment allocations

Financial values are NEVER trusted from client input.
"""

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session as DbSession

from app.models.drink_session import (
    DEFAULT_PRICE_PER_PACKET,
    DrinkSession,
)
from app.models.enums import UserRole
from app.models.payment_allocation import PaymentAllocation
from app.models.session_participant import SessionParticipant
from app.models.user import User
from app.services.financial import (
    calculate_session_total,
    split_session_cost,
)
from app.services.session_handler_service import validate_session_handler
from app.services.session_access import admin_can_access_session


USER_SESSION_EDIT_DAYS = 3


# ============================================================================
# HELPERS
# ============================================================================


def _validate_participants(
    db: DbSession,
    participant_user_ids: list[int],
) -> dict[int, User]:
    """Validate all participant users and return them indexed by ID."""

    if not participant_user_ids:
        raise ValueError("A session must have at least one participant")

    if len(set(participant_user_ids)) != len(participant_user_ids):
        raise ValueError("Duplicate user_id in participant list")

    users = db.execute(
        select(User).where(User.id.in_(participant_user_ids))
    ).scalars().all()

    users_by_id = {
        user.id: user
        for user in users
    }

    missing_user_ids = [
        user_id
        for user_id in participant_user_ids
        if user_id not in users_by_id
    ]

    if missing_user_ids:
        raise ValueError(
            f"Participant users do not exist: {missing_user_ids}"
        )

    inactive_user_ids = [
        user_id
        for user_id in participant_user_ids
        if not users_by_id[user_id].is_active
    ]

    if inactive_user_ids:
        raise ValueError(
            f"Participant users are inactive: {inactive_user_ids}"
        )

    return users_by_id


def _get_allocated_amount(
    db: DbSession,
    participant_id: int,
) -> Decimal:
    """
    Return the total confirmed payment allocation amount
    associated with a session participant.
    """

    allocated_amount = db.scalar(
        select(
            func.coalesce(
                func.sum(PaymentAllocation.amount),
                0,
            )
        ).where(
            PaymentAllocation.session_participant_id == participant_id
        )
    )

    return Decimal(str(allocated_amount or 0))


def _can_modify_session(
    *,
    session: DrinkSession,
    current_user: User,
) -> bool:
    """
    Determine whether the current user can modify a session.

    SUPER_ADMIN:
        Can modify any session at any time.

    ADMIN:
        Can modify only sessions assigned to that administrator.

    USER:
        Can modify only sessions they created,
        and only within 3 days of the session date.
    """

    if current_user.role in {UserRole.ADMIN, UserRole.SUPER_ADMIN}:
        return admin_can_access_session(session, current_user)

    if (
        session.creator_role_at_creation is not None
        and session.creator_role_at_creation != UserRole.USER.value
    ):
        return False

    if session.created_by != current_user.id:
        return False

    today = datetime.now(timezone.utc).date()
    age_in_days = (today - session.session_date).days

    return age_in_days <= USER_SESSION_EDIT_DAYS


def _validate_payment_allocations_for_update(
    db: DbSession,
    *,
    existing_participants: dict[int, SessionParticipant],
    new_split: dict[int, Decimal],
) -> None:
    """
    Prevent session updates from invalidating existing allocations.

    A participant cannot be removed if they have allocated payments.

    A participant's amount_owed cannot be reduced below
    their existing allocated payment total.
    """

    selected_user_ids = set(new_split.keys())

    for user_id, participant in existing_participants.items():
        allocated_amount = _get_allocated_amount(
            db,
            participant.id,
        )

        if user_id not in selected_user_ids and allocated_amount > 0:
            raise ValueError(
                f"Cannot remove user {user_id} because their session debt "
                "has existing payment allocations"
            )

        if user_id in selected_user_ids:
            new_amount_owed = Decimal(str(new_split[user_id]))

            if new_amount_owed < allocated_amount:
                raise ValueError(
                    f"Cannot reduce user {user_id}'s session debt below "
                    f"their allocated payment amount of {allocated_amount}"
                )


def _validate_payment_allocations_for_delete(
    db: DbSession,
    *,
    participants: list[SessionParticipant],
) -> None:
    """
    Prevent deleting a session containing allocated payments.
    """

    for participant in participants:
        allocated_amount = _get_allocated_amount(
            db,
            participant.id,
        )

        if allocated_amount > 0:
            raise ValueError(
                "Cannot delete this session because one or more "
                "participants have existing payment allocations"
            )


# ============================================================================
# CREATE
# ============================================================================


def create_drink_session(
    db: DbSession,
    *,
    session_date: date,
    packets_used: Decimal,
    participant_user_ids: list[int],
    created_by: int,
    handler_id: int | None = None,
    note: str | None = None,
    price_per_packet: Decimal = DEFAULT_PRICE_PER_PACKET,
    commit: bool = True,
) -> DrinkSession:
    """Create a drink session and calculate all financial values server-side."""

    if not participant_user_ids:
        raise ValueError("A session must have at least one participant")

    if len(set(participant_user_ids)) != len(participant_user_ids):
        raise ValueError("Duplicate user_id in participant list")

    if packets_used <= 0:
        raise ValueError("Packets used must be greater than zero")

    if price_per_packet <= 0:
        raise ValueError("Price per packet must be greater than zero")

    creator = db.get(User, created_by)

    if creator is None:
        raise ValueError("Session creator does not exist")

    if not creator.is_active:
        raise ValueError("Session creator is inactive")

    _validate_participants(db, participant_user_ids)

    # Preserve unassigned sessions.
    # Validate only explicitly selected handlers.
    handler = (
        validate_session_handler(db, handler_id)
        if handler_id is not None
        else None
    )

    total_cost = calculate_session_total(
        packets_used,
        price_per_packet,
    )

    split = split_session_cost(
        total_cost,
        participant_user_ids,
    )

    drink_session = DrinkSession(
        session_date=session_date,
        note=note.strip() if note and note.strip() else None,
        packets_used=Decimal(packets_used),
        price_per_packet=Decimal(price_per_packet),
        total_cost=total_cost,
        created_by=created_by,
        creator_role_at_creation=creator.role.value,
        handler_id=handler.id if handler is not None else None,
    )

    drink_session.participants = [
        SessionParticipant(
            user_id=user_id,
            amount_owed=amount,
        )
        for user_id, amount in split.items()
    ]

    db.add(drink_session)

    if commit:
        db.commit()
        db.refresh(drink_session)
    else:
        db.flush()

    return drink_session


# ============================================================================
# UPDATE
# ============================================================================


def update_drink_session(
    db: DbSession,
    *,
    drink_session: DrinkSession,
    current_user: User,
    session_date: date | None = None,
    packets_used: Decimal | None = None,
    participant_user_ids: list[int] | None = None,
    price_per_packet: Decimal | None = None,
    handler_id: int | None = None,
    update_handler: bool = False,
    note: str | None = None,
    update_note: bool = False,
) -> DrinkSession:
    """
    Update an existing drink session.

    ADMIN:
        Can edit sessions permitted by the session access rules.

    SUPER_ADMIN:
        Can modify any session.

    USER:
        Can edit only sessions they created,
        and only within 3 days of the session date.

    total_cost and participant amounts are always recalculated.

    Existing payment allocations are protected from invalid changes.
    """

    if not _can_modify_session(
        session=drink_session,
        current_user=current_user,
    ):
        raise PermissionError(
            "You do not have permission to edit this session"
        )

    new_session_date = (
        session_date
        if session_date is not None
        else drink_session.session_date
    )

    new_packets_used = (
        Decimal(packets_used)
        if packets_used is not None
        else drink_session.packets_used
    )

    new_price_per_packet = (
        Decimal(price_per_packet)
        if price_per_packet is not None
        else drink_session.price_per_packet
    )

    if new_packets_used <= 0:
        raise ValueError("Packets used must be greater than zero")

    if new_price_per_packet <= 0:
        raise ValueError("Price per packet must be greater than zero")

    if participant_user_ids is None:
        participant_user_ids = [
            participant.user_id
            for participant in drink_session.participants
        ]

    _validate_participants(db, participant_user_ids)

    resolved_handler = None

    if update_handler:
        # If handler_id is None, default to the active Super Admin.
        resolved_handler = validate_session_handler(db, handler_id)

    total_cost = calculate_session_total(
        new_packets_used,
        new_price_per_packet,
    )

    split = split_session_cost(
        total_cost,
        participant_user_ids,
    )

    # Preserve existing participant rows where possible.
    existing_participants = {
        participant.user_id: participant
        for participant in drink_session.participants
    }

    # Validate payment allocations BEFORE changing session data.
    _validate_payment_allocations_for_update(
        db,
        existing_participants=existing_participants,
        new_split=split,
    )

    # Apply session updates only after allocation validation succeeds.
    drink_session.session_date = new_session_date

    if update_note:
        drink_session.note = note.strip() if note and note.strip() else None
    drink_session.packets_used = new_packets_used
    drink_session.price_per_packet = new_price_per_packet
    drink_session.total_cost = total_cost

    if update_handler:
        drink_session.handler_id = resolved_handler.id

    selected_user_ids = set(split.keys())

    for user_id, participant in existing_participants.items():
        if user_id not in selected_user_ids:
            db.delete(participant)
        else:
            participant.amount_owed = split[user_id]

    for user_id, amount in split.items():
        if user_id not in existing_participants:
            drink_session.participants.append(
                SessionParticipant(
                    user_id=user_id,
                    amount_owed=amount,
                )
            )

    db.flush()

    return drink_session


# ============================================================================
# DELETE
# ============================================================================


def delete_drink_session(
    db: DbSession,
    *,
    drink_session: DrinkSession,
    current_user: User,
) -> None:
    """Delete an existing drink session."""

    if not _can_modify_session(
        session=drink_session,
        current_user=current_user,
    ):
        raise PermissionError(
            "You do not have permission to delete this session"
        )

    # Prevent deletion if any participant has allocated payments.
    _validate_payment_allocations_for_delete(
        db,
        participants=list(drink_session.participants),
    )

    db.delete(drink_session)
    db.flush()
