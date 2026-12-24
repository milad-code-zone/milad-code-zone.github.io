/**
 * /rahavard/ launch page helper.
 * The form itself works without JavaScript (GET to the gateway with ?key=).
 * This only remembers the key in localStorage so it does not have to be retyped.
 * Nothing here sends the key anywhere except the gateway's own address.
 */
(function () {
  "use strict";
  var STORE = "mcz-rahavard-key";
  var GATEWAY = "https://mcz-rahavard.miladcodezone.workers.dev/";

  function t(fa, en) {
    return window.MCZ && window.MCZ.t ? window.MCZ.t(fa, en) : fa;
  }
  function $(id) { return document.getElementById(id); }

  function init() {
    var form = $("rahavardForm"), input = $("rahavardKey"), remember = $("rahavardRemember");
    var forget = $("rahavardForget"), status = $("rahavardStatus");
    if (!form || !input) return;

    var saved = "";
    try { saved = localStorage.getItem(STORE) || ""; } catch (e) { saved = ""; }
    if (saved) {
      input.value = saved;
      if (forget) forget.hidden = false;
      if (status) status.textContent = t("کلید ذخیره‌شده در همین مرورگر بارگذاری شد.", "Saved key loaded from this browser.");
    }

    function say(key, fa, en) {
      if (!status) return;
      status.setAttribute("data-en", en);
      status.textContent = t(fa, en);
    }

    form.addEventListener("submit", function (e) {
      var key = input.value.trim();
      if (!key) {
        // Without a key the form still opens the gateway's key page; tell the user what to expect.
        say("empty", "کلید خالی است؛ صفحه دروازه باز می‌شود تا آن‌جا واردش کنی.", "No key entered; the gateway page will open so you can enter it there.");
        return; // let the native GET navigation continue
      }
      e.preventDefault();
      var keep = !remember || remember.checked;
      try {
        if (keep) localStorage.setItem(STORE, key);
        else localStorage.removeItem(STORE);
      } catch (err) { /* storage unavailable: still open */ }
      if (forget) forget.hidden = !keep;
      var url = GATEWAY + "?key=" + encodeURIComponent(key);
      var win = window.open(url, "_blank", "noopener,noreferrer");
      if (win) win.opener = null;
      say("opened", "دروازه در تب جدید باز شد؛ اگر تب باز نشد، پاپ‌آپ را برای همین سایت مجاز کن.", "Gateway opened in a new tab; if no tab appeared, allow pop-ups for this site.");
    });

    if (forget) {
      forget.addEventListener("click", function () {
        try { localStorage.removeItem(STORE); } catch (err) { /* ignore */ }
        input.value = "";
        forget.hidden = true;
        say("forgotten", "کلید ذخیره‌شده از این مرورگر پاک شد.", "Saved key removed from this browser.");
        input.focus();
      });
    }

    document.addEventListener("mcz:lang", function () {
      if (status && status.getAttribute("data-en")) status.textContent = t(status.textContent, status.getAttribute("data-en"));
      input.placeholder = t("کلید دسترسی دروازه را اینجا بگذار…", "Paste the gateway access key…");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
