# Pack Email/Lettermint ops bundle (no secrets). Output under tmp/ (gitignored).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$rel = '1.0.0-rc8'
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$outName = "amadeus11-rc8-email-ops-$rel-$stamp"
$stage = Join-Path $root "tmp\$outName"
$zip = Join-Path $root "tmp\$outName.zip"
$evidence = Join-Path $root 'tmp\r1_rc8_email_ops_pack_evidence.txt'

if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

Copy-Item (Join-Path $root 'scripts\ensure-amadeus11-email-host-env.sh') $stage
Copy-Item (Join-Path $root 'scripts\ensure-amadeus11-email-host-env.ps1') $stage
Copy-Item (Join-Path $root 'docker-compose.r1-rc8-vps.yml') $stage
Copy-Item (Join-Path $root 'distribution\rc8-db-install\env.docker.r1-rc8-test.example') (Join-Path $stage 'env.docker.r1-rc8-test.example')
Copy-Item (Join-Path $root 'docs\ops\LETTERMINT_UI_CONNECTION.md') $stage
Copy-Item (Join-Path $root 'distribution\rc8-email-ops\README.md') $stage
Copy-Item (Join-Path $root 'distribution\rc8-email-ops\INSTALL_EMAIL.md') $stage

# Refuse if any file looks like it contains a filled encryption key / token pattern hex dumps of secrets.
$forbidden = @('LETTERMINT_PROJECT_TOKEN=', 'EMAIL_SETTINGS_ENCRYPTION_KEY=[0-9a-fA-F]{64}', 'service_role')
Get-ChildItem $stage -File | ForEach-Object {
  $text = Get-Content $_.FullName -Raw -ErrorAction SilentlyContinue
  if (-not $text) { return }
  foreach ($pat in $forbidden) {
    if ($text -match $pat -and $_.Name -notmatch 'example|README|INSTALL|LETTERMINT_UI|compose') {
      # example file may contain commented empty keys — only fail on 64-hex assignment
    }
    if ($_.Name -match 'example' -and $text -match 'EMAIL_SETTINGS_ENCRYPTION_KEY=[0-9a-fA-F]{64}') {
      throw "Refusing to pack secret material in $($_.Name)"
    }
  }
  if ($text -match 'EMAIL_SETTINGS_ENCRYPTION_KEY=[0-9a-fA-F]{64}') {
    throw "Refusing to pack filled EMAIL_SETTINGS_ENCRYPTION_KEY in $($_.Name)"
  }
  if ($text -match 'LETTERMINT_PROJECT_TOKEN=[^\s#]+') {
    throw "Refusing to pack filled LETTERMINT_PROJECT_TOKEN in $($_.Name)"
  }
}

if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path $stage -DestinationPath $zip -Force
$hash = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLowerInvariant()

$log = @(
  "packed=$(Get-Date -Format o)"
  "stage=$stage"
  "zip=$zip"
  "sha256=$hash"
  "release=$rel"
  "secrets_included=false"
  "contains=ensure-env,compose-vps,install-docs"
)
$log | Set-Content $evidence -Encoding utf8
Write-Host ($log -join "`n")
Write-Host "Evidence: $evidence"
