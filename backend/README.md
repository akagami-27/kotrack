# KoTrack Backend

FastAPI backend for KoTrack, a shared drink-session and payment-tracking application.

## Stack

- Python 3.13
- FastAPI
- SQLAlchemy 2.x
- PostgreSQL with psycopg 3
- Alembic migrations
- Pytest

## Application structure

- `app/api/`: authentication, users, sessions, session requests, balances, payments, reconciliation and administration endpoints.
- `app/models/`: SQLAlchemy database models.
- `app/schemas/`: request and response validation.
- `app/services/`: business logic and financial operations.
- `alembic/`: database migration environment and revision history.
- `tests/`: unit and database-backed tests.

## Setup

Create and activate a virtual environment, then install dependencies:

```bash
python -m venv .venv
# Activate .venv for your operating system.
python -m pip install -r requirements.txt
```

Copy `.env.example` to `.env` and configure a local PostgreSQL database:

```env
DATABASE_URL=postgresql+psycopg://username:password@localhost:5432/drink_tracker
DEFAULT_PRICE_PER_PACKET=25.00
JWT_SECRET_KEY=replace-with-a-long-random-secret
JWT_ALGORITHM=HS256
JWT_ACCESS_TOKEN_EXPIRE_MINUTES=60
```

Use a long, randomly generated JWT signing key outside local development. Never commit a populated `.env` file or real credentials.

## Database migrations

Run commands from the `backend/` directory:

```bash
alembic heads
alembic upgrade head
alembic current
```

Create a revision after changing SQLAlchemy models:

```bash
alembic revision --autogenerate -m "describe the schema change"
```

Review generated migrations manually before applying them. Test upgrades against a disposable PostgreSQL database before production. Do not edit an already-applied migration to change production schema history; create a new revision instead.

## Tests

The database-backed test suite requires a dedicated PostgreSQL database named `drink_tracker_test`. The fixtures create and drop tables, so never point this variable at a development or production database.

Set `TEST_DATABASE_URL` to the dedicated test database, then run:

```bash
pytest -q
```

Pure financial rounding tests can run without PostgreSQL:

```bash
pytest -q tests/test_rounding.py
```

If `TEST_DATABASE_URL` is missing or does not identify the dedicated test database, the fixtures intentionally fail rather than risk using an unknown database.

## API

The FastAPI application is exposed as `app.main:app`. Start it locally with:

```bash
uvicorn app.main:app --reload
```

Health check: `GET /api/health`.

## Safety notes

- Keep production database dumps and exports outside the Git repository.
- Store production credentials in the deployment secret store.
- Back up production data and verify restoration independently before running production migrations.
- Production deployment is controlled by the manually gated workflow in `.github/workflows/production-deploy.yml`.
