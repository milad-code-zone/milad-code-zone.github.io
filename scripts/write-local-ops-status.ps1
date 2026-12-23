#requires -Version 5.1
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$AgentsBase64,
  [string]$OutputPath
)

$ErrorActionPreference = "Stop"

# $PSScriptRoot is empty inside param defaults when run via `powershell -File`
# in Windows PowerShell 5.1, so resolve the default path in the script body.
if (-not $OutputPath) { $OutputPath = Join-Path $PSScriptRoot "..\data\openbot-runtime.json" }
if (-not $OutputPath) { throw "Could not resolve the snapshot output path." }

try {
  $raw = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($AgentsBase64))
  $parsedAgents = ConvertFrom-Json -InputObject $raw
  if ($parsedAgents -is [System.Array]) { $inputAgents = $parsedAgents }
  else { $inputAgents = @($parsedAgents) }
  if ($inputAgents.Count -gt 200) { throw "Agent snapshot exceeds the 200-row safety limit." }
} catch {
  throw "Invalid OpenBot agent snapshot input."
}

$agents = @(
  foreach ($agent in $inputAgents) {
    if (-not $agent.name -or -not $agent.status) { continue }
    $name = ([string]$agent.name -replace '[\x00-\x1F\x7F]', '').Trim()
    if ($name.Length -gt 80) { $name = $name.Substring(0, 80) }
    $status = [string]$agent.status
    if ($status -notin @("ready", "working", "waiting", "stopped", "offline", "error")) { $status = "unknown" }
    $lastActivity = $null
    $parsedTime = [DateTimeOffset]::MinValue
    if ($agent.lastActivityAt -and [DateTimeOffset]::TryParse([string]$agent.lastActivityAt, [ref]$parsedTime)) {
      $lastActivity = $parsedTime.ToUniversalTime().ToString("o")
    }
    [pscustomobject]@{ name = $name; status = $status; last_activity_at = $lastActivity }
  }
)

$counts = [ordered]@{
  total = $agents.Count
  ready = @($agents | Where-Object status -eq "ready").Count
  working = @($agents | Where-Object status -eq "working").Count
  other = @($agents | Where-Object { $_.status -notin @("ready", "working") }).Count
}

$publicIp = $null
try {
  $candidate = (Invoke-RestMethod -Uri "https://api.ipify.org?format=json" -TimeoutSec 8).ip
  $parsedIp = $null
  if ([System.Net.IPAddress]::TryParse([string]$candidate, [ref]$parsedIp) -and
      -not [System.Net.IPAddress]::IsLoopback($parsedIp) -and
      -not $parsedIp.IsIPv6LinkLocal -and -not $parsedIp.IsIPv6SiteLocal) {
    $publicIp = $parsedIp.ToString()
  }
} catch {
  $publicIp = $null
}

$out = [ordered]@{
  schema_version = 1
  generated_at = [DateTime]::UtcNow.ToString("o")
  source = "OpenBot list_agents snapshot + publishing host egress check"
  agents = $agents
  summary = $counts
  token_usage_today = $null
  token_usage_note = "No verified OpenBot daily token counter is exposed to this local publisher."
  publisher_host_public_ip = $publicIp
}

$directory = Split-Path -Parent $OutputPath
New-Item -ItemType Directory -Force -Path $directory | Out-Null
$tempPath = $OutputPath + ".tmp"
$json = $out | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($tempPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Move-Item -LiteralPath $tempPath -Destination $OutputPath -Force
Write-Host ("Local ops snapshot written: {0} agents; ready={1}; working={2}; public_ip={3}" -f $counts.total, $counts.ready, $counts.working, [bool]$publicIp)
