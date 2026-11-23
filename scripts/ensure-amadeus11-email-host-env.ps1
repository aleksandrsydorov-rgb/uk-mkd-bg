# Windows helper mirroring scripts/ensure-amadeus11-email-host-env.sh
# Idempotent. Never prints secret values. Never overwrites an existing encryption key.
param(
  [Parameter(Mandatory = $false)]
  [string]$EnvFile = $(Join-Path $env:USERPROFILE '.amadeus11\env.local-email')
)

$ErrorActionPreference = 'Stop'

function Write-Log([string]$msg) { Write-Host $msg }

function Get-EnvValue([string]$path, [string]$key) {
  if (-not (Test-Path $path)) { return $null }
  foreach ($line in Get-Content $path) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }
    if ($t.Substring(0, $i).Trim() -ne $key) { continue }
    return $t.Substring($i + 1).Trim().Trim('"').Trim("'")
  }
  return $null
}

function Set-EnvValue([string]$path, [string]$key, [string]$value) {
  $lines = [System.Collections.Generic.List[string]]::new()
  if (Test-Path $path) {
    foreach ($line in Get-Content $path) { [void]$lines.Add([string]$line) }
  }
  $done = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    $t = $lines[$i].Trim()
    if ($t -and -not $t.StartsWith('#')) {
      $eq = $t.IndexOf('=')
      if ($eq -ge 1 -and $t.Substring(0, $eq).Trim() -eq $key) {
        $lines[$i] = "${key}=${value}"
        $done = $true
      }
    }
  }
  if (-not $done) {
    if ($lines.Count -gt 0 -and $lines[$lines.Count - 1].Trim() -ne '') { [void]$lines.Add('') }
    [void]$lines.Add("${key}=${value}")
  }
  Set-Content -Path $path -Value $lines.ToArray() -Encoding ascii
}

$dir = Split-Path -Parent $EnvFile
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
if (-not (Test-Path $EnvFile)) { New-Item -ItemType File -Path $EnvFile | Out-Null }

function Ensure-Once([string]$key, [scriptblock]$gen) {
  $existing = Get-EnvValue $EnvFile $key
  if ($existing) {
    Write-Log "OK  $key already set (left unchanged)"
    return
  }
  $generated = & $gen
  if (-not $generated) { throw "failed to generate $key" }
  Set-EnvValue $EnvFile $key $generated
  Write-Log "SET $key (created once)"
}

Ensure-Once 'EMAIL_SETTINGS_ENCRYPTION_KEY' {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

Ensure-Once 'EMAIL_WORKER_SECRET' {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

$sending = Get-EnvValue $EnvFile 'EMAIL_SENDING_ENABLED'
if ($null -eq $sending) {
  Set-EnvValue $EnvFile 'EMAIL_SENDING_ENABLED' 'true'
  Write-Log 'SET EMAIL_SENDING_ENABLED=true'
} elseif ([string]::IsNullOrWhiteSpace($sending)) {
  Set-EnvValue $EnvFile 'EMAIL_SENDING_ENABLED' 'true'
  Write-Log 'SET EMAIL_SENDING_ENABLED=true (was empty)'
} elseif ($sending -match '^(?i:false|0|no|off)$') {
  Write-Log "WARN EMAIL_SENDING_ENABLED=$sending (operator emergency left unchanged)"
} else {
  Write-Log "OK  EMAIL_SENDING_ENABLED=$sending"
}

if (-not (Get-EnvValue $EnvFile 'EMAIL_MAIL_PROVIDER')) {
  Set-EnvValue $EnvFile 'EMAIL_MAIL_PROVIDER' 'lettermint'
  Write-Log 'SET EMAIL_MAIL_PROVIDER=lettermint'
} else {
  Write-Log 'OK  EMAIL_MAIL_PROVIDER present'
}

Write-Log "Done. Env file: $EnvFile (do not commit or paste secrets)."
