#requires -Version 5.1
<#
  publish-report.ps1 — publish a generated HTML report into the personal site.

  Copies a report into the site, injects a site navigation bar, archives the
  dated copy and updates financial/reports.json so /financial/ always lists it.

  Examples:
    ./scripts/publish-report.ps1
    ./scripts/publish-report.ps1 -Source "G:/.../reports/latest.html" -Slug tehran-house-price -Title "قیمت مسکن تهران"
    ./scripts/publish-report.ps1 -Push          # also commit and push to GitHub
#>
[CmdletBinding()]
param(
  [string]$Source = "G:/AI/OpenBot-Data/User-OpenBot/Agents/agent-c37a58f4-659b-4ea6-a3ec-21398f64b634/tehran-housing/reports/latest.html",
  [string]$Slug = "tehran-house-price",
  [string]$Title = "قیمت مسکن تهران",
  [string]$SiteRoot,
  [string]$Date,
  [switch]$Push
)

$ErrorActionPreference = "Stop"

if (-not $SiteRoot) { $SiteRoot = Split-Path -Parent $PSScriptRoot }
if (-not (Test-Path $Source)) { throw "Report not found: $Source" }

# ---------- Gregorian -> Jalali ----------
function ConvertTo-Jalali([datetime]$d) {
  $gy = $d.Year; $gm = $d.Month; $gd = $d.Day
  $g_d_m = @(0,31,59,90,120,151,181,212,243,273,304,334)
  $gy2 = if ($gm -gt 2) { $gy + 1 } else { $gy }
  $days = 355666 + (365 * $gy) + [int][math]::Floor(($gy2 + 3) / 4) - [int][math]::Floor(($gy2 + 99) / 100) +
          [int][math]::Floor(($gy2 + 399) / 400) + $gd + $g_d_m[$gm - 1]
  $jy = -1595 + (33 * [int][math]::Floor($days / 12053)); $days %= 12053
  $jy += 4 * [int][math]::Floor($days / 1461); $days %= 1461
  if ($days -gt 365) { $jy += [int][math]::Floor(($days - 1) / 365); $days = ($days - 1) % 365 }
  if ($days -lt 186) { $jm = 1 + [int][math]::Floor($days / 31); $jd = 1 + ($days % 31) }
  else { $jm = 7 + [int][math]::Floor(($days - 186) / 30); $jd = 1 + (($days - 186) % 30) }
  "{0:0000}/{1:00}/{2:00}" -f $jy, $jm, $jd
}

# ---------- resolve date ----------
if (-not $Date) {
  $summary = Join-Path (Split-Path -Parent $Source) ("summary_" + ($Source | Split-Path -Leaf).Replace("latest.html", "") + ".json")
  $found = Get-ChildItem (Split-Path -Parent $Source) -Filter "report_*.html" -ErrorAction SilentlyContinue |
           Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($found -and $found.Name -match '(\d{4}-\d{2}-\d{2})') { $Date = $Matches[1] }
  else { $Date = (Get-Date).ToString('yyyy-MM-dd') }
}
$dateObj = [datetime]::ParseExact($Date, 'yyyy-MM-dd', $null)
$dateFa  = ConvertTo-Jalali $dateObj

# ---------- optional summary stats (median / mean / trimmed mean / sample size) ----------
$stats = $null
$summaryPath = Join-Path (Split-Path -Parent $Source) "summary_$Date.json"
if (Test-Path $summaryPath) {
  try {
    $sj = Get-Content -Raw -Encoding UTF8 $summaryPath | ConvertFrom-Json
    if ($sj.homes) {
      $stats = [pscustomobject]@{
        median       = [int64][math]::Round([double]$sj.homes.median)
        mean         = [int64][math]::Round([double]$sj.homes.mean)
        trimmed_mean = [int64][math]::Round([double]$sj.homes.trimmed_mean)
        n            = [int]$sj.homes.n
      }
    }
  } catch { $stats = $null }
}

# ---------- read + sanitise ----------
$html = Get-Content -Raw -Encoding UTF8 $Source
# drop a previously injected block so re-publishing stays clean
$html = [regex]::Replace($html, '(?s)<!--mcz-bar-->.*?<!--/mcz-bar-->', '')

$bar = @"
<!--mcz-bar-->
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="stylesheet" href="/assets/report-bar.css">
<!--/mcz-bar-->
"@

$bodyBar = @"
<!--mcz-bar-->
<div class="report-bar" dir="rtl">
  <div class="side">
    <a href="/">خانه</a>
    <a href="/gold/">طلا</a>
    <a href="/weather/">هوا</a>
    <a href="/financial/" class="cur">گزارش‌ها</a>
    <a href="/status/">وضعیت</a>
    <a href="/memo/">یادداشت</a>
    <a href="/research/">پژوهش</a>
    <a href="/notify/">یادآورها</a>
    <a href="/rahavard/">رهاورد</a>
    <a href="/museai/">Muse.ai</a>
    <a href="/factor/">فاکتورساز</a>
  </div>
  <div class="side">
    <span class="pill">$dateFa</span>
    <span class="pill"><span class="dot"></span> آخرین نسخه</span>
    <span class="mcz-live-clock"><b>LIVE</b><time></time></span>
  </div>
</div>
<!--/mcz-bar-->
<script>(function(){var e=document.querySelector(".mcz-live-clock time");function u(){var d=new Date();e.dateTime=d.toISOString();e.textContent=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(d)}u();setInterval(u,1000)})();</script>
"@

if ($html -match '(?i)</head>') {
  $html = [regex]::Replace($html, '(?i)</head>', ($bar + "`n</head>"), 1)
} else {
  $html = $bar + "`n" + $html
}
if ($html -match '(?is)<body[^>]*>') {
  $html = [regex]::Replace($html, '(?is)(<body[^>]*>)', ('$1' + "`n" + $bodyBar), 1)
} else {
  throw "No <body> tag found in $Source"
}

# ---------- write pages ----------
$finDir = Join-Path $SiteRoot 'financial'
$archDir = Join-Path $finDir 'archive'
New-Item -ItemType Directory -Force -Path $archDir | Out-Null

$latestPath = Join-Path $finDir "$Slug.html"
$archName = "$Date-$Slug.html"
$archPath = Join-Path $archDir $archName
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($latestPath, $html, $utf8)
[System.IO.File]::WriteAllText($archPath, $html, $utf8)

# ---------- manifest ----------
$manifestPath = Join-Path $finDir 'reports.json'
$manifest = if (Test-Path $manifestPath) {
  Get-Content -Raw -Encoding UTF8 $manifestPath | ConvertFrom-Json
} else { [pscustomobject]@{ updated = ''; reports = @() } }

$list = @()
if ($manifest.reports) {
  $list = @($manifest.reports | Where-Object { -not ($_.slug -eq $Slug -and $_.date -eq $Date) })
}
$list += [pscustomobject]@{
  slug    = $Slug
  title   = $Title
  date    = $Date
  date_fa = $dateFa
  url     = "/financial/archive/$archName"
  stats   = $stats
}
$list = @($list | Sort-Object date -Descending)

$out = [pscustomobject]@{
  updated = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  reports = $list
}
[System.IO.File]::WriteAllText($manifestPath, ($out | ConvertTo-Json -Depth 6), $utf8)

Write-Host "Published $Title ($dateFa)" -ForegroundColor Green
Write-Host "  -> financial/$Slug.html"
Write-Host "  -> financial/archive/$archName"
Write-Host "  -> financial/reports.json ($($list.Count) entries)"

# ---------- optional git ----------
if ($Push) {
  Push-Location $SiteRoot
  try {
    git add -A
    git commit -m "Publish $Slug report for $Date" | Out-Host
    git push | Out-Host
  } finally { Pop-Location }
}
