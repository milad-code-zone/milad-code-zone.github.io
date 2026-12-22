const SITE = process.env.MCZ_SITE || "https://milad-code-zone.github.io";
const attempts = Number.parseInt(process.env.MCZ_VERIFY_ATTEMPTS || "12", 10);
const delayMs = Number.parseInt(process.env.MCZ_VERIFY_DELAY_MS || "5000", 10);

async function getText(url) {
  const res = await fetch(url, { cache: "no-store", headers: { "cache-control": "no-cache" } });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res.text();
}

async function check() {
  const html = await getText(new URL("/", SITE));
  if (!html.includes('id="homeSystemStatus"') || !html.includes('id="homeSystemMeta"')) {
    throw new Error("home page does not contain the market status card");
  }
  if (!html.includes('src="/assets/home.js"')) throw new Error("home page does not load assets/home.js");

  const js = await getText(new URL("/assets/home.js", SITE));
  if (!js.includes("mcz-api.miladcodezone.workers.dev/health")) {
    throw new Error("deployed home.js does not check the Worker health endpoint");
  }
  console.log("Live status card verified: home markup and Worker health check are deployed.");
}

let lastError;
for (let i = 1; i <= attempts; i++) {
  try {
    await check();
    process.exit(0);
  } catch (error) {
    lastError = error;
    if (i < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}
console.error(`Live status card verification failed after ${attempts} checks: ${lastError.message}`);
process.exitCode = 1;
