// Production only. Never load a tracker on previews, missing pages or before opt-in.
(function () {
  "use strict";
  var panel = document.querySelector("[data-analytics-site]");
  if (!panel || location.origin !== panel.dataset.analyticsSite) return;
  var key = "clinic-analytics", id = "G-5RTTXWN400", loaded = false;
  var button = panel.querySelector("button"), hi = document.documentElement.lang === "hi";
  function apply(allowed) {
    window["ga-disable-" + id] = !allowed;
    button.setAttribute("aria-pressed", String(allowed));
    button.querySelector("[data-choice]").textContent = allowed ? (hi ? "चालू" : "On") : (hi ? "बंद" : "Off");
    if (!allowed || loaded) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    gtag("js", new Date());
    gtag("config", id, {
      page_location: document.querySelector('link[rel="canonical"]').href,
      allow_google_signals: false, allow_ad_personalization_signals: false
    });
    var script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
    document.head.appendChild(script);
  }
  function readChoice() {
    try { apply(localStorage.getItem(key) === "yes"); }
    catch (_) { apply(false); }
  }
  button.addEventListener("click", function () {
    var allow = button.getAttribute("aria-pressed") !== "true";
    try { localStorage.setItem(key, allow ? "yes" : "no"); }
    catch (_) {
      panel.querySelector("p").textContent = hi ? "सेटिंग सेव नहीं हो सकी। Analytics बंद है।" : "Could not save your choice. Analytics is off.";
      allow = false;
    }
    apply(allow);
  });
  window.addEventListener("storage", readChoice);
  window.addEventListener("pageshow", readChoice);
  readChoice();
  panel.hidden = false;
})();
