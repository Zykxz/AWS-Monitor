/* AWS Monitor - pembantu tampilan HP.
   File ini tidak mengubah script.js. Ia hanya "menumpang" pada elemen yang sudah ada. */
(function () {
  "use strict";

  var sidebar = document.getElementById("sidebar");
  var overlay = document.getElementById("overlay");
  var pageTitle = document.getElementById("pageTitle");
  var mobileTitle = document.getElementById("mobileTitle");
  var mobileDot = document.getElementById("mobileDot");
  var serverDot = document.getElementById("serverStatusDot");
  var bottomNav = document.getElementById("bottomNav");
  var moreBtn = document.getElementById("bottomMore");
  var badge = document.getElementById("alertBadge");
  var alertBox = document.getElementById("alertBox");
  var historyTable = document.getElementById("historyTable");
  var sideNav = document.querySelector("#sidebar nav");

  if (!sidebar || !bottomNav) return;

  var HISTORY_LABELS = ["Waktu", "Suhu", "Lembap udara", "Lembap tanah", "Level air", "Hujan", "Getaran"];

  /* 1. Menu bawah: klik = pura-pura klik menu samping, supaya script.js yang pindah halaman */
  bottomNav.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-go]");
    if (!btn) return;
    var link = document.querySelector('#sidebar nav a[data-page="' + btn.getAttribute("data-go") + '"]');
    if (link) link.click();
    window.scrollTo(0, 0);
  });

  moreBtn.addEventListener("click", function () {
    sidebar.classList.toggle("open");
  });

  /* 2. Latar gelap di belakang menu samping */
  function syncDrawer() {
    var open = sidebar.classList.contains("open");
    overlay.classList.toggle("show", open);
    document.body.classList.toggle("no-scroll", open);
  }

  overlay.addEventListener("click", function () {
    sidebar.classList.remove("open");
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") sidebar.classList.remove("open");
  });

  new MutationObserver(syncDrawer).observe(sidebar, { attributes: true, attributeFilter: ["class"] });

  /* 3. Tombol menu bawah yang aktif + judul di bar atas mengikuti halaman */
  function syncActive() {
    var active = document.querySelector("#sidebar nav a.active");
    var id = active ? active.getAttribute("data-page") : "dashboard";
    var found = false;

    bottomNav.querySelectorAll("[data-go]").forEach(function (b) {
      var on = b.getAttribute("data-go") === id;
      b.classList.toggle("active", on);
      if (on) {
        b.setAttribute("aria-current", "page");
        found = true;
      } else {
        b.removeAttribute("aria-current");
      }
    });

    moreBtn.classList.toggle("active", !found);

    if (mobileTitle && pageTitle) {
      mobileTitle.textContent = pageTitle.textContent || "AWS Monitor";
    }
  }

  if (sideNav) {
    new MutationObserver(syncActive).observe(sideNav, {
      attributes: true,
      attributeFilter: ["class"],
      subtree: true
    });
  }

  if (pageTitle) {
    new MutationObserver(syncActive).observe(pageTitle, {
      childList: true,
      characterData: true,
      subtree: true
    });
  }

  /* 4. Titik status server di bar atas */
  function syncDot() {
    if (!mobileDot || !serverDot) return;
    var online = serverDot.classList.contains("online");
    var offline = serverDot.classList.contains("offline");
    mobileDot.className = "top-dot" + (online ? " online" : offline ? " offline" : "");
    mobileDot.title = online ? "Server online" : offline ? "Server offline" : "";
  }

  if (serverDot) {
    new MutationObserver(syncDot).observe(serverDot, { attributes: true, attributeFilter: ["class"] });
  }

  /* 5. Label tiap kolom riwayat (dipakai tampilan kartu di HP) */
  function syncHistoryLabels() {
    if (!historyTable) return;
    historyTable.querySelectorAll("tr").forEach(function (tr) {
      if (tr.children.length !== HISTORY_LABELS.length) return;
      Array.prototype.forEach.call(tr.children, function (td, i) {
        td.setAttribute("data-label", HISTORY_LABELS[i]);
      });
    });
  }

  if (historyTable) {
    new MutationObserver(syncHistoryLabels).observe(historyTable, { childList: true });
  }

  /* 6. Angka merah di menu Peringatan */
  function syncBadge() {
    if (!alertBox || !badge) return;
    var count = 0;
    alertBox.querySelectorAll(".alert b").forEach(function (b) {
      if (b.textContent.trim().charAt(0) === "\u26A0") count++;
    });
    badge.textContent = count > 9 ? "9+" : String(count);
    badge.hidden = count === 0;
  }

  if (alertBox) {
    new MutationObserver(syncBadge).observe(alertBox, { childList: true });
  }

  /* Jalankan sekali di awal */
  syncDrawer();
  syncActive();
  syncDot();
  syncHistoryLabels();
  syncBadge();
})();
