# KoTrack

KoTrack is a web application for tracking shared drink sessions, splitting session costs between participants, recording payments, and supporting administrative payment reconciliation.

## Technology

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Python 3.13, FastAPI, SQLAlchemy
- **Database:** PostgreSQL
- **Schema migrations:** Alembic
- **Deployment:** Docker images published to Harbor and Kubernetes deployment workflows

## Repository layout

```text
.
├── backend/                 # FastAPI application, models, services, tests and migrations
├── frontend/                # React application
├── ops/                     # Backup and restore verification runbooks
└── .github/workflows/       # CI and manually gated production deployment
```

## Local development

### Backend

Use a dedicated development PostgreSQL database. Do not point test commands at production.

```bash
cd backend
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
```

Set `DATABASE_URL` in your local environment or an ignored `.env` file, then apply migrations:

```bash
alembic upgrade head
```

Run the backend tests against a separate disposable database named `drink_tracker_test`:

```bash
# Set TEST_DATABASE_URL to the dedicated test database first.
pytest -q
```

The test fixtures create and drop database tables. Never set `TEST_DATABASE_URL` to a development or production database.

### Frontend

```bash
cd frontend
npm ci
npm run dev
```

Validate the frontend before submitting changes:

```bash
npm run lint
npm run build
npm audit --audit-level=high
```

## Database migration safety

- Keep Alembic revisions in `backend/alembic/versions/`.
- Validate that the migration graph has one intended head.
- Test migrations against a disposable PostgreSQL database before deployment.
- Back up production data and independently verify restore evidence before a production migration.
- Production deployment is manually dispatched and gated; do not bypass its approval and backup-evidence checks.

## Production PostgreSQL backup and restore verification

Before every production schema migration or release that may change database state, create a fresh backup and prove that it can be restored into an isolated PostgreSQL instance. The backup/restore test performed on 2026-12-22 is the reference procedure.

### Safety rules

- Run commands from the KoTrack repository root in PowerShell.
- Use the approved Kubernetes context and confirm it before creating a backup Job. The production database is reached through the backend application's `DATABASE_URL` stored in Kubernetes Secret `kotrack-secrets`, key `DATABASE_URL`, in namespace `app`.
- Never print, copy into chat, or write the database URL/password into a manifest, command history, evidence file, or Git.
- Use PostgreSQL client tools matching the production major version. The verified production and restore version was PostgreSQL **18.4**.
- The backup operation is read-only against production. Restore only into a separately created, disposable local Docker PostgreSQL database. Never point `pg_restore` at production.
- Keep dumps, logs, and evidence outside this repository, for example under `$HOME\kotrack_backups`.
- Do not run a production migration until the archive checksum, archive structure, isolated restore, table counts, and production Alembic revision have been checked.

### 1. Confirm the production target and current schema revision

Discover the current backend pod; do not reuse a stale pod name:

```powershell
$kubeconfig = "$env:LOCALAPPDATA\Temp\kotrack-rancher-kubeconfig-systemca.yaml"
kubectl --kubeconfig $kubeconfig config current-context
kubectl --kubeconfig $kubeconfig -n app get pods -l app=kotrack-backend -o wide
```

Use the current backend pod/deployment to read the Alembic revision without displaying environment variables or the database URL:

```powershell
kubectl --kubeconfig $kubeconfig -n app exec deployment/kotrack-backend -- python -c "import os; from sqlalchemy import create_engine, text; u=os.environ['DATABASE_URL'].replace('postgresql+psycopg://','postgresql://',1); e=create_engine(u); c=e.connect(); print('Production database:', c.execute(text('SELECT current_database()')).scalar()); print('Production Alembic revision:', c.execute(text('SELECT version_num FROM alembic_version')).scalar()); c.close(); e.dispose()"
```

Stop if the context, database identity, or revision is unexpected. Record the revision in the evidence.

### 2. Create a one-off PostgreSQL 18.4 backup Job

Create a uniquely named one-off Job in namespace `app` using image `postgres:18.4`. Inject `DATABASE_URL` only through a Secret reference:

```yaml
env:
  - name: DATABASE_URL
    valueFrom:
      secretKeyRef:
        name: kotrack-secrets
        key: DATABASE_URL
```

The Job's container command should:
1. Read `DATABASE_URL` from its environment without echoing it.
2. Convert the SQLAlchemy scheme prefix `postgresql+psycopg://` to the libpq-compatible `postgresql://` form in memory.
3. Assert that the connected database is `og` before dumping.
4. Run `pg_dump --format=custom --verbose --file=/backup/kotrack_og_<UTC timestamp>.dump "$PGURL"`.
5. Check that the archive exists and is non-empty; record `sha256sum` and `stat -c %s` output.
6. Keep the Job container alive temporarily (for example, `sleep 1800`) so the archive can be copied with `kubectl cp`.

Use a unique Job name such as `kotrack-backup-<UTC timestamp>`, a temporary writable volume mounted at `/backup`, and `restartPolicy: Never`. Review the rendered Job before applying it. Do not put the URL or password in the Job YAML; only the Secret reference belongs there.

After the Job completes the dump step, identify its pod and copy the archive to the local backup directory:

```powershell
$backupDir = Join-Path $HOME "kotrack_backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
kubectl --kubeconfig $kubeconfig -n app get pods -l job-name=<backup-job-name>
kubectl --kubeconfig $kubeconfig -n app cp <backup-pod>:/backup/<archive-name> (Join-Path $backupDir "<archive-name>")
Get-FileHash (Join-Path $backupDir "<archive-name>") -Algorithm SHA256
(Get-Item (Join-Path $backupDir "<archive-name>")).Length
```

Compare the local SHA-256 and byte size with the values reported by the Job. They must match exactly. If they differ, reject the backup and investigate; do not use it for deployment approval.

### 3. Validate and restore in an isolated Docker database

Use a local PostgreSQL **18.4** container and a dedicated empty database, separate from production. The verified example used:

- Container: `kotrack-restore-verify`
- Database: `kotrack_restore_verify`
- Host binding: `127.0.0.1:55433`

First validate the archive's table-of-contents listing:

```powershell
docker run --rm -v "${backupDir}:/backup:ro" postgres:18.4 pg_restore --list "/backup/<archive-name>"
```

Start/prepare the isolated container with a local-only port binding and create the empty restore database. Confirm the container identity and PostgreSQL version before restoring. Do not reuse a container/database that contains valuable data. Copy the dump into the container, then restore with ownership/privilege restoration disabled:

```powershell
docker cp (Join-Path $backupDir "<archive-name>") kotrack-restore-verify:/tmp/backup.dump
docker exec kotrack-restore-verify pg_restore --verbose --no-owner --no-privileges --exit-on-error -U <restore-user> -d kotrack_restore_verify /tmp/backup.dump
```

Use the actual restore user configured for the disposable container. The restore command must exit successfully. Keep the restore log.

### 4. Verify the restored database and create evidence

In the isolated database, verify all of the following:

- PostgreSQL server version is 18.4 and the current database is `kotrack_restore_verify`.
- `pg_restore --list` recognizes the custom-format archive.
- The restore completed without errors.
- The restored schema contains the expected application tables.
- Capture row counts for each application table and inspect the restored `alembic_version` revision.
- Confirm that the production database was not modified by the restore test.

For a compact table inventory and row counts, run a read-only query in the isolated database. Review the table names before using dynamic SQL:

```powershell
docker exec kotrack-restore-verify psql -X -U <restore-user> -d kotrack_restore_verify -c "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;"
```

Create a plain-text evidence record outside the repository, for example `$HOME\kotrack_backups\KOTRACK-BR-<UTC timestamp>.txt`. Include:

- Restore Evidence ID (format: `KOTRACK-BR-<UTC timestamp>`) and corresponding backup ID.
- UTC timestamp, source database name, PostgreSQL version, archive filename, byte size, and SHA-256.
- Isolated container/database identity and restore command result.
- Number of restored tables, row-count verification result, and restored Alembic revision.
- Archive-list validation, checksum verification, restore verification, and production-unchanged result.
- Explicitly state whether row counts were compared with live production counts. Do not claim a source comparison if only restored-database counts were collected.

Never include credentials, connection strings, or personal/financial row contents in the evidence. Keep the dump, restore logs, and evidence file together under the local backup directory, not in Git.

### 5. Use the evidence for production deployment approval

Before dispatching `.github/workflows/production-deploy.yml`, inspect the evidence and confirm the production Alembic revision matches the reviewed migration path. Enter only the evidence identifier in the workflow input `backup_restore_test_id`; the workflow currently checks that this field is non-empty and does **not** independently read or validate the evidence file. The identifier is an operator attestation, not automated proof.

After deployment, verify the running backend's Alembic revision and application health. Do not delete the local dump or evidence until the release has been verified and the retention policy permits cleanup.

### 6. Reference backup from 2026-12-22

The completed verification is a reference example, not a reusable backup. It used:

- Backup Job: `kotrack-backup-20261222t204423z`
- Archive: `kotrack_og_20261222T204423Z.dump`
- Archive size: `15,511,273` bytes
- SHA-256: `18262cd5ea4a510ce32f8a47cb7544189a20806fc4959c5621def71c87038aff`
- Isolated restore container/database: `kotrack-restore-verify` / `kotrack_restore_verify`
- Restore result: PASS; 11 tables restored
- Restored Alembic revision: `b3c0f16e8a92`
- Evidence ID: `KOTRACK-BR-20261222T204423Z`

That evidence recorded 1,273 rows across 10 application tables in the restored database. Those counts were **not independently compared with live production counts**. The production revision was separately read from the running backend and matched the restored revision.

## Sensitive and local-only files

Do not commit database dumps, production exports, local environment snapshots, credentials, reconciliation payloads, or generated backup copies. The repository `.gitignore` excludes the known local artifacts. Keep real secrets in the approved secret store or local ignored environment files.

## CI

GitHub Actions validates frontend lint/build/dependencies, backend migrations/tests, secret scanning, Python static analysis, and container image security. Production publishing and deployment use the separately gated production workflow.
