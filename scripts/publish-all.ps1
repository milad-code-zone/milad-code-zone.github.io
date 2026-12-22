#requires -Version 5.1
<#
  publish-all.ps1 — refresh every dynamic dataset of the static site, then optionally deploy.

  1. scripts/publish-report.ps1  -> financial/ (latest Tehran housing report + archive + reports.json)
  2. scripts/publish-gold.ps1    -> data/gold.json (18K gold + USD, intraday series, daily closes)

  Usage:
    ./scripts/publish-all.ps1
    ./scripts/publish-all.ps1 -Push -Message "Publish latest report and gold prices"
#>
[CmdletBinding()]
param(
  [switch]$Push,
  [string]$Message = "Publish latest report and gold prices"
)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

& (Join-Path $here "publish-report.ps1")
& (Join-Path $here "publish-gold.ps1")

if ($Push) {
  $pushScript = Join-Path (Split-Path -Parent $here) "tools/push-site.ps1"
  if (-not (Test-Path $pushScript)) { throw "push-site.ps1 not found at $pushScript" }
  & $pushScript -Action deploy -Message $Message
}
