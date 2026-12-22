# milad-code-zone.github.io

Personal site of **Milad Code Zone** — static, no build step, hosted on GitHub Pages.

Live at <https://milad-code-zone.github.io/>

## Layout

```
index.html                 home (Persian, RTL)
financial/index.html       report hub + archive list
financial/tehran-house-price.html   latest Tehran housing report (generated)
financial/archive/*.html   one file per published report
financial/reports.json     manifest read by financial/index.html
assets/site.css            site styles
assets/site.js             theme toggle, reveal animations
assets/report-bar.css      bar injected into standalone report pages
scripts/publish-report.ps1 copies a fresh report in and updates the manifest
```
