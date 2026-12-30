// Opening status and the WhatsApp booking form. Hours come from _data/clinic.yml through the page.
(function () {
  "use strict";
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var DAYS_HI = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
  var HINDI = document.documentElement.lang === "hi";
  function say(en, hi) { return HINDI ? hi : en; }

  // The clinic's clock, wherever the visitor is.
  var clinicClock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", weekday: "long", hour: "2-digit", minute: "2-digit",
    year: "numeric", month: "2-digit", day: "2-digit", hourCycle: "h23"
  });
  function clinicNow(date) {
    var parts = {};
    clinicClock.formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
    return { day: parts.weekday, minutes: +parts.hour * 60 + +parts.minute, iso: parts.year + "-" + parts.month + "-" + parts.day };
  }
  function clock(m) {
    var h = Math.floor(m / 60), mm = m % 60, n = (h % 12 || 12) + (mm ? ":" + (mm < 10 ? "0" : "") + mm : "");
    if (HINDI) return (h < 12 ? "सुबह " : h < 16 ? "दोपहर " : h < 20 ? "शाम " : "रात ") + n + " बजे";
    return n + (h >= 12 ? " PM" : " AM");
  }
  function statusText(now, t, closedDay) {
    var i = DAYS.indexOf(now.day), skip = DAYS[(i + 1) % 7] === closedDay, after = (i + 2) % 7;
    if (HINDI) {
      if (now.day === closedDay) return "आज बंद है। कल " + clock(t[0]) + " खुलेगा।";
      if (now.minutes < t[0]) return "अभी बंद है। आज " + clock(t[0]) + " खुलेगा।";
      if (now.minutes < t[1]) return "अभी खुला है, " + clock(t[1]) + " तक।";
      if (now.minutes < t[2]) return "अभी बंद है। आज " + clock(t[2]) + " फिर खुलेगा।";
      if (now.minutes < t[3]) return "अभी खुला है, " + clock(t[3]) + " तक।";
      return "अभी बंद है। " + (skip ? DAYS_HI[after] + " को " : "कल ") + clock(t[0]) + " खुलेगा।";
    }
    if (now.day === closedDay) return "Closed today. Opens tomorrow at " + clock(t[0]);
    if (now.minutes < t[0]) return "Closed now. Opens today at " + clock(t[0]);
    if (now.minutes < t[1]) return "Open now until " + clock(t[1]);
    if (now.minutes < t[2]) return "Closed for the afternoon. Opens again at " + clock(t[2]);
    if (now.minutes < t[3]) return "Open now until " + clock(t[3]);
    return "Closed now. Opens " + (skip ? DAYS[after] : "tomorrow") + " at " + clock(t[0]);
  }
  function showToday(el, date) {
    var t = el.dataset.times.split(",").map(Number), now = clinicNow(date);
    el.querySelector("[data-status]").textContent = statusText(now, t, el.dataset.closed);
    var mark = el.querySelector("[data-now]");
    var inside = now.day !== el.dataset.closed && now.minutes >= t[0] && now.minutes <= t[3];
    mark.hidden = !inside;
    if (inside) mark.style.left = (now.minutes - t[0]) / (t[3] - t[0]) * 100 + "%";
  }
  document.querySelectorAll(".today").forEach(function (el) {
    showToday(el, new Date());
    setInterval(function () { showToday(el, new Date()); }, 60000);
  });

  // Prepare the draft locally. Only a visitor's explicit action opens it in WhatsApp.
  function bookingMessage(v) {
    var lines = [say("Hello, I would like to book a visit.", "नमस्ते, मुझे दाँत दिखाने का समय चाहिए।"), say("Name: ", "नाम: ") + v.name, say("For: ", "किसलिए: ") + v.treatment];
    if (v.day) lines.push(say("Day: ", "दिन: ") + v.day);
    if (v.when) lines.push(say("Time: ", "समय: ") + v.when);
    if (v.note) lines.push(say("Note: ", "और बात: ") + v.note);
    return lines.join("\n");
  }
  var LAST = 60; // Minutes before closing when we stop offering that part of the day.
  function dateOf(iso) { var p = iso.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  var dateFormats = Object.create(null);
  function dateText(date, options) {
    options.timeZone = "UTC";
    var key = JSON.stringify(options);
    if (!dateFormats[key]) dateFormats[key] = new Intl.DateTimeFormat(HINDI ? "hi-IN-u-nu-latn" : "en-IN", options);
    return dateFormats[key].format(date);
  }
  // The next few open days. Today counts only while there is still time for a visit.
  function openDays(now, t, closedDay, count) {
    var days = [], date = dateOf(now.iso);
    if (now.minutes > t[3] - LAST) date.setUTCDate(date.getUTCDate() + 1);
    while (days.length < count) {
      if (DAYS[date.getUTCDay()] !== closedDay) days.push(date.toISOString().slice(0, 10));
      date.setUTCDate(date.getUTCDate() + 1);
    }
    return days;
  }
  function dayProblem(iso, now, t, closedDay) {
    if (iso < now.iso) return say("That day has passed. Please pick another.", "यह दिन निकल चुका है। कोई और दिन चुनें।");
    var n = dateOf(iso).getUTCDay();
    if (DAYS[n] === closedDay) return say("We're closed on " + DAYS[n] + "s. Please pick another day.", DAYS_HI[n] + " को क्लिनिक बंद रहता है। कोई और दिन चुनें।");
    if (iso === now.iso && now.minutes > t[3] - LAST) return say("There's no time left today. Please pick another day.", "आज अब समय नहीं बचा है। कोई और दिन चुनें।");
    return "";
  }
  document.querySelectorAll("[data-booking]").forEach(function (form) {
    var find = function (s) { return form.querySelector(s); }, get = function (n) { return find("[data-f=" + n + "]"); };
    var day = get("day"), error = find("[data-day-error]"), status = find("[data-status]"), dateField = find("[data-date-field]");
    var times = form.dataset.times.split(",").map(Number), closed = form.dataset.closed;
    var now = function () { return clinicNow(new Date()); };
    var preview = form.parentElement.querySelector("[data-preview]");

    // Buttons for the next few days, with the date box kept for any other day.
    function addDay(value, first, second) {
      var chip = document.createElement("label"), input = document.createElement("input"), text = document.createElement("span"), b = document.createElement("b");
      chip.className = "chip"; input.type = "radio"; input.name = "day-choice"; input.value = value; input.checked = value === "";
      b.textContent = first; text.append(b, second ? " " + second : ""); chip.append(input, text);
      find("[data-days]").append(chip);
    }
    var visitOptions = document.querySelector("[data-visit-options]"), lastDayKey;
    // A tab may be reopened after midnight or after today's last appointment.
    // Keep the visitor's choice, even when it now needs to be corrected.
    function renderDays(current) {
      var dayKey = current.iso + "/" + (current.minutes > times[3] - LAST);
      if (lastDayKey === dayKey) return;
      var previous = lastDayKey ? choice() : "";
      var days = openDays(current, times, closed, 6);
      var more = visitOptions && visitOptions.querySelector(".more-days");
      find("[data-days]").textContent = "";
      if (more) {
        visitOptions.querySelectorAll("[data-visit-day]").forEach(function (link) { link.remove(); });
        more.firstChild.textContent = say("More dates", "और तारीख़ें");
      }
      addDay("", say("Any day", "कोई भी दिन"));
      days.forEach(function (iso, index) {
        var d = dateOf(iso);
        var weekday = iso === current.iso ? say("Today", "आज") : dateText(d, { weekday: "short" });
        var date = dateText(d, { day: "numeric", month: HINDI ? "long" : "short" });
        addDay(iso, weekday, date);
        if (more && index < 3) {
          var link = document.createElement("a"), label = document.createElement("span"), number = document.createElement("b");
          link.href = "#book";
          link.dataset.visitDay = iso;
          label.textContent = weekday;
          number.textContent = dateText(d, { day: "numeric", month: "short" });
          link.append(label, " ", number);
          visitOptions.insertBefore(link, more);
        }
      });
      addDay("other", say("Another date", "कोई और तारीख़"));
      if (previous && previous !== "other" && !days.includes(previous)) {
        day.value = previous;
        previous = "other";
      }
      find('[name="day-choice"][value="' + previous + '"]').checked = true;
      lastDayKey = dayKey;
    }
    find("[data-day-choice]").hidden = false;
    function syncDay() {
      day.disabled = dateField.hidden = choice() !== "other";
      day.min = now().iso;
    }

    function choice() { return find("[name=day-choice]:checked").value; }
    function chosenDay() { return choice() === "other" ? day.value : choice(); }
    function checkDay() {
      var other = choice() === "other", iso = chosenDay(), msg = "";
      if (iso) msg = dayProblem(iso, now(), times, closed);
      else if (other) msg = day.validity.badInput ? say("Please enter the full date.", "पूरी तारीख़ डालें।") : say("Please choose a date, or pick “Any day”.", "तारीख़ चुनें, या “कोई भी दिन” चुनें।");
      showError(msg);
      return !msg;
    }
    function showError(msg) {
      error.textContent = msg; error.hidden = !msg;
      if (msg && choice() === "other") day.setAttribute("aria-invalid", "true"); else day.removeAttribute("aria-invalid");
    }
    // The shortcuts and the form share the same controls and validation.
    var section = form.closest("#book"), summary = section.querySelector("[data-selection]");
    function refreshSelection() {
      var item = get("treatment"), option = item.options[item.selectedIndex];
      var selected = document.querySelector("[data-book-treatment]") && option.dataset.treatment !== "consultation";
      var date = chosenDay();
      if (visitOptions) visitOptions.querySelectorAll("[data-visit-day]").forEach(function (link) {
        if (link.dataset.visitDay === date) link.setAttribute("aria-current", "date");
        else link.removeAttribute("aria-current");
      });
      var parts = [];
      if (selected) parts.push(item.value);
      if (date && !dayProblem(date, now(), times, closed)) parts.push(dateText(dateOf(date), { weekday: "long", day: "numeric", month: "long" }));
      summary.querySelector("span").textContent = parts.join(" · ");
      summary.hidden = parts.length === 0;
    }
    document.addEventListener("click", function (e) {
      var link = e.target.closest && e.target.closest("[data-visit-day], [data-book-treatment]");
      if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (link.dataset.visitDay) {
        var input = find('[name="day-choice"][value="' + link.dataset.visitDay + '"]');
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        checkDay();
      } else {
        var option = find('[data-treatment="' + link.dataset.bookTreatment + '"]');
        if (!option) return;
        option.selected = true;
        get("treatment").dispatchEvent(new Event("change", { bubbles: true }));
      }
      section.focus({ preventScroll: true });
    });
    // A part of today that is over can't be picked.
    function fitTimes() {
      var n = now(), today = chosenDay() === n.iso;
      form.querySelectorAll("[data-session]").forEach(function (r) {
        r.disabled = today && n.minutes > times[r.dataset.session * 2 + 1] - LAST;
        if (r.disabled && r.checked) get("when").checked = true;
      });
    }
    function values() {
      var iso = chosenDay();
      return {
        name: get("name").value.trim(), treatment: get("treatment").value,
        day: iso ? dateText(dateOf(iso), { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "",
        when: find("[data-f=when]:checked").value, note: get("note").value.trim()
      };
    }
    function showPreview() {
      var v = values(); v.name = v.name || "…";
      var message = bookingMessage(v);
      preview.querySelector("[data-preview-text]").textContent = message;
      find("[data-preview-text]").textContent = message;
    }
    form.addEventListener("change", function (e) {
      status.textContent = "";
      if (e.target.name === "day-choice") { syncDay(); showError(""); }
      if (e.target === day) checkDay();
      refreshSelection();
      fitTimes(); showPreview();
    });
    form.addEventListener("input", function () {
      status.textContent = "";
      showPreview();
    });
    function restore() {
      renderDays(now());
      syncDay(); fitTimes(); showPreview(); refreshSelection();
      if (chosenDay()) checkDay();
    }
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) restore(); });
    setInterval(function () { if (!document.hidden) restore(); }, 60000);

    if (HINDI) {
      get("name").addEventListener("invalid", function () { this.setCustomValidity("कृपया अपना नाम लिखें।"); });
      get("name").addEventListener("input", function () { this.setCustomValidity(""); });
    }
    var lastOpen = 0;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (status.textContent && Date.now() - lastOpen < 1500) return;
      status.textContent = "";
      var name = get("name");
      if (!name.value.trim()) { name.value = ""; name.reportValidity(); return; }
      if (!checkDay()) { (choice() === "other" ? day : find("[name=day-choice]:checked")).focus(); return; }
      fitTimes(); showPreview();
      var url = new URL("https://wa.me/" + form.dataset.whatsapp);
      url.searchParams.set("text", bookingMessage(values()));
      // Keep personal details out of the page's links. A retry revalidates the current fields.
      var retry = document.createElement("button");
      retry.type = "button"; retry.className = "button button-line";
      retry.textContent = say("Try WhatsApp again", "WhatsApp फिर खोलें");
      retry.addEventListener("click", function () { lastOpen = 0; form.requestSubmit(); });
      status.textContent = say("Your draft is ready. Tap Send in WhatsApp to request a visit.", "मैसेज तैयार है। समय माँगने के लिए WhatsApp में भेजें दबाएँ।");
      status.append(retry);
      lastOpen = Date.now();
      window.open(url.href.replace(/\+/g, "%20"), "_blank", "noopener,noreferrer");
      status.scrollIntoView({ block: "nearest" });
    });
    restore();
    preview.hidden = false;
    form.hidden = false;
    // Keep the generic quick-chat link out of the way while composing a draft.
    if (window.IntersectionObserver) {
      var actions = document.querySelector(".action-bar");
      var editing = new IntersectionObserver(function (entries) {
        actions.classList.toggle("booking-active", entries[0].isIntersecting);
      }, { rootMargin: "-80px 0px -80px" });
      editing.observe(form);
    }
    form.parentElement.querySelector("[data-booking-fallback]").hidden = true;
  });

  // "On this page" links: mark the section being read, which is the last heading to pass just under the page header.
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc a"));
  if (tocLinks.length && window.IntersectionObserver) {
    var heads = tocLinks.map(function (a) { return document.getElementById(a.hash.slice(1)); });
    var LINE = 128;
    var watch = new IntersectionObserver(function () {
      var at = -1;
      heads.forEach(function (h, i) { if (h.getBoundingClientRect().top <= LINE) at = i; });
      tocLinks.forEach(function (a, i) { if (i === at) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    }, { rootMargin: "-" + LINE + "px 0px 0px 0px", threshold: [0, 1] });
    heads.forEach(function (h) { watch.observe(h); });
  }

  // Each drawing acts out its treatment once when it comes into view, and again when someone points at it.
  // The movement is in site.css, which leaves it out for people who ask for less motion.
  var arts = Array.prototype.slice.call(document.querySelectorAll(".art"));
  // Only start animation for visible drawings. Measuring every SVG here forces a
  // synchronous layout of the entire page while the fonts are still loading.
  if (window.IntersectionObserver) {
    var stage = new IntersectionObserver(function (entries) {
      entries.filter(function (e) { return e.isIntersecting; }).forEach(function (e, i) {
        stage.unobserve(e.target);
        setTimeout(function () { e.target.classList.add("play"); }, i * 90);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.6 });
    arts.forEach(function (art) { stage.observe(art); });
  }
  arts.forEach(function (art) {
    var link = art.closest("a"), box = link || art.closest("li, .niche") || art;
    function again(e) {
      if (e.pointerType === "touch" || !art.getAnimations || art.getAnimations({ subtree: true }).length) return;
      art.classList.remove("play");
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { art.classList.add("play"); });
      });
    }
    box.addEventListener("pointerenter", again);
    if (link) link.addEventListener("focus", function (e) { if (link.matches(":focus-visible")) again(e); }); // For the keyboard, not for a tap.
  });

  // The drawing you tap grows into the drawing at the top of the page it opens, and shrinks back when you return.
  // Browsers that can't do this just open the page.
  var tapped = null, opening = document.querySelector(".has-art > .niche");
  document.addEventListener("click", function (e) { tapped = e.target.closest && e.target.closest("a"); }, true);
  function inView(el) { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }
  function carry(e, until) {
    if (!e.viewTransition) return;
    var card = tapped && tapped.querySelector(".niche");
    var moving = card && inView(card) ? card : opening && inView(opening) ? opening : null;
    function name(pick) { [card, opening].forEach(function (el) { if (el) el.style.viewTransitionName = pick(el); }); }
    function reset() { name(function () { return ""; }); }
    name(function (el) { return el === moving ? "window" : "none"; });
    e.viewTransition[until].then(reset, reset);
  }
  window.addEventListener("pageswap", function (e) { carry(e, "finished"); });
  window.addEventListener("pagereveal", function (e) { carry(e, "ready"); });

  // The Google map loads only when someone asks for it.
  document.querySelectorAll("[data-map]").forEach(function (box) {
    var button = box.querySelector("button");
    button.hidden = false;
    button.addEventListener("click", function () {
      var frame = document.createElement("iframe");
      frame.src = box.dataset.map; frame.title = box.dataset.mapTitle;
      box.replaceChildren(frame);
      frame.focus();
    });
  });

  // A link to part of the page opens that part and closes the menu.
  function openPart(hash) {
    if (!hash) return;
    var id;
    try { id = decodeURIComponent(hash.slice(1)); } catch (_) { return; }
    var el = document.getElementById(id);
    if (el && el.tagName === "DETAILS") el.open = true;
  }
  // A long native anchor scroll can keep going after a swipe in Chrome.
  // Cancel only that scroll on user input. Leave the gesture to the browser.
  function allowInterruption() {
    var timer = setTimeout(clear, 1800);
    function clear() {
      clearTimeout(timer);
      window.removeEventListener("touchmove", interrupt);
      window.removeEventListener("wheel", interrupt);
      document.removeEventListener("scrollend", clear);
    }
    function interrupt() {
      clear();
      window.scrollTo({ top: window.scrollY, behavior: "instant" });
    }
    window.addEventListener("touchmove", interrupt, { passive: true });
    window.addEventListener("wheel", interrupt, { passive: true });
    document.addEventListener("scrollend", clear);
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    if (a.hash === "#book" && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
        window.matchMedia("(prefers-reduced-motion: no-preference)").matches) allowInterruption();
    openPart(a.hash);
    var menu = a.closest("[popover]");
    if (menu && menu.hidePopover) menu.hidePopover();
  });
  window.addEventListener("hashchange", function () { openPart(location.hash); });
  openPart(location.hash);

  // Used by the checks in the build folder.
  window.deekshaSite = { clinicNow: clinicNow, statusText: statusText, bookingMessage: bookingMessage, openDays: openDays, dayProblem: dayProblem };
})();
