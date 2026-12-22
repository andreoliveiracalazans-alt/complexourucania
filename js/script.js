/* ============================================================
   LOTE 14 · VIGILÂNCIA EM SAÚDE AMBIENTAL — interações
   ============================================================ */
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Nav: estado ao rolar ---------- */
  var nav = document.getElementById("nav");
  function onScrollNav() {
    nav.classList.toggle("is-scrolled", window.scrollY > 12);
  }
  onScrollNav();
  window.addEventListener("scroll", onScrollNav, { passive: true });

  /* ---------- Menu mobile ---------- */
  var navToggle = document.getElementById("navToggle");
  var navMobile = document.getElementById("navMobile");
  navToggle.addEventListener("click", function () {
    var open = navMobile.classList.toggle("is-open");
    navToggle.classList.toggle("is-active", open);
    navToggle.setAttribute("aria-expanded", String(open));
  });
  navMobile.querySelectorAll("a").forEach(function (link) {
    link.addEventListener("click", function () {
      navMobile.classList.remove("is-open");
      navToggle.classList.remove("is-active");
      navToggle.setAttribute("aria-expanded", "false");
    });
  });

  /* ---------- Revelar ao rolar ---------- */
  var revealEls = Array.from(document.querySelectorAll(".reveal"));

  // Escalonar atraso entre irmãos no mesmo container
  var siblingCounts = new Map();
  revealEls.forEach(function (el) {
    var parent = el.parentElement;
    var count = siblingCounts.get(parent) || 0;
    el.dataset.revealIndex = count;
    siblingCounts.set(parent, count + 1);
  });

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        if (!reduceMotion) {
          var idx = Math.min(parseInt(el.dataset.revealIndex || "0", 10), 6);
          el.style.transitionDelay = (idx * 70) + "ms";
        }
        el.classList.add("is-visible");
        io.unobserve(el);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("is-visible"); });
  }

  /* ---------- Documentos: filtro por categoria + busca ---------- */
  var grid = document.getElementById("docGrid");
  var cards = grid ? Array.from(grid.querySelectorAll(".doc-card")) : []; // páginas sem lista de documentos (calendário, cursos)
  var pills = Array.from(document.querySelectorAll(".pill"));
  var searchInput = document.getElementById("docSearch");
  var emptyMsg = document.getElementById("docEmpty");
  var activeFilter = "all";

  function applyFilters() {
    if (!searchInput) return;
    var term = searchInput.value.trim().toLowerCase();
    var visible = 0;
    cards.forEach(function (card) {
      var matchesCat = activeFilter === "all" || card.dataset.cat === activeFilter;
      var haystack = (card.dataset.search || "") + " " + card.querySelector("h3").textContent.toLowerCase();
      var matchesTerm = !term || haystack.indexOf(term) !== -1;
      var show = matchesCat && matchesTerm;
      card.classList.toggle("is-hidden", !show);
      if (show) visible++;
    });
    if (emptyMsg) emptyMsg.hidden = visible > 0;
  }

  pills.forEach(function (pill) {
    pill.addEventListener("click", function () {
      pills.forEach(function (p) {
        p.classList.remove("is-active");
        p.setAttribute("aria-selected", "false");
      });
      pill.classList.add("is-active");
      pill.setAttribute("aria-selected", "true");
      activeFilter = pill.dataset.filter;
      applyFilters();
    });
  });
  if (searchInput) searchInput.addEventListener("input", applyFilters);

  /* ---------- Modal de pré-visualização PDF ---------- */
  var modal = document.getElementById("pdfModal");
  var modalFrame = document.getElementById("modalFrame");
  var modalTitle = document.getElementById("modalTitle");
  var modalOpenNew = document.getElementById("modalOpenNew");
  var lastFocused = null;

  function openModal(src, title) {
    lastFocused = document.activeElement;
    modalFrame.src = src;
    modalTitle.textContent = title || "Pré-visualização";
    modalOpenNew.href = src;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    modal.querySelector(".modal__close").focus();
  }

  function closeModal() {
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    modalFrame.src = "";
    if (lastFocused) lastFocused.focus();
  }

  // documentos protegidos: só abrem para quem entrou no sistema (link temporário do Supabase)
  document.querySelectorAll("[data-preview]").forEach(function (btn) {
    btn.addEventListener("click", async function () {
      var nome = btn.dataset.preview;
      if (!window.DocsProtegidos) { openModal(nome, btn.dataset.title); return; }
      if (btn.dataset.ocupado) return;
      btn.dataset.ocupado = "1";
      try { openModal(await window.DocsProtegidos.url(nome, false), btn.dataset.title); }
      catch (e) { window.DocsProtegidos.tratarErro(e); }
      finally { delete btn.dataset.ocupado; }
    });
  });

  if (modal) {
    modal.querySelectorAll("[data-close]").forEach(function (el) {
      el.addEventListener("click", closeModal);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("is-open")) closeModal();
    });
  }

  /* ---------- Voltar ao topo ---------- */
  var backToTop = document.getElementById("backToTop");
  if (!backToTop) return;
  backToTop.hidden = false;
  function onScrollTop() {
    backToTop.classList.toggle("is-visible", window.scrollY > 560);
  }
  onScrollTop();
  window.addEventListener("scroll", onScrollTop, { passive: true });
  backToTop.addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  });

})();
