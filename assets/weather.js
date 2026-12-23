// Tehran Weather - weather data layer
// Works from file:// (classic script, no modules, no build step, no API key).
// Calls Open-Meteo directly and exposes window.getTehranWeather / window.getTehranAirQuality.

var TEHRAN_LAT = 35.6944;
var TEHRAN_LON = 51.4215;

// WMO weather code: [text, day emoji, night emoji]
var WMO = {
  0:  ["Clear sky", "☀️", "🌙"],
  1:  ["Mainly clear", "🌤️", "🌙"],
  2:  ["Partly cloudy", "⛅", "☁️"],
  3:  ["Overcast", "☁️", "☁️"],
  45: ["Fog", "🌫️", "🌫️"],
  48: ["Rime fog", "🌫️", "🌫️"],
  51: ["Light drizzle", "🌦️", "🌦️"],
  53: ["Drizzle", "🌦️", "🌦️"],
  55: ["Heavy drizzle", "🌧️", "🌧️"],
  56: ["Freezing drizzle", "🌧️", "🌧️"],
  57: ["Freezing drizzle", "🌧️", "🌧️"],
  61: ["Light rain", "🌦️", "🌧️"],
  63: ["Rain", "🌧️", "🌧️"],
  65: ["Heavy rain", "🌧️", "🌧️"],
  66: ["Freezing rain", "🌧️", "🌧️"],
  67: ["Freezing rain", "🌧️", "🌧️"],
  71: ["Light snow", "🌨️", "🌨️"],
  73: ["Snow", "❄️", "❄️"],
  75: ["Heavy snow", "❄️", "❄️"],
  77: ["Snow grains", "🌨️", "🌨️"],
  80: ["Rain showers", "🌦️", "🌧️"],
  81: ["Rain showers", "🌧️", "🌧️"],
  82: ["Violent showers", "⛈️", "⛈️"],
  85: ["Snow showers", "🌨️", "🌨️"],
  86: ["Snow showers", "❄️", "❄️"],
  95: ["Thunderstorm", "⛈️", "⛈️"],
  96: ["Thunderstorm, hail", "⛈️", "⛈️"],
  99: ["Thunderstorm, hail", "⛈️", "⛈️"]
};

function weatherDesc(code) {
  return (WMO[code] && WMO[code][0]) || "Unknown";
}

function weatherEmoji(code, isDay) {
  var entry = WMO[code];
  if (!entry) return "❔";
  if (isDay === undefined || isDay === null) return entry[1];
  return Number(isDay) ? entry[1] : entry[2];
}

/**
 * Fetch current, hourly (5 days) and daily (5 days) weather for Tehran.
 * Retries once on network error, HTTP 5xx, or 429 (Too Many Requests).
 * Waits ~800 ms between attempts. Total added delay is small so the UI does not hang.
 * Returns { success:true, current, hourly, daily } or { success:false, error }.
 */
var PREPARED_WEATHER_API = "https://mcz-api.miladcodezone.workers.dev/api/weather";
var PREPARED_WEATHER_STATIC = "/data/weather.json";
var preparedWeatherPromise = null;

function normalizeForecastData(data) {
  var cur = data.current;
  if (!cur || typeof cur.weather_code !== "number") {
    throw new Error("Missing current conditions in the response");
  }

  var current = {
    temperature: cur.temperature_2m,
    feelsLike: cur.apparent_temperature,
    humidity: cur.relative_humidity_2m,
    windSpeed: cur.wind_speed_10m,
    precipitation: cur.precipitation === undefined || cur.precipitation === null ? 0 : cur.precipitation,
    weatherCode: cur.weather_code,
    isDay: Number(cur.is_day) === 1,
    description: weatherDesc(cur.weather_code),
    emoji: weatherEmoji(cur.weather_code, cur.is_day),
    time: cur.time
  };

  var h = data.hourly || {};
  var hTime = h.time || [];
  var hTemp = h.temperature_2m || [];
  var hCode = h.weather_code || [];
  var hPop = h.precipitation_probability || [];
  var hDay = h.is_day || [];
  var hCount = Math.min(hTime.length, hTemp.length, hCode.length, hPop.length, hDay.length);
  var hourly = [];
  for (var i = 0; i < hCount; i++) {
    hourly.push({
      time: hTime[i],
      temperature: hTemp[i],
      weatherCode: hCode[i],
      isDay: Number(hDay[i]) === 1,
      description: weatherDesc(hCode[i]),
      emoji: weatherEmoji(hCode[i], hDay[i]),
      precipitationProbability: hPop[i] === undefined || hPop[i] === null ? 0 : hPop[i]
    });
  }

  var d = data.daily || {};
  var dTime = d.time || [];
  var dCode = d.weather_code || [];
  var dMin = d.temperature_2m_min || [];
  var dMax = d.temperature_2m_max || [];
  var dPop = d.precipitation_probability_max || [];
  var dSun = d.sunrise || [];
  var dSunSet = d.sunset || [];
  var dCount = Math.min(dTime.length, dCode.length, dMin.length, dMax.length, dPop.length, dSun.length, dSunSet.length);
  var daily = [];
  for (var j = 0; j < dCount; j++) {
    daily.push({
      day: dTime[j],
      label: j === 0 ? "Today" : "",
      minTemp: dMin[j],
      maxTemp: dMax[j],
      weatherCode: dCode[j],
      description: weatherDesc(dCode[j]),
      emoji: weatherEmoji(dCode[j], 1),
      precipitationProbability: dPop[j] === undefined || dPop[j] === null ? 0 : dPop[j],
      sunrise: dSun[j],
      sunset: dSunSet[j]
    });
  }

  return { success: true, current: current, hourly: hourly, daily: daily };
}

function fetchJsonWithTimeout(url, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; reject(new Error("timeout")); }
    }, timeoutMs);
    fetch(url, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      if (!done) { done = true; clearTimeout(timer); resolve(data); }
    }).catch(function (e) {
      if (!done) { done = true; clearTimeout(timer); reject(e); }
    });
  });
}

function preparedLooksFresh(data, isStatic) {
  if (!data || !data.forecast || !data.forecast.current) return false;
  if (!isStatic) return data.stale !== true;
  var t = Date.parse(data.fetched_at || "");
  return isFinite(t) && (Date.now() - t) <= 26 * 3600000;
}

function getPreparedWeather() {
  if (!preparedWeatherPromise) {
    preparedWeatherPromise = fetchJsonWithTimeout(PREPARED_WEATHER_API, 4500)
      .then(function (data) { return preparedLooksFresh(data, false) ? data : null; })
      .catch(function () { return null; })
      .then(function (data) {
        if (data) return data;
        return fetchJsonWithTimeout(PREPARED_WEATHER_STATIC, 3500)
          .then(function (file) { return preparedLooksFresh(file, true) ? file : null; })
          .catch(function () { return null; });
      })
      .then(function (data) {
        if (!data) preparedWeatherPromise = null;
        return data;
      });
  }
  return preparedWeatherPromise;
}

function weatherResultFromPrepared(prepared) {
  if (!prepared || !prepared.forecast) return null;
  try { return normalizeForecastData(prepared.forecast); } catch (e) { return null; }
}

function airQualityResultFromPrepared(prepared) {
  var cur = prepared && prepared.air && prepared.air.current;
  if (!cur || cur.us_aqi === undefined || cur.us_aqi === null) return null;
  var aqi = Number(cur.us_aqi);
  if (!isFinite(aqi)) return null;
  return {
    success: true,
    aqi: aqi,
    scale: "us",
    category: aqiCategory(aqi),
    pm25: Number(cur.pm2_5),
    pm10: Number(cur.pm10),
    time: cur.time || ""
  };
}

/**
 * Fetch current, hourly (5 days) and daily (5 days) weather for Tehran.
 * First tries the prepared Worker snapshot, then the static published snapshot,
 * then calls Open-Meteo directly as a fallback.
 * Returns { success:true, current, hourly, daily } or { success:false, error }.
 */
async function getTehranWeather() {
  var prepared = await getPreparedWeather();
  var fromPrepared = weatherResultFromPrepared(prepared);
  if (fromPrepared) return fromPrepared;

  var url = "https://api.open-meteo.com/v1/forecast"
    + "?latitude=" + TEHRAN_LAT + "&longitude=" + TEHRAN_LON
    + "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m"
    + "&hourly=temperature_2m,weather_code,precipitation_probability,is_day"
    + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset"
    + "&timezone=Asia%2FTehran&forecast_days=5&_=" + Date.now();

  var lastError = null;

  for (var attempt = 0; attempt < 2; attempt++) {
    try {
      var res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        var status = res.status;
        // Retry on 5xx or 429
        if (status >= 500 || status === 429) {
          lastError = new Error("Weather service returned " + status);
          if (attempt === 0) {
            // wait ~800 ms then retry
            await new Promise(function(r) { setTimeout(r, 800); });
            continue;
          }
        }
        // non-retryable 4xx (or other) -> throw to return error
        throw new Error("Weather service returned " + status);
      }
      var data = await res.json();
      return normalizeForecastData(data);
    } catch (e) {
      lastError = e;
      // if this is the last attempt, fall through to error return
      if (attempt >= 1) break;
      // otherwise, retry after 800ms
      try { await new Promise(function(r) { setTimeout(r, 800); }); } catch(e2) {}
    }
  }

  // Exhausted both attempts
  return {
    success: false,
    error: "Could not reach the weather service (" + (lastError ? lastError.message : "") + "). Check your internet connection, then press Refresh."
  };
}

function aqiCategory(aqi) {
  if (typeof aqi !== "number" || isNaN(aqi)) return "Unknown";
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for sensitive groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

/**
 * Fetch current US AQI, PM2.5 and PM10 for Tehran.
 * Retries once on network error, HTTP 5xx, or 429 (Too Many Requests).
 * Waits ~800 ms between attempts. Total added delay is small so the UI does not hang.
 * Returns { success:true, aqi, scale:"us", category, pm25, pm10, time } or { success:false, error }.
 */
async function getTehranAirQuality() {
  var prepared = await getPreparedWeather();
  var fromPreparedAir = airQualityResultFromPrepared(prepared);
  if (fromPreparedAir) return fromPreparedAir;

  var url = "https://air-quality-api.open-meteo.com/v1/air-quality"
    + "?latitude=" + TEHRAN_LAT + "&longitude=" + TEHRAN_LON
    + "&current=us_aqi,pm2_5,pm10&timezone=Asia%2FTehran&_=" + Date.now();

  var lastError = null;

  for (var attempt = 0; attempt < 2; attempt++) {
    try {
      var res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        var status = res.status;
        // Retry on 5xx or 429
        if (status >= 500 || status === 429) {
          lastError = new Error("Air-quality service returned " + status);
          if (attempt === 0) {
            // wait ~800 ms then retry
            await new Promise(function(r) { setTimeout(r, 800); });
            continue;
          }
        }
        // non-retryable 4xx (or other) -> throw to return error
        throw new Error("Air-quality service returned " + status);
      }
      var data = await res.json();
      if (!data || !data.current) throw new Error("Invalid air-quality response");
      var cur = data.current;
      var aqi = Number(cur.us_aqi);
      return {
        success: true,
        aqi: aqi,
        scale: "us",
        category: aqiCategory(aqi),
        pm25: Number(cur.pm2_5),
        pm10: Number(cur.pm10),
        time: cur.time || ""
      };
    } catch (e) {
      lastError = e;
      // if this is the last attempt, fall through to error return
      if (attempt >= 1) break;
      // otherwise, retry after 800ms
      try { await new Promise(function(r) { setTimeout(r, 800); }); } catch(e2) {}
    }
  }

  // Exhausted both attempts
  return {
    success: false,
    error: "Could not reach the air-quality service (" + (lastError ? lastError.message : "") + ")."
  };
}

/**
 * Return a short outfit advice sentence (~20 words) based on current weather
 * and today's precipitation probability.
 * Inputs: current.temperature, current.feelsLike, current.precipitation,
 *   current.weatherCode, today.precipitationProbability (optional).
 * Lang: "fa" or "en".
 * Deterministic thresholds:
 *   frost (<=0°C), cold (1-9), mild (10-19), warm (20-29), hot (>=30).
 *   Snow codes: 71-77, 85, 86. Rain codes: 51-67, 80-82.
 *   Rain trigger: current.precipitation > 0 OR (pop !== undefined && pop >= 30).
 * Missing today or undefined probability: use temperature + current precipitation only.
 * Number(undefined) safe: if temperature is missing/NaN, return the fallback sentence.
 * Returns Persian text for fa, English for en.
 */
function outfitAdvice(current, today, lang) {
  var temp = Number(current.temperature);
  // Guard against missing/NaN temperature
  if (isNaN(temp)) {
    return lang === "fa"
      ? "لباس مناسب هوا بپوشید."
      : "Dress appropriately for the weather.";
  }
  var feels = Number(current.feelsLike);
  var prec = Number(current.precipitation);
  var code = Number(current.weatherCode);
  var pop = today && typeof today.precipitationProbability === "number"
            ? today.precipitationProbability : undefined;

  // Determine temperature bucket
  var bucket;
  if (temp <= 0) bucket = "frost";
  else if (temp <= 9) bucket = "cold";
  else if (temp <= 19) bucket = "mild";
  else if (temp <= 29) bucket = "warm";
  else bucket = "hot";

  // Clothing sentences (one per bucket, clean Persian / English)
  var enClothing = {
    frost: "Wear a warm coat, scarf and gloves; it is freezing outside.",
    cold: "Layer up with a warm jacket; it is chilly outside.",
    mild: "A light jacket will do; weather is moderate today.",
    warm: "Wear something comfortable; it is pleasantly warm.",
    hot: "Choose breathable clothing; it is hot outside."
  };

  var faClothing = {
    frost: "پالتوی گرم، شال‌گردن و دستکش بپوشید؛ هوا یخبندان است.",
    cold: "کاپشن گرم بپوشید؛ هوا سرد است.",
    mild: "یک کاپشن سبک یا سویشرت کافی است؛ هوا معتدل است.",
    warm: "لباس راحت و خنک بپوشید؛ هوا ملایم و گرم است.",
    hot: "لباس نازک و نفس‌گیر بپوشید؛ هوا گرم است."
  };

  // Choose clothing sentence based on lang
  var clothing = lang === "fa" ? faClothing[bucket] : enClothing[bucket];

  // Determine if we need a precipitation note
  var isSnow = code >= 71 && code <= 77;   // snow codes
  var isRainOrShower = code === 85 || code === 86; // snow showers
  var rainCodes = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82];
  var isRainCode = rainCodes.indexOf(code) >= 0;
  var rainTrigger = (prec !== undefined && prec > 0) ||
                    (pop !== undefined && pop >= 30);

  var note = "";
  // Snow note: if snow code or snow trigger
  if ((isSnow || isRainOrShower) && lang === "fa") {
    note = "چتر و کفش ضدآب همراه داشته باشید؛ احتمال بارش برف یا باران هست.";
  } else if (isSnow || isRainOrShower) {
    note = "Take an umbrella and waterproof shoes; rain or snow is likely.";
  }
  // Rain note: if rain code or rain trigger (and not snow)
  else if ((isRainCode || rainTrigger) && lang === "fa") {
    note = "احتمال بارش بالاست.";
  } else if ((isRainCode || rainTrigger)) {
    note = "Carry an umbrella; rain is likely.";
  }

  // Combine: clothing + (note ? " " + note : "")
  var result = clothing + (note ? " " + note : "");

  // Ensure result is not empty; fall back
  if (!result || result.trim() === "") {
    result = lang === "fa"
      ? "لباس مناسب هوا بپوشید."
      : "Dress appropriately for the weather.";
  }
  return result;
}

window.getTehranWeather = getTehranWeather;
window.getTehranAirQuality = getTehranAirQuality;
window.outfitAdvice = outfitAdvice;
