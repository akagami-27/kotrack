# KoTrack PostgreSQL backup + isolated restore verification
# Windows PowerShell 5.1+ / PowerShell 7+
# REVIEW CONFIGURATION BEFORE RUNNING. This script never restores into production.
# It will refuse to run until the restore target is explicitly confirmed as isolated.

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

# ---------------- CONFIGURATION: verify every value ----------------
$ExpectedContext        = ''       # REQUIRED: exact kubectl context name
$Namespace              = 'app'
$ProductionPod          = ''       # REQUIRED: exact PostgreSQL pod name
$ProductionContainer    = ''       # REQUIRED if pod has >1 container; otherwise ''
$ProductionDbName       = 'og'
$ProductionDbUser       = 'postgres'
$ProductionPasswordFile = '/opt/bitnami/postgresql/secrets/postgres-password'

# Must be a SEPARATE, disposable PostgreSQL instance; never production.
$RestoreHost                  = '' # REQUIRED: isolated restore server hostname/IP
$RestorePort                  = 5432
$RestoreDbName                = 'kotrack_restore_verify' # create this empty DB beforehand
$RestoreDbUser                = '' # REQUIRED: account permitted to restore objects
$RestoreSslMode               = 'require'
$ConfirmIsolatedRestoreTarget = $false # set $true only after independent verification

# ---------------- LOCAL OUTPUT DIRECTORIES ----------------
$BackupDir   = Join-Path $HOME 'kotrack_backups'
$LogsDir     = Join-Path $BackupDir 'logs'
$EvidenceDir = Join-Path $BackupDir 'evidence'
foreach ($dir in @($BackupDir, $LogsDir, $EvidenceDir)) {
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
}

$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd_HHmmss'Z'")
$dumpName = "kotrack_og_${timestamp}.dump"
$podDumpPath = "/tmp/$dumpName"
$podLogPath = "/tmp/kotrack_dump_${timestamp}.log"
$localDumpPath = Join-Path $BackupDir $dumpName
$restoreLogPath = Join-Path $LogsDir "restore_${timestamp}.log"
$archiveListLog = Join-Path $LogsDir "pg_restore_list_${timestamp}.log"
$evidencePath = Join-Path $EvidenceDir "backup_restore_evidence_${timestamp}.txt"
$evidence = [System.Collections.Generic.List[string]]::new()
$evidence.Add('KoTrack PostgreSQL backup and isolated restore verification')
$evidence.Add("Started UTC: $((Get-Date).ToUniversalTime().ToString('o'))")
$evidence.Add("Namespace: $Namespace")
$evidence.Add("Production database: $ProductionDbName")
$evidence.Add("Restore database: $RestoreDbName")
$evidence.Add("Local dump path: $localDumpPath")

function Stop-Runbook([string]$Message) {
    $evidence.Add('STATUS: FAILED')
    $evidence.Add("Failure: $Message")
    $evidence.Add("Finished UTC: $((Get-Date).ToUniversalTime().ToString('o'))")
    $evidence | Set-Content -LiteralPath $evidencePath -Encoding UTF8
    throw $Message
}
function Invoke-Kubectl([string[]]$Arguments) {
    $output = & kubectl @Arguments 2>&1
    $code = $LASTEXITCODE
    if ($code -ne 0) { Stop-Runbook "kubectl failed ($code): $($output -join "`n")" }
    return ($output -join "`n")
}
function Invoke-LocalTool([string]$Tool, [string[]]$Arguments, [string]$LogPath) {
    $output = & $Tool @Arguments 2>&1
    $code = $LASTEXITCODE
    $output | Out-File -LiteralPath $LogPath -Encoding utf8
    if ($code -ne 0) { Stop-Runbook "$Tool failed ($code). See $LogPath" }
    return ($output -join "`n")
}

# ---------------- PRE-FLIGHT ----------------
if ([string]::IsNullOrWhiteSpace($ExpectedContext) -or
    [string]::IsNullOrWhiteSpace($ProductionPod) -or
    [string]::IsNullOrWhiteSpace($RestoreHost) -or
    [string]::IsNullOrWhiteSpace($RestoreDbUser)) {
    Stop-Runbook 'Configuration incomplete. Set ExpectedContext, ProductionPod, RestoreHost, and RestoreDbUser.'
}
if (-not $ConfirmIsolatedRestoreTarget) {
    Stop-Runbook 'Restore target not confirmed. Set ConfirmIsolatedRestoreTarget = $true only after verifying it is isolated and disposable.'
}
if (-not (Get-Command kubectl -ErrorAction SilentlyContinue)) { Stop-Runbook 'kubectl is not installed/on PATH.' }
foreach ($tool in @('pg_restore','psql')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Stop-Runbook "Required local tool '$tool' is not installed/on PATH." }
}
$currentContext = (Invoke-Kubectl @('config','current-context')).Trim()
if ($currentContext -ne $ExpectedContext) { Stop-Runbook "kubectl context mismatch. Expected '$ExpectedContext'; got '$currentContext'." }
$podJson = Invoke-Kubectl @('-n',$Namespace,'get','pod',$ProductionPod,'-o','json') | ConvertFrom-Json
$containers = @($podJson.spec.containers | ForEach-Object { $_.name })
if ($ProductionContainer) {
    if ($containers -notcontains $ProductionContainer) { Stop-Runbook "Container '$ProductionContainer' not found. Available: $($containers -join ', ')" }
} elseif ($containers.Count -gt 1) {
    Stop-Runbook "Pod has multiple containers ($($containers -join ', ')); set ProductionContainer explicitly."
} else { $ProductionContainer = $containers[0] }
$evidence.Add("Kubernetes context: $currentContext")
$evidence.Add("Production pod/container: $ProductionPod / $ProductionContainer")

$null = Invoke-Kubectl @('-n',$Namespace,'exec',$ProductionPod,'-c',$ProductionContainer,'--','sh','-c','test -r "$1" && test -s "$1"','sh',$ProductionPasswordFile)
$evidence.Add('Production password file readable/non-empty; contents not recorded')

# ---------------- CREATE PRODUCTION LOGICAL BACKUP ----------------
$backupScript = @'
set -eu
DUMP_TARGET="$1"; LOG_TARGET="$2"; PASSWORD_FILE="$3"; DB_NAME="$4"; DB_USER="$5"
test -r "$PASSWORD_FILE" && test -s "$PASSWORD_FILE"
export PGPASSWORD="$(cat "$PASSWORD_FILE")"
pg_dump -U "$DB_USER" -h 127.0.0.1 -p 5432 -d "$DB_NAME" -F c -b -v -f "$DUMP_TARGET" > "$LOG_TARGET" 2>&1
unset PGPASSWORD
test -s "$DUMP_TARGET"
sha256sum "$DUMP_TARGET"
stat -c '%s' "$DUMP_TARGET"
'@
$remoteOutput = Invoke-Kubectl @('-n',$Namespace,'exec',$ProductionPod,'-c',$ProductionContainer,'--','sh','-c',$backupScript,'sh',$podDumpPath,$podLogPath,$ProductionPasswordFile,$ProductionDbName,$ProductionDbUser)
$remoteLines = @($remoteOutput -split "`r?`n" | Where-Object { $_.Trim() })
$hashLine = $remoteLines | Where-Object { $_ -match '^[a-fA-F0-9]{64}\s+' } | Select-Object -Last 1
$sizeLine = $remoteLines | Where-Object { $_ -match '^\d+$' } | Select-Object -Last 1
if (-not $hashLine -or -not $sizeLine) { Stop-Runbook "Unable to parse remote hash/size. Output: $remoteOutput" }
$remoteHash = (($hashLine -split '\s+')[0]).ToLowerInvariant()
$remoteSize = [int64]$sizeLine
if ($remoteSize -le 0) { Stop-Runbook 'Remote dump is empty.' }
$evidence.Add("Remote SHA-256: $remoteHash")
$evidence.Add("Remote size bytes: $remoteSize")

$copyOutput = & kubectl -n $Namespace cp "${ProductionPod}:$podDumpPath" $localDumpPath -c $ProductionContainer 2>&1
if ($LASTEXITCODE -ne 0) { Stop-Runbook "kubectl cp failed: $($copyOutput -join "`n")" }
if (-not (Test-Path -LiteralPath $localDumpPath)) { Stop-Runbook 'Downloaded dump does not exist.' }
$localHash = (Get-FileHash -LiteralPath $localDumpPath -Algorithm SHA256).Hash.ToLowerInvariant()
$localSize = [int64](Get-Item -LiteralPath $localDumpPath).Length
if ($localHash -ne $remoteHash) { Stop-Runbook "SHA-256 mismatch: remote=$remoteHash local=$localHash" }
if ($localSize -ne $remoteSize) { Stop-Runbook "File size mismatch: remote=$remoteSize local=$localSize" }
$evidence.Add("Local SHA-256: $localHash")
$evidence.Add("Local size bytes: $localSize")
$evidence.Add('Remote/local checksum and size match: PASS')

$listing = Invoke-LocalTool 'pg_restore' @('--list',$localDumpPath) $archiveListLog
if ([string]::IsNullOrWhiteSpace($listing)) { Stop-Runbook 'pg_restore --list returned an empty listing.' }
$evidence.Add('pg_restore --list archive validation: PASS')

# ---------------- SOURCE ROW COUNTS ----------------
# Table names are discovered from public schema; each count query uses a safely quoted identifier.
$listTablesScript = @'
set -eu
PASSWORD_FILE="$1"; DB_NAME="$2"; DB_USER="$3"
export PGPASSWORD="$(cat "$PASSWORD_FILE")"
psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$DB_USER" -h 127.0.0.1 -p 5432 -d "$DB_NAME" -c "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;"
'@
$tableText = Invoke-Kubectl @('-n',$Namespace,'exec',$ProductionPod,'-c',$ProductionContainer,'--','sh','-c',$listTablesScript,'sh',$ProductionPasswordFile,$ProductionDbName,$ProductionDbUser)
$tableNames = @($tableText -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_]*$' })
if ($tableNames.Count -eq 0) { Stop-Runbook 'No public tables were discovered.' }
$sourceCounts = @{}
foreach ($table in $tableNames) {
    $quoted = '"' + ($table -replace '"','""') + '"'
    $query = "SELECT count(*) FROM public.$quoted;"
    $countScript = @'
set -eu
PASSWORD_FILE="$1"; DB_NAME="$2"; DB_USER="$3"; QUERY="$4"
export PGPASSWORD="$(cat "$PASSWORD_FILE")"
psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$DB_USER" -h 127.0.0.1 -p 5432 -d "$DB_NAME" -c "$QUERY"
'@
    $countText = Invoke-Kubectl @('-n',$Namespace,'exec',$ProductionPod,'-c',$ProductionContainer,'--','sh','-c',$countScript,'sh',$ProductionPasswordFile,$ProductionDbName,$ProductionDbUser,$query)
    $value = $countText.Trim()
    if ($value -notmatch '^\d+$') { Stop-Runbook "Invalid source row count for '$table': '$value'" }
    $sourceCounts[$table] = [int64]$value
}
$evidence.Add('Source row counts:')
foreach ($table in ($sourceCounts.Keys | Sort-Object)) { $evidence.Add("$table|$($sourceCounts[$table])") }

# ---------------- ISOLATED RESTORE TARGET ----------------
if ([string]::IsNullOrWhiteSpace($env:KOTRACK_RESTORE_PGPASSWORD)) {
    Stop-Runbook 'Set KOTRACK_RESTORE_PGPASSWORD in this PowerShell session for the isolated restore database. Do not place it in this file.'
}
# Set libpq environment variables; never log the password.
$env:PGPASSWORD = $env:KOTRACK_RESTORE_PGPASSWORD
$env:PGSSLMODE = $RestoreSslMode
try {
    $identity = & psql -X -q -A -t -v ON_ERROR_STOP=1 -h $RestoreHost -p $RestorePort -U $RestoreDbUser -d $RestoreDbName -c "SELECT current_database() || '|' || COALESCE(inet_server_addr()::text,'local') || '|' || COALESCE(inet_server_port()::text,'local');" 2>&1
    if ($LASTEXITCODE -ne 0) { Stop-Runbook "Cannot connect to isolated restore target: $($identity -join "`n")" }
    $identityText = ($identity -join '').Trim()
    if ($identityText -notlike "$RestoreDbName|*") { Stop-Runbook "Unexpected restore database identity: $identityText" }
    $evidence.Add("Restore target identity: $identityText")

    $emptyCheck = & psql -X -q -A -t -v ON_ERROR_STOP=1 -h $RestoreHost -p $RestorePort -U $RestoreDbUser -d $RestoreDbName -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f');" 2>&1
    if ($LASTEXITCODE -ne 0) { Stop-Runbook "Cannot inspect restore target: $($emptyCheck -join "`n")" }
    if (($emptyCheck -join '').Trim() -ne '0') { Stop-Runbook 'Restore target public schema is not empty. Refusing to overwrite existing objects.' }
    $evidence.Add('Restore target public schema empty: PASS')

    $restoreOutput = & pg_restore --verbose --no-owner --no-privileges --exit-on-error --host $RestoreHost --port $RestorePort --username $RestoreDbUser --dbname $RestoreDbName $localDumpPath 2>&1
    $restoreCode = $LASTEXITCODE
    $restoreOutput | Out-File -LiteralPath $restoreLogPath -Encoding utf8
    if ($restoreCode -ne 0) { Stop-Runbook "pg_restore failed ($restoreCode); inspect $restoreLogPath" }
    $evidence.Add('Restore into isolated target: PASS')
    $evidence.Add("Restore log: $restoreLogPath")

    $restoreCounts = @{}
    foreach ($table in $sourceCounts.Keys) {
        $quoted = '"' + ($table -replace '"','""') + '"'
        $query = "SELECT count(*) FROM public.$quoted;"
        $result = & psql -X -q -A -t -v ON_ERROR_STOP=1 -h $RestoreHost -p $RestorePort -U $RestoreDbUser -d $RestoreDbName -c $query 2>&1
        if ($LASTEXITCODE -ne 0) { Stop-Runbook "Could not count restored table '$table': $($result -join "`n")" }
        $value = ($result -join '').Trim()
        if ($value -notmatch '^\d+$') { Stop-Runbook "Invalid restored count for '$table': '$value'" }
        $restoreCounts[$table] = [int64]$value
        if ($restoreCounts[$table] -ne $sourceCounts[$table]) {
            Stop-Runbook "Row-count mismatch for '$table': source=$($sourceCounts[$table]) restored=$($restoreCounts[$table])"
        }
    }
    $evidence.Add('Restored row counts:')
    foreach ($table in ($restoreCounts.Keys | Sort-Object)) { $evidence.Add("$table|$($restoreCounts[$table])") }
    $evidence.Add("Row count comparison: PASS ($($sourceCounts.Count) tables)")
}
finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:\PGSSLMODE -ErrorAction SilentlyContinue
    Remove-Item Env:\KOTRACK_RESTORE_PGPASSWORD -ErrorAction SilentlyContinue
}

# ---------------- CLEANUP + EVIDENCE ----------------
# Only temporary dump/log files in the production pod are removed; local backup is retained.
$cleanupScript = 'rm -f -- "$1" "$2"'
$null = Invoke-Kubectl @('-n',$Namespace,'exec',$ProductionPod,'-c',$ProductionContainer,'--','sh','-c',$cleanupScript,'sh',$podDumpPath,$podLogPath)
$evidence.Add('Temporary pod dump/log cleanup: PASS')
$evidence.Add('STATUS: PASS')
$evidence.Add("Finished UTC: $((Get-Date).ToUniversalTime().ToString('o'))")
$evidence | Set-Content -LiteralPath $evidencePath -Encoding UTF8
Write-Host "Backup and isolated restore verification completed." -ForegroundColor Green
Write-Host "Backup:   $localDumpPath"
Write-Host "Restore log: $restoreLogPath"
Write-Host "Evidence: $evidencePath"
Write-Host "SHA-256:  $localHash"
Write-Host "Size:     $localSize bytes"
