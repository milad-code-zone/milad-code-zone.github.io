#requires -Version 5.1
<#
  Publish the latest Tehran housing report to the static site, then deploy.

  1. scripts/publish-report.ps1  -> financial/ (latest Tehran housing report + archive + reports.json)

  Gold/USD data (data/gold.json) is NOT handled here: the GitHub Action
  "Refresh market data" pulls it from the mcz-api Cloudflare Worker every 15 minutes,
  so it stays fresh without the laptop. push-site.ps1 keeps the repo's gold files.

  Usage:
    ./scripts/publish-all.ps1
    ./scripts/publish-all.ps1 -Push -Message "Publish latest housing report"
#>
[CmdletBinding()]
param(
  [switch]$Push,
  [string]$Message = "Publish latest housing report"
)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

& (Join-Path $here "publish-report.ps1")

if ($Push) {
  $pushScript = Join-Path (Split-Path -Parent $here) "tools/push-site.ps1"
  if (-not (Test-Path $pushScript)) { throw "push-site.ps1 not found at $pushScript" }
  & $pushScript -Action deploy -Message $Message
}
