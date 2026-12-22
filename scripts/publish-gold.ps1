#requires -Version 5.1
<#
  publish-gold.ps1 — turn the gold-monitor data log into data/gold.json for the static site.

  Reads the newest GOLD/USD lines from market-prices.txt (written every 5 minutes by the
  gold-monitor fetcher) and writes site/data/gold.json with:
    latest, previous, change, intraday series (last 96 readings), daily closes (last 30 days).

  Usage:
    ./scripts/publish-gold.ps1
    ./scripts/publish-gold.ps1 -Source "G:/.../market-prices.txt" -SiteRoot "G:/.../site"
#>
[CmdletBinding()]
param(
  [string]$Source = "G:/AI/hermes-home/Projects/gold-monitor/data/market-prices.txt",
  [string]$SiteRoot
)
$ErrorActionPreference = "Stop"
if (-not $SiteRoot) { $SiteRoot = Split-Path -Parent $PSScriptRoot }
if (-not (Test-Path $Source)) { throw "Gold data log not found: $Source" }

$rx = '^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \| GOLD=([\d,]+) \| USD=([\d,]+)'
$rows = New-Object System.Collections.Generic.List[object]
$reader = [System.IO.File]::OpenText($Source)
try {
  while ($null -ne ($line = $reader.ReadLine())) {
    if ($line -match $rx) {
      $rows.Add([pscustomobject]@{
        t = $Matches[1]
        g = [int64]($Matches[2] -replace ',', '')
        u = [int64]($Matches[3] -replace ',', '')
      })
    }
  }
} finally { $reader.Close() }

if ($rows.Count -lt 1) { throw "No GOLD/USD rows found in $Source" }

function To-Iso([string]$local) {
  # log timestamps are Tehran local time (UTC+03:30, no DST since 2022)
  return ($local -replace ' ', 'T') + '+03:30'
}

$last = $rows[$rows.Count - 1]
$prev = if ($rows.Count -ge 2) { $rows[$rows.Count - 2] } else { $last }

function Change($cur, $old) {
  $d = [double]$cur - [double]$old
  $p = if ($old -ne 0) { [math]::Round(($d / [double]$old) * 100, 3) } else { 0 }
  return @{ change = [int64]$d; pct = $p }
}
$cg = Change $last.g $prev.g
$cu = Change $last.u $prev.u

# intraday series: readings from the last 24 hours before the newest reading
$cutoff = [datetime]::ParseExact($last.t, 'yyyy-MM-dd HH:mm:ss', $null).AddHours(-24)
$tail = @($rows | Where-Object { [datetime]::ParseExact($_.t, 'yyyy-MM-dd HH:mm:ss', $null) -ge $cutoff })
if ($tail.Count -lt 2) {
  $from = [Math]::Max(0, $rows.Count - 48)
  $tail = @($rows.GetRange($from, $rows.Count - $from))
}
$series = @($tail | ForEach-Object { @{ t = (To-Iso $_.t); g = $_.g; u = $_.u } })

# daily closes: last reading of each day, last 30 days
$byDay = [ordered]@{}
foreach ($r in $rows) {
  $d = $r.t.Substring(0, 10)
  $byDay[$d] = $r
}
$dayKeys = @($byDay.Keys)
$from = [Math]::Max(0, $dayKeys.Count - 30)
$to = $dayKeys.Count - 1
$dayKeys = @($dayKeys[$from..$to])
$daily = @()
$prevClose = $null
foreach ($d in $dayKeys) {
  $r = $byDay[$d]
  $dp = if ($prevClose -and $prevClose -ne 0) { [math]::Round((([double]$r.g - [double]$prevClose) / [double]$prevClose) * 100, 2) } else { $null }
  $daily += @{ d = $d; g = $r.g; u = $r.u; pct = $dp }
  $prevClose = $r.g
}

$srcTime = [datetime]::ParseExact($last.t, 'yyyy-MM-dd HH:mm:ss', $null)
$ageMin = [math]::Round(((Get-Date) - $srcTime).TotalMinutes, 1)

$out = [ordered]@{
  generated_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  source_time   = (To-Iso $last.t)
  age_minutes   = $ageMin
  stale         = ($ageMin -gt 30)
  unit          = "toman"
  gold          = @{ price = $last.g; prev = $prev.g; change = $cg.change; pct = $cg.pct; kalay = 18 }
  usd           = @{ price = $last.u; prev = $prev.u; change = $cu.change; pct = $cu.pct }
  series        = $series
  daily         = $daily
}

$dir = Join-Path $SiteRoot 'data'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$json = $out | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText((Join-Path $dir 'gold.json'), $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ("gold.json: gold={0} usd={1} readings={2} days={3} age={4}min" -f $last.g, $last.u, $series.Count, $daily.Count, $ageMin)
