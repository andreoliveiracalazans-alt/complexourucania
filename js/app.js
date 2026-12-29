/* ============================================================
   COMPLEXO URUCÂNIA · SISTEMA
   FAD-07 semanal (seg–sex + extra) · SVS na Rua (quintas)
   Consolidado por agente, por clínica e por ação · Admin
   ============================================================ */
(function () {
  "use strict";

  var CFG = window.URUCANIA_CONFIG;
  var D = window.Datas;
  var CAL = window.CalendarioEpi; // calendário epidemiológico oficial (js/calendario-dados.js)
  var sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "urucania-auth" }
  });

  /* ---------------- Estado ---------------- */
  var S = {
    perfil: null, agente: null, gestao: [], supervisores: [],
    clinicas: [], agentes: [], just: [], ind: [],
    carregado: false
  };

  var DIAS = [
    { n: 1, curto: "Seg", form: "2ª", longo: "Segunda" },
    { n: 2, curto: "Ter", form: "3ª", longo: "Terça" },
    { n: 3, curto: "Qua", form: "4ª", longo: "Quarta" },
    { n: 4, curto: "Qui", form: "5ª", longo: "Quinta" },
    { n: 5, curto: "Sex", form: "6ª", longo: "Sexta" },
    { n: 6, curto: "Extra", form: "EXTRA", longo: "Extra (fim de semana)" }
  ];
  var PAPEIS = { admin: "Administrador", supervisor: "Supervisor", agente: "Agente (ACE)" };
  var STATUS = { rascunho: "Rascunho", enviado: "Enviado", conferido: "Conferido", pendente: "Sem FAD-01", lancado: "Com FAD-01" };

  /* ---------------- Utilidades ---------------- */
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function fmtN(n) { return (n || 0).toLocaleString("pt-BR"); }
  function normMat(m) { return String(m || "").trim().replace(/^10\s*\//, "").replace(/\D/g, ""); }
  function pad2(n) { n = String(n); return n.length < 2 ? "0" + n : n; }
  function codTxt(c) { return c == null || c === "" ? "" : pad2(c); }
  function clinica(id) { return S.clinicas.find(function (c) { return c.id === id; }) || null; }
  function agente(id) { return S.agentes.find(function (a) { return a.id === id; }) || null; }
  function corClinica(c) { return c && ["lenice", "lourenco", "decio"].indexOf(c.sigla) >= 0 ? "cor-" + c.sigla : "cor-outra"; }
  function isAdmin() { return S.perfil && S.perfil.papel === "admin"; }
  function isGestor() { return isAdmin() || (S.perfil && S.perfil.papel === "supervisor"); }
  function clinicasGestao() { return S.clinicas.filter(function (c) { return isAdmin() || S.gestao.indexOf(c.id) >= 0; }); }
  function agentesLancaveis() {
    // agentes cujo FAD-07/SVS o usuário pode lançar
    var ids = clinicasGestao().map(function (c) { return c.id; });
    var lista = S.agentes.filter(function (a) { return a.ativo && (ids.indexOf(a.clinica_id) >= 0 || (S.agente && a.id === S.agente.id)); });
    if (S.agente && !lista.some(function (a) { return a.id === S.agente.id; })) lista.unshift(S.agente);
    return lista;
  }
  function gerarSenha() {
    var a = "abcdefghjkmnpqrstuvwxyz23456789", s = "";
    var arr = new Uint32Array(8); (window.crypto || window.msCrypto).getRandomValues(arr);
    for (var i = 0; i < 8; i++) s += a[arr[i] % a.length];
    return s;
  }

  function traduz(e) {
    var m = (e && (e.message || e.error_description || e.msg)) || String(e || "Erro desconhecido");
    if (/Invalid login credentials/i.test(m)) return "Matrícula ou senha incorretos.";
    if (/banned/i.test(m)) return "Seu acesso está desativado. Fale com o administrador.";
    if (/JWT expired|jwt expired|invalid JWT/i.test(m)) return "Sua sessão expirou. Entre novamente.";
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return "Sem conexão com a internet. Verifique e tente de novo.";
    if (/row-level security/i.test(m)) return "Você não tem permissão para esta alteração.";
    if (/duplicate key.*agentes_matricula/i.test(m)) return "Já existe um agente com esta matrícula.";
    if (/invalid input syntax for type integer/i.test(m)) return "Use apenas números inteiros nos campos de quantidade.";
    if (/violates check constraint/i.test(m)) return "Os valores não podem ser negativos nem fora do padrão. Confira os campos.";
    if (/captcha/i.test(m)) return "A verificação “não sou um robô” falhou ou expirou. Faça de novo e tente entrar.";
    if (/rate limit|too many requests|429/i.test(m)) return "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.";
    return m;
  }
  async function q(p) { var r = await p; if (r.error) throw new Error(traduz(r.error)); return r.data; }
  async function rpc(nome, args) { return q(sb.rpc(nome, args || {})); }
  // carrega um script uma vez só
  var scriptsCarregados = {};
  function carregarScriptUma(src) {
    if (!scriptsCarregados[src]) scriptsCarregados[src] = new Promise(function (ok, erro) {
      var el = document.createElement("script");
      el.src = src; el.async = true;
      el.onload = ok;
      el.onerror = function () { delete scriptsCarregados[src]; erro(new Error("Sem conexão com a internet. Verifique e tente de novo.")); };
      document.head.appendChild(el);
    });
    return scriptsCarregados[src];
  }

  /* ---------- CAPTCHA "não sou um robô" (Cloudflare Turnstile) ---------- */
  var captcha = { id: null, token: null };
  function captchaAtivo() { return !!CFG.turnstileSiteKey; }
  async function montarCaptcha(sel) {
    captcha.id = null; captcha.token = null;
    var el = $(sel);
    if (!captchaAtivo() || !el) return;
    try {
      if (!window.turnstile) await carregarScriptUma("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
      captcha.id = window.turnstile.render(el, {
        sitekey: CFG.turnstileSiteKey, language: "pt-br", theme: "light",
        callback: function (t) { captcha.token = t; },
        "expired-callback": function () { captcha.token = null; },
        "error-callback": function () { captcha.token = null; }
      });
    } catch (e) {
      el.innerHTML = aviso("erro", "Não foi possível carregar a verificação “não sou um robô”. Verifique a internet e recarregue a página.");
    }
  }
  function captchaReiniciar() {
    captcha.token = null;
    if (window.turnstile && captcha.id != null) { try { window.turnstile.reset(captcha.id); } catch (_) { /* sem widget */ } }
  }
  function captchaPendente() {
    if (captchaAtivo() && !captcha.token) { toast("Confirme a verificação “não sou um robô” antes de entrar.", "erro"); return true; }
    return false;
  }
  function entrar(email, senha) {
    return sb.auth.signInWithPassword({ email: email, password: senha, options: captchaAtivo() ? { captchaToken: captcha.token } : undefined });
  }

  async function fnAdmin(body) {
    var r = await sb.functions.invoke("admin-usuarios", { body: body });
    if (r.error) {
      var msg = r.error.message;
      try { var j = await r.error.context.json(); if (j && j.erro) msg = j.erro; } catch (_) { /* sem corpo */ }
      throw new Error(traduz({ message: msg }));
    }
    if (r.data && r.data.erro) throw new Error(r.data.erro);
    return r.data;
  }

  var toastTimer;
  function toast(msg, tipo) {
    var t = $("#toast");
    t.textContent = msg;
    t.className = "toast is-on" + (tipo ? " toast--" + tipo : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = "toast"; }, tipo === "erro" ? 6000 : 3200);
  }
  function carregando(txt) { $("#view").innerHTML = '<div class="carregando">' + esc(txt || "Carregando…") + "</div>"; }
  function ocupado(btn, sim, txt) {
    if (!btn) return;
    if (sim) { btn.dataset.txt = btn.innerHTML; btn.disabled = true; btn.innerHTML = esc(txt || "Salvando…"); }
    else { btn.disabled = false; if (btn.dataset.txt) btn.innerHTML = btn.dataset.txt; }
  }

  var ICO = {
    esq: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    dir: '<svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    dia: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M8 2v4M16 2v4M3 10h18M8 14h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    fad: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M8 8h8M8 12h8M8 16h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    rua: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="9.5" r="2.5" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
    relat: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/><path d="M14 3v5h5M9 12h7M9 16h7" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
    sol: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
    edl: '<svg viewBox="0 0 24 24"><path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z" stroke="currentColor" stroke-width="2" fill="none"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
    pve: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
    soma: '<svg viewBox="0 0 24 24"><path d="M18 5H7l6 7-6 7h11" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    grafico: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
    equipe: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5" stroke="currentColor" stroke-width="2" fill="none"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.6 3.5 2.8 3.5 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 11v6M12 7.5v.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    ok: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" fill="none"/><path d="M8 12.5l2.5 2.5L16 9.5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    alerta: '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2L12 3z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/><path d="M12 10v5M12 18v.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'
  };
  function aviso(tipo, html) {
    var ic = tipo === "ok" ? ICO.ok : tipo === "alerta" || tipo === "erro" ? ICO.alerta : ICO.info;
    return '<div class="aviso aviso--' + tipo + '">' + ic + "<div>" + html + "</div></div>";
  }
  function badge(st) { return '<span class="badge badge--' + esc(st) + '">' + esc(STATUS[st] || st) + "</span>"; }

  /* ---------------- Modal ---------------- */
  var modal = $("#modal");
  function abrirModal(titulo, corpoHtml, botoes) {
    $("#modalTitulo").textContent = titulo;
    $("#modalCorpo").innerHTML = corpoHtml;
    var rod = $("#modalRodape");
    rod.innerHTML = "";
    (botoes || []).forEach(function (b) {
      var el = document.createElement("button");
      el.type = "button";
      el.className = "btn btn--sm " + (b.classe || "btn--ghost");
      el.innerHTML = esc(b.txt);
      el.addEventListener("click", async function () {
        if (!b.acao) { modal.close(); return; }
        try {
          ocupado(el, true, b.ocupado || "Aguarde…");
          var r = await b.acao(el);
          if (r !== false) modal.close();
        } catch (e) { toast(traduz(e), "erro"); }
        finally { ocupado(el, false); }
      });
      rod.appendChild(el);
    });
    $$("[data-gerar]", $("#modalCorpo")).forEach(function (b) {
      b.addEventListener("click", function () { $("#" + b.dataset.gerar).value = gerarSenha(); });
    });
    if (!modal.open) modal.showModal();
    var primeiro = $("#modalCorpo input, #modalCorpo select, #modalCorpo textarea");
    if (primeiro) setTimeout(function () { primeiro.focus(); }, 30);
  }
  $("#modalX").addEventListener("click", function () { modal.close(); });
  $("#modalForm").addEventListener("submit", function (e) { e.preventDefault(); });

  function confirmar(titulo, html, txtOk, classe) {
    return new Promise(function (resolve) {
      var ok = false;
      abrirModal(titulo, "<div>" + html + "</div>", [
        { txt: "Cancelar" },
        { txt: txtOk || "Confirmar", classe: classe || "btn--solid", acao: function () { ok = true; } }
      ]);
      modal.addEventListener("close", function f() { modal.removeEventListener("close", f); resolve(ok); });
    });
  }

  // Toda exclusão pede que a pessoa digite a palavra "apagar".
  var PALAVRA_APAGAR = "apagar";
  function palavraApagar(v) { return String(v || "").trim().toLowerCase() === PALAVRA_APAGAR; }
  function confirmarApagar(titulo, html, txtOk) {
    return new Promise(function (resolve) {
      var ok = false;
      abrirModal(titulo, "<div>" + html + "</div>" +
        aviso("alerta", "Esta ação <b>não pode ser desfeita</b>.") +
        '<label class="campo" style="margin-top:12px"><span>Para confirmar, digite a palavra <b>apagar</b></span>' +
        '<input class="inp" id="confApagar" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="apagar" maxlength="20"></label>',
        [{ txt: "Cancelar" }, {
          txt: txtOk || "Apagar", classe: "btn--perigo", acao: function () {
            if (!palavraApagar($("#confApagar").value)) { toast("Digite a palavra apagar para confirmar.", "erro"); $("#confApagar").focus(); return false; }
            ok = true;
          }
        }]);
      var bOk = $("#modalRodape").lastElementChild, campo = $("#confApagar");
      bOk.disabled = true;
      campo.addEventListener("input", function () { bOk.disabled = !palavraApagar(campo.value); });
      campo.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); if (!bOk.disabled) bOk.click(); } });
      modal.addEventListener("close", function f() { modal.removeEventListener("close", f); resolve(ok); });
    });
  }

  /* ---------- aviso ao sair de uma tela com dados não salvos ---------- */
  var GUARDA = null; // função que diz se há dados não salvos na tela atual
  function haDadosNaoSalvos() { try { return !!(GUARDA && GUARDA()); } catch (e) { return false; } }
  function confirmarSaida() {
    if (!haDadosNaoSalvos()) return Promise.resolve(true);
    return confirmar("Sair sem salvar?",
      "<p>Você preencheu dados que <b>ainda não foram salvos</b>.</p><p>Se sair desta tela, <b>tudo o que foi preenchido será perdido</b>.</p>",
      "Sair e perder os dados", "btn--perigo").then(function (ok) { if (ok) GUARDA = null; return ok; });
  }
  window.addEventListener("beforeunload", function (ev) {
    if (haDadosNaoSalvos()) { ev.preventDefault(); ev.returnValue = ""; }
  });

  /* ---------------- Rotas ---------------- */
  function rota() {
    var h = location.hash.replace(/^#\/?/, "");
    var partes = h.split("?");
    return { nome: partes[0] || "", p: new URLSearchParams(partes[1] || "") };
  }
  function ir(nome, params) {
    var qs = params ? new URLSearchParams(params).toString() : "";
    var alvo = "#/" + nome + (qs ? "?" + qs : "");
    if (location.hash === alvo) render(); else location.hash = alvo;
  }
  function abas() {
    var lista = [];
    if (S.agente || isGestor()) lista.push({ id: "fad1", txt: "FAD-01 diário", ico: ICO.dia });
    if (S.agente || isGestor()) {
      lista.push({ id: "svs", txt: "SVS na Rua", ico: ICO.rua });
      lista.push({ id: "rta", txt: "Relatório técnico", ico: ICO.relat });
    }
    if (isGestor()) lista.push({ id: "consolidado", txt: "Consolidado", ico: ICO.soma });
    if (isGestor()) lista.push({ id: "svs-consolidado", txt: "Consolidado SVS", ico: ICO.grafico });
    if (isGestor()) lista.push({ id: "equipe", txt: isAdmin() ? "Admin" : "Equipe", ico: ICO.equipe });
    if (podeFerias()) lista.push({ id: "ferias", txt: "Férias", ico: ICO.sol });
    return lista;
  }
  function rotaPadrao() { return isGestor() ? "consolidado" : "fad1"; }
  // matrícula "MS" = servidor do Ministério da Saúde: não usa o requerimento de férias do Município
  function ehMatriculaMS() {
    var m = S.agente ? (S.agente.matricula_exibicao || S.agente.matricula) : "";
    return /ms/i.test(m || "") || /ms/i.test((S.perfil && S.perfil.matricula) || "");
  }
  function podeFerias() { return !!S.perfil && !ehMatriculaMS(); }

  function desenharAbas(atual) {
    var lista = abas();
    $("#appTabs").hidden = !lista.length;
    $("#appTabsIn").innerHTML = lista.map(function (a) {
      var on = a.id === atual || (a.outras || []).indexOf(atual) >= 0;
      return '<a class="app-tab' + (on ? " is-on" : "") + '" href="#/' + a.id + '">' + a.ico + esc(a.txt) + "</a>";
    }).join("");
    // no celular as abas rolam de lado: deixa a aba atual visível
    var tabOn = $("#appTabsIn .is-on"), trilho = $("#appTabsIn");
    if (tabOn && trilho.scrollWidth > trilho.clientWidth) trilho.scrollLeft = Math.max(0, tabOn.offsetLeft - (trilho.clientWidth - tabOn.offsetWidth) / 2);
  }

  async function render() {
    if (!S.perfil) return;
    GUARDA = null;
    hashAtual = location.hash;
    var r = rota();
    var permitidas = [];
    abas().forEach(function (a) { permitidas.push(a.id); (a.outras || []).forEach(function (x) { permitidas.push(x); }); });
    var nome = permitidas.indexOf(r.nome) >= 0 ? r.nome : rotaPadrao();
    desenharAbas(nome);
    window.scrollTo(0, 0);
    try {
      if (nome === "fad1") await telaFad1(r.p);
      else if (TIPOS_ACAO[nome]) await telaLancamentos(r.p, nome);
      else if (nome === "consolidado") await telaConsolidado(r.p);
      else if (/^(svs|edl|pve)-consolidado$/.test(nome)) await telaAcaoConsolidado(r.p, nome.split("-")[0]);
      else if (nome === "equipe") await telaEquipe(r.p);
      else if (nome === "ferias") await telaFerias(r.p);
      else $("#view").innerHTML = '<div class="vazio-box">Seu usuário ainda não tem acesso a nenhuma tela. Fale com o administrador.</div>';
    } catch (e) {
      console.error(e);
      $("#view").innerHTML = aviso("erro", "<b>Não foi possível carregar esta tela.</b><br>" + esc(traduz(e)) +
        '<br><button class="lnk" type="button" id="tentar">Tentar de novo</button>');
      var t = $("#tentar"); if (t) t.addEventListener("click", render);
    }
  }
  var hashAtual = location.hash;
  window.addEventListener("hashchange", async function () {
    if (haDadosNaoSalvos()) {
      var destino = location.hash;
      history.replaceState(null, "", hashAtual || location.pathname + location.search); // fica na tela até a pessoa decidir
      if (!(await confirmarSaida())) return;
      if (location.hash === destino) render(); else location.hash = destino;
      return;
    }
    render();
  });

  /* ---------------- Sessão ---------------- */
  async function carregarBase() {
    var ctx = await rpc("app_contexto");
    if (!ctx || !ctx.perfil) throw new Error("Seu login não tem cadastro no sistema. Fale com o administrador.");
    if (!ctx.perfil.ativo) throw new Error("Seu acesso está desativado. Fale com o administrador.");
    S.perfil = ctx.perfil; S.agente = ctx.agente || null;
    S.gestao = ctx.clinicas_gestao || []; S.supervisores = ctx.supervisores || [];
    var res = await Promise.all([
      q(sb.from("clinicas").select("*").order("ordem").order("nome")),
      q(sb.from("justificativas").select("*").order("codigo")),
      q(sb.from("svs_indicadores").select("*").order("ordem").order("id")),
      q(sb.from("agentes").select("*").order("nome"))
    ]);
    S.clinicas = res[0]; S.just = res[1]; S.ind = res[2]; S.agentes = res[3];
    if (S.agente) {
      var a = agente(S.agente.id); if (a) S.agente = a;
    }
    $("#appUser").hidden = false;
    $("#appUserNome").textContent = S.perfil.nome;
    $("#appUserPapel").textContent = PAPEIS[S.perfil.papel] || S.perfil.papel;
  }
  async function recarregarAgentes() { S.agentes = await q(sb.from("agentes").select("*").order("nome")); }

  // volta para outra página do site depois do login (ex.: busca de agentes)
  // depois do login, volta para a página do site que pediu (busca de agentes ou documentos das unidades)
  function voltarSePedido() {
    var v = new URLSearchParams(location.search).get("voltar");
    if (v && /^(agentes|lenice|lourenco|decio|index)\.html(#[\w-]*)?$/.test(v)) { location.replace(v); return true; }
    return false;
  }

  async function iniciar() {
    var sess = await sb.auth.getSession();
    if (!sess.data.session) return telaLogin();
    try {
      carregando("Carregando seus dados…");
      await carregarBase();
      if (voltarSePedido()) return;
      render();
    } catch (e) {
      await sb.auth.signOut().catch(function () {});
      S.perfil = null;
      telaLogin(traduz(e));
    }
  }

  $("#btnSair").addEventListener("click", async function () {
    if (!(await confirmarSaida())) return;
    S.perfil = null; S.agente = null;
    await sb.auth.signOut().catch(function () {});
    location.hash = "";
    telaLogin();
  });

  /* ================================================================
     LOGIN E CONFIGURAÇÃO INICIAL
     ================================================================ */
  async function telaLogin(msgErro) {
    $("#appUser").hidden = true; $("#appTabs").hidden = true;
    var configurado = true;
    try { var st = await rpc("app_status"); configurado = !!(st && st.configurado); } catch (_) { /* offline */ }

    $("#view").innerHTML =
      '<div class="login">' +
      '<div class="login__marca">' +
      '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="20" cy="20" r="10.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.5 2.5"/></svg>' +
      "<h1>Entrar no sistema</h1><p>FAD-01, FAD-07, SVS na Rua, EDL e PVE · CF Lenice · CF Lourenço · CMS Décio</p></div>" +
      (msgErro ? aviso("erro", esc(msgErro)) : "") +
      '<div class="card">' +
      '<form id="fLogin" autocomplete="on">' +
      '<label class="campo"><span>Matrícula</span><input class="inp" id="lMat" name="username" inputmode="numeric" autocomplete="username" placeholder="Ex.: 231041-5" required></label>' +
      '<label class="campo"><span>Senha</span><input class="inp" id="lSenha" name="password" type="password" autocomplete="current-password" required></label>' +
      (captchaAtivo() ? '<div class="captcha-box" id="captchaBox"></div>' : "") +
      '<button class="btn btn--solid" type="submit" id="lBtn">Entrar</button>' +
      '<p class="small muted">Esqueceu a senha? Peça ao seu supervisor ou ao administrador para redefinir. Não é preciso colocar “10/” antes da matrícula.</p>' +
      "</form></div>" +
      (configurado ? "" :
        '<div class="card" id="cfgCard">' +
        "<h2>Configuração inicial</h2>" +
        '<p class="small muted" style="margin-bottom:12px">O sistema ainda não tem administrador. Use o código de configuração para criar o primeiro acesso.</p>' +
        '<form id="fBoot">' +
        '<div class="grade-2"><label class="campo"><span>Matrícula</span><input class="inp" id="bMat" inputmode="numeric" required></label>' +
        '<label class="campo"><span>Código</span><input class="inp" id="bCod" autocapitalize="characters" placeholder="URU-XXXX-XXXX" required></label></div>' +
        '<label class="campo"><span>Nome</span><input class="inp" id="bNome" placeholder="Seu nome"></label>' +
        '<div class="grade-2"><label class="campo"><span>Senha</span><input class="inp" id="bSenha" type="password" autocomplete="new-password" minlength="6" required></label>' +
        '<label class="campo"><span>Repita a senha</span><input class="inp" id="bSenha2" type="password" autocomplete="new-password" minlength="6" required></label></div>' +
        '<button class="btn btn--jade" type="submit" id="bBtn">Criar administrador</button>' +
        "</form></div>") +
      "</div>";

    montarCaptcha("#captchaBox");
    $("#fLogin").addEventListener("submit", async function (e) {
      e.preventDefault();
      var btn = $("#lBtn"), mat = normMat($("#lMat").value), senha = $("#lSenha").value;
      if (mat.length < 4) { toast("Informe a matrícula.", "erro"); return; }
      if (captchaPendente()) return;
      ocupado(btn, true, "Entrando…");
      try {
        var r = await entrar(mat + "@" + CFG.dominioLogin, senha);
        if (r.error) throw r.error;
        await carregarBase();
        if (voltarSePedido()) return;
        render();
      } catch (err) {
        await sb.auth.signOut().catch(function () {});
        captchaReiniciar(); // o código do CAPTCHA vale uma vez só
        toast(traduz(err), "erro");
        ocupado(btn, false);
      }
    });

    var fb = $("#fBoot");
    if (fb) fb.addEventListener("submit", async function (e) {
      e.preventDefault();
      var btn = $("#bBtn");
      var mat = normMat($("#bMat").value), s1 = $("#bSenha").value, s2 = $("#bSenha2").value;
      if (s1.length < 6) { toast("A senha precisa ter pelo menos 6 caracteres.", "erro"); return; }
      if (s1 !== s2) { toast("As senhas não conferem.", "erro"); return; }
      if (captchaPendente()) return;
      ocupado(btn, true, "Criando…");
      try {
        await fnAdmin({ acao: "bootstrap", matricula: mat, senha: s1, nome: $("#bNome").value, codigo: $("#bCod").value });
        var r = await entrar(mat + "@" + CFG.dominioLogin, s1);
        if (r.error) throw r.error;
        await carregarBase();
        toast("Administrador criado. Bem-vindo!", "ok");
        ir("equipe", { aba: "usuarios" });
      } catch (err) { captchaReiniciar(); toast(traduz(err), "erro"); ocupado(btn, false); }
    });
  }

  /* ================================================================
     SELETORES (semana e quinta-feira)
     ================================================================ */
  function seletorHtml(id, titulo, sub) {
    return '<div class="seletor" id="' + id + '">' +
      '<button type="button" data-passo="-1" aria-label="Anterior">' + ICO.esq + "</button>" +
      '<button type="button" class="seletor__txt" data-abrir="1" style="width:auto;height:auto;display:block"><b>' + esc(titulo) + "</b><span>" + esc(sub) + "</span></button>" +
      '<input type="date" tabindex="-1" aria-hidden="true">' +
      '<button type="button" data-passo="1" aria-label="Próxima">' + ICO.dir + "</button></div>";
  }
  function ligarSeletor(id, dataAtual, passoDias, ajustar, aoMudar) {
    var el = $("#" + id); if (!el) return;
    var input = $("input[type=date]", el);
    input.value = D.iso(dataAtual);
    $$("[data-passo]", el).forEach(function (b) {
      b.addEventListener("click", function () { aoMudar(ajustar(D.soma(dataAtual, passoDias * num(b.dataset.passo)))); });
    });
    $("[data-abrir]", el).addEventListener("click", function () {
      try { input.showPicker(); } catch (_) { input.style.pointerEvents = "auto"; input.focus(); input.click(); }
    });
    input.addEventListener("change", function () { if (input.value) aoMudar(ajustar(D.parse(input.value))); });
  }
  function tituloSemana(seg) {
    var se = D.se(seg);
    return { t: "Semana de " + D.dm(seg) + " a " + D.dm(D.soma(seg, 4)), s: "SE " + se.se + "/" + se.ano + " · prazo: sexta " + D.dm(D.soma(seg, 4)) };
  }
  function seletorAgente(id, atual) {
    var lista = agentesLancaveis();
    if (lista.length <= 1) return "";
    var grupos = {};
    lista.forEach(function (a) { (grupos[a.clinica_id] = grupos[a.clinica_id] || []).push(a); });
    var html = '<label class="campo"><span>Agente</span><select class="sel" id="' + id + '">';
    Object.keys(grupos).forEach(function (cid) {
      var c = clinica(cid);
      html += '<optgroup label="' + esc(c ? c.nome_curto : "Outra unidade") + '">';
      grupos[cid].forEach(function (a) {
        html += '<option value="' + a.id + '"' + (a.id === atual ? " selected" : "") + ">" + esc(a.nome) + " · " + esc(a.matricula_exibicao || a.matricula) +
          (S.agente && a.id === S.agente.id ? " (você)" : "") + "</option>";
      });
      html += "</optgroup>";
    });
    return html + "</select></label>";
  }
  function agenteInicial(p) {
    var lista = agentesLancaveis();
    var id = p.get("agente");
    if (id && lista.some(function (a) { return a.id === id; })) return id;
    if (S.agente) return S.agente.id;
    return lista.length ? lista[0].id : null;
  }

  function cabecalho(eyebrow, titulo, sub, extraHtml) {
    return '<div class="pg-head"><div><p class="eyebrow">' + esc(eyebrow) + "</p><h1>" + esc(titulo) + "</h1>" +
      (sub ? "<p>" + esc(sub) + "</p>" : "") + "</div>" + (extraHtml || "") + "</div>";
  }

  /* ================================================================
     FAD-01 — TRABALHO DO DIA (vários lançamentos por dia)
     O mesmo formulário é usado no SVS na Rua (quintas-feiras).
     ================================================================ */
  // modalidade escolhida em cada lançamento do dia
  var ACOES = { RT: "Rotina de tratamento", LI: "Levantamento de índice", PVE: "PVE", OVT: "Ovitrampa (armadilha)", EDL: "EDL" };
  var ACOES_CURTO = { RT: "Rotina", LI: "LI", PVE: "PVE", OVT: "Ovitrampa (armadilha)", EDL: "EDL" };
  var PROCED = { colocacao: "Colocação", retirada: "Retirada" };
  // legenda do Monitoramento por Ovitrampa
  var OVT_STATUS = { 1: "Instalada no local cadastrado", 2: "Instalada no imóvel ao lado", 3: "Não instalada" };
  var OVT_PROB_COL = { 1: "Não instalada devido a área de risco", 2: "Imóvel fechado ou recusado (no cadastrado e nos imóveis ao lado)", 10: "Outros (justificar no verso)" };
  var OVT_PROB_RET = { 3: "Ovitrampa e/ou paleta desaparecida", 4: "Intervalo entre colocação e retirada MENOR que 7 dias",
    5: "Intervalo entre colocação e retirada MAIOR que 7 dias", 6: "Ovitrampa ou paleta quebrada", 7: "Ovitrampa ou paleta movida",
    8: "Ovitrampa seca/virada", 9: "Sem acesso ao imóvel (retornar outro dia)" };
  var OVT_TIPO = { Res: "Residência", Com: "Comércio", TB: "Terreno baldio", Out: "Outros" };
  var OVT_TIPO_CAMPO = { Res: "res_residencia", Com: "res_comercio", TB: "res_tb", Out: "res_outros" };
  function opcoesCodigo(mapa, atual, vazio) {
    return '<option value="">' + (vazio || "Escolha…") + "</option>" + Object.keys(mapa).map(function (k) {
      return '<option value="' + k + '"' + (String(atual == null ? "" : atual) === k ? " selected" : "") + ">" + esc(k + " · " + mapa[k]) + "</option>";
    }).join("");
  }
  function diasEntre(a, b) { return Math.round((D.parse(b) - D.parse(a)) / 864e5); }
  // quarteirão: só número e traço (920 ou 920-2)
  var RE_QUARTEIRAO = /^(\d{1,4})(?:-(\d{1,2}))?$/;
  function chaveQuarteirao(t) {
    var m = RE_QUARTEIRAO.exec(String(t == null ? "" : t).trim());
    if (!m) return "";
    var sub = m[2] ? Number(m[2]) : 0;
    return String(Number(m[1])) + (sub ? "-" + sub : "");
  }
  // quarteirão vindo do cadastro das ovitrampas (ex.: "984,01", "443,00 B") no formato número-traço
  function quarteiraoDoCadastro(t) {
    var m = /^0*(\d{1,4})(?:[.,\-\/](\d{1,2}))?/.exec(String(t == null ? "" : t).trim());
    if (!m) return "";
    var sub = m[2] ? Number(m[2]) : 0;
    return String(Number(m[1])) + (sub ? "-" + sub : "");
  }
  function normPaleta(t) { var d = String(t == null ? "" : t).replace(/\D/g, ""); return d ? "O" + d : ""; }
  function tituloLanc(l) {
    if (l.acao_tipo === "rta" && l.relatorio) return "Relatório · " + (eventoRelatorio(l.relatorio) || "atendimento") + (l.relatorio.endereco ? " · " + l.relatorio.endereco : "");
    if (l.acao === "OVT") return "Ovitrampa · paleta " + (l.paleta || "?") + (l.procedimento ? " · " + PROCED[l.procedimento] : "");
    var partes = [ACOES_CURTO[l.acao] || "", l.quarteirao ? "Quarteirão " + l.quarteirao : ""].filter(Boolean);
    return partes.length ? partes.join(" · ") : "Lançamento";
  }
  var QUARTEIROES = null;
  async function carregarQuarteiroes() {
    if (QUARTEIROES) return QUARTEIROES;
    var l = await q(sb.from("quarteiroes").select("*"));
    QUARTEIROES = {};
    (l || []).forEach(function (r) { QUARTEIROES[r.codigo] = r; });
    return QUARTEIROES;
  }
  var TIPOS_DEP = ["a1", "a2", "b", "c", "d1", "d2", "e"];
  var CAMPOS_INT = ["qt_notificacoes", "res_residencia", "res_comercio", "res_tb", "res_outros", "imoveis_informados",
    "pend_recusado", "pend_fechado", "pend_abandonado", "pend_vazio", "trat_qtd_deposito"]
    .concat(TIPOS_DEP.map(function (t) { return "insp_" + t; }), TIPOS_DEP.map(function (t) { return "trat_" + t; }),
      ["eliminados", "vedados", "dificil_caixa", "dificil_outros", "sem_necessidade"]);
  var CAMPOS_TXT = ["bairro", "localidade", "cus", "estrato", "territorio", "ciclo", "acao", "quarteirao",
    "tp_pve", "codigo_pe", "visita_pe", "mes_ovt", "acao_principal", "acao_apoio", "nome_evento", "trat_tipo", "trat_unidade", "observacoes"];
  var COPIAR_ULTIMO = ["bairro", "localidade", "cus", "estrato", "territorio", "ciclo", "trat_tipo", "trat_unidade"];
  // preenchidos uma vez por semana (tabela semana_dados), não mais no lançamento do dia
  var CAMPOS_SEMANA = ["tp_pve", "codigo_pe", "visita_pe", "mes_ovt", "acao_principal", "acao_apoio", "nome_evento", "qt_notificacoes"];
  var EXP_OPCOES = [["1", "1,0"], ["0.5", "0,5"], ["0", "0,0"]];
  var MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  // mês da semana = mês da SE no calendário epidemiológico (o mês que tem a maior parte dos dias da SE)
  function mesDaSemana(seg) { return CAL.info(D.segunda(seg)).mesNome; }
  // Mês gravado na semana: vale sempre o do calendário epidemiológico (mês que tem a maior parte dos dias da SE).
  function mesCalendario(sd) { return sd && sd.mes_ovt && sd.semana_inicio ? mesDaSemana(D.parse(sd.semana_inicio)) : (sd && sd.mes_ovt) || ""; }
  // o que o calendário diz sobre um dia: ciclo, mês OVT/SESPAR/PC, visita PE, feriado, LIRAa, ovitrampa, SVS
  function chipsCalendario(dia) {
    var x = CAL.dia(dia), i = x.info, h = [];
    if (x.feriado) h.push('<span class="cal-chip cal-chip--fer">Feriado: ' + esc(x.feriado) + "</span>");
    if (x.liraa) h.push('<span class="cal-chip cal-chip--lir">' + x.liraa.n + "º LIRAa</span>");
    if (i.ovt) h.push('<span class="cal-chip cal-chip--ovt">Semana de ' + (i.ovt === "colocacao" ? "colocação" : "retirada") + " de ovitrampa</span>");
    if (x.svs) h.push('<span class="cal-chip cal-chip--svs">SVS na Rua</span>');
    return '<div class="cal-dia"><span class="cal-dia__base">Rotina: ciclo ' + i.ciclo + " · Ovitrampa/SESPAR/PC: " + i.ovtNum + " · Visita PE: " + i.pe + "</span>" + h.join("") + "</div>";
  }
  function fmtExp(v) { return v == null || v === "" ? "—" : Number(v).toFixed(1).replace(".", ","); }

  /* ---------- expediente do dia (programado / trabalhado / outros) ---------- */
  function camposExpediente(e) {
    function s(k, rot) {
      var atual = e && e[k] != null ? String(Number(e[k])) : "";
      return '<label class="campo"><span>' + rot + '</span><select class="sel" data-exp="' + k + '"><option value="">—</option>' +
        EXP_OPCOES.map(function (op) { return '<option value="' + op[0] + '"' + (atual === op[0] ? " selected" : "") + ">" + op[1] + "</option>"; }).join("") + "</select></label>";
    }
    return '<div class="grade-campos grade-exp">' + s("programado", "Programado") + s("trabalhado", "Trabalhado") + s("outros", "Outros") +
      '<div class="campo"><span>Total (= Outros)</span><output class="auto" data-exp-total>' + fmtExp(e && e.outros) + "</output></div></div>" +
      htmlOutrosObs(e) +
      '<div class="exp-aviso" data-exp-aviso aria-live="polite"></div>';
  }
  // Descrição do "Outros" (sai em OBSERVAÇÕES no PEBA). 1,0 inteiro ou 0,5: uma descrição de até 100 caracteres
  // (2 linhas na folha). 1,0 dividido em 2 × 0,5: duas descrições de até 55 caracteres (1 linha cada).
  var OBS_INTEIRO = 100, OBS_METADE = 55, expSeq = 0;
  function htmlOutrosObs(e) {
    e = e || {};
    var div = !!e.outros_dividido, nome = "expDiv" + (++expSeq);
    var inteiro = div ? "" : (e.outros_obs1 || ""), m1 = div ? (e.outros_obs1 || "") : "", m2 = div ? (e.outros_obs2 || "") : "";
    function campo(chave, rot, max, valor, area) {
      return '<label class="campo campo--largo" data-exp-obs-campo="' + chave + '"><span data-exp-obs-rot>' + rot + "</span>" +
        (area ? '<textarea class="inp exp-obs" rows="2" data-exp-obs="' + chave + '" maxlength="' + max + '" placeholder="Ex.: reunião na CAP 5.3 sobre o LIRAa">' + esc(valor) + "</textarea>"
              : '<input class="inp exp-obs" data-exp-obs="' + chave + '" maxlength="' + max + '" value="' + esc(valor) + '" placeholder="' + (chave === "m1" ? "Ex.: reunião na clínica" : "Ex.: curso EAD") + '">') +
        '<small class="muted exp-cont" data-exp-cont="' + chave + '">' + valor.length + "/" + max + "</small></label>";
    }
    return '<div class="exp-outros" data-exp-outros hidden>' +
      '<p class="exp-outros__tit">O que foi o <b>Outros</b>? <span class="small muted">Opcional · sai em Observações no PEBA</span></p>' +
      '<div class="exp-outros__modo" data-exp-modo role="radiogroup" aria-label="Como descrever o Outros 1,0">' +
        '<label class="exp-radio"><input type="radio" name="' + nome + '" value="0" data-exp-div' + (div ? "" : " checked") + "> 1,0 inteiro</label>" +
        '<label class="exp-radio"><input type="radio" name="' + nome + '" value="1" data-exp-div' + (div ? " checked" : "") + "> Dividir em 2 × 0,5</label></div>" +
      '<div class="grade-campos">' + campo("inteiro", "O que foi feito", OBS_INTEIRO, inteiro, true) +
      campo("m1", "1º 0,5 · o que foi feito", OBS_METADE, m1) + campo("m2", "2º 0,5 · o que foi feito", OBS_METADE, m2) + "</div></div>";
  }
  function atualizarOutros(raiz, origem) {
    var box = raiz.querySelector("[data-exp-outros]"), o = raiz.querySelector('[data-exp="outros"]');
    if (!box || !o) return;
    var v = o.value, mostra = (v === "0.5" || v === "1") && !raiz.dataset.ovt;
    box.hidden = !mostra;
    if (!mostra) return;
    var chk = box.querySelector("[data-exp-div]:checked"), div = v === "1" && !!chk && chk.value === "1";
    var campo = function (k) { return box.querySelector('[data-exp-obs-campo="' + k + '"]'); };
    var el = function (k) { return box.querySelector('[data-exp-obs="' + k + '"]'); };
    box.querySelector("[data-exp-modo]").hidden = v !== "1";
    campo("inteiro").hidden = div; campo("m1").hidden = !div; campo("m2").hidden = !div;
    campo("inteiro").querySelector("[data-exp-obs-rot]").textContent = "O que foi feito no " + (v === "1" ? "1,0" : "0,5");
    // ao trocar o modo, aproveita o que já foi escrito quando couber
    if (origem === "div") {
      if (div && !el("m1").value && !el("m2").value && el("inteiro").value.length <= OBS_METADE) el("m1").value = el("inteiro").value;
      if (!div && !el("inteiro").value) {
        var junto = [el("m1").value.trim(), el("m2").value.trim()].filter(Boolean).join(" / ");
        if (junto.length <= OBS_INTEIRO) el("inteiro").value = junto;
      }
      ["inteiro", "m1", "m2"].forEach(function (k) { contarObs(box, k); });
    }
  }
  function contarObs(box, k) {
    var el = box.querySelector('[data-exp-obs="' + k + '"]'), c = box.querySelector('[data-exp-cont="' + k + '"]');
    if (el && c) c.textContent = el.value.length + "/" + el.maxLength;
  }
  // Regra: Programado = Trabalhado + Outros. Programado 0,0 → Trabalhado e Outros 0,0.
  function checarExpediente(e) {
    if (e.programado === 0 && (num(e.trabalhado) !== 0 || num(e.outros) !== 0)) return "Com Programado 0,0, Trabalhado e Outros precisam ficar 0,0.";
    if (!e.completo) return null;
    if (Math.round((e.trabalhado + e.outros) * 10) !== Math.round(e.programado * 10)) {
      return "Trabalhado + Outros (" + fmtExp(e.trabalhado + e.outros) + ") precisa ser igual ao Programado (" + fmtExp(e.programado) + ").";
    }
    return null;
  }
  function atualizarExpediente(raiz, origem) {
    var sel = function (k) { return raiz.querySelector('[data-exp="' + k + '"]'); };
    var p = sel("programado"), t = sel("trabalhado"), o = sel("outros");
    if (!p || !t || !o) return;
    var zero = p.value === "0";
    if (origem === "programado" && !zero && t.disabled) { t.value = ""; o.value = ""; } // saiu do 0,0: escolhe de novo
    if (zero) { t.value = "0"; o.value = "0"; }
    t.disabled = zero; o.disabled = zero;
    // completa o campo que falta quando der para calcular
    if (origem && !zero && p.value !== "") {
      var P = Number(p.value), valido = function (r) { return r === 0 || r === 0.5 || r === 1; };
      if (t.value !== "" && o.value === "" && valido(P - Number(t.value))) o.value = String(P - Number(t.value));
      else if (o.value !== "" && t.value === "" && valido(P - Number(o.value))) t.value = String(P - Number(o.value));
    }
    var e = lerExpediente(raiz), msg = checarExpediente(e);
    atualizarOutros(raiz);
    var out = raiz.querySelector("[data-exp-total]");
    if (out) out.textContent = fmtExp(o.value === "" ? null : o.value);
    [t, o].forEach(function (el) { el.classList.toggle("sel--erro", !!msg); });
    var av = raiz.querySelector("[data-exp-aviso]");
    if (!av) return;
    if (msg) av.innerHTML = aviso("alerta", "<b>Confira o expediente.</b> " + esc(msg));
    else if (zero) av.innerHTML = '<p class="small muted">Programado 0,0: Trabalhado e Outros ficam 0,0 e não podem ser alterados.</p>';
    else if (e.completo) av.innerHTML = '<p class="small exp-ok">' + ICO.ok + " Trabalhado + Outros = Programado (" + fmtExp(e.programado) + ").</p>";
    else if (p.value !== "") av.innerHTML = '<p class="small muted">Trabalhado + Outros precisa somar ' + fmtExp(p.value) + ".</p>";
    else av.innerHTML = "";
  }
  function lerExpediente(raiz) {
    var o = { completo: true, vazio: true };
    ["programado", "trabalhado", "outros"].forEach(function (k) {
      var el = raiz.querySelector('[data-exp="' + k + '"]'), x = el ? el.value : "";
      o[k] = x === "" ? null : Number(x);
      if (x === "") o.completo = false; else o.vazio = false;
    });
    o.outros_dividido = false; o.outros_obs1 = null; o.outros_obs2 = null;
    var box = raiz.querySelector("[data-exp-outros]");
    if (box && !raiz.dataset.ovt && (o.outros === 0.5 || o.outros === 1)) {
      var val = function (k) { var el = box.querySelector('[data-exp-obs="' + k + '"]'); return (el ? el.value.replace(/\s+/g, " ").trim() : "") || null; };
      var chk = box.querySelector("[data-exp-div]:checked");
      if (o.outros === 1 && chk && chk.value === "1") { o.outros_dividido = true; o.outros_obs1 = val("m1"); o.outros_obs2 = val("m2"); }
      else o.outros_obs1 = val("inteiro");
    }
    return o;
  }
  // Dia de ovitrampa: Programado 1,0 · Trabalhado 1,0 · Outros 0,0, sem poder mudar.
  var EXP_OVT = { programado: 1, trabalhado: 1, outros: 0 };
  function travarExpOvt(raiz, travar) {
    var sel = function (k) { return raiz.querySelector('[data-exp="' + k + '"]'); };
    var p = sel("programado"), t = sel("trabalhado"), o = sel("outros");
    if (!p || !t || !o) return false;
    var mudou = false;
    if (travar) {
      [[p, "1"], [t, "1"], [o, "0"]].forEach(function (x) { if (x[0].value !== x[1]) { x[0].value = x[1]; mudou = true; } x[0].disabled = true; });
      raiz.dataset.ovt = "1";
      atualizarExpediente(raiz);
      t.disabled = true; o.disabled = true;
      var av = raiz.querySelector("[data-exp-aviso]");
      if (av) av.innerHTML = '<p class="small exp-ok">' + ICO.ok + " Dia de ovitrampa: Programado 1,0 · Trabalhado 1,0 · Outros 0,0 (automático).</p>";
    } else if (raiz.dataset.ovt) {
      delete raiz.dataset.ovt;
      p.disabled = false;
      atualizarExpediente(raiz);
    }
    return mudou;
  }
  function ligarExpediente(raiz) {
    raiz.addEventListener("change", function (ev) {
      if (ev.target.dataset && ev.target.dataset.exp) atualizarExpediente(raiz, ev.target.dataset.exp);
      else if (ev.target.hasAttribute && ev.target.hasAttribute("data-exp-div")) atualizarOutros(raiz, "div");
    });
    raiz.addEventListener("input", function (ev) {
      var k = ev.target.dataset && ev.target.dataset.expObs;
      if (k) contarObs(raiz.querySelector("[data-exp-outros]"), k);
    });
    atualizarExpediente(raiz);
  }
  // linhas da descrição do Outros, como saem em Observações no PEBA
  function linhasObsOutros(e) {
    if (!e || !(Number(e.outros) > 0)) return [];
    if (e.outros_dividido) return [["1º 0,5", e.outros_obs1], ["2º 0,5", e.outros_obs2]].filter(function (x) { return x[1]; }).map(function (x) { return x[0] + " – " + x[1]; });
    return e.outros_obs1 ? [fmtExp(e.outros) + " – " + e.outros_obs1] : [];
  }
  function textoExpediente(e) {
    var obs = linhasObsOutros(e);
    return "Programado " + fmtExp(e.programado) + " · Trabalhado " + fmtExp(e.trabalhado) + " · Outros " + fmtExp(e.outros) + " · Total " + fmtExp(e.outros) +
      (obs.length ? " · " + obs.map(esc).join(" · ") : "");
  }
  async function carregarExpediente(agId, dataIso) {
    return q(sb.from("expediente_dias").select("*").eq("agente_id", agId).eq("data", dataIso).maybeSingle());
  }
  async function salvarExpediente(agId, dataIso, e) {
    return rpc("expediente_salvar", { p_agente: agId, p_data: dataIso, p_programado: e.programado, p_trabalhado: e.trabalhado, p_outros: e.outros,
      p_outros_dividido: !!e.outros_dividido, p_outros_obs1: e.outros_obs1 || null, p_outros_obs2: e.outros_obs2 || null });
  }

  /* ---------- dados da semana (preenchidos no primeiro lançamento da semana) ---------- */
  async function carregarSemanaDados(agId, seg) {
    return q(sb.from("semana_dados").select("*").eq("agente_id", agId).eq("semana_inicio", D.iso(seg)).maybeSingle());
  }
  function resumoSemanaDados(sd) {
    var p = (sd.acoes || []).map(function (k) { return ACOES[k] || k; });
    if (sd.tp_pve) p.push("PVE " + sd.tp_pve);
    if (sd.mes_ovt) p.push(mesCalendario(sd));
    if (sd.nome_evento) p.push(sd.nome_evento);
    return p.length ? p.join(" · ") : "sem dados marcados";
  }
  function htmlSemanaDados(sd, seg) {
    var v = sd || {};
    function t(campo, rot, extra) { return '<label class="campo"><span>' + rot + '</span><input class="inp" data-s="' + campo + '" value="' + esc(v[campo] == null ? "" : v[campo]) + '"' + (extra || "") + "></label>"; }
    return '<details class="card semana-dados"' + (sd ? "" : " open") + ">" +
      '<summary><span class="semana-dados__tit"><b>Dados da semana</b> · SE ' + D.se(seg).se + " (" + D.dm(seg) + " a " + D.dm(D.soma(seg, 6)) + ")</span>" +
      (sd ? '<span class="small muted">' + esc(resumoSemanaDados(sd)) + ' · <span class="lnk">alterar</span></span>'
          : '<span class="small muted">Preencha só no primeiro lançamento da semana. Fica gravado e vale para todos os dias.</span>') + "</summary>" +
      '<div class="semana-dados__corpo">' +
      (function () { var i = CAL.info(D.segunda(seg)); return '<p class="small muted" style="margin:0 0 10px">Pelo calendário, a SE ' + i.se + " é do mês de " + i.mesNome + ": rotina ciclo " + i.ciclo + " · Ovitrampa/SESPAR/PC " + i.ovtNum + " · visita PE " + i.pe + ".</p>"; })() +
      '<h3 class="sub" style="margin-top:0">PVE / PE / PC</h3><div class="grade-campos">' +
      t("tp_pve", "TP de PVE", ' maxlength="30"') + t("codigo_pe", "Código (PE/PC)", ' maxlength="30"') +
      t("visita_pe", "Visita (PE/PC)", ' maxlength="30"') +
      '<label class="campo"><span>Mês (OVT, SESPAR)</span><input class="inp inp--fixo" value="' + esc(mesDaSemana(seg)) + '" readonly tabindex="-1" aria-readonly="true" title="Automático: mês da semana. Não pode ser alterado."><small class="muted">Automático (mês da semana)</small></label>' +
      '</div><h3 class="sub">Tipo de ação</h3><div class="grade-campos">' +
      t("acao_principal", "Principal", ' maxlength="80"') + t("acao_apoio", "Apoio", ' maxlength="80"') +
      '<label class="campo campo--largo"><span>Nome (evento / prédio)</span><input class="inp" data-s="nome_evento" maxlength="120" value="' + esc(v.nome_evento || "") + '"></label>' +
      '<label class="campo"><span>Qt. notificações / atendimentos</span><input class="inp inp--num" data-s="qt_notificacoes" type="number" inputmode="numeric" min="0" step="1" value="' + (v.qt_notificacoes ? esc(v.qt_notificacoes) : "") + '"></label>' +
      "</div></div></details>";
  }
  function lerSemanaDados(raiz) {
    var o = { acoes: [] }, algo = false;
    raiz.querySelectorAll("[data-sa]").forEach(function (el) { if (el.checked) { o.acoes.push(el.dataset.sa); algo = true; } });
    raiz.querySelectorAll("[data-s]").forEach(function (el) { var x = el.value.trim(); o[el.dataset.s] = x === "" ? null : x; if (x !== "") algo = true; });
    o.algo = algo;
    return o;
  }

  function calcFad1(v) {
    var r = {};
    r.res_total = num(v.res_residencia) + num(v.res_comercio) + num(v.res_tb) + num(v.res_outros);
    r.pend_total = num(v.pend_recusado) + num(v.pend_fechado) + num(v.pend_abandonado) + num(v.pend_vazio);
    // imóveis informados = total de imóveis + recusado + fechado + abandonado + vazio (calculado, não se digita)
    r.informados = r.res_total + r.pend_total;
    r.pend_pct = r.informados > 0 ? Math.round(r.pend_total * 1000 / r.informados) / 10 : null;
    r.insp_total = 0; r.trat_total = 0;
    TIPOS_DEP.forEach(function (t) { r.insp_total += num(v["insp_" + t]); r.trat_total += num(v["trat_" + t]); });
    r.sem_acao = r.insp_total - r.trat_total - num(v.eliminados) - num(v.vedados) - num(v.sem_necessidade);
    return r;
  }
  function fmtPct(p) { return p == null ? "—" : String(p).replace(".", ",") + "%"; }
  function fmtDec(n) { return n == null || n === "" ? "" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }

  // ações especiais lançadas com o mesmo formulário do FAD-01
  var TIPOS_ACAO = {
    svs: { nome: "SVS na Rua", curto: "SVS", meu: "Meu SVS na Rua", quinta: true,
      desc: "Toda quinta-feira acontece o SVS na Rua." },
    edl: { nome: "EDL", curto: "EDL", meu: "Minha ação de EDL",
      desc: "Lance aqui o trabalho feito na ação de EDL, em qualquer dia." },
    pve: { nome: "PVE (armadilha)", curto: "PVE", meu: "Minha ação de PVE (armadilha)",
      desc: "Lance aqui o trabalho feito na ação de PVE (armadilha), em qualquer dia." },
    rta: { nome: "Relatório técnico", curto: "Relatório", meu: "Meus relatórios técnicos",
      desc: "Relatório Técnico de Vigilância Ambiental em Saúde – Arboviroses: preencha sempre que for pedido um atendimento (bloqueio, 1746, PE ou outros). A produção entra na soma do dia, como no SVS na Rua." }
  };
  // Relatório técnico: origem do atendimento e tamanho de cada campo (o que cabe no documento impresso)
  var ORIGENS_RTA = [["bloqueio", "Bloqueio"], ["1746", "1746"], ["pe", "PE"], ["outros", "Outros"]];
  var ORIGEM_NOME = { bloqueio: "Bloqueio", "1746": "1746", pe: "PE", outros: "Outros" };
  var LIM_RTA = { origem: 70, sinan: 15, chamado: 20, imovel: 120, endereco: 150, responsavel: 100, descricao: 600, problemas: 600, recomendacoes: 700, observacoes: 350 };
  var MAX_FOTOS = 4;
  // versão curta para a célula "Nome do evento" do FAD-07: "Relatório · Bloqueio/1746 · Sinan 1234567"
  function eventoCurto(regs) {
    var rel = regs.length === 1 ? (regs[0].relatorio || {}) : {};
    var t = (rel.origem_tipos || []).map(function (k) { return ORIGEM_NOME[k]; }).join("/");
    return "Relatório" + (t ? " · " + t : "") + (rel.sinan ? " · Sinan " + rel.sinan : "") + (rel.chamado ? " · Chamado " + rel.chamado : "");
  }
  function eventoRelatorio(rel) {
    rel = rel || {};
    return (rel.origem_tipos || []).map(function (k) {
      return ORIGEM_NOME[k] + (k === "bloqueio" && rel.sinan ? " · Sinan " + rel.sinan : k === "1746" && rel.chamado ? " · chamado " + rel.chamado : "");
    }).join(" · ");
  }
  function tipoDoLanc(l) { return l.acao_tipo || (l.svs_acao_id ? "svs" : null); }
  function nomeDia(d) { return (d.getDay() === 4 ? "Quinta" : D.DIAS_CURTOS[d.getDay()]) + ", " + D.dma(d); }
  function cfgModo(modo) {
    if (modo === "svs") return { rota: "svs", passo: 7, ajustar: D.quintaDaSemana, inicial: function () { return D.ultimaQuinta(D.hoje()); } };
    return { rota: modo, passo: 1, ajustar: function (d) { return d; }, inicial: function () { return D.hoje(); } };
  }

  async function telaLancamentos(p, modo) {
    var cfg = cfgModo(modo);
    var svs = modo === "svs";
    var esp = modo !== "fad1", tipo = esp ? TIPOS_ACAO[modo] : null; // esp = ação especial (SVS, EDL, PVE)
    var dia = p.get("data") ? cfg.ajustar(D.parse(p.get("data"))) : cfg.inicial();
    var agId = agenteInicial(p);
    var titEyebrow = svs ? "SVS na Rua · quintas-feiras" : esp ? tipo.nome + " · qualquer dia" : "FAD-01 · trabalho do dia";
    if (!agId) {
      $("#view").innerHTML = cabecalho(titEyebrow, svs ? "Lançar quinta-feira" : esp ? "Lançar " + tipo.nome : "Lançar o dia", "") +
        '<div class="vazio-box">Nenhum agente vinculado a você ainda.' + (isGestor() ? ' Cadastre a equipe em <a class="lnk" href="#/equipe">Equipe</a>.' : " Fale com o administrador.") + "</div>";
      return;
    }
    carregando();
    var ag = agente(agId) || S.agente;
    var cl = clinica(ag.clinica_id);
    var gestor = isAdmin() || S.gestao.indexOf(ag.clinica_id) >= 0;
    var seg = D.segunda(dia);
    var semana = await q(sb.from("fad7_semanas").select("id,status").eq("agente_id", agId).eq("semana_inicio", D.iso(seg)).maybeSingle());
    var travado = semana && semana.status === "conferido" && !gestor;
    var acao = esp ? await q(sb.from("svs_acoes").select("*").eq("tipo", modo).eq("data", D.iso(dia)).maybeSingle()) : null;
    var lista;
    if (esp) lista = acao ? await q(sb.from("fad1_lancamentos").select("*").eq("agente_id", agId).eq("svs_acao_id", acao.id).order("created_at")) : [];
    else lista = await q(sb.from("fad1_lancamentos").select("*").eq("agente_id", agId).eq("data", D.iso(dia)).order("created_at"));
    var exped = esp ? null : await carregarExpediente(agId, D.iso(dia));
    var semanaF1 = esp ? [] : await q(sb.from("fad1_lancamentos").select("imoveis_informados,res_residencia,res_comercio,res_tb,res_outros").eq("agente_id", agId).gte("data", D.iso(seg)).lte("data", D.iso(D.soma(seg, 6))));

    var editar = p.get("editar");
    if (editar && !travado) {
      var reg = editar === "novo" ? null : lista.find(function (x) { return x.id === editar; });
      if (editar !== "novo" && !reg) { ir(cfg.rota, { data: D.iso(dia), agente: agId }); return; }
      return formFad1({ modo: modo, cfg: cfg, dia: dia, ag: ag, cl: cl, reg: reg, acao: acao });
    }

    var ehProprio = S.agente && S.agente.id === agId;
    var se = D.se(dia);
    var html = cabecalho(titEyebrow,
      esp ? (ehProprio ? tipo.meu : tipo.nome + " de " + ag.nome) : (ehProprio ? "Meu trabalho do dia" : "FAD-01 de " + ag.nome),
      esp ? tipo.desc + (modo === "rta" ? " Um relatório por atendimento. Depois de salvar, toque em Imprimir: sai o relatório e duas vias do FAD-07." : " Use o mesmo formulário do FAD-01 — um lançamento por quarteirão ou atividade.")
          : "Lance o FAD-01 de cada atividade do dia (um por quarteirão ou ação). O supervisor recebe a soma no consolidado.");
    var titSel = svs ? "Quinta, " + D.dma(dia) : D.DIAS_CURTOS[dia.getDay()] + ", " + D.dma(dia);
    var subSel = esp ? ((acao && (acao.local || acao.bairro)) ? [acao.local, acao.bairro].filter(Boolean).join(" · ") : "SE " + se.se + "/" + se.ano)
                     : "SE " + se.se + "/" + se.ano + (dia.getDay() === 4 ? " · dia de SVS na Rua" : "");
    html += '<div class="filtros">' + seletorHtml("selDia", titSel, subSel) + seletorAgente("selAgente", agId) + "</div>";
    html += chipsCalendario(dia);

    if (esp && modo !== "rta") {
      html += '<div class="card card--tight"><div class="card__head" style="margin:0"><div><b>Local:</b> ' + esc(acao && acao.local || "não informado") +
        " · <b>Bairro:</b> " + esc(acao && acao.bairro || "não informado") + "</div>" +
        (isGestor() ? '<button class="mini-btn" type="button" id="btnAcao">Editar dados da ação</button>' : "") + "</div></div>";
    }
    if (travado) html += aviso("ok", "<b>Semana conferida pelo supervisor.</b> Os lançamentos desta semana não podem mais ser alterados por você.");
    if (dia > D.hoje()) html += aviso("alerta", "Este dia ainda não chegou.");

    // totais do dia
    var t = somaFad1(lista);
    html += '<div class="kpis">' +
      '<div class="kpi"><small>Imóveis inspecionados</small><b>' + fmtN(t.res_total) + "</b><span>VIST do dia</span></div>" +
      '<div class="kpi"><small>Imóveis informados</small><b>' + fmtN(t.imoveis_informados) + "</b><span>INFOR do dia</span></div>" +
      '<div class="kpi kpi--claro"><small>Pendência</small><b>' + fmtPct(t.pend_pct) + "</b><span>" + fmtN(t.pend_total) + " imóveis</span></div>" +
      '<div class="kpi kpi--claro"><small>Depósitos</small><b>' + fmtN(t.insp_total) + "</b><span>inspec. · " + fmtN(t.trat_total) + " tratados</span></div>" +
      "</div>";

    if (!esp) {
      html += '<div class="card card--tight expediente-card"><div><b>Expediente do dia</b>' +
        (exped ? '<span class="small">' + textoExpediente(exped) + "</span>" : '<span class="small"><span class="badge badge--pendente">não informado</span> Programado, trabalhado e outros (1,0 · 0,5 · 0,0).</span>') + "</div>" +
        (travado ? "" : '<button class="mini-btn" type="button" id="btnExp">' + (exped ? "Alterar" : "Informar") + "</button>") + "</div>";
    }
    var ehRtaTela = modo === "rta";
    html += '<div class="card"><div class="card__head"><h2 style="margin:0">' + (ehRtaTela ? "Relatórios do dia" : esp ? "Lançamentos da ação" : "Lançamentos do dia") + " (" + lista.length + ")</h2>" +
      (travado ? "" : '<button class="btn btn--jade btn--sm" type="button" id="btnNovo">' + (ehRtaTela ? "+ Novo relatório" : "+ Novo lançamento") + "</button>") + "</div>";
    if (!lista.length) html += '<div class="vazio-box">' + (ehRtaTela ? "Nenhum relatório técnico neste dia ainda." + (travado ? "" : " Toque em <b>Novo relatório</b>.") :
      "Nenhum FAD-01 lançado " + (esp ? "nesta ação" : "neste dia") + " ainda." + (travado ? "" : " Toque em <b>Novo lançamento</b>.")) + "</div>";
    html += '<div class="lista">' + lista.map(function (l, idx) {
      var c = calcFad1(l);
      return '<div class="item"><div class="item__info"><b>' + (idx + 1) + ". " + esc(tituloLanc(l)) + (l.concluido === true ? ' <span class="badge badge--conferido">concluído</span>' : l.concluido === false ? ' <span class="badge badge--pendente">não concluído</span>' : "") +
        (!esp && tipoDoLanc(l) ? ' <span class="badge badge--' + tipoDoLanc(l) + '">' + esc(TIPOS_ACAO[tipoDoLanc(l)].nome) + "</span>" : "") + "</b>" +
        "<span>Inspec. " + c.res_total + " · Inform. " + num(l.imoveis_informados) + " · Pend. " + fmtPct(c.pend_pct) + " · Dep. " + c.insp_total + "/" + c.trat_total + " trat." +
        (l.eliminados ? " · Elim. " + l.eliminados : "") + (l.trat_quantidade ? " · " + esc(l.trat_tipo || "larvicida") + " " + fmtDec(l.trat_quantidade) + " " + esc(l.trat_unidade || "") : "") + "</span></div>" +
        '<div class="item__acoes">' + (tipoDoLanc(l) === "rta" ? '<button class="mini-btn mini-btn--forte" type="button" data-imp-rta="' + l.id + '">Imprimir</button>' : "") +
          (travado ? '<button class="mini-btn" type="button" data-ver="' + l.id + '">Ver</button>' :
          '<button class="mini-btn" type="button" data-ed="' + l.id + '">Editar</button><button class="mini-btn" type="button" data-del="' + l.id + '">Excluir</button>') + "</div></div>";
    }).join("") + "</div></div>";

    if (!esp) {
      var ts = somaFad1(semanaF1);
      html += '<div class="card card--tight"><b>Semana ' + D.dm(seg) + " a " + D.dm(D.soma(seg, 6)) + " (SE " + D.se(seg).se + "):</b> " + ts.n + " FAD-01 · INFOR " + fmtN(ts.imoveis_informados) + " · VIST " + fmtN(ts.res_total) +
        '<p class="small muted" style="margin-top:4px">O supervisor recebe a soma da semana no consolidado (INFOR = imóveis informados, VIST = imóveis inspecionados).</p></div>';
      html += '<div class="card card--tight imprimir-semana"><div><b>Imprimir a semana</b><span class="small muted">Formulário oficial já preenchido com a soma dos FAD-01 ' + (ehProprio ? "seus" : "de " + esc(ag.nome)) + " desta semana.</span></div>" +
        '<label class="campo imprimir-trab"><span>Trabalho</span><select class="sel" id="selTrab">' + opcoesTrabalho() + "</select></label>" +
        '<div class="acoes"><button class="btn btn--solid btn--sm" type="button" data-form="resumo">FAD-07 · Resumo semanal</button><button class="btn btn--ghost btn--sm" type="button" data-form="peba">PEBA · Controle semanal</button></div></div>';
    } else {
      html += '<p class="small muted">Estes lançamentos também entram no FAD-01 do dia e no consolidado da semana.</p>';
    }
    $("#view").innerHTML = html;

    ligarSeletor("selDia", dia, cfg.passo, cfg.ajustar, function (nova) { ir(cfg.rota, { data: D.iso(nova), agente: agId }); });
    var sa = $("#selAgente");
    if (sa) sa.addEventListener("change", function () { ir(cfg.rota, { data: D.iso(dia), agente: sa.value }); });
    var bn = $("#btnNovo");
    if (bn) bn.addEventListener("click", function () { ir(cfg.rota, { data: D.iso(dia), agente: agId, editar: "novo" }); });
    $$("[data-ed]").forEach(function (b) { b.addEventListener("click", function () { ir(cfg.rota, { data: D.iso(dia), agente: agId, editar: b.dataset.ed }); }); });
    $$("[data-ver]").forEach(function (b) { b.addEventListener("click", function () { verFad1(lista.find(function (x) { return x.id === b.dataset.ver; })); }); });
    $$("[data-imp-rta]").forEach(function (b) {
      b.addEventListener("click", async function () {
        try { ocupado(b, true, "Gerando…"); await imprimirRelatorio(lista.find(function (x) { return x.id === b.dataset.impRta; }), ag, cl); }
        catch (e) { toast(traduz(e), "erro"); }
        finally { ocupado(b, false); }
      });
    });
    $$("[data-del]").forEach(function (b) {
      b.addEventListener("click", async function () {
        var l = lista.find(function (x) { return x.id === b.dataset.del; });
        var ehRel = tipoDoLanc(l) === "rta";
        if (!(await confirmarApagar(ehRel ? "Excluir relatório técnico?" : "Excluir lançamento?", "<p>" + (ehRel ? "O relatório" : "O FAD-01") + " <b>" + esc(tituloLanc(l)) +
          "</b> de " + D.dma(l.data) + " será apagado, e o FAD-07 da semana será recalculado.</p><p>Todos os dados deste lançamento serão perdidos" + (ehRel ? ", inclusive as fotos" : "") + ".</p>", "Excluir"))) return;
        try {
          await rpc("fad1_excluir", { p_id: l.id });
          if (ehRel) { try { var fts = await fotosDoRelatorio(l); if (fts.length) await sb.storage.from("relatorios").remove(fts); } catch (eF) { console.warn(eF); } }
          toast(ehRel ? "Relatório excluído." : "Lançamento excluído.", "ok"); render();
        }
        catch (e) { toast(traduz(e), "erro"); }
      });
    });
    var ba = $("#btnAcao");
    if (ba) ba.addEventListener("click", function () { editarAcao(acao, dia, modo); });
    var be = $("#btnExp");
    if (be) be.addEventListener("click", function () {
      abrirModal("Expediente · " + D.DIAS_CURTOS[dia.getDay()] + " " + D.dma(dia),
        '<p class="small muted">Informe 1,0 (dia inteiro), 0,5 (meio expediente) ou 0,0. <b>Programado = Trabalhado + Outros.</b> Com Programado 0,0, os outros ficam 0,0. O total é igual a Outros. Sai no FAD-07 e no PEBA.</p><div id="mExp">' + camposExpediente(exped) + "</div>",
        [{ txt: "Cancelar" }, {
          txt: "Salvar", classe: "btn--solid", ocupado: "Salvando…", acao: async function () {
            var e = lerExpediente($("#mExp"));
            if (!e.completo) { toast("Escolha programado, trabalhado e outros.", "erro"); return false; }
            var mErro = checarExpediente(e);
            if (mErro) { toast(mErro, "erro"); return false; }
            await salvarExpediente(agId, D.iso(dia), e);
            toast("Expediente salvo.", "ok"); render();
          }
        }]);
      ligarExpediente($("#mExp"));
      if (lista.some(function (l) { return l.acao === "OVT"; })) travarExpOvt($("#mExp"), true);
    });
    $$("[data-form]").forEach(function (b) {
      b.addEventListener("click", async function () {
        try {
          ocupado(b, true, "Gerando…");
          var trab = $("#selTrab") ? $("#selTrab").value : "semana";
          var ds = filtrarTrabalho(await dadosSemana({ agente: agId }, seg), trab);
          if (!ds.regs.length && !ds.exp.length) { toast(trab === "semana" ? "Nada lançado nesta semana para imprimir." : "Nenhum lançamento de " + TRABALHOS[trab].nome + " nesta semana.", "erro"); return; }
          if (trab === "OVT" && b.dataset.form === "resumo") {
            await baixarOvitrampa(await pacoteOvitrampa(ds.regs, seg, { ag: ag, cl: cl }), nomeArquivo("ovitrampa", seg, ag.nome, trab));
            return;
          }
          var folha1 = montarFolha(ds.regs, seg, { ag: ag, cl: cl, sd: ds.sd, exp: ds.exp, trabalho: trab });
          if (b.dataset.form === "resumo" && !(await perguntarImpressao([{ titulo: "FAD-07 · " + ag.nome, folha: folha1 }]))) return;
          await baixarFormulario(b.dataset.form, [folha1], nomeArquivo(b.dataset.form, seg, ag.nome, trab), trab);
        } catch (e) { toast(traduz(e), "erro"); }
        finally { ocupado(b, false); }
      });
    });
  }

  /* ---------------- Relatório Técnico de Vigilância Ambiental em Saúde - Arboviroses ---------------- */
  function htmlRelatorio(rel) {
    rel = rel || {};
    var tipos = rel.origem_tipos || [];
    function campo(k, rot, area, extra) {
      var v = rel[k] || "", max = LIM_RTA[k];
      var largo = area || ["origem", "imovel", "endereco", "responsavel"].indexOf(k) >= 0;
      return '<label class="campo' + (largo ? " campo--largo" : "") + '" data-rel-campo="' + k + '"><span>' + rot + "</span>" +
        (area ? '<textarea class="txt" data-rel="' + k + '" maxlength="' + max + '" rows="4">' + esc(v) + "</textarea>"
              : '<input class="inp" data-rel="' + k + '" maxlength="' + max + '" value="' + esc(v) + '"' + (extra || "") + ">") +
        '<small class="muted exp-cont" data-rel-cont="' + k + '">' + String(v).length + "/" + max + "</small></label>";
    }
    return '<section class="card" id="secRel"><h2>Relatório técnico · Arboviroses</h2>' +
      '<p class="small muted" style="margin:-4px 0 10px">Tudo o que for preenchido aqui sai no Relatório Técnico de Vigilância Ambiental em Saúde. A data da ação, o território e o quarteirão vêm da Identificação; os imóveis e depósitos (mais abaixo) entram na produção do dia, como no SVS na Rua. Campos com * são obrigatórios; o limite de cada campo é o que cabe no documento.</p>' +
      '<div class="campo"><span>Origem do atendimento *</span><div class="checks checks--4">' + ORIGENS_RTA.map(function (o2) {
        return '<label class="check"><input type="checkbox" data-rel-origem="' + o2[0] + '"' + (tipos.indexOf(o2[0]) >= 0 ? " checked" : "") + "> " + o2[1] + "</label>";
      }).join("") + "</div></div>" +
      '<div class="grade-campos">' +
      campo("sinan", "Nº do Sinan (bloqueio)", false, ' inputmode="numeric" autocomplete="off"') +
      campo("chamado", "Nº do chamado (1746)", false, ' autocomplete="off"') +
      campo("origem", "Origem (de onde veio o pedido)", false, ' placeholder="Ex.: CF Lenice, Ouvidoria, morador"') +
      campo("imovel", "Nome ou tipo de imóvel", false, ' placeholder="Ex.: residência, escola, terreno baldio"') +
      campo("endereco", "Endereço *", false, ' autocomplete="off"') +
      campo("responsavel", "Responsável pelo local", false) +
      campo("descricao", "Descrição da atividade realizada *", true) +
      campo("problemas", "Problemas identificados", true) +
      campo("recomendacoes", "Recomendações", true) +
      "</div>" +
      '<div class="campo" style="margin-top:12px"><span>Fotos (opcional · até ' + MAX_FOTOS + ")</span>" +
      '<p class="small muted" style="margin:0 0 8px">Saem numa página logo depois do relatório (“Se for o caso, inserir imagens a partir daqui”). As fotos são reduzidas antes de enviar e são enviadas ao salvar.</p>' +
      '<div class="rel-fotos" id="relFotos"></div>' +
      '<label class="btn btn--ghost btn--sm rel-foto-add"><input type="file" accept="image/*" multiple id="relFotoInp" hidden>+ Adicionar foto</label></div>' +
      "</section>";
  }
  async function fotosDoRelatorio(l) {
    var pasta = l.agente_id + "/" + l.id;
    var r = await sb.storage.from("relatorios").list(pasta, { limit: 20, sortBy: { column: "name", order: "asc" } });
    if (r.error) throw new Error(traduz(r.error));
    return (r.data || []).filter(function (x) { return x.id && x.name; }).map(function (x) { return pasta + "/" + x.name; });
  }
  // reduz a foto (lado maior de até 1600 px, JPEG) para caber no armazenamento e no PDF
  function reduzirFoto(arq) {
    return new Promise(function (ok, erro) {
      if (!arq || !/^image\//.test(arq.type || "image/")) { erro(new Error("Escolha um arquivo de imagem.")); return; }
      var url = URL.createObjectURL(arq), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, 1600 / Math.max(w, h));
        var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? ok(b) : erro(new Error("Não foi possível ler a foto.")); }, "image/jpeg", 0.8);
      };
      img.onerror = function () { URL.revokeObjectURL(url); erro(new Error("Não foi possível abrir a foto " + (arq.name || "") + ".")); };
      img.src = url;
    });
  }
  async function enviarFotos(agId, lancId, novas) {
    for (var i = 0; i < novas.length; i++) {
      var nome = agId + "/" + lancId + "/" + Date.now() + "-" + i + ".jpg";
      var r = await sb.storage.from("relatorios").upload(nome, novas[i].blob, { contentType: "image/jpeg", upsert: false });
      if (r.error) throw new Error(traduz(r.error));
    }
  }
  function depDoLanc(l, pre) { var o = {}; TIPOS_DEP.forEach(function (t) { if (num(l[pre + t])) o[t] = num(l[pre + t]); }); return o; }
  // Relatório técnico preenchido + fotos + duas vias do FAD-07 do atendimento (frente e verso), num PDF só
  async function imprimirRelatorio(l, ag, cl) {
    if (!l) return;
    if (!window.Formularios || !window.Formularios.gerarRelatorio) throw new Error("O gerador de formulários não carregou. Recarregue a página.");
    ag = agente(l.agente_id) || ag; cl = clinica(ag.clinica_id) || cl;
    var rel = l.relatorio || {}, seg = D.segunda(D.parse(l.data));
    var expDia = await carregarExpediente(l.agente_id, l.data);
    var folha = montarFolha([l], seg, { ag: ag, cl: cl, sd: [], exp: expDia ? [expDia] : [], trabalho: "rta" });
    if (!(await perguntarImpressao([{ titulo: "FAD-07 do atendimento (sai em 2 vias)", folha: folha }]))) return;
    var caminhos = await fotosDoRelatorio(l), fotos = [];
    for (var i = 0; i < caminhos.length; i++) {
      var d = await sb.storage.from("relatorios").download(caminhos[i]);
      if (d.error || !d.data) throw new Error("Não foi possível baixar a foto " + (i + 1) + ". Tente de novo.");
      fotos.push({ tipo: /\.png$/i.test(caminhos[i]) ? "png" : "jpg", bytes: new Uint8Array(await d.data.arrayBuffer()) });
    }
    var dados = Object.assign({}, rel, {
      dataAcao: D.dma(l.data), territorio: l.territorio || ag.territorio || "", quarteirao: l.quarteirao || "",
      observacoes: l.observacoes || "", insp: depDoLanc(l, "insp_"), trat: depDoLanc(l, "trat_"),
      responsavelInfo: ag.nome + " · Mat. " + (ag.matricula_exibicao || ag.matricula),
      evento: folha.cab.nomeEvento
    });
    var nome = "relatorio-tecnico-" + l.data + "-" + nomeArquivoSeguro(ag.nome).toLowerCase();
    var res = await window.Formularios.gerarRelatorio({ rel: dados, fotos: fotos, fad07: folha, vias: 2 }, { titulo: "Relatório técnico " + D.dma(l.data) + " - " + ag.nome });
    if (urlPdf) URL.revokeObjectURL(urlPdf);
    urlPdf = URL.createObjectURL(new Blob([res.bytes], { type: "application/pdf" }));
    abrirModal("PDF pronto",
      "<p><b>Relatório técnico · Arboviroses</b> · " + res.paginas + " páginas</p>" +
      '<p class="small muted" style="margin-top:6px">Na ordem: o relatório preenchido' + (res.fotos ? ", " + (res.fotos > 4 ? "as páginas" : "a página") + " com " + res.fotos + (res.fotos > 1 ? " fotos" : " foto") : "") +
      " e duas vias do FAD-07 deste atendimento (frente e verso; no verso, o expediente do dia" + (expDia ? "" : " — <b>não informado</b>") + "). Mande imprimir em A4, tamanho real (100%).</p>" +
      '<div class="pdf-pronto"><a class="btn btn--solid" href="' + urlPdf + '" target="_blank" rel="noopener">Abrir PDF</a>' +
      '<a class="btn btn--ghost" href="' + urlPdf + '" download="' + esc(nome) + '.pdf">Baixar</a></div>',
      [{ txt: "Fechar" }]);
  }

  /* ---------------- Requerimento de férias ---------------- */
  // Lei nº 94/1979, art. 78, com a redação da Lei Complementar nº 276/2024 (regulamentada pelo Decreto Rio nº 56.019/2025)
  var PARCELAS = { 1: "30 dias", 2: "2 períodos", 3: "3 períodos" };
  // na Solicitação de férias a matrícula vai com "10/" na frente (ex.: 10/231041-5)
  function matFerias(m) { m = String(m || "").trim(); return !m || /^10\//.test(m) ? m : "10/" + m; }
  function diasEntre(a, b) { return Math.round((D.parse(b) - D.parse(a)) / 864e5) + 1; }
  function htmlRegrasFerias() {
    return '<details class="card regras-ferias" open><summary><b>Como funciona (legislação vigente)</b></summary><ul class="regras">' +
      "<li>A cada <b>365 dias de efetivo exercício</b> o servidor ganha <b>30 dias de férias</b> — é o <b>período aquisitivo (P.A.)</b>. Faltas não podem ser descontadas das férias.</li>" +
      "<li>As férias <b>só podem começar depois de completo o P.A.</b></li>" +
      "<li>Pode tirar os <b>30 dias de uma vez</b> ou <b>dividir em até 3 etapas</b>, com a concordância da chefia imediata e o interesse da Administração: <b>uma etapa com pelo menos 14 dias corridos</b> e <b>cada uma das outras com pelo menos 5 dias corridos</b>.</li>" +
      "<li>Enquanto não usar todas as férias de um P.A., não pode usar as do P.A. seguinte.</li>" +
      "<li>Dividindo as férias, o <b>adicional de 1/3</b> é pago junto com a <b>primeira etapa</b>.</li>" +
      "<li>Não é permitido acumular férias, salvo imperiosa necessidade do serviço, e nunca mais de dois períodos.</li>" +
      '<li class="muted">Orientação de pessoal: peça com pelo menos <b>2 meses de antecedência</b>, para dar tempo de gerar o pagamento do 1/3.</li>' +
      '<li class="muted">Servidores com matrícula <b>MS</b> (Ministério da Saúde) não usam este requerimento.</li>' +
      '</ul><p class="small muted" style="margin:6px 0 0">Lei nº 94/1979 (Estatuto), arts. 78 e 80, com a redação da Lei Complementar nº 276/2024; Decreto Rio nº 56.019/2025.</p></details>';
  }
  // confere o requerimento: devolve a lista de regras (ok/erro) e os avisos
  function checarFerias(f) {
    var hoje = D.iso(D.hoje()), regras = [], avisos = [], n = Number(f.parcelas) || 0, dias = [], datasOk = true;
    for (var k = 1; k <= n; k++) {
      var i = f["p" + k + "_ini"], fi = f["p" + k + "_fim"];
      if (!i || !fi || fi < i) { datasOk = false; dias.push(null); } else dias.push(diasEntre(i, fi));
    }
    var tot = dias.reduce(function (a, d) { return a + (d || 0); }, 0);
    regras.push({ ok: !!n, txt: "Escolher 30 dias, 2 períodos ou 3 períodos" });
    if (n) {
      regras.push({ ok: datasOk, txt: "Preencher o início e o fim de " + (n === 1 ? "o período" : "cada um dos " + n + " períodos") + " (fim depois do início)" });
      regras.push({ ok: datasOk && tot === 30, txt: "Somar 30 dias" + (datasOk ? " (agora: " + tot + (tot === 1 ? " dia)" : " dias)") : "") });
      if (n > 1) {
        regras.push({ ok: datasOk && Math.max.apply(null, dias) >= 14, txt: "Um dos períodos com pelo menos 14 dias corridos" });
        regras.push({ ok: datasOk && Math.min.apply(null, dias) >= 5, txt: "Nenhum período com menos de 5 dias corridos" });
        var ordem = datasOk;
        for (var k2 = 2; k2 <= n && ordem; k2++) if (f["p" + k2 + "_ini"] <= f["p" + (k2 - 1) + "_fim"]) ordem = false;
        regras.push({ ok: ordem, txt: "Períodos em ordem, um depois do outro, sem se sobrepor" });
      }
    }
    var paVazio = !f.pa_ini && !f.pa_fim, paOk = !!(f.pa_ini && f.pa_fim && f.pa_fim >= f.pa_ini), paDias = paOk ? diasEntre(f.pa_ini, f.pa_fim) : 0;
    if (paVazio) regras.push({ ok: true, txt: "Período aquisitivo (P.A.) em branco — é opcional e sai em branco no formulário" });
    else if (!f.pa_ini || !f.pa_fim) regras.push({ ok: false, txt: "P.A.: preencha as duas datas ou deixe as duas em branco" });
    else {
      regras.push({ ok: paOk && paDias >= 365 && paDias <= 730, txt: "Período aquisitivo (P.A.) com pelo menos 365 dias" + (paOk ? " (agora: " + paDias + " dias)" : "") });
      regras.push({ ok: paOk && !!f.p1_ini && f.p1_ini > f.pa_fim, txt: "Férias começando depois do fim do P.A." });
    }
    regras.push({ ok: !!f.p1_ini && f.p1_ini > hoje, txt: "Início das férias depois de hoje" });
    regras.push({ ok: !!(f.unidade && f.cargo), txt: "Unidade e cargo preenchidos" });
    if (paOk && paDias > 365 && paDias <= 730) avisos.push("O P.A. tem " + paDias + " dias: mais de 365 só quando houve afastamento que não conta como efetivo exercício. Confira.");
    if (f.p1_ini && f.p1_ini > hoje && diasEntre(hoje, f.p1_ini) - 1 < 60) avisos.push("Faltam menos de 2 meses para o início: pode não dar tempo de gerar o pagamento do 1/3. Fale com a chefia.");
    return { regras: regras, avisos: avisos, ok: regras.every(function (r) { return r.ok; }), dias: dias };
  }
  function textoPeriodos(r) {
    var ps = [];
    for (var k = 1; k <= r.parcelas; k++) if (r["p" + k + "_ini"]) ps.push(D.dma(r["p" + k + "_ini"]) + " a " + D.dma(r["p" + k + "_fim"]) + " (" + diasEntre(r["p" + k + "_ini"], r["p" + k + "_fim"]) + " dias)");
    return ps.join(" · ");
  }
  async function telaFerias(p) {
    carregando();
    var eu = await rpc("ferias_eu");
    var todos = await q(sb.from("ferias_requerimentos").select("*").order("created_at", { ascending: false }).limit(300));
    var meus = (todos || []).filter(function (r) { return r.user_id === S.perfil.id; });
    var equipe = (todos || []).filter(function (r) { return r.user_id !== S.perfil.id; });
    var cab = cabecalho("Férias", "Requerimento de férias", "Solicitação de férias dos servidores do Município do Rio de Janeiro. O sistema confere as regras da lei antes de salvar.");
    if (eu && eu.ms) {
      $("#view").innerHTML = cab + aviso("alerta", "<b>Matrícula MS (Ministério da Saúde).</b> O requerimento de férias segue as regras e o sistema do Ministério da Saúde. Este formulário é só para servidores do Município.");
      return;
    }
    var editar = p.get("editar");
    if (editar) {
      var reg = editar === "novo" ? null : meus.find(function (x) { return x.id === editar; });
      if (editar !== "novo" && !reg) { ir("ferias"); return; }
      return formFerias(eu, reg);
    }
    function item(r, meu) {
      return '<div class="item"><div class="item__info"><b>' + (meu ? "" : esc(r.nome) + " · ") + esc(PARCELAS[r.parcelas]) + " · " + esc(textoPeriodos(r)) + "</b>" +
        "<span>P.A. " + (r.pa_ini ? D.dma(r.pa_ini) + " a " + D.dma(r.pa_fim) : "em branco") + " · " + esc(r.unidade) + " · pedido em " + D.dma(r.data_pedido) + "</span></div>" +
        '<div class="item__acoes"><button class="mini-btn mini-btn--forte" type="button" data-fer-imp="' + r.id + '">Imprimir</button>' +
        (meu ? '<button class="mini-btn" type="button" data-fer-ed="' + r.id + '">Editar</button><button class="mini-btn" type="button" data-fer-del="' + r.id + '">Apagar</button>' : "") + "</div></div>";
    }
    var html = cab + htmlRegrasFerias() +
      '<div class="card"><div class="card__head"><h2 style="margin:0">Meus requerimentos (' + meus.length + ')</h2><button class="btn btn--jade btn--sm" type="button" id="btnFerNovo">+ Novo requerimento</button></div>' +
      (meus.length ? '<div class="lista">' + meus.map(function (r) { return item(r, true); }).join("") + "</div>" : '<div class="vazio-box">Nenhum requerimento ainda. Toque em <b>Novo requerimento</b>.</div>') + "</div>";
    if (isGestor()) html += '<div class="card"><h2>Requerimentos da equipe (' + equipe.length + ")</h2>" +
      (equipe.length ? '<div class="lista">' + equipe.map(function (r) { return item(r, false); }).join("") + "</div>" : '<div class="vazio-box">Nenhum requerimento da equipe.</div>') + "</div>";
    $("#view").innerHTML = html;
    $("#btnFerNovo").addEventListener("click", function () { ir("ferias", { editar: "novo" }); });
    $$("[data-fer-ed]").forEach(function (b) { b.addEventListener("click", function () { ir("ferias", { editar: b.dataset.ferEd }); }); });
    $$("[data-fer-imp]").forEach(function (b) {
      b.addEventListener("click", async function () {
        try { ocupado(b, true, "Gerando…"); await imprimirFerias(todos.find(function (x) { return x.id === b.dataset.ferImp; })); }
        catch (e) { toast(traduz(e), "erro"); } finally { ocupado(b, false); }
      });
    });
    $$("[data-fer-del]").forEach(function (b) {
      b.addEventListener("click", async function () {
        var r = meus.find(function (x) { return x.id === b.dataset.ferDel; });
        if (!(await confirmarApagar("Apagar requerimento?", "<p>O requerimento de férias <b>" + esc(textoPeriodos(r)) + "</b> será apagado do sistema.</p>", "Apagar"))) return;
        try { await rpc("ferias_excluir", { p_id: r.id }); toast("Requerimento apagado.", "ok"); render(); } catch (e) { toast(traduz(e), "erro"); }
      });
    });
  }
  function formFerias(eu, reg) {
    var v = Object.assign({ unidade: eu.unidade || "", cargo: eu.agente_id ? "Auxiliar de Controle de Endemias" : "", parcelas: "" }, reg || {});
    function data(id, val, rot) { return '<label class="campo"><span>' + rot + '</span><input class="inp" type="date" id="' + id + '" value="' + esc(val || "") + '"></label>'; }
    var html = cabecalho("Férias", reg ? "Editar requerimento" : "Novo requerimento de férias", esc(eu.nome) + " · Mat. " + esc(matFerias(eu.matricula))) +
      htmlRegrasFerias() +
      '<form id="fFer" class="fad1" novalidate>' +
      '<section class="card"><h2>Servidor</h2><div class="grade-campos">' +
      '<label class="campo campo--largo"><span>Unidade</span><input class="inp" id="ferUn" maxlength="80" value="' + esc(v.unidade) + '"></label>' +
      '<label class="campo"><span>Cargo</span><input class="inp" id="ferCargo" maxlength="40" value="' + esc(v.cargo) + '"></label>' +
      '<label class="campo"><span>Nome</span><input class="inp inp--fixo" value="' + esc(eu.nome) + '" readonly tabindex="-1"></label>' +
      '<label class="campo"><span>Matrícula</span><input class="inp inp--fixo" value="' + esc(matFerias(eu.matricula)) + '" readonly tabindex="-1"></label>' +
      "</div></section>" +
      '<section class="card"><h2>Período aquisitivo (P.A.) · opcional</h2><p class="small muted" style="margin:-4px 0 10px">São os 365 dias de efetivo exercício que dão direito a estas férias. <b>Pode deixar em branco</b>: sai em branco no formulário. Se preencher, ao escolher o início o fim é preenchido (início + 364 dias); se houve afastamento que não conta, ajuste o fim.</p><div class="grade-campos">' +
      data("ferPaI", v.pa_ini, "P.A. de") + data("ferPaF", v.pa_fim, "P.A. até") + "</div></section>" +
      '<section class="card"><h2>Período de férias</h2><div class="checks checks--3" role="radiogroup" aria-label="Período de férias">' +
      [1, 2, 3].map(function (k) { return '<label class="check"><input type="radio" name="ferParc" value="' + k + '"' + (String(v.parcelas) === String(k) ? " checked" : "") + "> " + PARCELAS[k] + "</label>"; }).join("") + "</div>" +
      [1, 2, 3].map(function (k) {
        return '<div class="fer-per" data-fer-per="' + k + '"><h3 class="ov-sub">' + k + "º período</h3><div class=\"grade-campos\">" + data("ferI" + k, v["p" + k + "_ini"], "De") + data("ferF" + k, v["p" + k + "_fim"], "Até") +
          '<div class="campo"><span>Dias</span><output class="auto" id="ferD' + k + '">—</output></div></div></div>';
      }).join("") + "</section>" +
      '<section class="card"><h2>Conferência</h2><ul class="fer-check" id="ferCheck" aria-live="polite"></ul><div id="ferAvisos"></div></section>' +
      '<div class="barra-fixa"><div class="totais"><div class="totais__n"><div><small>TOTAL</small><b id="ferTot">0</b></div></div>' +
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="ferVoltar" style="border-color:#fff;color:#fff">Cancelar</button>' +
      '<button class="btn btn--jade btn--sm" type="submit" id="ferSalvar">Salvar</button></div></div></div></form>';
    $("#view").innerHTML = html;
    var sujoF = false;
    function ler() {
      var c = $('input[name="ferParc"]:checked'), f = { unidade: $("#ferUn").value.trim(), cargo: $("#ferCargo").value.trim(), parcelas: c ? Number(c.value) : 0, pa_ini: $("#ferPaI").value, pa_fim: $("#ferPaF").value };
      [1, 2, 3].forEach(function (k) { if (k <= f.parcelas) { f["p" + k + "_ini"] = $("#ferI" + k).value; f["p" + k + "_fim"] = $("#ferF" + k).value; } });
      if (reg) f.id = reg.id;
      return f;
    }
    function atualizarF() {
      var f = ler(), r = checarFerias(f);
      [1, 2, 3].forEach(function (k) {
        $('[data-fer-per="' + k + '"]').hidden = k > f.parcelas;
        $("#ferD" + k).textContent = k <= f.parcelas && r.dias[k - 1] ? r.dias[k - 1] + (r.dias[k - 1] === 1 ? " dia" : " dias") : "—";
      });
      $("#ferTot").textContent = r.dias.reduce(function (a, d) { return a + (d || 0); }, 0);
      $("#ferCheck").innerHTML = r.regras.map(function (x) { return '<li class="' + (x.ok ? "ok" : "erro") + '">' + (x.ok ? "✓ " : "✗ ") + esc(x.txt) + "</li>"; }).join("");
      $("#ferAvisos").innerHTML = r.avisos.map(function (a) { return aviso("alerta", esc(a)); }).join("");
      $("#ferSalvar").disabled = !r.ok;
      return r;
    }
    $("#ferPaI").addEventListener("change", function () {
      if (this.value && !$("#ferPaF").value) $("#ferPaF").value = D.iso(D.soma(D.parse(this.value), 364));
    });
    // ao escolher o início, sugere o fim conforme a divisão (30 dias; ou 15 + 15; ou 14/10 + 8/10...) — a pessoa pode trocar
    [1, 2, 3].forEach(function (k) {
      $("#ferI" + k).addEventListener("change", function () {
        var f = ler(); if (!this.value || $("#ferF" + k).value) return;
        var sug = f.parcelas === 1 ? 30 : f.parcelas === 2 ? 15 : 10;
        if (f.parcelas === 3 && k === 1) sug = 14;
        if (f.parcelas === 3 && k > 1) sug = 8;
        $("#ferF" + k).value = D.iso(D.soma(D.parse(this.value), sug - 1));
        atualizarF();
      });
    });
    ["input", "change"].forEach(function (t) { $("#fFer").addEventListener(t, function (ev) { if (ev.isTrusted) sujoF = true; atualizarF(); }); });
    GUARDA = function () { return sujoF && !!document.getElementById("fFer"); };
    atualizarF();
    $("#ferVoltar").addEventListener("click", async function () { if (!(await confirmarSaida())) return; GUARDA = null; ir("ferias"); });
    $("#fFer").addEventListener("submit", async function (e) {
      e.preventDefault();
      var r = atualizarF();
      if (!r.ok) { toast("Confira os itens marcados com ✗ antes de salvar.", "erro"); $("#ferCheck").scrollIntoView({ block: "center", behavior: "smooth" }); return; }
      var btn = $("#ferSalvar"); ocupado(btn, true, "Salvando…");
      try {
        var salvo = await rpc("ferias_salvar", { p: ler() });
        sujoF = false; GUARDA = null;
        toast("Requerimento salvo.", "ok");
        var imprimir = await confirmar("Requerimento salvo", "<p>Seu requerimento de férias foi salvo: <b>" + esc(textoPeriodos(salvo)) + "</b>.</p><p>Quer imprimir agora? Você também pode imprimir depois, na lista de requerimentos.</p>", "Imprimir agora");
        if (imprimir) { try { await imprimirFerias(salvo); } catch (e2) { toast(traduz(e2), "erro"); } }
        ir("ferias");
      } catch (err) { toast(traduz(err), "erro"); ocupado(btn, false); }
    });
  }
  async function imprimirFerias(r) {
    if (!r) return;
    if (!window.Formularios || !window.Formularios.gerarFerias) throw new Error("O gerador de formulários não carregou. Recarregue a página.");
    // pergunta a data que vai no campo Data (padrão: hoje)
    var dataCampo = await new Promise(function (resolve) {
      var ok = null;
      abrirModal("Antes de imprimir", '<p class="small muted">Escolha a <b>data que vai sair no campo Data</b> da solicitação. Em branco, o campo sai vazio.</p>' +
        '<label class="campo" style="margin-top:10px"><span>Data</span><input class="inp" type="date" id="ferDataImp" value="' + D.iso(D.hoje()) + '"></label>',
        [{ txt: "Cancelar" }, { txt: "Imprimir", classe: "btn--solid", acao: function () { ok = $("#ferDataImp").value || ""; } }]);
      var m = $("#modal");
      m.addEventListener("close", function fim() { m.removeEventListener("close", fim); resolve(ok); });
    });
    if (dataCampo === null) return;
    var periodos = [];
    for (var k = 1; k <= r.parcelas; k++) periodos.push([D.dma(r["p" + k + "_ini"]), D.dma(r["p" + k + "_fim"])]);
    var bytes = await window.Formularios.gerarFerias({ unidade: r.unidade, cargo: r.cargo, nome: r.nome, matricula: matFerias(r.matricula), parcelas: r.parcelas,
      periodos: periodos, pa: r.pa_ini && r.pa_fim ? [D.dma(r.pa_ini), D.dma(r.pa_fim)] : null, data: dataCampo ? D.dma(dataCampo) : "" }, { titulo: "Solicitação de férias - " + r.nome });
    if (urlPdf) URL.revokeObjectURL(urlPdf);
    urlPdf = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    var nome = "solicitacao-ferias-" + nomeArquivoSeguro(r.nome).toLowerCase();
    abrirModal("PDF pronto", "<p><b>Solicitação de férias</b> · " + esc(PARCELAS[r.parcelas]) + "</p>" +
      '<p class="small muted" style="margin-top:6px">Imprima em A4, tamanho real (100%), assine e entregue à chefia imediata. A parte “Implantadas no sistema Ergon” fica para o setor de pessoal.</p>' +
      '<div class="pdf-pronto"><a class="btn btn--solid" href="' + urlPdf + '" target="_blank" rel="noopener">Abrir PDF</a>' +
      '<a class="btn btn--ghost" href="' + urlPdf + '" download="' + esc(nome) + '.pdf">Baixar</a></div>', [{ txt: "Fechar" }]);
  }

  function verFad1(l) {
    var c = calcFad1(l);
    var linha = function (a, b) { return "<div><dt>" + esc(a) + "</dt><dd>" + (b === "" || b == null ? "—" : esc(b)) + "</dd></div>"; };
    abrirModal("FAD-01 · " + D.dma(l.data),
      '<dl class="ficha-ag">' + linha("Modalidade", ACOES[l.acao] || "") +
      (l.acao === "OVT" ? linha("Paleta", l.paleta) + linha("Procedimento", PROCED[l.procedimento] || "") +
        linha("Data da colocação", l.ovt_colocacao ? D.dma(l.ovt_colocacao) : "") +
        linha("Status", l.ovt_status ? l.ovt_status + " · " + OVT_STATUS[l.ovt_status] : "") +
        (l.ovt_probl_colocacao ? linha("Problema na colocação", l.ovt_probl_colocacao + " · " + OVT_PROB_COL[l.ovt_probl_colocacao]) : "") +
        linha("Nº do imóvel", l.ovt_imovel_num) + linha("Tipo de imóvel", l.ovt_tipo_imovel ? l.ovt_tipo_imovel + " · " + OVT_TIPO[l.ovt_tipo_imovel] : "") +
        linha("Morador", l.morador) +
        (l.procedimento === "retirada" ? linha("Data da retirada", l.ovt_retirada ? D.dma(l.ovt_retirada) : "") +
          linha("Problema na retirada", l.ovt_probl_retirada ? l.ovt_probl_retirada + " · " + OVT_PROB_RET[l.ovt_probl_retirada] : "Nenhum") : "") : "") +
      (l.acao_tipo === "rta" && l.relatorio ? linha("Origem", eventoRelatorio(l.relatorio) + (l.relatorio.origem ? " · " + l.relatorio.origem : "")) +
        linha("Endereço", l.relatorio.endereco) + linha("Atividade", l.relatorio.descricao) : "") +
      linha("Quarteirão", l.quarteirao) + linha("Bairro", l.bairro) + linha("Localidade", l.localidade) +
      linha("Imóveis inspecionados", c.res_total) + linha("Imóveis informados", l.imoveis_informados) + linha("Pendência", c.pend_total + " (" + fmtPct(c.pend_pct) + ")") +
      linha("Dep. inspecionados", c.insp_total) + linha("Dep. tratados", c.trat_total) + linha("Eliminados", l.eliminados) + linha("Vedados", l.vedados) + linha("Sem ação", c.sem_acao) + "</dl>",
      [{ txt: "Fechar", classe: "btn--solid" }]);
  }

  async function formFad1(o) {
    var svs = o.modo === "svs", esp = o.modo !== "fad1", tipo = esp ? TIPOS_ACAO[o.modo] : null;
    var reg = o.reg, ag = o.ag, cl = o.cl, dia = o.dia;
    // tipo de ação do lançamento: o que já estava gravado ou o da tela (SVS, EDL, PVE)
    var tipoLanc = reg ? tipoDoLanc(reg) : (esp ? o.modo : null);
    var v = {};
    if (reg) v = Object.assign({}, reg);
    else {
      // novo: repete o cabeçalho do último FAD-01 do agente
      var ult = await q(sb.from("fad1_lancamentos").select(COPIAR_ULTIMO.join(",")).eq("agente_id", ag.id).order("data", { ascending: false }).order("created_at", { ascending: false }).limit(1));
      if (ult && ult[0]) COPIAR_ULTIMO.forEach(function (k) { v[k] = ult[0][k]; });
      if (!v.cus && cl) v.cus = cl.cus;
      if (!v.estrato && cl) v.estrato = cl.estrato;
      if (!v.bairro && cl) v.bairro = cl.sigla === "lourenco" ? "148" : "149";
      if (!v.territorio) v.territorio = ag.territorio;
      v.ciclo = String(CAL.info(dia).ciclo); // ciclo de rotina pelo calendário epidemiológico
    }
    if (!reg || reg.semana == null) v.semana = D.se(dia).se;
    var cicloManual = !!(reg && reg.ciclo && String(reg.ciclo) !== String(CAL.info(D.parse(reg.data)).ciclo));
    var dataIni = reg ? D.parse(reg.data) : dia;
    var semIni = D.segunda(dataIni);
    var semDados = await carregarSemanaDados(ag.id, semIni);
    var expDia = await carregarExpediente(ag.id, D.iso(dataIni));
    var semMudou = false, expMudou = false;
    var extras = S.ind.filter(function (i) { return i.ativo || (reg && reg.extras && reg.extras[String(i.id)] != null); });
    var quarts = await carregarQuarteiroes();
    var comModalidade = !svs; // no SVS na Rua não se escolhe modalidade
    var ehRta = tipoLanc === "rta", rel0 = (reg && reg.relatorio) || {};
    var fotosExist = [], fotosNovas = [];
    if (ehRta && reg) {
      try {
        var caminhos = await fotosDoRelatorio(reg);
        if (caminhos.length) {
          var ass = await sb.storage.from("relatorios").createSignedUrls(caminhos, 900);
          fotosExist = caminhos.map(function (c, i) { return { path: c, url: ass.data && ass.data[i] ? ass.data[i].signedUrl : "" }; });
        }
      } catch (eF) { console.warn(eF); }
    }

    function sel(campo, opcoes, vazio) {
      return '<select class="sel" data-t="' + campo + '">' + (vazio ? '<option value="">' + vazio + "</option>" : "") +
        opcoes.map(function (op) { return '<option value="' + esc(op[0]) + '"' + (String(v[campo] == null ? "" : v[campo]) === String(op[0]) ? " selected" : "") + ">" + esc(op[1]) + "</option>"; }).join("") + "</select>";
    }
    function txt(campo, rot, extra) { return '<label class="campo"><span>' + rot + '</span><input class="inp" data-t="' + campo + '" value="' + esc(v[campo] == null ? "" : v[campo]) + '"' + (extra || "") + "></label>"; }
    function n(campo, rot) { return '<label class="campo"><span>' + rot + '</span><input class="inp inp--num" data-f="' + campo + '" type="number" inputmode="numeric" min="0" step="1" value="' + (v[campo] ? esc(v[campo]) : "") + '"></label>'; }
    function auto(id, rot) { return '<div class="campo"><span>' + rot + '</span><output class="auto" id="' + id + '">0</output></div>'; }
    var cusOpts = [["5302", "5302 · CF Lourenço"], ["5309", "5309 · CF Lenice"], ["5310", "5310 · CMS Décio"]];
    if (v.cus && !cusOpts.some(function (o2) { return o2[0] === v.cus; })) cusOpts.push([v.cus, v.cus]);
    var estOpts = [["5312", "5312"], ["5316", "5316"], ["5317", "5317"]];
    if (v.estrato && !estOpts.some(function (o2) { return o2[0] === v.estrato; })) estOpts.push([v.estrato, v.estrato]);

    var html = cabecalho(esp ? tipo.nome + " · FAD-01" : "FAD-01 · trabalho do dia",
      (reg ? "Editar lançamento" : "Novo lançamento") + " · " + D.DIAS_CURTOS[dia.getDay()] + " " + D.dma(dia),
      ag.nome + " · Mat. " + (ag.matricula_exibicao || ag.matricula) + " · " + (cl ? cl.nome_curto : ""));
    html += '<form id="fFad1" class="fad1" novalidate>';

    if (comModalidade) {
      html += '<section class="card"><h2>Modalidade</h2><input type="hidden" data-t="acao" value="' + esc(v.acao || "") + '">' +
        (ehRta ? '<p class="small muted" style="margin:-4px 0 8px">No relatório técnico, a modalidade é Rotina de tratamento ou PVE.</p>' : "") +
        '<div class="mods" role="radiogroup" aria-label="Modalidade">' + (ehRta ? ["RT", "PVE"] : Object.keys(ACOES)).map(function (k) {
          return '<button type="button" class="mod' + (v.acao === k ? " is-on" : "") + '" data-mod="' + k + '" role="radio" aria-checked="' + (v.acao === k) + '">' + esc(ACOES_CURTO[k]) + "</button>";
        }).join("") + "</div></section>";
    }

    html += '<section class="card"><h2>Identificação</h2><div class="grade-campos">' +
      '<label class="campo campo--data"><span>Data da ação' + (tipoLanc === "svs" ? " (quinta-feira)" : "") + '</span><input class="inp" id="f1Data" type="date" required max="' + D.iso(D.soma(D.hoje(), 7)) + '" value="' + D.iso(reg ? D.parse(reg.data) : dia) + '"></label>' +
      '<label class="campo"><span>RA</span><input class="inp" value="19" readonly></label>' +
      '<label class="campo"><span>Bairro</span>' + sel("bairro", [["148", "148 · Paciência"], ["149", "149 · Santa Cruz"]], "—") + "</label>" +
      '<div class="campo"><span>Localidade (pelo quarteirão)</span><output class="auto" id="oLocal">0000</output><small class="local-nome" id="oLocalNome"></small><input type="hidden" data-t="localidade" id="f1Local" value="0000"></div>' +
      '<label class="campo"><span>Unidade de saúde (CUS)</span>' + sel("cus", cusOpts, "—") + "</label>" +
      '<label class="campo"><span>Estrato</span>' + sel("estrato", estOpts, "—") + "</label>" +
      txt("territorio", "Território", ' inputmode="numeric" maxlength="20"') +
      txt("ciclo", "Ciclo", ' maxlength="10"') +
      '<label class="campo"><span>Semana (SE)</span><input class="inp inp--num" data-t="semana" type="number" inputmode="numeric" min="1" max="53" value="' + esc(v.semana) + '"></label>' +
      txt("quarteirao", "Nº do quarteirão", ' maxlength="7" id="f1Quart" placeholder="Ex.: 920 ou 920-2" autocomplete="off" pattern="\\d{1,4}(-\\d{1,2})?"') +
      '<label class="campo" id="campoConcl"><span>Concluído</span><select class="sel" data-t="concluido"><option value="">—</option><option value="true"' + (v.concluido === true ? " selected" : "") + '>Sim</option><option value="false"' + (v.concluido === false ? " selected" : "") + ">Não</option></select></label>" +
      "</div></section>";

    if (ehRta) html += htmlRelatorio(rel0);
    html += '<section class="card" id="secExp"><h2>Expediente do dia</h2><p class="small muted" style="margin:-4px 0 10px">1,0 = dia inteiro · 0,5 = meio expediente · 0,0 = não. <b>Programado = Trabalhado + Outros</b>; com Programado 0,0, os outros ficam 0,0. Vale para o dia todo, mesmo com vários lançamentos.</p>' +
      '<div id="secExpCampos">' + camposExpediente(expDia) + "</div></section>";
    html += '<div id="secSemana">' + htmlSemanaDados(semDados, semIni) + "</div>";

    html += '<section class="card" id="secOvt"' + (v.acao === "OVT" ? "" : " hidden") + '><h2>Ovitrampa (armadilha)</h2>' +
      '<div class="grade-campos"><label class="campo"><span>Mês (SESPAR)</span><input class="inp inp--fixo" id="ovMes" value="' + esc(mesDaSemana(dataIni)) + '" readonly tabindex="-1" aria-readonly="true" title="Automático: mês da semana. Não pode ser alterado."></label>' +
      '<label class="campo"><span>Nº da paleta</span><input class="inp" id="ovPaleta" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="Ex.: 53180" value="' + esc(v.paleta || "") + '"></label></div>' +
      '<p class="small muted" style="margin:-4px 0 8px">O mês é automático: é o mês da semana do lançamento. Mais abaixo, informe o imóvel (tipo) e, se estava fechado ou recusado, a pendência. O expediente do dia fica 1,0 · 1,0 · 0,0.</p>' +
      '<div id="ovDados" aria-live="polite"></div>' +
      '<div class="campo" style="margin-top:12px"><span>Procedimento</span><div class="checks checks--2">' + Object.keys(PROCED).map(function (k) {
        return '<label class="check"><input type="radio" name="ovProc" value="' + k + '"' + (v.procedimento === k ? " checked" : "") + "> " + PROCED[k] + "</label>";
      }).join("") + "</div></div>" +
      '<h3 class="ov-sub">Colocação</h3><div class="grade-campos">' +
      '<label class="campo"><span>Data da colocação</span><input class="inp" type="date" id="ovColoc" value="' + esc(v.ovt_colocacao || "") + '"></label>' +
      '<label class="campo campo--largo"><span>Status</span><select class="sel" id="ovStatus">' + opcoesCodigo(OVT_STATUS, v.ovt_status) + "</select></label>" +
      '<label class="campo campo--largo" id="ovProbColCampo"' + (String(v.ovt_status) === "3" ? "" : " hidden") + '><span>Problema na colocação</span><select class="sel" id="ovProbCol">' + opcoesCodigo(OVT_PROB_COL, v.ovt_probl_colocacao) + "</select></label>" +
      '<label class="campo"><span>Nº do imóvel em que foi instalado</span><input class="inp" id="ovImovNum" maxlength="20" autocomplete="off" value="' + esc(v.ovt_imovel_num || "") + '"></label>' +
      '<label class="campo"><span>Tipo de imóvel</span><select class="sel" id="ovTipo">' + opcoesCodigo(OVT_TIPO, v.ovt_tipo_imovel) + "</select></label>" +
      '<label class="campo campo--largo"><span>Nome do morador</span><input class="inp" id="ovMorador" maxlength="120" autocomplete="off" value="' + esc(v.morador || "") + '"></label></div>' +
      '<div id="ovRetBloco"' + (v.procedimento === "retirada" ? "" : " hidden") + '><h3 class="ov-sub">Retirada</h3><div class="grade-campos">' +
      '<label class="campo"><span>Data da retirada</span><input class="inp" type="date" id="ovRet" value="' + esc(v.ovt_retirada || "") + '"></label>' +
      '<label class="campo campo--largo"><span>Problema na retirada</span><select class="sel" id="ovProbRet">' + opcoesCodigo(OVT_PROB_RET, v.ovt_probl_retirada, "Nenhum") + "</select></label></div>" +
      '<p class="small muted" id="ovIntervalo" style="margin:6px 0 0"></p></div>' +
      '<p class="small muted" style="margin:10px 0 0">O Monitoramento por Ovitrampa sai na impressão do FAD-07 da ovitrampa, só para as retiradas.</p></section>';

    html += '<div id="blocoFad1">';
    html += '<section class="card"><h2>Resumo das atividades de campo</h2><div class="grade-campos">' +
      n("res_residencia", "Residência") + n("res_comercio", "Comércio") + n("res_tb", "TB") + n("res_outros", "Outros") +
      auto("oResTotal", "Total") + auto("oInspec", "Imóveis inspecionados") +
      "</div></section>";

    html += '<section class="card"><h2>Resumo de pendência</h2><div class="grade-campos">' +
      n("pend_recusado", "Recusado") + n("pend_fechado", "Fechado") + n("pend_abandonado", "Abandonado") + n("pend_vazio", "Vazio") +
      auto("oPendTotal", "Total") + auto("oPendPct", "% de pendência") + auto("oInformados", "Imóveis informados") +
      '</div><p class="small muted" style="margin-top:8px">Imóveis informados é automático: total de imóveis + recusado + fechado + abandonado + vazio.</p></section>';

    html += '<div id="blocoTrat"' + (v.acao === "OVT" ? " hidden" : "") + ">"; // tratamento e depósitos: não entram na ovitrampa
    html += '<section class="card"><h2>Tratamento focal</h2><div class="grade-campos">' +
      txt("trat_tipo", "Tipo", ' list="dlLarv" maxlength="40"') +
      '<label class="campo"><span>Quantidade</span><input class="inp inp--num" data-d="trat_quantidade" type="text" inputmode="decimal" maxlength="10" placeholder="0,00" value="' + (v.trat_quantidade != null ? esc(String(v.trat_quantidade).replace(".", ",")) : "") + '"></label>' +
      txt("trat_unidade", "Unidade", ' list="dlUnid" maxlength="15"') +
      n("trat_qtd_deposito", "Qtd. depósito") +
      '</div><datalist id="dlLarv"><option value="Pyriproxyfen"><option value="Espinosade"><option value="BTI"><option value="Novaluron"></datalist>' +
      '<datalist id="dlUnid"><option value="g"><option value="mL"><option value="comprimido"></datalist></section>';

    html += '<section class="card"><h2>Ação nos depósitos</h2>' +
      (ehRta ? '<p class="small muted" style="margin:-4px 0 8px">No relatório técnico, informe também os <b>eliminados</b> e as <b>amostras positivas para <i>Aedes</i></b> por tipo de depósito. O total de eliminados é a soma da tabela.</p>' : "") +
      '<div class="tabela-wrap"><table class="tabela tabela-dep"><thead><tr><th>Tipo</th><th class="n">Inspecionados</th><th class="n">Tratados</th>' +
      (ehRta ? '<th class="n">Eliminados</th><th class="n">Amostras +</th>' : "") + "</tr></thead><tbody>" +
      TIPOS_DEP.map(function (t2) {
        var ve = rel0.elim && rel0.elim[t2], vp = rel0.pos && rel0.pos[t2];
        return "<tr><td><b>" + t2.toUpperCase() + "</b></td>" +
          '<td><input class="inp inp--num" data-f="insp_' + t2 + '" type="number" inputmode="numeric" min="0" step="1" aria-label="Inspecionados ' + t2.toUpperCase() + '" value="' + (v["insp_" + t2] ? esc(v["insp_" + t2]) : "") + '"></td>' +
          '<td><input class="inp inp--num" data-f="trat_' + t2 + '" type="number" inputmode="numeric" min="0" step="1" aria-label="Tratados ' + t2.toUpperCase() + '" value="' + (v["trat_" + t2] ? esc(v["trat_" + t2]) : "") + '"></td>' +
          (ehRta ? '<td><input class="inp inp--num" data-rel-elim="' + t2 + '" type="number" inputmode="numeric" min="0" step="1" aria-label="Eliminados ' + t2.toUpperCase() + '" value="' + (ve ? esc(ve) : "") + '"></td>' +
            '<td><input class="inp inp--num" data-rel-pos="' + t2 + '" type="number" inputmode="numeric" min="0" step="1" aria-label="Amostras positivas para Aedes ' + t2.toUpperCase() + '" value="' + (vp ? esc(vp) : "") + '"></td>' : "") + "</tr>";
      }).join("") +
      '</tbody><tfoot><tr><td>Total</td><td class="n" id="oInspTotal">0</td><td class="n" id="oTratTotal">0</td>' +
      (ehRta ? '<td class="n" id="oElimTot">0</td><td class="n" id="oPosTot">0</td>' : "") + "</tr></tfoot></table></div>" +
      '<div class="grade-campos" style="margin-top:14px">' +
      (ehRta ? '<label class="campo"><span>Eliminados (soma da tabela)</span><input class="inp inp--num inp--fixo" data-f="eliminados" readonly tabindex="-1" value="' + (v.eliminados ? esc(v.eliminados) : "") + '"></label>' : n("eliminados", "Eliminados")) +
      n("vedados", "Vedados") +
      n("dificil_caixa", "Difícil acesso · caixa") + n("dificil_outros", "Difícil acesso · outros") +
      (ehRta ? '<label class="campo"><span>Sem necessidade (calculado)</span><input class="inp inp--num inp--fixo" data-f="sem_necessidade" readonly tabindex="-1" value="' + (v.sem_necessidade ? esc(v.sem_necessidade) : "") + '"></label>'
             : n("sem_necessidade", "Sem necessidade")) + auto("oSemAcao", "Sem ação") +
      '</div><p class="small muted" style="margin-top:8px">' + (ehRta ? "No relatório técnico, <b>Sem necessidade</b> é calculado: inspecionados − tratados − eliminados − vedados."
             : "Sem ação = inspecionados − tratados − eliminados − vedados − sem necessidade.") + "</p></section>";
    html += "</div>"; // blocoTrat
    html += "</div>"; // blocoFad1

    if (svs && extras.length) {
      html += '<section class="card"><h2>SVS na Rua</h2><div class="grade-campos">' + extras.map(function (i) {
        var ev = reg && reg.extras ? reg.extras[String(i.id)] : null;
        return '<label class="campo"><span>' + esc(i.nome) + '</span><input class="inp inp--num" data-x="' + i.id + '" type="number" inputmode="numeric" min="0" step="1" value="' + (ev == null ? "" : esc(ev)) + '"></label>';
      }).join("") + "</div></section>";
    }

    html += ehRta
      ? '<section class="card"><label class="campo"><span>Observações (saem no relatório)</span><textarea class="txt" data-t="observacoes" maxlength="' + LIM_RTA.observacoes + '">' + esc(v.observacoes || "") + "</textarea>" +
        '<small class="muted exp-cont" data-rel-cont="observacoes">' + String(v.observacoes || "").length + "/" + LIM_RTA.observacoes + "</small></label></section>"
      : '<section class="card"><label class="campo"><span>Observações</span><textarea class="txt" data-t="observacoes" maxlength="1000">' + esc(v.observacoes || "") + "</textarea></label></section>";
    html += '<div class="barra-fixa"><div class="totais"><div class="totais__n"><div><small>INSPEC.</small><b id="bInsp">0</b></div><div><small>INFORM.</small><b id="bInf">0</b></div></div>' +
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnVoltar" style="border-color:#fff;color:#fff">Cancelar</button>' +
      '<button class="btn btn--jade btn--sm" type="submit" id="btnSalvarF1">Salvar</button></div></div></div>';
    html += "</form>";
    $("#view").innerHTML = html;

    function valores() {
      var o = {};
      $$("#fFad1 [data-f]").forEach(function (el) { o[el.dataset.f] = el.value.trim(); });
      return o;
    }
    function somarRelatorio() {
      var se = 0, sp = 0, insp = 0, trat = 0;
      $$("#fFad1 [data-rel-elim]").forEach(function (el) { se += num(el.value); });
      // amostra positiva só onde houve depósito inspecionado daquele tipo
      $$("#fFad1 [data-rel-pos]").forEach(function (el) {
        var ni = num($('#fFad1 [data-f="insp_' + el.dataset.relPos + '"]').value);
        el.disabled = !ni; if (!ni) el.value = "";
        el.placeholder = ni ? "" : "—";
        sp += num(el.value);
      });
      TIPOS_DEP.forEach(function (t2) { insp += num($('#fFad1 [data-f="insp_' + t2 + '"]').value); trat += num($('#fFad1 [data-f="trat_' + t2 + '"]').value); });
      var fe = $('#fFad1 [data-f="eliminados"]'); if (fe) fe.value = se ? String(se) : "";
      var sn = Math.max(0, insp - trat - se - num($('#fFad1 [data-f="vedados"]').value));
      var fs = $('#fFad1 [data-f="sem_necessidade"]'); if (fs) fs.value = sn ? String(sn) : "";
      if ($("#oElimTot")) $("#oElimTot").textContent = se;
      if ($("#oPosTot")) $("#oPosTot").textContent = sp;
    }
    function atualizar() {
      if (ehRta) somarRelatorio();
      var vv = valores(), c = calcFad1(vv);
      $("#oResTotal").textContent = c.res_total; $("#oInspec").textContent = c.res_total;
      $("#oPendTotal").textContent = c.pend_total; $("#oPendPct").textContent = fmtPct(c.pend_pct);
      $("#oInspTotal").textContent = c.insp_total; $("#oTratTotal").textContent = c.trat_total;
      var sa = $("#oSemAcao"); sa.textContent = c.sem_acao; sa.classList.toggle("auto--neg", c.sem_acao < 0);
      $("#oInformados").textContent = c.informados;
      $("#bInsp").textContent = c.res_total; $("#bInf").textContent = c.informados;
    }
    atualizar();
    $("#fFad1").addEventListener("input", atualizar);

    // localidade pelo quarteirão (fora da lista = 0000)
    function atualizarLocal() {
      var inp = $("#f1Quart"), bruto = inp.value.trim(), cod = chaveQuarteirao(bruto), qd = cod ? quarts[cod] : null;
      var invalido = bruto !== "" && !cod;
      var loc = qd ? qd.cod_subloc : "0000";
      $("#f1Local").value = loc;
      $("#oLocal").textContent = loc;
      $("#oLocalNome").textContent = invalido ? "Use só número e traço, ex.: 920-2" : qd ? qd.sublocalidade : cod ? "Quarteirão fora da lista" : "";
      inp.classList.toggle("inp--erro", invalido);
      if (qd) { var bs = $('#fFad1 [data-t="bairro"]'); if (bs && bs.value !== qd.cod_bairro) bs.value = qd.cod_bairro; }
    }
    atualizarLocal();
    // só aceita número e traço: outro caractere marca o campo e não deixa salvar
    $("#f1Quart").addEventListener("input", atualizarLocal);

    function modalidade() { var h = $('#fFad1 [data-t="acao"]'); return h ? h.value : (v.acao || ""); }
    function aplicarModalidade() {
      var ovt = modalidade() === "OVT";
      $("#secOvt").hidden = !ovt;
      $("#blocoTrat").hidden = ovt;
      if ($("#secSemana")) $("#secSemana").hidden = ovt; // dados da semana são da rotina: paleta e morador ficam só na ovitrampa
      $("#campoConcl").hidden = ovt;
      if (travarExpOvt($("#secExp"), ovt)) expMudou = true;
    }
    $$("[data-mod]").forEach(function (bt) {
      bt.addEventListener("click", function () {
        $('#fFad1 [data-t="acao"]').value = bt.dataset.mod;
        $$("[data-mod]").forEach(function (x) { var on = x === bt; x.classList.toggle("is-on", on); x.setAttribute("aria-checked", on); });
        aplicarModalidade();
        if (bt.dataset.mod === "OVT" && !$("#ovPaleta").value) $("#ovPaleta").focus();
      });
    });
    aplicarModalidade();

    // ovitrampa: o número da paleta traz os dados da armadilha do cadastro
    var ovSel = null, ovSeq = 0, ovTimer = null;
    function opcaoExiste(selEl, valor) { return selEl && Array.prototype.some.call(selEl.options, function (op) { return op.value === valor; }); }
    async function buscarPaleta(preencher) {
      var cod = normPaleta($("#ovPaleta").value), box = $("#ovDados"), seq = ++ovSeq;
      ovSel = null;
      if (!cod) { box.innerHTML = ""; return; }
      box.innerHTML = '<p class="small muted" style="margin:8px 0">Procurando a paleta ' + esc(cod) + "…</p>";
      var res;
      try {
        res = await Promise.all([
          q(sb.from("ovitrampas").select("*").eq("codigo", cod).maybeSingle()),
          q(sb.from("fad1_lancamentos").select("id,data,morador,procedimento,ovt_colocacao,ovt_status,ovt_probl_colocacao,ovt_imovel_num,ovt_tipo_imovel").eq("paleta", cod).order("data", { ascending: false }).limit(6))
        ]);
      } catch (e) { if (seq === ovSeq) box.innerHTML = aviso("erro", esc(traduz(e))); return; }
      if (seq !== ovSeq) return;
      var ov = res[0], ult = (res[1] || []).filter(function (x) { return !reg || x.id !== reg.id; })[0];
      if (!ov) {
        box.innerHTML = aviso("alerta", "Paleta <b>" + esc(cod) + "</b> não está no cadastro. Confira o número ou preencha o quarteirão à mão em Identificação.");
        return;
      }
      ovSel = ov;
      var qcod = quarteiraoDoCadastro(ov.quadra), qd = quarts[qcod];
      var end = [ov.logradouro, ov.numero && ov.numero !== "0" ? "nº " + ov.numero : "", ov.complemento].filter(Boolean).join(", ");
      box.innerHTML = '<div class="ov-card"><b>Paleta ' + esc(ov.codigo) + "</b>" +
        "<span>Quarteirão " + esc(qcod || "—") + " · Localidade " + (qd ? esc(qd.cod_subloc + " " + qd.sublocalidade) : "0000") + "</span>" +
        "<span>Território " + esc(ov.territorio || "—") + " · Estrato " + esc(ov.estrato || "—") + "</span>" +
        (end ? "<span>" + esc(end) + (ov.referencia ? " (" + esc(ov.referencia) + ")" : "") + "</span>" : "") +
        (ov.servidor && ov.servidor !== "—" ? '<span class="small muted">Responsável no cadastro: ' + esc(ov.servidor) + "</span>" : "") +
        (ult ? '<span class="small muted">Último registro: ' + esc(PROCED[ult.procedimento] || "—") + " em " + D.dma(ult.data) + "</span>" : "") + "</div>";
      if (preencher) {
        $("#f1Quart").value = qcod || "";
        var f = function (k, val) { var el = $('#fFad1 [data-t="' + k + '"]'); if (el && val && (el.tagName !== "SELECT" || opcaoExiste(el, val))) el.value = val; };
        f("bairro", ov.cod_bairro); f("territorio", ov.territorio); f("estrato", ov.estrato); f("cus", ov.cus);
        atualizarLocal();
        if (!$("#ovMorador").value.trim() && ult && ult.morador) $("#ovMorador").value = ult.morador;
        var ehAntes = function (x) { return !$("#f1Data").value || x.data <= $("#f1Data").value; };
        var col = (res[1] || []).filter(function (x) { return (!reg || x.id !== reg.id) && x.procedimento === "colocacao" && ehAntes(x); })[0];
        if (col) { // na retirada, repete os dados da colocação
          if (procOvt() === "retirada" && !ovColocMexeu) { $("#ovColoc").value = col.ovt_colocacao || col.data; ovColocMexeu = true; }
          if (!$("#ovStatus").value && col.ovt_status) $("#ovStatus").value = String(col.ovt_status);
          if (!$("#ovProbCol").value && col.ovt_probl_colocacao) $("#ovProbCol").value = String(col.ovt_probl_colocacao);
          if (!$("#ovImovNum").value.trim() && col.ovt_imovel_num) $("#ovImovNum").value = col.ovt_imovel_num;
          if (!$("#ovTipo").value && col.ovt_tipo_imovel) { $("#ovTipo").value = col.ovt_tipo_imovel; contarPeloTipo(); }
        }
        if (!$("#ovImovNum").value.trim() && ov.numero && ov.numero !== "0") $("#ovImovNum").value = ov.numero;
        atualizarOvt();
      }
    }
    // ---- datas e códigos do Monitoramento por Ovitrampa ----
    var ovColocMexeu = !!(reg && reg.ovt_colocacao), ovRetMexeu = !!(reg && reg.ovt_retirada), ovProbRetMexeu = !!(reg && reg.ovt_probl_retirada);
    function procOvt() { var pr = $('input[name="ovProc"]:checked'); return pr ? pr.value : ""; }
    function atualizarOvt() {
      var ret = procOvt() === "retirada", d = $("#f1Data").value;
      $("#ovRetBloco").hidden = !ret;
      $("#ovProbColCampo").hidden = $("#ovStatus").value !== "3";
      // a data do lançamento é a data da colocação (na colocação) ou da retirada (na retirada), até a pessoa mudar
      if (!ret && !ovColocMexeu && d) $("#ovColoc").value = d;
      if (ret && !ovRetMexeu && d) $("#ovRet").value = d;
      var c = $("#ovColoc").value, r = $("#ovRet").value, txt = "";
      if (ret && c && r) {
        var n = diasEntre(c, r);
        if (n < 0) txt = "A data da retirada está antes da colocação.";
        else {
          txt = "Intervalo entre colocação e retirada: " + n + (n === 1 ? " dia" : " dias") + (n < 7 ? " (menor que 7: código 4)" : n > 7 ? " (maior que 7: código 5)" : "") + ".";
          if (!ovProbRetMexeu) $("#ovProbRet").value = n < 7 ? "4" : n > 7 ? "5" : "";
        }
      }
      $("#ovIntervalo").textContent = txt;
    }
    $("#ovColoc").addEventListener("input", function () { ovColocMexeu = true; atualizarOvt(); });
    $("#ovRet").addEventListener("input", function () { ovRetMexeu = true; atualizarOvt(); });
    $("#ovProbRet").addEventListener("change", function () { ovProbRetMexeu = true; });
    $("#ovStatus").addEventListener("change", atualizarOvt);
    $$('input[name="ovProc"]').forEach(function (el) { el.addEventListener("change", atualizarOvt); });
    $("#f1Data").addEventListener("change", atualizarOvt);
    // tipo de imóvel: se nada foi preenchido ainda, conta 1 imóvel desse tipo
    function contarPeloTipo() {
      var campo = OVT_TIPO_CAMPO[$("#ovTipo").value];
      var vazio = ["res_residencia", "res_comercio", "res_tb", "res_outros", "pend_recusado", "pend_fechado", "pend_abandonado", "pend_vazio"]
        .every(function (k) { var el = $('#fFad1 [data-f="' + k + '"]'); return !el || !num(el.value); });
      if (campo && vazio && $("#ovStatus").value !== "3") {
        var el = $('#fFad1 [data-f="' + campo + '"]');
        if (el) { el.value = "1"; el.dispatchEvent(new Event("input", { bubbles: true })); }
      }
    }
    $("#ovTipo").addEventListener("change", contarPeloTipo);
    atualizarOvt();
    $("#ovPaleta").addEventListener("input", function () { clearTimeout(ovTimer); ovTimer = setTimeout(function () { buscarPaleta(true); }, 350); });
    $("#ovPaleta").addEventListener("blur", function () { var c = normPaleta(this.value); if (c) this.value = c; });
    if (v.paleta) buscarPaleta(false);
    if (ehRta) ligarRelatorio();
    function ligarRelatorio() {
      function origens() { return $$("#secRel [data-rel-origem]").filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.relOrigem; }); }
      function mostrarOrigem() {
        var o2 = origens();
        $('#secRel [data-rel-campo="sinan"]').hidden = o2.indexOf("bloqueio") < 0;
        $('#secRel [data-rel-campo="chamado"]').hidden = o2.indexOf("1746") < 0;
        $('#secRel [data-rel-campo="origem"] span').textContent = "Origem (de onde veio o pedido)" + (o2.indexOf("outros") >= 0 ? " *" : "");
      }
      mostrarOrigem();
      $("#secRel").addEventListener("change", function (ev) { if (ev.target.dataset.relOrigem) mostrarOrigem(); });
      $("#fFad1").addEventListener("input", function (ev) {
        var k = ev.target.dataset.rel || (ev.target.dataset.t === "observacoes" ? "observacoes" : null), c = k && $('#fFad1 [data-rel-cont="' + k + '"]');
        if (c) c.textContent = ev.target.value.length + "/" + ev.target.maxLength;
      });
      function desenharFotos() {
        var todas = fotosExist.map(function (f2, i) { return { url: f2.url, id: "e" + i }; }).concat(fotosNovas.map(function (f2, i) { return { url: f2.url, id: "n" + i }; }));
        $("#relFotos").innerHTML = todas.length ? todas.map(function (f2, i) {
          return '<div class="rel-foto"><img src="' + esc(f2.url) + '" alt="Foto ' + (i + 1) + '"><button type="button" class="rel-foto-x" data-foto-x="' + f2.id + '" aria-label="Tirar a foto ' + (i + 1) + '">✕</button></div>';
        }).join("") : '<span class="small muted">Nenhuma foto.</span>';
        $(".rel-foto-add").hidden = todas.length >= MAX_FOTOS;
      }
      desenharFotos();
      $("#relFotoInp").addEventListener("change", async function () {
        var arqs = Array.prototype.slice.call(this.files || []);
        this.value = "";
        var cabe = MAX_FOTOS - fotosExist.length - fotosNovas.length;
        if (arqs.length > cabe) toast("O relatório leva até " + MAX_FOTOS + " fotos. " + (cabe > 0 ? "Só " + cabe + " entrou." : ""), "erro");
        for (var i = 0; i < arqs.length && i < cabe; i++) {
          try { var b = await reduzirFoto(arqs[i]); fotosNovas.push({ blob: b, url: URL.createObjectURL(b) }); }
          catch (eF) { toast(traduz(eF), "erro"); }
        }
        desenharFotos();
      });
      $("#relFotos").addEventListener("click", async function (ev) {
        var bx = ev.target.closest("[data-foto-x]"); if (!bx) return;
        var id = bx.dataset.fotoX, idx = Number(id.slice(1));
        if (id[0] === "n") { URL.revokeObjectURL(fotosNovas[idx].url); fotosNovas.splice(idx, 1); desenharFotos(); return; }
        if (!(await confirmarApagar("Apagar foto?", "<p>Esta foto já está salva no relatório e será apagada.</p>", "Apagar"))) return;
        try { await q(sb.storage.from("relatorios").remove([fotosExist[idx].path])); fotosExist.splice(idx, 1); desenharFotos(); toast("Foto apagada.", "ok"); }
        catch (eF) { toast(traduz(eF), "erro"); }
      });
    }
    function lerRelatorio() {
      var r = { origem_tipos: $$("#secRel [data-rel-origem]").filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.relOrigem; }), elim: {}, pos: {} };
      $$("#secRel [data-rel]").forEach(function (el) { var t = el.value.trim(); if (t) r[el.dataset.rel] = t; });
      if (r.origem_tipos.indexOf("bloqueio") < 0) delete r.sinan;
      if (r.origem_tipos.indexOf("1746") < 0) delete r.chamado;
      $$("#fFad1 [data-rel-elim]").forEach(function (el) { var t = el.value.trim(); if (t) r.elim[el.dataset.relElim] = t; });
      $$("#fFad1 [data-rel-pos]").forEach(function (el) { var t = el.value.trim(); if (t) r.pos[el.dataset.relPos] = t; });
      return r;
    }
    // não deixa salvar o relatório com erro: [mensagem, campo]
    function checarRelatorio(r) {
      if (!r.origem_tipos.length) return ["Marque a origem do atendimento: Bloqueio, 1746, PE ou Outros.", $("#secRel [data-rel-origem]")];
      if (r.origem_tipos.indexOf("outros") >= 0 && !r.origem) return ["Com origem Outros, escreva no campo Origem de onde veio o pedido.", $('#secRel [data-rel="origem"]')];
      if (!r.endereco) return ["Informe o endereço do atendimento.", $('#secRel [data-rel="endereco"]')];
      if (!r.descricao) return ["Descreva a atividade realizada.", $('#secRel [data-rel="descricao"]')];
      var ruim = null;
      ["elim", "pos"].forEach(function (k) { Object.keys(r[k]).forEach(function (t2) { if (!/^\d+$/.test(r[k][t2])) ruim = ruim || $('#fFad1 [data-rel-' + k + '="' + t2 + '"]'); }); });
      if (ruim) return ["Use apenas números inteiros nos eliminados e nas amostras positivas.", ruim];
      var t3 = TIPOS_DEP.find(function (t2) { return num(r.pos[t2]) > num($('#fFad1 [data-f="insp_' + t2 + '"]').value); });
      if (t3) return ["No tipo " + t3.toUpperCase() + ", as amostras positivas passam dos depósitos inspecionados. Confira.", $('#fFad1 [data-rel-pos="' + t3 + '"]')];
      return null;
    }
    var sujo = false;
    ["input", "change"].forEach(function (tipo) {
      $("#fFad1").addEventListener(tipo, function (ev) {
        if (ev.target.closest("#secSemana")) semMudou = true;
        if (ev.target.closest("#secExp")) expMudou = true;
        if (ev.isTrusted) sujo = true;
      });
    });
    $("#fFad1").addEventListener("click", function (ev) { if (ev.isTrusted && ev.target.closest("[data-mod]")) sujo = true; });
    GUARDA = function () { return sujo && !!document.getElementById("fFad1"); };
    ligarExpediente($("#secExp"));
    var seManual = !!(reg && reg.semana != null && reg.semana !== D.se(D.parse(reg.data)).se);
    $('#fFad1 [data-t="semana"]').addEventListener("input", function () { seManual = true; });
    function atualizarMesOvt() {
      var d = $("#f1Data").value, el = $("#ovMes");
      if (el && d) el.value = mesDaSemana(D.parse(d));
    }
    $("#f1Data").addEventListener("change", async function () {
      if (!this.value) return;
      var nd = D.parse(this.value), dIso = this.value;
      // outra semana: carrega os dados daquela semana; outro dia: o expediente daquele dia
      var ns = D.segunda(nd);
      if (D.iso(ns) !== D.iso(semIni)) {
        semIni = ns; semMudou = false;
        try { semDados = await carregarSemanaDados(ag.id, ns); } catch (e2) { semDados = null; }
        $("#secSemana").innerHTML = htmlSemanaDados(semDados, ns);
      }
      try { expDia = await carregarExpediente(ag.id, dIso); } catch (e3) { expDia = null; }
      expMudou = false;
      $("#secExpCampos").innerHTML = camposExpediente(expDia);
      delete $("#secExp").dataset.ovt;
      atualizarExpediente($("#secExp"));
      if (modalidade() === "OVT" && travarExpOvt($("#secExp"), true)) expMudou = true;
      atualizarMesOvt();
      if (!seManual) $('#fFad1 [data-t="semana"]').value = D.se(nd).se;
      var cc = $('#fFad1 [data-t="ciclo"]');
      if (cc && !cicloManual) cc.value = CAL.info(nd).ciclo;
      var h1 = $(".pg-head h1");
      if (h1) h1.textContent = (reg ? "Editar lançamento" : "Novo lançamento") + " · " + D.DIAS_CURTOS[nd.getDay()] + " " + D.dma(nd);
      this.classList.toggle("inp--erro", tipoLanc === "svs" && nd.getDay() !== 4);
    });
    var campoCiclo = $('#fFad1 [data-t="ciclo"]');
    if (campoCiclo) campoCiclo.addEventListener("input", function () { cicloManual = true; });
    var voltar = async function () {
      if (!(await confirmarSaida())) return;
      GUARDA = null;
      ir(o.cfg.rota, { data: D.iso(dia), agente: ag.id });
    };
    $("#btnVoltar").addEventListener("click", voltar);

    $("#fFad1").addEventListener("submit", async function (e) {
      e.preventDefault();
      var btn = $("#btnSalvarF1");
      var dataForm = $("#f1Data").value;
      if (!dataForm) { toast("Informe a data da ação.", "erro"); $("#f1Data").focus(); return; }
      if (tipoLanc === "svs" && D.parse(dataForm).getDay() !== 4) { toast("O SVS na Rua acontece às quintas-feiras. Escolha uma quinta-feira.", "erro"); $("#f1Data").focus(); return; }
      var dados = { agente_id: ag.id, data: dataForm, acao_tipo: tipoLanc, extras: {} };
      if (reg) dados.id = reg.id;
      var erro = null;
      var ehOvt = modalidade() === "OVT";
      if (comModalidade && !modalidade()) {
        toast(ehRta ? "Escolha a modalidade: Rotina ou PVE." : "Escolha a modalidade: Rotina, LI, PVE, Ovitrampa ou EDL.", "erro");
        $(".mods").scrollIntoView({ block: "center", behavior: "smooth" });
        return;
      }
      $$("#fFad1 [data-f]").forEach(function (el) {
        if (ehOvt && el.closest("#blocoTrat")) { dados[el.dataset.f] = 0; return; } // ovitrampa: sem tratamento e depósitos
        var x = el.value.trim();
        if (x !== "" && !/^\d+$/.test(x)) erro = "Use apenas números inteiros nos campos de quantidade.";
        dados[el.dataset.f] = x === "" ? 0 : num(x);
      });
      $$("#fFad1 [data-t]").forEach(function (el) {
        var x = el.value.trim(), k = el.dataset.t;
        if (k === "concluido") dados[k] = x === "" ? null : x === "true";
        else if (k === "semana") dados[k] = x === "" ? null : num(x);
        else dados[k] = x === "" ? null : x;
      });
      var qd = ehOvt ? "" : $('#fFad1 [data-d="trat_quantidade"]').value.trim().replace(",", ".");
      if (qd !== "" && (isNaN(Number(qd)) || Number(qd) < 0)) erro = "Quantidade do tratamento inválida.";
      dados.trat_quantidade = qd === "" ? null : Number(qd);
      // quarteirão só com número e traço; localidade pela lista (fora da lista = 0000)
      var qv = (dados.quarteirao || "").trim();
      if (qv && !RE_QUARTEIRAO.test(qv)) {
        toast("Quarteirão: use só número e traço, por exemplo 920 ou 920-2.", "erro");
        $("#f1Quart").focus(); return;
      }
      dados.quarteirao = qv || null;
      var qk = chaveQuarteirao(qv);
      dados.localidade = qk && quarts[qk] ? quarts[qk].cod_subloc : "0000";
      if (ehOvt) {
        dados.trat_tipo = null; dados.trat_unidade = null; dados.concluido = null;
        dados.paleta = ovSel ? ovSel.codigo : normPaleta($("#ovPaleta").value);
        dados.ovitrampa_id = ovSel ? ovSel.id : null;
        dados.morador = $("#ovMorador").value.trim() || null;
        var pr = $('input[name="ovProc"]:checked');
        dados.procedimento = pr ? pr.value : null;
        if (!dados.paleta) { toast("Digite o número da paleta.", "erro"); $("#ovPaleta").focus(); return; }
        if (!dados.morador) { toast("Digite o nome do morador.", "erro"); $("#ovMorador").focus(); return; }
        if (!dados.procedimento) { toast("Escolha o procedimento: colocação ou retirada.", "erro"); return; }
        var retirada = dados.procedimento === "retirada";
        dados.ovt_colocacao = $("#ovColoc").value || null;
        dados.ovt_retirada = retirada ? ($("#ovRet").value || null) : null;
        dados.ovt_status = $("#ovStatus").value ? Number($("#ovStatus").value) : null;
        dados.ovt_probl_colocacao = dados.ovt_status === 3 && $("#ovProbCol").value ? Number($("#ovProbCol").value) : null;
        dados.ovt_imovel_num = $("#ovImovNum").value.trim() || null;
        dados.ovt_tipo_imovel = $("#ovTipo").value || null;
        dados.ovt_probl_retirada = retirada && $("#ovProbRet").value ? Number($("#ovProbRet").value) : null;
        if (!dados.ovt_colocacao) { toast("Informe a data da colocação.", "erro"); $("#ovColoc").focus(); return; }
        if (retirada && !dados.ovt_retirada) { toast("Informe a data da retirada.", "erro"); $("#ovRet").focus(); return; }
        if (retirada && dados.ovt_retirada < dados.ovt_colocacao) { toast("A data da retirada não pode ser antes da colocação.", "erro"); $("#ovRet").focus(); return; }
        if (!dados.ovt_status) { toast("Escolha o status da ovitrampa (1, 2 ou 3).", "erro"); $("#ovStatus").focus(); return; }
        if (dados.ovt_status === 3 && !dados.ovt_probl_colocacao) { toast("Ovitrampa não instalada: escolha o problema na colocação.", "erro"); $("#ovProbCol").focus(); return; }
        if (dados.ovt_status !== 3 && !dados.ovt_tipo_imovel) { toast("Escolha o tipo de imóvel (Res, Com, TB ou Out).", "erro"); $("#ovTipo").focus(); return; }
        var nImov = ["res_residencia", "res_comercio", "res_tb", "res_outros", "pend_recusado", "pend_fechado", "pend_abandonado", "pend_vazio"]
          .reduce(function (a, k) { return a + num(dados[k]); }, 0);
        if (!nImov && dados.ovt_status !== 3) {
          toast("Informe o imóvel da ovitrampa: o tipo (Residência, Comércio, TB ou Outros) ou, se estava fechado ou recusado, a pendência.", "erro");
          $('#fFad1 [data-f="res_residencia"]').focus(); return;
        }
      }
      $$("#fFad1 [data-x]").forEach(function (el) {
        var x = el.value.trim();
        if (x !== "" && !/^\d+$/.test(x)) erro = "Use apenas números inteiros.";
        if (x !== "") dados.extras[el.dataset.x] = num(x);
      });
      // preserva campos extras ocultos
      if (reg && reg.extras) Object.keys(reg.extras).forEach(function (k) { if (!$('#fFad1 [data-x="' + k + '"]')) dados.extras[k] = reg.extras[k]; });
      // campos que agora são da semana: mantém o que já estava gravado no lançamento antigo
      if (reg) ["acao"].concat(CAMPOS_SEMANA).forEach(function (k) { if (reg[k] != null && dados[k] === undefined) dados[k] = reg[k]; });
      if (erro) { toast(erro, "erro"); return; }
      if (ehRta) {
        var relD = lerRelatorio(), errRel = checarRelatorio(relD);
        if (errRel) { toast(errRel[0], "erro"); if (errRel[1]) { errRel[1].scrollIntoView({ block: "center", behavior: "smooth" }); errRel[1].focus(); } return; }
        dados.relatorio = relD;
        dados.eliminados = Object.keys(relD.elim).reduce(function (a, k) { return a + num(relD.elim[k]); }, 0);
      }
      var exp = lerExpediente($("#secExp"));
      if (!exp.completo) {
        toast("Informe o expediente do dia: programado, trabalhado e outros.", "erro");
        var faltando = $$('#secExp [data-exp]').find(function (el) { return el.value === ""; });
        if (faltando) faltando.focus();
        return;
      }
      var msgExp = checarExpediente(exp);
      if (msgExp) {
        toast(msgExp, "erro");
        $("#secExp").scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      var sem = lerSemanaDados($("#secSemana"));
      var c = calcFad1(dados);
      dados.imoveis_informados = c.informados; // o banco também calcula
      if (c.sem_acao < 0) {
        if (!(await confirmar("Conferir os depósitos", "<p><b>Sem ação</b> ficou negativo (" + c.sem_acao + "): tratados + eliminados + vedados + sem necessidade passam do total inspecionado.</p><p class='small muted'>Volte e confira, ou salve assim mesmo.</p>", "Salvar assim"))) return;
      }
      ocupado(btn, true);
      try {
        if (!expDia || expMudou) await salvarExpediente(ag.id, dataForm, exp);
        if (modalidade() !== "OVT" && ((!semDados && sem.algo) || (semDados && semMudou))) {
          await rpc("semana_dados_salvar", { p_agente: ag.id, p_data: dataForm, p_dados: sem });
        }
        var salvo = await rpc("fad1_salvar", { p_dados: dados });
        var erroFoto = null;
        if (ehRta && fotosNovas.length && salvo && salvo.id) {
          try { await enviarFotos(ag.id, salvo.id, fotosNovas); } catch (eF) { erroFoto = eF; }
        }
        sujo = false; GUARDA = null;
        if (erroFoto) toast("Relatório salvo, mas as fotos não foram enviadas: " + traduz(erroFoto) + " Abra o relatório e adicione de novo.", "erro");
        else toast((ehRta ? "Relatório técnico salvo" : esp ? tipo.nome + " salvo" : "FAD-01 salvo") + (dataForm !== D.iso(dia) ? " em " + D.dma(dataForm) + "." : "."), "ok");
        ir(o.cfg.rota, { data: dataForm, agente: ag.id });
      } catch (err) { toast(traduz(err), "erro"); ocupado(btn, false); }
    });
  }

  function somaFad1(lista) {
    var t = { n: 0, ext: {}, larv: {}, concl: 0 };
    CAMPOS_INT.forEach(function (k) { t[k] = 0; });
    ["res_total", "pend_total", "insp_total", "trat_total", "sem_acao"].forEach(function (k) { t[k] = 0; });
    (lista || []).forEach(function (l) {
      t.n++;
      CAMPOS_INT.forEach(function (k) { t[k] += num(l[k]); });
      var c = calcFad1(l);
      t.res_total += c.res_total; t.pend_total += c.pend_total; t.insp_total += c.insp_total; t.trat_total += c.trat_total; t.sem_acao += c.sem_acao;
      if (l.concluido === true) t.concl++;
      if (l.trat_quantidade) {
        var ch = (l.trat_tipo || "Larvicida") + "|" + (l.trat_unidade || "");
        t.larv[ch] = (t.larv[ch] || 0) + Number(l.trat_quantidade);
      }
      Object.keys(l.extras || {}).forEach(function (k) { t.ext[k] = (t.ext[k] || 0) + num(l.extras[k]); });
    });
    t.pend_pct = t.imoveis_informados > 0 ? Math.round(t.pend_total * 1000 / t.imoveis_informados) / 10 : null;
    return t;
  }

  function opcoesCodigos() {
    return '<option value="">—</option>' + S.just.map(function (j) {
      return '<option value="' + j.codigo + '">' + pad2(j.codigo) + " · " + esc(j.descricao) + "</option>";
    }).join("");
  }
  async function telaFad1(p) { return telaLancamentos(p, "fad1"); }
  function editarAcao(acao, qui, modo) {
    modo = modo || "svs";
    abrirModal(TIPOS_ACAO[modo].nome + " · " + D.dma(qui),
      '<label class="campo"><span>Local / ponto de encontro</span><input class="inp" id="aLocal" maxlength="160" value="' + esc(acao && acao.local || "") + '"></label>' +
      '<label class="campo"><span>Bairro / comunidade</span><input class="inp" id="aBairro" maxlength="120" value="' + esc(acao && acao.bairro || "") + '"></label>' +
      '<label class="campo"><span>Observações da ação</span><textarea class="txt" id="aObs" maxlength="1000">' + esc(acao && acao.observacoes || "") + "</textarea></label>",
      [{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var a = acao || await rpc("acao_garantir", { p_tipo: modo, p_data: D.iso(qui) });
          await q(sb.from("svs_acoes").update({ local: $("#aLocal").value.trim() || null, bairro: $("#aBairro").value.trim() || null, observacoes: $("#aObs").value.trim() || null }).eq("id", a.id));
          toast("Dados da ação salvos.", "ok");
          render();
        }
      }]);
  }

  /* ================================================================
     CONSOLIDADO FAD-07 (supervisor / admin)
     ================================================================ */
  function filtroClinicasHtml(atual) {
    var cls = clinicasGestao();
    if (cls.length <= 1) return "";
    return '<div class="sub-tabs" id="filtroCl" style="margin:0">' +
      '<button type="button" class="sub-tab' + (!atual ? " is-on" : "") + '" data-cl="">Todas (' + cls.length + ")</button>" +
      cls.map(function (c) { return '<button type="button" class="sub-tab' + (atual === c.id ? " is-on" : "") + '" data-cl="' + c.id + '">' + esc(c.nome_curto) + "</button>"; }).join("") +
      "</div>";
  }

  function somaDias(sem) {
    var r = { infor: 0, vist: 0, porDia: {}, cods: {} };
    (sem && sem.fad7_dias || []).forEach(function (d) {
      r.infor += d.infor || 0; r.vist += d.vist || 0;
      r.porDia[d.dia] = d;
      [d.cod_1exp, d.cod_2exp].forEach(function (c) { if (c != null) r.cods[c] = (r.cods[c] || 0) + 1; });
    });
    return r;
  }

  async function dadosConsolidado(seg) {
    var res = await Promise.all([
      q(sb.from("fad7_semanas").select("*, fad7_dias(*)").eq("semana_inicio", D.iso(seg))),
      q(sb.from("fad1_lancamentos").select("agente_id").gte("data", D.iso(seg)).lte("data", D.iso(D.soma(seg, 6)))),
      recarregarAgentes()
    ]);
    var semanas = res[0], nF1 = {};
    res[1].forEach(function (x) { nF1[x.agente_id] = (nF1[x.agente_id] || 0) + 1; });
    var porAgente = {};
    semanas.forEach(function (s) { porAgente[s.agente_id] = s; });
    var blocos = clinicasGestao().map(function (c) {
      var ags = S.agentes.filter(function (a) {
        var s = porAgente[a.id];
        return s ? s.clinica_id === c.id : (a.ativo && a.clinica_id === c.id);
      });
      var linhas = ags.map(function (a) {
        var s = porAgente[a.id] || null;
        var st = s && s.status === "conferido" ? "conferido" : nF1[a.id] ? "lancado" : "pendente";
        return { ag: a, sem: s, soma: somaDias(s), status: st, nF1: nF1[a.id] || 0 };
      });
      var tot = { infor: 0, vist: 0, porDia: {}, cods: {}, enviados: 0, conferidos: 0, pendentes: 0, n: linhas.length };
      DIAS.forEach(function (d) { tot.porDia[d.n] = { infor: 0, vist: 0 }; });
      linhas.forEach(function (l) {
        tot.infor += l.soma.infor; tot.vist += l.soma.vist;
        DIAS.forEach(function (d) { var x = l.soma.porDia[d.n]; if (x) { tot.porDia[d.n].infor += x.infor || 0; tot.porDia[d.n].vist += x.vist || 0; } });
        Object.keys(l.soma.cods).forEach(function (k) { tot.cods[k] = (tot.cods[k] || 0) + l.soma.cods[k]; });
        if (l.status === "lancado") tot.enviados++;
        else if (l.status === "conferido") tot.conferidos++;
        else tot.pendentes++;
      });
      return { cl: c, linhas: linhas, tot: tot };
    });
    return { semanas: semanas, blocos: blocos };
  }

  async function telaConsolidado(p) {
    if (p.get("ver") === "fad1") return telaConsolidadoFad1(p);
    var seg = D.segunda(p.get("semana") ? D.parse(p.get("semana")) : D.hoje());
    var filtro = p.get("clinica") || "";
    carregando("Consolidando a semana…");
    var dados = await dadosConsolidado(seg);
    var blocos = dados.blocos.filter(function (b) { return !filtro || b.cl.id === filtro; });
    var tt = tituloSemana(seg);

    var g = { infor: 0, vist: 0, n: 0, env: 0, conf: 0, pend: 0 };
    blocos.forEach(function (b) { g.infor += b.tot.infor; g.vist += b.tot.vist; g.n += b.tot.n; g.env += b.tot.enviados; g.conf += b.tot.conferidos; g.pend += b.tot.pendentes; });

    var html = cabecalho("Supervisor · FAD-07", "Consolidado da semana",
      "FAD-07 montado com a soma dos FAD-01 de cada agente: INFOR = imóveis informados, VIST = imóveis inspecionados.",
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnCsv">Baixar planilha (CSV)</button><button class="btn btn--ghost btn--sm" type="button" id="btnImp">Imprimir folha da unidade</button><button class="btn btn--solid btn--sm" type="button" id="btnForm">PEBA / Resumo FAD-07</button></div>');
    html += subAbasConsolidado("fad7", seg);
    html += '<div class="filtros">' + seletorHtml("selSemana", tt.t, tt.s) + filtroClinicasHtml(filtro) + "</div>";

    html += '<div class="kpis">' +
      '<div class="kpi"><small>Lançaram FAD-01</small><b>' + (g.env + g.conf) + "/" + g.n + "</b><span>agentes</span></div>" +
      '<div class="kpi"><small>Conferidos</small><b>' + g.conf + "</b><span>pelo supervisor</span></div>" +
      '<div class="kpi kpi--claro"><small>Sem FAD-01</small><b>' + g.pend + "</b><span>na semana</span></div>" +
      '<div class="kpi kpi--claro"><small>Total INFOR</small><b>' + fmtN(g.infor) + "</b><span>" + (blocos.length > 1 ? blocos.length + " unidades" : "unidade") + "</span></div>" +
      '<div class="kpi kpi--claro"><small>Total VIST</small><b>' + fmtN(g.vist) + "</b><span>" + (blocos.length > 1 ? blocos.length + " unidades" : "unidade") + "</span></div>" +
      "</div>";

    if (!blocos.length) html += '<div class="vazio-box">Nenhuma clínica vinculada ao seu usuário. Peça ao administrador para vincular.</div>';

    blocos.forEach(function (b) {
      var c = b.cl;
      var aConferir = b.linhas.filter(function (l) { return l.status === "lancado" && l.sem; });
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2><i class="' + corClinica(c) + '"></i>' + esc(c.nome) + "</h2>" +
        '<div class="acoes"><span class="small muted mono">CUS ' + esc(c.cus || "—") + " · Estrato " + esc(c.estrato || "—") + "</span>" +
        (aConferir.length ? '<button class="mini-btn" type="button" data-conferir="' + c.id + '">Conferir semana de ' + aConferir.length + " agente(s)</button>" : "") +
        "</div></div>";
      html += '<div class="tabela-wrap"><table class="tabela"><thead><tr><th class="col-fixa">Agente</th>' +
        DIAS.map(function (d) { return '<th class="n">' + esc(d.curto) + (d.n <= 5 ? " " + D.dm(D.soma(seg, d.n - 1)) : "") + "</th>"; }).join("") +
        '<th class="n">INFOR</th><th class="n">VIST</th><th class="n">FAD-01</th><th>Status</th></tr></thead><tbody>';
      if (!b.linhas.length) html += '<tr><td colspan="' + (DIAS.length + 5) + '" class="muted">Nenhum agente cadastrado nesta unidade.</td></tr>';
      b.linhas.forEach(function (l) {
        html += '<tr class="is-link" data-ag="' + l.ag.id + '"><td class="col-fixa"><b>' + esc(l.ag.nome) + '</b><span class="sub">' + esc(l.ag.matricula_exibicao || l.ag.matricula) + " · " + esc(l.ag.territorio || "—") + "</span></td>" +
          DIAS.map(function (d) {
            var x = l.soma.porDia[d.n];
            if (!x) return '<td class="n vazio">—</td>';
            var cods = [x.cod_1exp, x.cod_2exp].filter(function (v) { return v != null; }).map(codTxt);
            var tip = cods.length ? ' title="Códigos: ' + esc(cods.join(" / ")) + (x.outros ? " · " + esc(x.outros) : "") + '"' : (x.outros ? ' title="' + esc(x.outros) + '"' : "");
            return '<td class="n"' + tip + '><span class="iv">' + (x.infor || 0) + " <i>·</i> " + (x.vist || 0) + "</span>" + (cods.length ? '<span class="sub">' + esc(cods.join("/")) + "</span>" : "") + "</td>";
          }).join("") +
          '<td class="n"><b>' + fmtN(l.soma.infor) + '</b></td><td class="n"><b>' + fmtN(l.soma.vist) + "</b></td>" +
          '<td class="n">' + (l.nF1 || '<span class="vazio">0</span>') + "</td>" +
          "<td>" + badge(l.status) + "</td></tr>";
      });
      html += "</tbody><tfoot><tr><td class=\"col-fixa\">TOTAL DA UNIDADE</td>" +
        DIAS.map(function (d) { var x = b.tot.porDia[d.n]; return '<td class="n"><span class="iv">' + x.infor + " <i>·</i> " + x.vist + "</span></td>"; }).join("") +
        '<td class="n">' + fmtN(b.tot.infor) + '</td><td class="n">' + fmtN(b.tot.vist) + "</td><td colspan=\"2\" class=\"small\">" + (b.tot.enviados + b.tot.conferidos) + "/" + b.tot.n + " lançaram</td></tr></tfoot></table></div>";
      var cods = Object.keys(b.tot.cods).sort(function (a, z) { return a - z; });
      if (cods.length) {
        html += '<div class="just-resumo">' + cods.map(function (k) {
          var j = S.just.find(function (x) { return String(x.codigo) === k; });
          return "<span><b>" + codTxt(k) + "</b> " + esc(j ? j.descricao : "") + ": " + b.tot.cods[k] + " exp.</span>";
        }).join("") + "</div>";
      }
      html += "</section>";
    });

    if (blocos.length > 1) {
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2>Total geral · ' + blocos.length + " unidades</h2></div>" +
        '<div class="tabela-wrap"><table class="tabela"><thead><tr><th class="col-fixa">Unidade</th><th class="n">Agentes</th><th class="n">Lançaram</th><th class="n">Conferidos</th>' +
        DIAS.map(function (d) { return '<th class="n">' + esc(d.curto) + "</th>"; }).join("") +
        '<th class="n">INFOR</th><th class="n">VIST</th></tr></thead><tbody>' +
        blocos.map(function (b) {
          return '<tr><td class="col-fixa"><b>' + esc(b.cl.nome_curto) + '</b></td><td class="n">' + b.tot.n + '</td><td class="n">' + (b.tot.enviados + b.tot.conferidos) + '</td><td class="n">' + b.tot.conferidos + "</td>" +
            DIAS.map(function (d) { var x = b.tot.porDia[d.n]; return '<td class="n"><span class="iv">' + x.infor + " <i>·</i> " + x.vist + "</span></td>"; }).join("") +
            '<td class="n"><b>' + fmtN(b.tot.infor) + '</b></td><td class="n"><b>' + fmtN(b.tot.vist) + "</b></td></tr>";
        }).join("") +
        '<tr class="total-geral"><td class="col-fixa">TOTAL GERAL</td><td class="n">' + g.n + '</td><td class="n">' + (g.env + g.conf) + '</td><td class="n">' + g.conf + "</td>" +
        DIAS.map(function (d) {
          var i = 0, v = 0; blocos.forEach(function (b) { i += b.tot.porDia[d.n].infor; v += b.tot.porDia[d.n].vist; });
          return '<td class="n">' + i + " · " + v + "</td>";
        }).join("") +
        '<td class="n">' + fmtN(g.infor) + '</td><td class="n">' + fmtN(g.vist) + "</td></tr>" +
        "</tbody></table></div></section>";
    }
    html += '<p class="small muted">Nas colunas dos dias: <b class="mono">INFOR · VIST</b> (soma dos FAD-01; sábado e domingo em EXTRA). Toque em um agente para abrir os FAD-01 dele.</p>';

    $("#view").innerHTML = html;
    ligarSeletor("selSemana", seg, 7, D.segunda, function (nova) { ir("consolidado", { semana: D.iso(nova), clinica: filtro }); });
    $$("#filtroCl [data-cl]").forEach(function (b) { b.addEventListener("click", function () { ir("consolidado", { semana: D.iso(seg), clinica: b.dataset.cl }); }); });
    $$("tr[data-ag]").forEach(function (tr) { tr.addEventListener("click", function () { ir("fad1", { data: D.iso(seg), agente: tr.dataset.ag }); }); });
    $$("[data-conferir]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        var b = blocos.find(function (x) { return x.cl.id === btn.dataset.conferir; });
        var ids = b.linhas.filter(function (l) { return l.status === "lancado" && l.sem; }).map(function (l) { return l.sem.id; });
        if (!(await confirmar("Conferir semana", "<p>Marcar como <b>conferida</b> a semana de " + ids.length + " agente(s) da " + esc(b.cl.nome_curto) + "?</p><p class='small muted'>Depois de conferida, o agente não consegue mais alterar os FAD-01 dessa semana. Você continua podendo corrigir.</p>", "Conferir"))) return;
        try { await rpc("fad7_conferir", { p_ids: ids, p_conferir: true }); toast("Semana conferida.", "ok"); render(); }
        catch (e) { toast(traduz(e), "erro"); }
      });
    });
    $("#btnCsv").addEventListener("click", function () { csvFad7(seg, blocos); });
    $("#btnImp").addEventListener("click", function () { imprimirFad7(seg, blocos); });
    $("#btnForm").addEventListener("click", function () { abrirFormularios(seg, filtro); });
  }

  function textoCsv(linhas) {
    return "\ufeff" + linhas.map(function (l) {
      return l.map(function (v) { v = v == null ? "" : String(v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(";");
    }).join("\r\n");
  }
  function baixarCsv(nome, linhas) {
    var txt = textoCsv(linhas);
    var blob = new Blob([txt], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function csvFad7(seg, blocos) {
    var se = D.se(seg);
    var L = [["Semana (segunda)", "SE", "Unidade", "CUS", "Estrato", "Matrícula", "Agente", "Território", "Dia", "Data", "INFOR", "VIST", "Cód. 1º exp", "Cód. 2º exp", "Outros", "Status"]];
    blocos.forEach(function (b) {
      b.linhas.forEach(function (l) {
        if (!l.sem) { L.push([D.dma(seg), se.se, b.cl.nome, b.cl.cus, b.cl.estrato, l.ag.matricula_exibicao || l.ag.matricula, l.ag.nome, l.ag.territorio, "", "", "", "", "", "", "", "Sem FAD-01"]); return; }
        DIAS.forEach(function (d) {
          var x = l.soma.porDia[d.n]; if (!x) return;
          L.push([D.dma(seg), se.se, b.cl.nome, b.cl.cus, b.cl.estrato, l.ag.matricula_exibicao || l.ag.matricula, l.ag.nome, l.ag.territorio,
            d.longo, x.data ? D.dma(x.data) : "", x.infor, x.vist, codTxt(x.cod_1exp), codTxt(x.cod_2exp), x.outros || "", STATUS[l.status]]);
        });
      });
      L.push(["", "", b.cl.nome, "", "", "", "TOTAL DA UNIDADE", "", "", "", b.tot.infor, b.tot.vist, "", "", "", ""]);
    });
    baixarCsv("fad07-consolidado-" + D.iso(seg) + ".csv", L);
  }

  function lateralCodigos() {
    return '<div class="fp-lateral"><h4>CÓDIGO DE JUSTIFICATIVAS</h4><ol>' +
      S.just.map(function (j) { return "<li>" + pad2(j.codigo) + " - " + esc(j.descricao.toUpperCase()) + "</li>"; }).join("") +
      "</ol></div>";
  }
  function imprimir(html) {
    var area = $("#areaImpressao");
    area.innerHTML = html;
    document.body.classList.add("imprimindo");
    var fim = function () { document.body.classList.remove("imprimindo"); area.innerHTML = ""; window.removeEventListener("afterprint", fim); };
    window.addEventListener("afterprint", fim);
    setTimeout(function () { window.print(); }, 60);
  }

  function imprimirFad7(seg, blocos) {
    var se = D.se(seg);
    var html = "";
    blocos.forEach(function (b) {
      var c = b.cl;
      var linhas = b.linhas.length ? b.linhas : [];
      var paginas = [];
      for (var i = 0; i < Math.max(linhas.length, 1); i += 4) paginas.push(linhas.slice(i, i + 4));
      paginas.forEach(function (pg, idx) {
        var ultima = idx === paginas.length - 1;
        html += '<div class="fp-pag"><div class="fp-cab">' +
          "<div><small>Prefeitura da Cidade do Rio de Janeiro</small><b style=\"font-size:8.5pt\">SECRETARIA MUNICIPAL DE SAÚDE</b><small>FAD-07 · Resumo semanal</small></div>" +
          "<div><small>Semana</small><b>SE " + se.se + "</b><small>" + D.dm(seg) + " a " + D.dm(D.soma(seg, 4)) + "</small></div>" +
          "<div><small>CUS</small><b>" + esc(c.cus || "") + "</b></div>" +
          "<div><small>Estrato</small><b>" + esc(c.estrato || "") + "</b></div>" +
          "<div><small>Unidade de saúde</small><b>" + esc(c.nome.toUpperCase()) + "</b></div></div>" +
          '<div class="fp-corpo"><div>';
        pg.forEach(function (l) {
          html += '<div class="fp-ag"><div class="fp-ag__id"><div><small>Mat.</small><b>' + esc(l.ag.matricula_exibicao || l.ag.matricula) + "</b></div><div><small>Nome</small><b>" + esc(l.ag.nome.toUpperCase()) + "</b></div><div><small>Território</small><b>" + esc(l.ag.territorio || "") + "</b></div></div>" +
            "<table><thead><tr><th>Data</th><th>Dia</th><th>INFOR</th><th>VIST</th><th>Cód. 1º exp</th><th>Cód. 2º exp</th><th>Outros</th></tr></thead><tbody>";
          DIAS.forEach(function (d) {
            var x = l.soma.porDia[d.n] || {};
            html += "<tr" + (d.n === 6 ? ' style="font-weight:bold"' : "") + "><td>" + (d.n <= 5 ? D.dm(D.soma(seg, d.n - 1)) : "") + "</td><td>" + d.form + "</td><td>" + (x.infor != null ? x.infor : "") + "</td><td>" + (x.vist != null ? x.vist : "") + "</td><td>" + codTxt(x.cod_1exp) + "</td><td>" + codTxt(x.cod_2exp) + '</td><td class="l">' + esc(x.outros || "") + "</td></tr>";
          });
          html += '<tr class="fp-tot"><td colspan="2">TOTAL</td><td>' + l.soma.infor + "</td><td>" + l.soma.vist + '</td><td colspan="3" class="l">' + (l.status === "pendente" ? "SEM FAD-01" : esc(STATUS[l.status]).toUpperCase()) + "</td></tr></tbody></table></div>";
        });
        if (ultima) html += '<div class="fp-unid"><span>TOTAL DA UNIDADE</span><span>INFOR ' + b.tot.infor + " &nbsp;·&nbsp; VIST " + b.tot.vist + "</span></div>";
        html += "</div><div>" + lateralCodigos() +
          '<div class="fp-assin" style="margin-top:14mm">ASSINATURA E MATRÍCULA DO SUPERVISOR</div><div class="fp-data">DATA: ____/____/________</div>' +
          '<p class="fp-rod">Gerado pelo sistema Complexo Urucânia em ' + esc(new Date().toLocaleString("pt-BR")) + " · pág. " + (idx + 1) + "/" + paginas.length + "</p></div></div></div>";
      });
    });
    imprimir(html);
  }

  /* ================================================================
     FORMULÁRIOS OFICIAIS PREENCHIDOS (PEBA e FAD-07 resumo semanal)
     O PDF em branco de assets/docs recebe os totais da semana.
     ================================================================ */
  var NOMES_FORM = { resumo: "FAD-07 · Resumo semanal", peba: "PEBA · Controle semanal" };
  var BAIRROS = { "148": "148 Paciência", "149": "149 Santa Cruz" };

  function unicos(lista) {
    var v = [];
    lista.forEach(function (x) { x = x == null ? "" : String(x).trim(); if (x && v.indexOf(x) < 0) v.push(x); });
    return v;
  }
  function diaDaSemana(dataIso, seg) {
    var dif = Math.round((D.parse(dataIso) - seg) / 86400000);
    return dif >= 0 && dif < 5 ? dif + 1 : 6; // sábado e domingo = EXTRA
  }
  function somaForm(lista) {
    var s = somaFad1(lista);
    s.larv_qtd = 0;
    lista.forEach(function (l) { if (l.trat_quantidade) s.larv_qtd += Number(l.trat_quantidade); });
    return s;
  }
  async function regsSemana(filtro, seg) {
    var qb = sb.from("fad1_lancamentos").select("*").gte("data", D.iso(seg)).lte("data", D.iso(D.soma(seg, 6))).order("data").order("created_at");
    if (filtro.agente) qb = qb.eq("agente_id", filtro.agente);
    if (filtro.clinica) qb = qb.eq("clinica_id", filtro.clinica);
    return q(qb);
  }

  async function dadosSemana(filtro, seg) {
    var ini = D.iso(seg), fim = D.iso(D.soma(seg, 6));
    var qs = sb.from("semana_dados").select("*").eq("semana_inicio", ini);
    var qe = sb.from("expediente_dias").select("*").gte("data", ini).lte("data", fim);
    if (filtro.agente) { qs = qs.eq("agente_id", filtro.agente); qe = qe.eq("agente_id", filtro.agente); }
    if (filtro.clinica) { qs = qs.eq("clinica_id", filtro.clinica); qe = qe.eq("clinica_id", filtro.clinica); }
    var r = await Promise.all([regsSemana(filtro, seg), q(qs), q(qe)]);
    return { regs: r[0] || [], sd: r[1] || [], exp: r[2] || [] };
  }

  // Cabeçalho da semana de um agente: vem de "Dados da semana"; semanas antigas sem esse cadastro usam o que estava no FAD-01.
  function cabSemanaAgente(regsAg, sd) {
    function col(k) { return unicos(regsAg.map(function (r) { return r[k]; })); }
    if (sd) return {
      acoes: sd.acoes || [], tp_pve: sd.tp_pve, codigo_pe: sd.codigo_pe, visita_pe: sd.visita_pe, mes_ovt: mesCalendario(sd),
      acao_principal: sd.acao_principal, acao_apoio: sd.acao_apoio, nome_evento: sd.nome_evento, qt: num(sd.qt_notificacoes)
    };
    return {
      acoes: col("acao"), tp_pve: col("tp_pve").join(", "), codigo_pe: col("codigo_pe").join(", "), visita_pe: col("visita_pe").join(", "),
      mes_ovt: col("mes_ovt").join(", "), acao_principal: col("acao_principal").join(", "), acao_apoio: col("acao_apoio").join(", "),
      nome_evento: col("nome_evento").join(", "), qt: regsAg.reduce(function (a, r) { return a + num(r.qt_notificacoes); }, 0)
    };
  }

  // Expediente: índice 0 = segunda … 6 = domingo; soma quando é a folha da clínica.
  // comNome: folha da unidade (vários agentes) — a descrição do Outros sai com o primeiro nome do agente
  function expedienteSemana(exp, seg, comNome) {
    var dias = [null, null, null, null, null, null, null], tot = null;
    (exp || []).slice().sort(function (a, b) {
      var na = comNome ? ((agente(a.agente_id) || {}).nome || "") : "", nb = comNome ? ((agente(b.agente_id) || {}).nome || "") : "";
      return na.localeCompare(nb, "pt-BR");
    }).forEach(function (e) {
      var i = Math.round((D.parse(e.data) - seg) / 86400000);
      if (i < 0 || i > 6) return;
      var d = dias[i] || (dias[i] = { prog: 0, trab: 0, outros: 0, obs: [] });
      tot = tot || { prog: 0, trab: 0, outros: 0 };
      [["prog", "programado"], ["trab", "trabalhado"], ["outros", "outros"]].forEach(function (k) {
        var x = e[k[1]] == null ? 0 : Number(e[k[1]]);
        d[k[0]] += x; tot[k[0]] += x;
      });
      var obs = linhasObsOutros(e);
      if (obs.length && comNome) {
        var nome = ((agente(e.agente_id) || {}).nome || "").split(" ")[0];
        if (nome) obs = obs.map(function (t) { return nome + ": " + t; });
      }
      d.obs = d.obs.concat(obs);
    });
    return { dias: dias, total: tot };
  }

  // Monta os dados de uma folha. o = { ag, cl, sd, exp }: com ag é a folha do agente; sem ag, a soma da clínica.
  function contarValores(regs, k) {
    var n = {};
    regs.forEach(function (r) { var v = r[k]; if (v != null && v !== "") n[v] = (n[v] || 0) + 1; });
    return Object.keys(n).map(function (v) { return { v: v, n: n[v] }; })
      .sort(function (a, b) { return b.n - a.n || a.v.localeCompare(b.v, "pt-BR", { numeric: true }); });
  }
  // Antes de imprimir: a data que vai no campo "Data" de cada folha e, se a folha tiver mais de uma,
  // qual sublocalidade e qual quarteirão saem no cabeçalho (o formulário só tem lugar para um).
  function perguntarImpressao(itens) {
    if (!itens.length) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var ok = false;
      var sel = function (id, ops) {
        return '<select class="sel" id="' + id + '">' + ops.map(function (x) {
          return '<option value="' + esc(x.v) + '">' + esc(x.v) + " (" + x.n + (x.n > 1 ? " lançamentos" : " lançamento") + ")</option>";
        }).join("") + "</select>";
      };
      var varios = itens.length > 1;
      abrirModal("Antes de imprimir",
        '<p class="small muted">Escolha a <b>data que vai sair no campo Data</b>' + (varios ? " de cada folha" : "") + ". Em branco, o campo sai vazio." +
        (itens.some(function (it) { var c = it.folha.cab; return c.opcoesLocal.length > 1 || c.opcoesQuart.length > 1; }) ?
          " Onde houver mais de uma sublocalidade ou quarteirão, escolha qual vai no cabeçalho (os totais continuam com todos os lançamentos)." : "") + "</p>" +
        (varios ? '<label class="campo" style="margin-top:10px"><span>Mesma data em todas as folhas</span><input class="inp" type="date" id="imDataTodas"></label>' : "") +
        itens.map(function (it, i) {
          var c = it.folha.cab;
          return '<fieldset class="escolha-local"><legend>' + esc(it.titulo) + '</legend><div class="grade-campos">' +
            '<label class="campo"><span>Data</span><input class="inp" type="date" id="imData' + i + '" value="' + esc(it.folha.dataAcaoIso || "") + '"></label>' +
            (c.opcoesQuart.length > 1 ? '<label class="campo"><span>Nº do quarteirão</span>' + sel("elQ" + i, c.opcoesQuart) + "</label>" : "") +
            (c.opcoesLocal.length > 1 ? '<label class="campo"><span>Sublocalidade</span>' + sel("elL" + i, c.opcoesLocal) + "</label>" : "") +
            "</div></fieldset>";
        }).join(""),
        [{ txt: "Cancelar" }, {
          txt: "Imprimir", classe: "btn--solid", acao: function () {
            itens.forEach(function (it, i) {
              var c = it.folha.cab, eq = $("#elQ" + i), el = $("#elL" + i), d = $("#imData" + i).value;
              it.folha.dataAcao = d ? D.dma(d) : "";
              if (eq) {
                c.quarteirao = eq.value;
                c.concluido = Object.prototype.hasOwnProperty.call(c.concPorQuart, eq.value) ? c.concPorQuart[eq.value] : null;
              }
              if (el) c.subloc = el.value;
              else if (eq && c.quartLocal[eq.value]) c.subloc = c.quartLocal[eq.value];
            });
            ok = true;
          }
        }]);
      if (varios) $("#imDataTodas").addEventListener("input", function () {
        var v = this.value;
        itens.forEach(function (it, i) { $("#imData" + i).value = v; });
      });
      // trocar o quarteirão já acerta a sublocalidade dele
      itens.forEach(function (it, i) {
        var eq = $("#elQ" + i), el = $("#elL" + i), m = it.folha.cab.quartLocal;
        if (!eq || !el) return;
        var acertar = function () { if (m[eq.value]) el.value = m[eq.value]; };
        eq.addEventListener("change", acertar); acertar();
      });
      modal.addEventListener("close", function f() { modal.removeEventListener("close", f); resolve(ok); });
    });
  }
  function montarFolha(regs, seg, o) {
    var se = D.se(seg), cl = o.cl || null, ag = o.ag || null;
    function col(k) { return unicos(regs.map(function (r) { return r[k]; })); }
    var sdLista = o.sd || [];
    var ids = unicos(regs.map(function (r) { return r.agente_id; }).concat(sdLista.map(function (x) { return x.agente_id; })));
    if (ag && ids.indexOf(ag.id) < 0) ids.push(ag.id);
    var cabs = ids.map(function (id) {
      return cabSemanaAgente(regs.filter(function (r) { return r.agente_id === id; }), sdLista.find(function (x) { return x.agente_id === id; }));
    });
    function juntar(k) { return unicos(cabs.map(function (c) { return c[k]; })).join(", "); }

    // quarteirão concluído se algum FAD-01 dele marcou "Sim"
    var marcados = {}, concluidos = {};
    regs.forEach(function (r) {
      if (!r.quarteirao || r.concluido == null) return;
      marcados[r.quarteirao] = true;
      if (r.concluido === true) concluidos[r.quarteirao] = true;
    });
    var nMarc = Object.keys(marcados).length, nConc = Object.keys(concluidos).length;
    var concluido = !nMarc ? null : nConc === nMarc ? true : nConc === 0 ? false : null;

    var lv = {}, ordem = [];
    regs.forEach(function (r) {
      if (!r.trat_quantidade && !r.trat_qtd_deposito) return;
      var tipo = (r.trat_tipo || "Larvicida").trim(), un = (r.trat_unidade || "").trim(), k = tipo + "|" + un;
      if (!lv[k]) { lv[k] = { tipo: tipo, unidade: un, qtd: 0, dep: 0 }; ordem.push(k); }
      lv[k].qtd += Number(r.trat_quantidade || 0);
      lv[k].dep += num(r.trat_qtd_deposito);
    });
    var larvicidas = ordem.map(function (k) { return lv[k]; }).sort(function (a, b) { return b.qtd - a.qtd; });

    var dias = DIAS.map(function (d) {
      var lista = regs.filter(function (r) { return diaDaSemana(r.data, seg) === d.n; });
      return {
        rotulo: d.n <= 5 ? d.form + " " + D.dm(D.soma(seg, d.n - 1)) : "EXTRA",
        s: lista.length ? somaForm(lista) : null,
        quartConcl: unicos(lista.filter(function (r) { return r.concluido === true; }).map(function (r) { return r.quarteirao; })).join("; ")
      };
    });

    var cus = col("cus"); if (!cus.length && cl && cl.cus) cus = [cl.cus];
    var est = col("estrato"); if (!est.length && cl && cl.estrato) est = [cl.estrato];
    var quarts = col("quarteirao");
    var princ = unicos(cabs.map(function (c) { return c.acao_principal; })), apoio = unicos(cabs.map(function (c) { return c.acao_apoio; }));
    // FAD-07 semanal sai sempre como Rotina de tratamento, mesmo com produção de SVS, ovitrampa, PVE etc. (a produção entra na soma);
    // nos FAD-07 de cada trabalho, marca o tipo do trabalho.
    var semanal = !o.trabalho || o.trabalho === "semana";
    var acoes = {};
    if (semanal) acoes.RT = true;
    else regs.forEach(function (r) { if (r.acao) acoes[r.acao] = true; });
    var qtNotif = cabs.reduce(function (a, c) { return a + (c.qt || 0); }, 0);
    var semanas = col("semana");
    var mat = ag ? (ag.matricula_exibicao || ag.matricula || "") : "";

    return {
      cab: {
        ra: "19",
        bairro: col("bairro").map(function (b) { return BAIRROS[b] || b; }).join(" / "),
        subloc: col("localidade").join(" / "),
        unidade: cl ? (cus[0] ? cus[0] + " – " : "") + cl.nome : "",
        cus: cus.join("/"), estrato: est.join("/"),
        territorio: ag ? (ag.territorio || col("territorio").join("/")) : "",
        ciclo: col("ciclo").join("/"),
        semana: semanas.length ? semanas.join("/") : String(se.se),
        semanaTxt: "SE " + se.se + " · " + D.dm(seg) + " a " + D.dm(D.soma(seg, 6)),
        acoes: acoes,
        quarteirao: quarts.length <= 3 ? quarts.join(", ") : quarts.length + " quarteirões",
        concluido: concluido,
        tpPve: juntar("tp_pve"), codigo: unicos(cabs.map(function (c) { return c.codigo_pe; }).concat(semanal ? [] : regs.map(function (r) { return r.paleta; }))).join(", "), visita: juntar("visita_pe"), mes: juntar("mes_ovt") || (!semanal && regs.some(function (r) { return r.acao === "OVT"; }) ? mesDaSemana(seg) : ""), qtNotif: qtNotif ? String(qtNotif) : "",
        tpAcao: unicos(princ.concat(apoio)).join(", "), principal: princ.length > 0, apoio: apoio.length > 0,
        nomeEvento: juntar("nome_evento") || (o.trabalho === "svs" ? "SVS na Rua" : o.trabalho === "rta" ? eventoCurto(regs) : ""),
        // o formulário só tem lugar para uma sublocalidade e um quarteirão: se houver mais de um, pergunta qual imprimir
        opcoesLocal: contarValores(regs, "localidade"), opcoesQuart: contarValores(regs, "quarteirao"),
        quartLocal: (function () { var m = {}; regs.forEach(function (r) { if (r.quarteirao && r.localidade && !m[r.quarteirao]) m[r.quarteirao] = r.localidade; }); return m; })(),
        concPorQuart: (function () { var m = {}; Object.keys(marcados).forEach(function (k) { m[k] = !!concluidos[k]; }); return m; })(),
        amostras: "", // "Número de amostras" não é preenchido
        nomePeba: ag ? ag.nome + (mat ? " · Mat. " + mat : "") : (cl ? cl.nome_curto + " · todos os agentes" : "")
      },
      tot: somaForm(regs),
      expediente: expedienteSemana(!o.trabalho || o.trabalho === "semana" ? expedienteComOvt(o.exp, regs) : o.exp, seg, !o.ag),
      larvicidas: larvicidas,
      dias: dias,
      quartConclTotal: nConc ? (nConc === 1 ? "1 quarteirão" : nConc + " quarteirões") : "",
      // data no rodapé do FAD-07: nos trabalhos (SVS, PVE, ovitrampa) é a data da ação; no semanal fica em branco
      dataAcao: o.trabalho && o.trabalho !== "semana" ? datasDaAcao(regs) : "",
      dataAcaoIso: o.trabalho && o.trabalho !== "semana" ? (unicos(regs.map(function (r) { return r.data; }).filter(Boolean)).sort().pop() || "") : "",
      responsavel: ag
        ? { nome: String(ag.nome || "").toUpperCase(), matricula: mat, funcao: "agente" }
        : { nome: String(S.perfil.nome || "").toUpperCase(), matricula: S.perfil.matricula_exibicao || S.perfil.matricula || "", funcao: isGestor() ? "supervisor" : "agente" }
    };
  }

  // "10/12/2026" · "09 e 11/12/2026" · "28/11 e 02/12/2026"
  function datasDaAcao(regs) {
    var ds = unicos(regs.map(function (r) { return r.data; }).filter(Boolean)).sort();
    if (!ds.length) return "";
    if (ds.length === 1) return D.dma(ds[0]);
    var mesmoMes = ds.every(function (d) { return d.slice(0, 7) === ds[0].slice(0, 7); });
    var mesmoAno = ds.every(function (d) { return d.slice(0, 4) === ds[0].slice(0, 4); });
    var partes = ds.map(function (d) { return mesmoMes ? d.slice(8, 10) : d.slice(8, 10) + "/" + d.slice(5, 7) + (mesmoAno ? "" : "/" + d.slice(0, 4)); });
    var txt = partes.length === 2 ? partes.join(" e ") : partes.slice(0, -1).join(", ") + " e " + partes[partes.length - 1];
    return txt + (mesmoMes ? ds[0].slice(4, 7).replace("-", "/") + "/" + ds[0].slice(0, 4) : mesmoAno ? "/" + ds[0].slice(0, 4) : "");
  }
  // No dia de ovitrampa o expediente é Programado 1,0 · Trabalhado 1,0 · Outros 0,0 (vale para o FAD-07 semanal e o PEBA).
  function expedienteComOvt(exp, regs) {
    var ovt = {};
    regs.forEach(function (r) { if (r.acao === "OVT" && r.data) ovt[r.agente_id + "|" + r.data] = { agente_id: r.agente_id, data: r.data }; });
    var lista = (exp || []).map(function (e) {
      var k = e.agente_id + "|" + e.data;
      if (!ovt[k]) return e;
      var x = ovt[k]; delete ovt[k];
      return Object.assign({}, e, EXP_OVT, { outros_dividido: false, outros_obs1: null, outros_obs2: null });
    });
    Object.keys(ovt).forEach(function (k) { lista.push(Object.assign({}, ovt[k], EXP_OVT)); });
    return lista;
  }
  // FAD-07 da ovitrampa: uma folha para cada armadilha, só com os dados dela; expediente 1,0 · 1,0 · 0,0 no dia da ação
  // linha do FAD-01 (Boletim diário) de uma visita de ovitrampa
  var TIPO_LETRA = { Res: "R", Com: "C", TB: "TB", Out: "O" };
  function linhaBoletimOvt(r, ov) {
    var tipo = TIPO_LETRA[r.ovt_tipo_imovel] || (num(r.res_residencia) ? "R" : num(r.res_comercio) ? "C" : num(r.res_tb) ? "TB" : num(r.res_outros) ? "O" : "");
    var sit = num(r.pend_recusado) ? "R" : num(r.pend_fechado) ? "F" : num(r.pend_abandonado) ? "AB" : num(r.pend_vazio) ? "V" : tipo ? "–" : "";
    return {
      logradouro: ov && ov.logradouro ? ov.logradouro : "",
      numero: r.ovt_imovel_num || (ov && ov.numero && ov.numero !== "0" ? ov.numero : ""),
      tipo: tipo, situacao: sit
    };
  }
  // pacote de impressão da ovitrampa: folhas (FAD-07 + FAD-01 por armadilha) e o Monitoramento (só retiradas, por agente)
  // pacote de impressão da ovitrampa, por agente: um FAD-07 por armadilha e um Boletim diário com todas as visitas;
  // no fim, um Monitoramento por Ovitrampa para cada endereço (só retiradas)
  var BOL_LINHAS_MAX = 14;
  async function pacoteOvitrampa(regs, seg, o) {
    var ovt = regs.filter(function (r) { return r.acao === "OVT"; });
    var ids = unicos(ovt.map(function (r) { return r.ovitrampa_id; })), cad = {};
    if (ids.length) (await q(sb.from("ovitrampas").select("id,codigo,logradouro,numero").in("id", ids)) || []).forEach(function (x) { cad[x.id] = x; });
    var ordenar = function (a, b) {
      return String(a.data).localeCompare(String(b.data)) || String(a.paleta || "").localeCompare(String(b.paleta || ""), "pt-BR", { numeric: true });
    };
    var agDe = function (aid) { return (o.ag && o.ag.id === aid) ? o.ag : (agente(aid) || { id: aid, nome: "Agente sem cadastro", matricula: "" }); };
    var aids = unicos(ovt.map(function (r) { return r.agente_id; })).sort(function (a, b) { return agDe(a).nome.localeCompare(agDe(b).nome, "pt-BR"); });
    var blocos = aids.map(function (aid) {
      var ag = agDe(aid), deste = ovt.filter(function (r) { return r.agente_id === aid; }).sort(ordenar), boletins = [];
      for (var i = 0; i < deste.length; i += BOL_LINHAS_MAX) {
        var parte = deste.slice(i, i + BOL_LINHAS_MAX);
        var fb = montarFolha(parte, seg, { ag: ag, cl: o.cl, sd: [], exp: [], trabalho: "OVT" });
        fb.boletim = { linhas: parte.map(function (r) { return linhaBoletimOvt(r, cad[r.ovitrampa_id]); }), mes: mesDaSemana(seg).slice(0, 3) };
        boletins.push(fb);
      }
      return { ag: ag, fad07: folhasOvitrampa(deste, seg, { ag: ag, cl: o.cl }), boletins: boletins };
    });
    // monitoramento: um formulário para cada endereço (paleta)
    var porEnd = {}, ordem = [];
    ovt.filter(function (r) { return r.procedimento === "retirada"; }).sort(ordenar).forEach(function (r) {
      var ag = agDe(r.agente_id), mat = ag.matricula_exibicao || ag.matricula || "";
      var k = r.agente_id + "|" + (normPaleta(r.paleta) || r.id);
      if (!porEnd[k]) {
        var ci = CAL.info(r.ovt_colocacao || r.ovt_retirada || r.data); // ciclo OVT = nº do mês no calendário epidemiológico
        porEnd[k] = { agente: (mat ? mat + " / " : "") + ag.nome, nome: ag.nome, ciclo: ci.ovtNum + "/" + ci.ano, linhas: [] }; ordem.push(k);
      }
      porEnd[k].linhas.push({
        codigo: r.paleta || "", ra: r.ra || "19", bairro: r.bairro || "", subloc: r.localidade || "", estrato: r.estrato || "", cus: r.cus || "",
        territorio: r.territorio || "", colocacao: r.ovt_colocacao ? D.dma(r.ovt_colocacao) : "", status: r.ovt_status || "",
        problCol: r.ovt_probl_colocacao || "", imovel: r.ovt_imovel_num || "", tipo: r.ovt_tipo_imovel || "", morador: r.morador || "",
        retirada: D.dma(r.ovt_retirada || r.data), problRet: r.ovt_probl_retirada || ""
      });
    });
    var monitoramento = ordem.map(function (k) { return porEnd[k]; })
      .sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); }); // mesma ordem dos FAD-07 (data e paleta)
    return { blocos: blocos, monitoramento: monitoramento };
  }
  function itensOvitrampa(pacote) {
    var it = [];
    pacote.blocos.forEach(function (b) {
      b.fad07.forEach(function (f) { it.push({ titulo: "FAD-07 · ovitrampa " + (f.cab.codigo || "") + " · " + b.ag.nome, folha: f }); });
      b.boletins.forEach(function (f, i) { it.push({ titulo: "Boletim diário · " + b.ag.nome + (b.boletins.length > 1 ? " · parte " + (i + 1) : ""), folha: f }); });
    });
    return it;
  }
  async function baixarOvitrampa(pacote, nome) {
    if (!window.Formularios || !window.Formularios.gerarOvitrampa) throw new Error("O gerador de formulários não carregou. Recarregue a página.");
    if (!(await perguntarImpressao(itensOvitrampa(pacote)))) return;
    var res = await window.Formularios.gerarOvitrampa(pacote, { titulo: nome });
    if (urlPdf) URL.revokeObjectURL(urlPdf);
    urlPdf = URL.createObjectURL(new Blob([res.bytes], { type: "application/pdf" }));
    var nf = pacote.blocos.reduce(function (a, b) { return a + b.fad07.length; }, 0), nm = pacote.monitoramento.length;
    abrirModal("PDF pronto",
      "<p><b>Ovitrampa</b> · " + nf + (nf > 1 ? " ovitrampas" : " ovitrampa") + " · " + res.paginas + " páginas</p>" +
      '<p class="small muted" style="margin-top:6px">Na ordem: um FAD-07 para cada ovitrampa (frente e verso) e o Boletim diário com todas as visitas, com o Resumo do trabalho de campo no verso. ' +
      (nm ? "Por último, " + (nm > 1 ? nm + " Monitoramentos por Ovitrampa, um para cada endereço, com uma página em branco entre eles, para cada um sair sozinho na folha ao imprimir frente e verso." :
        "o Monitoramento por Ovitrampa, sozinho na folha.") :
        "O <b>Monitoramento por Ovitrampa</b> não saiu porque não há retirada nesta semana.") +
      " Mande imprimir em A4, tamanho real (100%), frente e verso.</p>" +
      '<div class="pdf-pronto"><a class="btn btn--solid" href="' + urlPdf + '" target="_blank" rel="noopener">Abrir PDF</a>' +
      '<a class="btn btn--ghost" href="' + urlPdf + '" download="' + esc(nome) + '.pdf">Baixar</a></div>',
      [{ txt: "Fechar" }]);
  }
  function folhasOvitrampa(regs, seg, o) {
    var grupos = {}, ordem = [];
    regs.filter(function (r) { return r.acao === "OVT"; }).sort(function (a, b) {
      return String(a.data).localeCompare(String(b.data)) || String(a.paleta || "").localeCompare(String(b.paleta || ""), "pt-BR", { numeric: true });
    }).forEach(function (r) {
      var k = r.agente_id + "|" + (normPaleta(r.paleta) || r.id);
      if (!grupos[k]) { grupos[k] = []; ordem.push(k); }
      grupos[k].push(r);
    });
    return ordem.map(function (k) {
      var g = grupos[k], aid = g[0].agente_id;
      var ag = (o.ag && o.ag.id === aid) ? o.ag : (agente(aid) || { id: aid, nome: "Agente sem cadastro", matricula: "" });
      var exp = unicos(g.map(function (r) { return r.data; })).map(function (d) { return Object.assign({ agente_id: aid, data: d }, EXP_OVT); });
      return montarFolha(g, seg, { ag: ag, cl: o.cl, sd: [], exp: exp, trabalho: "OVT" });
    });
  }

  // relatórios: semana inteira (FAD-07 semanal) ou só um tipo de trabalho
  var TRABALHOS = {
    semana: { nome: "Semana inteira", arq: "", f: null },
    svs: { nome: "SVS na Rua", arq: "SVS", f: function (r) { return tipoDoLanc(r) === "svs"; } },
    rta: { nome: "Relatório técnico", arq: "Relatorio", f: function (r) { return tipoDoLanc(r) === "rta"; } },
    PVE: { nome: "PVE", arq: "PVE", f: function (r) { return r.acao === "PVE" || r.acao_tipo === "pve"; } },
    OVT: { nome: "Ovitrampa (armadilha)", arq: "Ovitrampa", f: function (r) { return r.acao === "OVT"; } }
  };
  function opcoesTrabalho() {
    return Object.keys(TRABALHOS).map(function (k) { return '<option value="' + k + '">' + esc(TRABALHOS[k].nome) + "</option>"; }).join("");
  }
  // aplica o filtro: só os lançamentos do trabalho; o expediente (absenteísmo) só entra na semana inteira
  function filtrarTrabalho(ds, trab) {
    var t = TRABALHOS[trab] || TRABALHOS.semana;
    if (!t.f) return ds;
    var regs = ds.regs.filter(t.f), exp = [];
    // relatório técnico: o verso do FAD-07 leva o expediente dos dias de atendimento
    if (trab === "rta") { var dias = regs.map(function (r) { return r.data; }); exp = (ds.exp || []).filter(function (e) { return dias.indexOf(e.data) >= 0; }); }
    return { regs: regs, sd: ds.sd, exp: exp, trabalho: trab };
  }
  function nomeArquivo(tipo, seg, quem, trab) {
    var se = D.se(seg), t = TRABALHOS[trab] || TRABALHOS.semana;
    var base = (tipo === "peba" ? "PEBA controle semanal" : tipo === "ovitrampa" ? "Ovitrampa FAD-07 FAD-01 monitoramento" : "FAD-07 resumo semanal") + (t.arq && tipo !== "ovitrampa" ? " " + t.arq : "") + " SE" + pad2(se.se) + "-" + se.ano + " " + (quem || "");
    return base.replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim();
  }

  // modelos em branco dos formulários: link temporário da área protegida (bucket "documentos")
  if (window.Formularios) window.Formularios.resolverUrl = async function (nome) {
    var r = await sb.storage.from("documentos").createSignedUrl(nome, 120);
    if (r.error || !r.data) throw new Error("Não foi possível abrir o formulário em branco. Entre de novo no sistema.");
    return r.data.signedUrl;
  };
  var urlPdf = null;
  async function baixarFormulario(tipo, folhas, nome, trab) {
    if (!window.Formularios) throw new Error("O gerador de formulários não carregou. Recarregue a página.");
    var bytes = await window.Formularios.gerar(tipo, folhas, { titulo: nome });
    if (urlPdf) URL.revokeObjectURL(urlPdf);
    urlPdf = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    var nf = folhas.length;
    abrirModal("PDF pronto",
      "<p><b>" + esc(NOMES_FORM[tipo]) + "</b>" + (trab && trab !== "semana" ? " · " + esc(TRABALHOS[trab].nome) : "") + " · " + nf + (nf > 1 ? " folhas" : " folha") + "</p>" +
      '<p class="small muted" style="margin-top:6px">Abra o PDF e mande imprimir em A4, tamanho real (100%).' +
      (trab === "OVT" && tipo === "resumo" ? " Sai um FAD-07 para cada ovitrampa, só com os dados dela; no absenteísmo (página 2), o dia da ação sai com Programado 1,0 · Trabalhado 1,0 · Outros 0,0." :
       trab === "rta" ? " Só entram os relatórios técnicos; no absenteísmo (página 2) sai o expediente dos dias de atendimento." :
       trab && trab !== "semana" ? " Só entram os lançamentos de " + esc(TRABALHOS[trab].nome) + "; o absenteísmo sai só na semana inteira." :
       tipo === "resumo" ? " Na página 2 sai o absenteísmo (programado, trabalhado, outros e total); laboratório e larvicida ficam para preencher à mão." : " No absenteísmo saem programado, trabalhado, outros e total; as outras colunas ficam para preencher à mão.") + "</p>" +
      '<div class="pdf-pronto"><a class="btn btn--solid" href="' + urlPdf + '" target="_blank" rel="noopener">Abrir PDF</a>' +
      '<a class="btn btn--ghost" href="' + urlPdf + '" download="' + esc(nome) + '.pdf">Baixar</a></div>',
      [{ txt: "Fechar" }]);
  }

  function abrirFormularios(seg, clAtual) {
    var cls = clinicasGestao();
    if (!cls.length) { toast("Nenhuma clínica vinculada ao seu usuário.", "erro"); return; }
    var cid = clAtual && cls.some(function (c) { return c.id === clAtual; }) ? clAtual : cls[0].id;
    abrirModal("Formulários para imprimir",
      '<p class="small muted">SE ' + D.se(seg).se + " · " + D.dm(seg) + " a " + D.dm(D.soma(seg, 6)) + ". O sistema soma os FAD-01 da semana e escreve os totais no formulário oficial.</p>" +
      '<label class="campo"><span>Formulário</span><select class="sel" id="fmTipo"><option value="resumo">FAD-07 · Resumo semanal</option><option value="peba">PEBA · Controle semanal</option></select></label>' +
      '<label class="campo"><span>Trabalho</span><select class="sel" id="fmTrab">' + opcoesTrabalho() + "</select></label>" +
      '<label class="campo"><span>Clínica</span><select class="sel" id="fmCl">' + cls.map(function (c) { return '<option value="' + c.id + '"' + (c.id === cid ? " selected" : "") + ">" + esc(c.nome) + "</option>"; }).join("") + "</select></label>" +
      '<label class="campo" id="fmEscCampo"><span>Folhas</span><select class="sel" id="fmEsc"><option value="clinica">Uma folha com a soma da clínica</option><option value="cada">Uma folha para cada agente</option></select></label>' +
      '<p class="small muted" id="fmOvtNota" hidden>Ovitrampa: um FAD-07 para cada armadilha, o Boletim diário de cada agente com todas as visitas e, no fim, um Monitoramento por Ovitrampa para cada endereço com retirada.</p>',
      [{ txt: "Cancelar" }, {
        txt: "Gerar PDF", classe: "btn--solid", ocupado: "Gerando…", acao: async function () {
          var tipo = $("#fmTipo").value, c = clinica($("#fmCl").value), modo = $("#fmEsc").value, trab = $("#fmTrab").value;
          var ds = filtrarTrabalho(await dadosSemana({ clinica: c.id }, seg), trab);
          if (!ds.regs.length && !ds.exp.length) { toast(trab === "semana" ? "Nada lançado da " + c.nome_curto + " nesta semana." : "Nenhum lançamento de " + TRABALHOS[trab].nome + " da " + c.nome_curto + " nesta semana.", "erro"); return false; }
          if (trab === "OVT" && tipo === "resumo") {
            await baixarOvitrampa(await pacoteOvitrampa(ds.regs, seg, { cl: c }), nomeArquivo("ovitrampa", seg, c.nome_curto, trab));
            return false;
          }
          var folhas;
          if (modo === "cada") {
            var ids = unicos(ds.regs.map(function (r) { return r.agente_id; }).concat(ds.exp.map(function (e) { return e.agente_id; })));
            folhas = ids.map(function (id) {
              return { ag: agente(id) || { id: id, nome: "Agente sem cadastro", matricula: "" }, id: id };
            }).sort(function (a, b) { return a.ag.nome.localeCompare(b.ag.nome, "pt-BR"); })
              .map(function (x) {
                function deste(r) { return r.agente_id === x.id; }
                return montarFolha(ds.regs.filter(deste), seg, { ag: x.ag, cl: c, sd: ds.sd.filter(deste), exp: ds.exp.filter(deste), trabalho: trab });
              });
          } else folhas = [montarFolha(ds.regs, seg, { cl: c, sd: ds.sd, exp: ds.exp, trabalho: trab })];
          if (tipo === "resumo" && !(await perguntarImpressao(folhas.map(function (f) {
            return { titulo: "FAD-07 · " + (modo === "cada" && f.responsavel ? f.responsavel.nome : c.nome_curto + " (soma da clínica)"), folha: f };
          })))) return false;
          await baixarFormulario(tipo, folhas, nomeArquivo(tipo, seg, c.nome_curto + (trab === "OVT" && tipo === "resumo" ? "" : modo === "cada" ? " por agente" : ""), trab), trab);
          return false;
        }
      }]);
    function ajustarFolhas() {
      var porOvt = $("#fmTrab").value === "OVT" && $("#fmTipo").value === "resumo";
      $("#fmEscCampo").hidden = porOvt; $("#fmOvtNota").hidden = !porOvt;
    }
    $("#fmTrab").addEventListener("change", ajustarFolhas);
    $("#fmTipo").addEventListener("change", ajustarFolhas);
  }

  /* ================================================================
     CONSOLIDADOS DO FAD-01 (semana) E DO SVS NA RUA (ação)
     ================================================================ */
  var COLS_FAD1 = [
    { k: "n", t: "Lanç.", b: 1 },
    { k: "res_total", t: "Imóveis inspec. (VIST)", b: 1 },
    { k: "imoveis_informados", t: "Imóveis inform. (INFOR)", b: 1 },
    { k: "res_residencia", t: "Residência" }, { k: "res_comercio", t: "Comércio" }, { k: "res_tb", t: "TB" }, { k: "res_outros", t: "Outros" },
    { k: "pend_total", t: "Pendências", b: 1 }, { k: "pend_pct", t: "% pend.", b: 1, pct: 1 },
    { k: "pend_recusado", t: "Recusado" }, { k: "pend_fechado", t: "Fechado" }, { k: "pend_abandonado", t: "Abandonado" }, { k: "pend_vazio", t: "Vazio" },
    { k: "insp_total", t: "Dep. inspec.", b: 1 }
  ].concat(TIPOS_DEP.map(function (x) { return { k: "insp_" + x, t: "Insp. " + x.toUpperCase() }; }))
    .concat([{ k: "trat_total", t: "Dep. tratados", b: 1 }])
    .concat(TIPOS_DEP.map(function (x) { return { k: "trat_" + x, t: "Trat. " + x.toUpperCase() }; }))
    .concat([
      { k: "trat_qtd_deposito", t: "Qtd. dep. (larvicida)" },
      { k: "eliminados", t: "Eliminados", b: 1 }, { k: "vedados", t: "Vedados", b: 1 },
      { k: "dificil_caixa", t: "Difícil: caixa" }, { k: "dificil_outros", t: "Difícil: outros" },
      { k: "sem_necessidade", t: "Sem necessidade" }, { k: "sem_acao", t: "Sem ação", b: 1 },
      { k: "concl", t: "Quart. concluídos" }
    ]);

  function colunasFad1(todas, inds) {
    var cols = COLS_FAD1.filter(function (c) { return todas || c.b; });
    (inds || []).forEach(function (i) { cols.push({ k: "x" + i.id, t: i.nome, ext: String(i.id) }); });
    return cols;
  }
  function valorCol(t, c) {
    if (c.ext) return t.ext[c.ext] || 0;
    if (c.pct) return t.pend_pct;
    return t[c.k] || 0;
  }
  function celCol(t, c, vazio) {
    if (vazio) return '<td class="n vazio">—</td>';
    var v = valorCol(t, c);
    if (c.pct) return '<td class="n">' + fmtPct(v) + "</td>";
    return '<td class="n' + (c.k === "sem_acao" && v < 0 ? " neg" : "") + '">' + fmtN(v) + "</td>";
  }
  function larvHtml(t) {
    var ks = Object.keys(t.larv);
    if (!ks.length) return "";
    return '<div class="just-resumo">' + ks.map(function (k) {
      var p = k.split("|");
      return "<span><b>Larvicida</b> " + esc(p[0]) + ": " + fmtDec(t.larv[k]) + " " + esc(p[1]) + "</span>";
    }).join("") + "</div>";
  }

  // agrupa lançamentos por clínica e agente
  function blocosFad1(regs, filtro) {
    var porAg = {};
    regs.forEach(function (r) { (porAg[r.agente_id] = porAg[r.agente_id] || []).push(r); });
    return clinicasGestao().filter(function (c) { return !filtro || c.id === filtro; }).map(function (c) {
      var ags = S.agentes.filter(function (a) {
        var rs = porAg[a.id];
        return rs ? rs.some(function (r) { return r.clinica_id === c.id; }) : (a.ativo && a.clinica_id === c.id);
      });
      var linhas = ags.map(function (a) {
        var rs = (porAg[a.id] || []).filter(function (r) { return r.clinica_id === c.id; });
        return { ag: a, regs: rs, t: somaFad1(rs) };
      });
      var todos = [];
      linhas.forEach(function (l) { todos = todos.concat(l.regs); });
      return { cl: c, linhas: linhas, tot: somaFad1(todos), lancaram: linhas.filter(function (l) { return l.regs.length; }).length };
    });
  }

  function tabelasFad1Html(blocos, cols, rotuloTotal) {
    var html = "";
    blocos.forEach(function (b) {
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2><i class="' + corClinica(b.cl) + '"></i>' + esc(b.cl.nome) + "</h2>" +
        '<span class="small muted">' + b.lancaram + "/" + b.linhas.length + " agentes lançaram</span></div>" +
        '<div class="tabela-wrap"><table class="tabela tabela--ind"><thead><tr><th class="col-fixa">Agente</th>' +
        cols.map(function (c) { return '<th class="n">' + esc(c.t) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        (b.linhas.length ? b.linhas.map(function (l) {
          var vazio = !l.regs.length;
          return '<tr class="is-link" data-ag="' + l.ag.id + '"><td class="col-fixa"><b>' + esc(l.ag.nome) + '</b><span class="sub">' + esc(l.ag.matricula_exibicao || l.ag.matricula) + " · " + esc(l.ag.territorio || "—") +
            (vazio ? ' · <span style="color:#9A5B00">sem lançamento</span>' : "") + "</span></td>" +
            cols.map(function (c) { return celCol(l.t, c, vazio); }).join("") + "</tr>";
        }).join("") : '<tr><td colspan="' + (cols.length + 1) + '" class="muted">Nenhum agente nesta unidade.</td></tr>') +
        '</tbody><tfoot><tr><td class="col-fixa">TOTAL DA UNIDADE</td>' + cols.map(function (c) { return celCol(b.tot, c, false); }).join("") + "</tr></tfoot></table></div>" +
        larvHtml(b.tot) + "</section>";
    });
    if (blocos.length > 1) {
      var todos = [];
      blocos.forEach(function (b) { b.linhas.forEach(function (l) { todos = todos.concat(l.regs); }); });
      var g = somaFad1(todos);
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2>' + esc(rotuloTotal) + "</h2></div>" +
        '<div class="tabela-wrap"><table class="tabela tabela--ind"><thead><tr><th class="col-fixa">Unidade</th>' +
        cols.map(function (c) { return '<th class="n">' + esc(c.t) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        blocos.map(function (b) { return '<tr><td class="col-fixa"><b>' + esc(b.cl.nome_curto) + "</b></td>" + cols.map(function (c) { return celCol(b.tot, c, false); }).join("") + "</tr>"; }).join("") +
        '<tr class="total-geral"><td class="col-fixa">TOTAL</td>' + cols.map(function (c) { return celCol(g, c, false); }).join("") + "</tr>" +
        "</tbody></table></div>" + larvHtml(g) + "</section>";
    }
    return html;
  }

  function csvFad1(nome, regs, inds) {
    var cab = ["Data", "Dia", "Unidade", "Matrícula", "Agente", "Ação especial", "RA", "Bairro", "Localidade", "CUS", "Estrato", "Território", "Ciclo", "Semana", "Modalidade", "Paleta", "Morador", "Procedimento",
      "OVT data colocação", "OVT status", "OVT probl. colocação", "OVT nº do imóvel", "OVT tipo de imóvel", "OVT data retirada", "OVT probl. retirada", "Quarteirão", "Concluído",
      "TP de PVE", "Código (PE/PC/OVT)", "Visita (PE/PC)", "Mês (OVT/SESPAR)", "Ação principal", "Ação apoio", "Nome (evento/prédio)", "Notificações/atendimentos",
      "Residência", "Comércio", "TB", "Outros", "Total", "Imóveis inspecionados", "Imóveis informados", "Recusado", "Fechado", "Abandonado", "Vazio", "Total pendência", "% pendência",
      "Tratamento tipo", "Quantidade", "Unidade", "Qtd. depósito"]
      .concat(TIPOS_DEP.map(function (x) { return "Insp. " + x.toUpperCase(); }), ["Total inspecionados"], TIPOS_DEP.map(function (x) { return "Trat. " + x.toUpperCase(); }), ["Total tratados"],
        ["Eliminados", "Vedados", "Difícil acesso caixa", "Difícil acesso outros", "Sem necessidade", "Sem ação"], (inds || []).map(function (i) { return i.nome; }), ["Observações"]);
    var L = [cab];
    regs.slice().sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; }).forEach(function (r) {
      var a = agente(r.agente_id) || {}, c = clinica(r.clinica_id) || {}, k = calcFad1(r);
      L.push([D.dma(r.data), D.DIAS_CURTOS[D.parse(r.data).getDay()], c.nome || "", a.matricula_exibicao || a.matricula || "", a.nome || "", tipoDoLanc(r) ? TIPOS_ACAO[tipoDoLanc(r)].nome : "",
        r.ra, r.bairro, r.localidade, r.cus, r.estrato, r.territorio, r.ciclo, r.semana, ACOES[r.acao] || "", r.paleta || "", r.morador || "", PROCED[r.procedimento] || "",
        r.ovt_colocacao ? D.dma(r.ovt_colocacao) : "", r.ovt_status || "", r.ovt_probl_colocacao || "", r.ovt_imovel_num || "", r.ovt_tipo_imovel || "",
        r.ovt_retirada ? D.dma(r.ovt_retirada) : "", r.ovt_probl_retirada || "", r.quarteirao, r.concluido == null ? "" : r.concluido ? "Sim" : "Não",
        r.tp_pve, r.codigo_pe, r.visita_pe, r.mes_ovt, r.acao_principal, r.acao_apoio, r.nome_evento, r.qt_notificacoes,
        r.res_residencia, r.res_comercio, r.res_tb, r.res_outros, k.res_total, k.res_total, r.imoveis_informados, r.pend_recusado, r.pend_fechado, r.pend_abandonado, r.pend_vazio, k.pend_total,
        k.pend_pct == null ? "" : String(k.pend_pct).replace(".", ","), r.trat_tipo, r.trat_quantidade == null ? "" : String(r.trat_quantidade).replace(".", ","), r.trat_unidade, r.trat_qtd_deposito]
        .concat(TIPOS_DEP.map(function (x) { return r["insp_" + x]; }), [k.insp_total], TIPOS_DEP.map(function (x) { return r["trat_" + x]; }), [k.trat_total],
          [r.eliminados, r.vedados, r.dificil_caixa, r.dificil_outros, r.sem_necessidade, k.sem_acao],
          (inds || []).map(function (i) { var v = r.extras && r.extras[String(i.id)]; return v == null ? "" : v; }), [r.observacoes || ""]));
    });
    baixarCsv(nome, L);
  }

  function subAbasConsolidado(atual, seg) {
    var qs = new URLSearchParams({ semana: D.iso(seg) }).toString();
    return '<div class="sub-tabs">' +
      '<a class="sub-tab' + (atual === "fad7" ? " is-on" : "") + '" href="#/consolidado?' + qs + '">FAD-07 · resumo da semana</a>' +
      '<a class="sub-tab' + (atual === "fad1" ? " is-on" : "") + '" href="#/consolidado?ver=fad1&' + qs + '">FAD-01 · detalhado</a></div>';
  }

  async function telaConsolidadoFad1(p) {
    var seg = D.segunda(p.get("semana") ? D.parse(p.get("semana")) : D.hoje());
    var filtro = p.get("clinica") || "";
    var diaSel = num(p.get("dia")); // 0 = semana toda; 1..5 = seg..sex; 6 = fim de semana
    var todas = p.get("todas") === "1";
    carregando("Somando os FAD-01…");
    var ini = diaSel >= 1 && diaSel <= 5 ? D.soma(seg, diaSel - 1) : diaSel === 6 ? D.soma(seg, 5) : seg;
    var fim = diaSel >= 1 && diaSel <= 5 ? ini : D.soma(seg, 6);
    var res = await Promise.all([
      q(sb.from("fad1_lancamentos").select("*").gte("data", D.iso(ini)).lte("data", D.iso(fim))),
      recarregarAgentes()
    ]);
    var regs = res[0];
    var inds = S.ind.filter(function (i) { return regs.some(function (r) { return r.extras && r.extras[String(i.id)] != null; }); });
    var blocos = blocosFad1(regs, filtro);
    var cols = colunasFad1(todas, inds);
    var g = somaFad1(regs.filter(function (r) { return blocos.some(function (b) { return b.cl.id === r.clinica_id; }); }));
    var tt = tituloSemana(seg);
    var par = function (extra) { return Object.assign({ ver: "fad1", semana: D.iso(seg), clinica: filtro, dia: diaSel || "", todas: todas ? "1" : "" }, extra || {}); };

    var html = cabecalho("Supervisor · FAD-01", "Consolidado do FAD-01",
      "Soma de todos os FAD-01 lançados — por agente, por clínica e total.",
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnCsv">Baixar planilha (CSV)</button></div>');
    html += subAbasConsolidado("fad1", seg);
    html += '<div class="filtros">' + seletorHtml("selSemana", tt.t, tt.s) + filtroClinicasHtml(filtro) + "</div>";
    html += '<div class="sub-tabs" id="filtroDia">' + [[0, "Semana toda"], [1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Fim de semana"]].map(function (d) {
      return '<button type="button" class="sub-tab' + (diaSel === d[0] ? " is-on" : "") + '" data-dia="' + d[0] + '">' + d[1] + "</button>";
    }).join("") + '<label class="check" style="margin-left:auto"><input type="checkbox" id="chTodas"' + (todas ? " checked" : "") + "> Todas as colunas</label></div>";

    html += '<div class="kpis">' +
      '<div class="kpi"><small>Lançamentos</small><b>' + fmtN(g.n) + "</b><span>FAD-01</span></div>" +
      '<div class="kpi"><small>Imóveis inspecionados</small><b>' + fmtN(g.res_total) + "</b><span>VIST</span></div>" +
      '<div class="kpi kpi--claro"><small>Imóveis informados</small><b>' + fmtN(g.imoveis_informados) + "</b><span>INFOR</span></div>" +
      '<div class="kpi kpi--claro"><small>Pendência</small><b>' + fmtPct(g.pend_pct) + "</b><span>" + fmtN(g.pend_total) + " imóveis</span></div>" +
      '<div class="kpi kpi--claro"><small>Depósitos</small><b>' + fmtN(g.insp_total) + "</b><span>inspec. · " + fmtN(g.trat_total) + " tratados · " + fmtN(g.eliminados) + " elim.</span></div>" +
      "</div>";
    html += tabelasFad1Html(blocos, cols, "Total geral · " + blocos.length + " unidades");
    html += '<p class="small muted">Toque em um agente para abrir os FAD-01 dele. Marque “Todas as colunas” para ver residência, comércio, cada tipo de depósito e as pendências separadas.</p>';
    $("#view").innerHTML = html;

    ligarSeletor("selSemana", seg, 7, D.segunda, function (nova) { ir("consolidado", par({ semana: D.iso(nova) })); });
    $$("#filtroCl [data-cl]").forEach(function (b) { b.addEventListener("click", function () { ir("consolidado", par({ clinica: b.dataset.cl })); }); });
    $$("#filtroDia [data-dia]").forEach(function (b) { b.addEventListener("click", function () { ir("consolidado", par({ dia: b.dataset.dia === "0" ? "" : b.dataset.dia })); }); });
    $("#chTodas").addEventListener("change", function () { ir("consolidado", par({ todas: this.checked ? "1" : "" })); });
    $$("tr[data-ag]").forEach(function (tr) { tr.addEventListener("click", function () { ir("fad1", { data: D.iso(ini), agente: tr.dataset.ag }); }); });
    $("#btnCsv").addEventListener("click", function () {
      csvFad1("fad01-" + D.iso(ini) + (D.iso(ini) !== D.iso(fim) ? "-a-" + D.iso(fim) : "") + ".csv",
        regs.filter(function (r) { return blocos.some(function (b) { return b.cl.id === r.clinica_id; }); }), inds);
    });
  }

  function subAbasAcoes(modo) {
    return '<div class="sub-tabs" style="margin:0 0 12px">' + Object.keys(TIPOS_ACAO).map(function (k) {
      return '<a class="sub-tab' + (k === modo ? " is-on" : "") + '" href="#/' + k + '-consolidado">' + esc(TIPOS_ACAO[k].nome) + "</a>";
    }).join("") + "</div>";
  }

  async function telaAcaoConsolidado(p, modo) {
    var tipo = TIPOS_ACAO[modo], svs = modo === "svs", rotaCons = modo + "-consolidado";
    var cfg = cfgModo(modo);
    var filtro = p.get("clinica") || "";
    var todas = p.get("todas") === "1";
    carregando("Consolidando " + tipo.nome + "…");
    var res = await Promise.all([
      q(sb.from("svs_acoes").select("id,data,local,bairro,fad1_lancamentos(res_total,imoveis_informados,agente_id)").eq("tipo", modo).order("data", { ascending: false }).limit(12)),
      recarregarAgentes()
    ]);
    var hist = res[0] || [];
    // sem data escolhida: SVS = última quinta; EDL/PVE = última ação registrada (ou hoje)
    var qui = p.get("data") ? cfg.ajustar(D.parse(p.get("data"))) : (svs ? D.ultimaQuinta(D.hoje()) : (hist[0] ? D.parse(hist[0].data) : D.hoje()));
    var acao = await q(sb.from("svs_acoes").select("*").eq("tipo", modo).eq("data", D.iso(qui)).maybeSingle());
    var regs = acao ? await q(sb.from("fad1_lancamentos").select("*").eq("svs_acao_id", acao.id)) : [];
    var inds = svs ? S.ind.filter(function (i) { return i.ativo || regs.some(function (r) { return r.extras && r.extras[String(i.id)] != null; }); }) : [];
    var blocos = blocosFad1(regs, filtro);
    var cols = colunasFad1(todas, inds);
    var regsVis = regs.filter(function (r) { return blocos.some(function (b) { return b.cl.id === r.clinica_id; }); });
    var g = somaFad1(regsVis);
    var nAg = 0, nLanc = 0; blocos.forEach(function (b) { nAg += b.linhas.length; nLanc += b.lancaram; });
    var par = function (extra) { return Object.assign({ data: D.iso(qui), clinica: filtro, todas: todas ? "1" : "" }, extra || {}); };

    var html = cabecalho("Supervisor · " + tipo.nome, "Consolidado da ação",
      "FAD-01 lançados em " + tipo.nome + " — somados por agente, por clínica e da ação com as três clínicas juntas.",
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnCsv">Baixar planilha (CSV)</button><button class="btn btn--solid btn--sm" type="button" id="btnImp">Imprimir</button></div>');
    html += '<div class="filtros">' + seletorHtml("selQui", nomeDia(qui), acao && (acao.local || acao.bairro) ? [acao.local, acao.bairro].filter(Boolean).join(" · ") : tipo.nome) + filtroClinicasHtml(filtro) + "</div>";
    html += '<div class="card card--tight"><div class="card__head" style="margin:0"><div><b>Local:</b> ' + esc(acao && acao.local || "não informado") + " · <b>Bairro:</b> " + esc(acao && acao.bairro || "não informado") + "</div>" +
      '<div class="acoes"><label class="check"><input type="checkbox" id="chTodas"' + (todas ? " checked" : "") + '> Todas as colunas</label><button class="mini-btn" type="button" id="btnAcao">Editar dados da ação</button></div></div></div>';

    html += '<div class="kpis"><div class="kpi"><small>Agentes</small><b>' + nLanc + "/" + nAg + "</b><span>lançaram · " + g.n + " FAD-01</span></div>" +
      '<div class="kpi"><small>Imóveis inspecionados</small><b>' + fmtN(g.res_total) + "</b><span>total da ação</span></div>" +
      '<div class="kpi kpi--claro"><small>Imóveis informados</small><b>' + fmtN(g.imoveis_informados) + "</b><span>pendência " + fmtPct(g.pend_pct) + "</span></div>" +
      '<div class="kpi kpi--claro"><small>Depósitos</small><b>' + fmtN(g.insp_total) + "</b><span>inspec. · " + fmtN(g.trat_total) + " trat. · " + fmtN(g.eliminados) + " elim.</span></div>" +
      inds.filter(function (i) { return i.ativo; }).map(function (i) { return '<div class="kpi kpi--claro"><small>' + esc(i.nome) + "</small><b>" + fmtN(g.ext[String(i.id)] || 0) + "</b><span>total da ação</span></div>"; }).join("") +
      "</div>";
    if (!acao) html += aviso("info", (svs ? "Ainda não há lançamentos para esta quinta-feira." : "Ainda não há lançamentos de " + esc(tipo.nome) + " neste dia.") +
      " Os agentes lançam na aba <b>" + esc(tipo.nome) + "</b>; você também pode lançar por eles." + (!svs && hist.length ? " Veja as datas com lançamento em <b>Últimas ações</b>." : ""));
    html += tabelasFad1Html(blocos, cols, "Total da ação · " + blocos.length + " clínicas juntas");

    html += '<section class="card"><h2>Últimas ações</h2>' + (hist.length ? '<div class="lista">' + hist.map(function (h) {
      var ls = h.fad1_lancamentos || [], ti = 0, tv = 0, ags = {};
      ls.forEach(function (l) { tv += l.res_total || 0; ti += l.imoveis_informados || 0; ags[l.agente_id] = 1; });
      return '<a class="item" href="#/' + rotaCons + "?data=" + h.data + '"><div class="item__info"><b>' + nomeDia(D.parse(h.data)) + "</b><span>" + esc([h.local, h.bairro].filter(Boolean).join(" · ") || "Local não informado") + "</span></div>" +
        '<span class="small mono">' + Object.keys(ags).length + " agente(s) · inspec. " + fmtN(tv) + " · inform. " + fmtN(ti) + "</span></a>";
    }).join("") + "</div>" : '<p class="muted small">Nenhuma ação registrada ainda.</p>') + "</section>";

    $("#view").innerHTML = html;
    ligarSeletor("selQui", qui, cfg.passo, cfg.ajustar, function (nova) { ir(rotaCons, par({ data: D.iso(nova) })); });
    $$("#filtroCl [data-cl]").forEach(function (b) { b.addEventListener("click", function () { ir(rotaCons, par({ clinica: b.dataset.cl })); }); });
    $("#chTodas").addEventListener("change", function () { ir(rotaCons, par({ todas: this.checked ? "1" : "" })); });
    $$("tr[data-ag]").forEach(function (tr) { tr.addEventListener("click", function () { ir(modo, { data: D.iso(qui), agente: tr.dataset.ag }); }); });
    $("#btnAcao").addEventListener("click", function () { editarAcao(acao, qui, modo); });
    $("#btnCsv").addEventListener("click", function () { csvFad1((svs ? "svs-na-rua-" : modo + "-") + D.iso(qui) + ".csv", regsVis, inds); });
    $("#btnImp").addEventListener("click", function () {
      var cp = colunasFad1(false, inds.filter(function (i) { return i.ativo; }));
      var cab = "<tr><th>Mat.</th><th>Agente</th>" + cp.map(function (c) { return "<th>" + esc(c.t) + "</th>"; }).join("") + "</tr>";
      var cel = function (t, c) { var v = valorCol(t, c); return "<td>" + (c.pct ? fmtPct(v) : v) + "</td>"; };
      var h = '<div class="fp-pag"><h2>' + esc(tipo.nome.toUpperCase()) + " · " + esc(D.DIAS_CURTOS[qui.getDay()].toUpperCase()) + " " + D.dma(qui) + " · COMPLEXO URUCÂNIA (CAP 5.3)</h2>" +
        "<p>Local: <b>" + esc(acao && acao.local || "—") + "</b> · Bairro: <b>" + esc(acao && acao.bairro || "—") + "</b></p>";
      blocos.forEach(function (b) {
        h += '<h2 style="font-size:10pt;margin-top:4mm">' + esc(b.cl.nome.toUpperCase()) + " · CUS " + esc(b.cl.cus || "") + " · ESTRATO " + esc(b.cl.estrato || "") + "</h2><table><thead>" + cab + "</thead><tbody>" +
          b.linhas.map(function (l) { return "<tr><td>" + esc(l.ag.matricula_exibicao || l.ag.matricula) + '</td><td class="l">' + esc(l.ag.nome) + "</td>" + cp.map(function (c) { return l.regs.length ? cel(l.t, c) : "<td></td>"; }).join("") + "</tr>"; }).join("") +
          '<tr class="fp-tot"><td colspan="2">TOTAL DA UNIDADE</td>' + cp.map(function (c) { return cel(b.tot, c); }).join("") + "</tr></tbody></table>";
      });
      h += '<h2 style="font-size:10pt;margin-top:5mm">TOTAL DA AÇÃO</h2><table><thead><tr>' + cp.map(function (c) { return "<th>" + esc(c.t) + "</th>"; }).join("") + '</tr></thead><tbody><tr class="fp-tot">' + cp.map(function (c) { return cel(g, c); }).join("") + "</tr></tbody></table>" +
        '<div class="fp-assin" style="margin-top:16mm;width:80mm">ASSINATURA E MATRÍCULA DO SUPERVISOR</div><p class="fp-rod">Gerado em ' + esc(new Date().toLocaleString("pt-BR")) + "</p></div>";
      imprimir(h);
    });
  }

  /* ================================================================
     EQUIPE / ADMIN
     ================================================================ */
  async function telaEquipe(p) {
    var aba = p.get("aba") || "agentes";
    var subs = [{ id: "agentes", txt: "Agentes" }];
    if (isAdmin()) subs.push({ id: "usuarios", txt: "Supervisores e usuários" }, { id: "clinicas", txt: "Clínicas" }, { id: "indicadores", txt: "Campos extras do SVS" }, { id: "documentos", txt: "Documentos" }, { id: "backup", txt: "Backup" });
    if (!subs.some(function (s) { return s.id === aba; })) aba = "agentes";
    var html = cabecalho(isAdmin() ? "Administração" : "Supervisor", isAdmin() ? "Menu do administrador" : "Minha equipe",
      isAdmin() ? "Cadastre supervisores, vincule às clínicas, gerencie agentes, logins e os campos extras do SVS na Rua." : "Agentes das clínicas sob sua supervisão: cadastro, login e senha.");
    html += '<div class="sub-tabs">' + subs.map(function (s) { return '<a class="sub-tab' + (s.id === aba ? " is-on" : "") + '" href="#/equipe?aba=' + s.id + '">' + esc(s.txt) + "</a>"; }).join("") + "</div>";
    html += '<div id="sub"><div class="carregando">Carregando…</div></div>';
    $("#view").innerHTML = html;
    if (aba === "agentes") await subAgentes(p);
    else if (aba === "usuarios") await subUsuarios();
    else if (aba === "clinicas") subClinicas();
    else if (aba === "indicadores") subIndicadores();
    else if (aba === "documentos") await subDocumentos();
    else if (aba === "backup") await subBackup();
  }

  /* ---- Documentos da área protegida (só administrador) ---- */
  // documentos que as páginas das unidades mostram (Visualizar / Baixar)
  var DOCS_SITE = [
    ["calendario-epidemiologico-2027.pdf", "Calendário Epidemiológico 2027"], ["calendario-epidemiologico-2026.pdf", "Calendário Epidemiológico 2026"],
    ["fad-01-producao-diaria.pdf", "FAD-01 · Produção diária (modelo usado na impressão)"], ["fad-07-resumo-semanal.pdf", "FAD-07 · Resumo semanal (modelo usado na impressão)"],
    ["peba-controle-semanal.pdf", "PEBA · Controle semanal (modelo usado na impressão)"], ["fad07-lenice-maria.pdf", "FAD-07 · CF Lenice"],
    ["fad02-controle-aedes.pdf", "FAD-02 · Controle do Aedes"], ["boletim-liraa.pdf", "Boletim do LIRAa"],
    ["boletim-reconhecimento-geografico.pdf", "Boletim de reconhecimento geográfico"], ["edl-boletim-larvicida.pdf", "EDL · Boletim de larvicida"],
    ["edl-glaucio-monteiro-vasco.pdf", "EDL · Gláucio Monteiro Vasco"], ["edl-hipolito-carlos.pdf", "EDL · Hipólito Carlos"],
    ["relatorio-tecnico-arboviroses.pdf", "Relatório técnico de arboviroses"], ["requerimento-ferias.pdf", "Requerimento de férias"],
    ["requerimento-licenca-especial.pdf", "Requerimento de licença especial"], ["anexo-ii-declaracao-permanencia.pdf", "Anexo II · Declaração de permanência"],
    ["ficha-descritiva-2026.pdf", "Ficha descritiva 2026"], ["complexo-urucania-planilha.xlsx", "Planilha do Complexo Urucânia"]
  ];
  function nomeArquivoSeguro(n) {
    var ext = (String(n).match(/\.[a-z0-9]{2,5}$/i) || [""])[0].toLowerCase();
    var base = String(n).slice(0, String(n).length - ext.length).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    return (base || "documento") + ext;
  }
  async function subDocumentos() {
    var r = await sb.storage.from("documentos").list("", { limit: 1000, sortBy: { column: "name", order: "asc" } });
    if (r.error) { $("#sub").innerHTML = aviso("alerta", "Não consegui listar os documentos: " + esc(traduz(r.error))); return; }
    var noBanco = {};
    (r.data || []).forEach(function (o) { if (o.id) noBanco[o.name] = o; });
    var conhecidos = DOCS_SITE.map(function (d) { return d[0]; });
    var faltando = DOCS_SITE.filter(function (d) { return !noBanco[d[0]]; });
    var linha = function (nome, titulo) {
      var o = noBanco[nome];
      return '<div class="item"><div class="item__info"><b>' + esc(titulo || nome) + "</b><span>" + esc(nome) +
        (o ? " · " + tamanhoArquivo((o.metadata && o.metadata.size) || 0) + (o.updated_at ? " · " + esc(new Date(o.updated_at).toLocaleDateString("pt-BR")) : "") : "") + "</span></div>" +
        '<div class="item__acoes">' + (o ? '<span class="badge badge--conferido">enviado</span>' : '<span class="badge badge--pendente">falta enviar</span>') +
        '<button class="mini-btn" type="button" data-enviar="' + esc(nome) + '">' + (o ? "Substituir" : "Enviar") + "</button></div></div>";
    };
    var extras = Object.keys(noBanco).filter(function (n) { return conhecidos.indexOf(n) < 0; });
    $("#sub").innerHTML =
      (faltando.length ? aviso("alerta", "<b>Falta enviar " + faltando.length + (faltando.length > 1 ? " documentos" : " documento") + ":</b> " +
        esc(faltando.map(function (d) { return d[1]; }).join(", ")) + ". Toque em <b>Enviar</b> e escolha o arquivo no celular.") : "") +
      '<div class="card"><h2>Documentos da área protegida</h2>' +
      '<p class="small muted" style="margin:4px 0 10px">São os arquivos que aparecem em Visualizar e Baixar nas páginas das unidades, só para quem entrou no sistema. Os modelos do FAD-01, FAD-07 e PEBA também são usados na impressão: só substitua por outro do mesmo formulário.</p>' +
      '<div class="lista">' + DOCS_SITE.map(function (d) { return linha(d[0], d[1]); }).join("") + extras.map(function (n) { return linha(n, n); }).join("") + "</div>" +
      '<div style="margin-top:14px"><button class="btn btn--ghost" type="button" data-enviar="">+ Enviar outro documento</button></div></div>' +
      '<input type="file" id="docArquivo" hidden>';
    $$("#sub [data-enviar]").forEach(function (b) { b.addEventListener("click", function () { enviarDocumento(b.dataset.enviar, !!noBanco[b.dataset.enviar]); }); });
  }
  function enviarDocumento(nomeFixo, existe) {
    var inp = $("#docArquivo");
    inp.value = "";
    inp.accept = nomeFixo ? (nomeFixo.slice(nomeFixo.lastIndexOf(".")) || "") : ".pdf,.xlsx,.xls,.docx,.doc";
    inp.onchange = async function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      if (f.size > 20 * 1048576) { toast("Arquivo grande demais (máximo 20 MB).", "erro"); return; }
      var nome = nomeFixo || nomeArquivoSeguro(f.name);
      var extEsperada = nomeFixo ? nomeFixo.slice(nomeFixo.lastIndexOf(".")).toLowerCase() : "";
      if (extEsperada && !f.name.toLowerCase().endsWith(extEsperada)) { toast("Escolha um arquivo " + extEsperada.toUpperCase().slice(1) + ".", "erro"); return; }
      if (existe && !(await confirmar("Substituir documento?", "<p>O arquivo <b>" + esc(nome) + "</b> que está no sistema será trocado por <b>" + esc(f.name) + "</b>.</p>", "Substituir"))) return;
      toast("Enviando " + f.name + "…");
      var tipo = f.type || (nome.endsWith(".pdf") ? "application/pdf" : "application/octet-stream");
      var up = await sb.storage.from("documentos").upload(nome, f, { upsert: true, contentType: tipo, cacheControl: "300" });
      if (up.error) { toast("Não consegui enviar: " + traduz(up.error), "erro"); return; }
      toast("Documento enviado: " + nome, "ok");
      subDocumentos();
    };
    inp.click();
  }

  /* ---- Backup (só administrador) ---- */
  function csvDeTabela(linhas) {
    var cols = [];
    linhas.forEach(function (r) { Object.keys(r).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); }); });
    return textoCsv([cols].concat(linhas.map(function (r) {
      return cols.map(function (k) { var v = r[k]; return v != null && typeof v === "object" ? JSON.stringify(v) : v; });
    })));
  }
  function carimboAgora() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + "-" + pad2(d.getHours()) + "h" + pad2(d.getMinutes());
  }
  function tamanhoArquivo(n) { return n > 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  var urlBackup = null;
  async function subBackup() {
    var ult = await q(sb.from("backup_registros").select("feito_em,linhas").order("feito_em", { ascending: false }).limit(1));
    var u = ult && ult[0];
    $("#sub").innerHTML = '<div class="card"><h2>Backup dos dados</h2>' +
      '<p class="small muted" style="margin:4px 0 10px">Baixa um arquivo .zip com tudo o que está no sistema: lançamentos do FAD-01, expediente, dados da semana, SVS na Rua, agentes, supervisores, clínicas, quarteirões, EDLs e ovitrampas. ' +
      "Vem em dois formatos: <b>dados.json</b> (completo, para restaurar) e uma planilha <b>CSV</b> por tabela, que abre no Excel.</p>" +
      aviso("info", "No plano gratuito do Supabase não existe backup automático. Faça um backup por semana e guarde fora do celular (Google Drive ou computador).") +
      '<p class="small" style="margin:12px 0">' + (u ? "Último backup: <b>" + esc(new Date(u.feito_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })) + "</b> · " + fmtN(u.linhas) + " registros" : "Nenhum backup feito ainda.") + "</p>" +
      '<label class="check" style="margin:0 0 14px"><input type="checkbox" id="bkDocs" checked> Incluir os documentos (PDFs e planilha da área protegida, cerca de 13 MB)</label>' +
      '<button class="btn btn--solid" type="button" id="btnBackup">Baixar backup</button></div>';
    $("#btnBackup").addEventListener("click", async function () {
      var btn = this;
      ocupado(btn, true, "Gerando backup…");
      try {
        await carregarScriptUma("js/vendor/fflate.min.js");
        var F = window.fflate;
        var b = await rpc("backup_dados");
        var arquivos = {}, nTab = Object.keys(b.tabelas).length, nDocs = 0, falhas = [];
        arquivos["dados.json"] = F.strToU8(JSON.stringify(b, null, 2));
        Object.keys(b.tabelas).forEach(function (t) { arquivos["tabelas/" + t + ".csv"] = F.strToU8(csvDeTabela(b.tabelas[t] || [])); });
        if ($("#bkDocs").checked) {
          var lista = await sb.storage.from("documentos").list("", { limit: 1000, sortBy: { column: "name", order: "asc" } });
          if (lista.error) throw lista.error;
          for (var i = 0; i < lista.data.length; i++) {
            var o = lista.data[i];
            if (!o.id) continue; // pasta
            var dl = await sb.storage.from("documentos").download(o.name);
            if (dl.error) { falhas.push(o.name); continue; }
            arquivos["documentos/" + o.name] = [new Uint8Array(await dl.data.arrayBuffer()), { level: 0 }];
            nDocs++;
          }
        }
        arquivos["LEIA-ME.txt"] = F.strToU8(
          "Backup do sistema Complexo Urucânia (CAP 5.3)\r\n" +
          "Gerado em: " + new Date(b.gerado_em).toLocaleString("pt-BR") + " por " + (S.perfil.nome || "administrador") + "\r\n\r\n" +
          "dados.json  - todas as tabelas, completo (" + b.linhas + " registros em " + nTab + " tabelas)\r\n" +
          "tabelas/    - uma planilha CSV por tabela (abre no Excel; separador ponto e vírgula)\r\n" +
          (nDocs ? "documentos/ - os " + nDocs + " documentos da área protegida\r\n" : "") +
          "\r\nATENÇÃO: este arquivo tem dados pessoais da equipe e de moradores (LGPD).\r\nGuarde em local seguro e não compartilhe.\r\n");
        var zip = F.zipSync(arquivos, { level: 6 });
        var nome = "backup-complexo-urucania-" + carimboAgora() + ".zip";
        if (urlBackup) URL.revokeObjectURL(urlBackup);
        urlBackup = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
        abrirModal("Backup pronto",
          "<p><b>" + fmtN(b.linhas) + " registros</b> em " + nTab + " tabelas" + (nDocs ? " + " + nDocs + " documentos" : "") + " · " + tamanhoArquivo(zip.length) + "</p>" +
          (falhas.length ? aviso("alerta", "Não consegui incluir: " + esc(falhas.join(", ")) + ". Tente de novo mais tarde.") : "") +
          '<p class="small muted" style="margin-top:6px">Guarde fora do celular (Google Drive ou computador). O arquivo tem dados pessoais da equipe e de moradores: não compartilhe.</p>' +
          '<div class="pdf-pronto"><a class="btn btn--solid" href="' + urlBackup + '" download="' + esc(nome) + '">Baixar o arquivo .zip</a></div>',
          [{ txt: "Fechar", acao: function () { subBackup(); } }]);
      } catch (e) { toast(traduz(e), "erro"); }
      finally { ocupado(btn, false); }
    });
  }

  /* ---- Agentes ---- */
  async function subAgentes(p) {
    await recarregarAgentes();
    var filtro = p.get("clinica") || "";
    var cls = clinicasGestao();
    var lista = S.agentes.filter(function (a) { return (isAdmin() || S.gestao.indexOf(a.clinica_id) >= 0) && (!filtro || a.clinica_id === filtro); });
    var html = '<div class="card"><div class="card__head"><div class="acoes">' +
      (cls.length > 1 ? '<select class="sel" id="fCl" style="width:auto"><option value="">Todas as clínicas</option>' + cls.map(function (c) { return '<option value="' + c.id + '"' + (filtro === c.id ? " selected" : "") + ">" + esc(c.nome_curto) + "</option>"; }).join("") + "</select>" : "") +
      '<span class="small muted">' + lista.length + " agente(s)</span></div>" +
      '<button class="btn btn--solid btn--sm" type="button" id="novoAg">+ Novo agente</button></div>' +
      '<div class="lista">' + (lista.length ? lista.map(function (a) {
        var c = clinica(a.clinica_id);
        return '<div class="item"><div class="item__info"><b>' + esc(a.nome) + (a.ativo ? "" : ' <span class="badge badge--rascunho">inativo</span>') + "</b>" +
          "<span>Mat. " + esc(a.matricula_exibicao || a.matricula) + " · Território " + esc(a.territorio || "—") + " · " + esc(c ? c.nome_curto : "—") + "</span></div>" +
          '<div class="item__acoes">' + (a.user_id ? '<span class="badge badge--conferido">com login</span>' : '<span class="badge badge--pendente">sem login</span>') +
          '<button class="mini-btn" type="button" data-ed="' + a.id + '">Editar</button>' +
          (a.user_id ? '<button class="mini-btn" type="button" data-senha="' + a.id + '">Redefinir senha</button>' : '<button class="mini-btn" type="button" data-login="' + a.id + '">Criar login</button>') +
          "</div></div>";
      }).join("") : '<p class="muted small">Nenhum agente cadastrado.</p>') + "</div></div>";
    $("#sub").innerHTML = html;
    var fCl = $("#fCl"); if (fCl) fCl.addEventListener("change", function () { ir("equipe", { aba: "agentes", clinica: fCl.value }); });
    $("#novoAg").addEventListener("click", function () { editarAgente(null); });
    $$("[data-ed]").forEach(function (b) { b.addEventListener("click", function () { editarAgente(agente(b.dataset.ed)); }); });
    $$("[data-login]").forEach(function (b) { b.addEventListener("click", function () { criarLoginAgente(agente(b.dataset.login)); }); });
    $$("[data-senha]").forEach(function (b) { b.addEventListener("click", function () { var a = agente(b.dataset.senha); redefinirSenha(a.user_id, a.nome, a.matricula_exibicao || a.matricula); }); });
  }

  function editarAgente(a) {
    var cls = clinicasGestao();
    abrirModal(a ? "Editar agente" : "Novo agente",
      '<label class="campo"><span>Nome</span><input class="inp" id="eNome" maxlength="120" value="' + esc(a ? a.nome : "") + '"></label>' +
      '<div class="grade-2"><label class="campo"><span>Matrícula</span><input class="inp" id="eMat" maxlength="20" value="' + esc(a ? a.matricula_exibicao || a.matricula : "") + '"' + (a && a.user_id ? " readonly" : "") + '></label>' +
      '<label class="campo"><span>Território</span><input class="inp" id="eTerr" maxlength="30" inputmode="numeric" value="' + esc(a ? a.territorio || "" : "") + '"></label></div>' +
      '<label class="campo"><span>Clínica</span><select class="sel" id="eCl">' + cls.map(function (c) { return '<option value="' + c.id + '"' + (a && a.clinica_id === c.id ? " selected" : "") + ">" + esc(c.nome) + "</option>"; }).join("") + "</select></label>" +
      '<label class="check"><input type="checkbox" id="eAtivo"' + (!a || a.ativo ? " checked" : "") + "> Agente ativo (aparece no consolidado)</label>" +
      (a && a.user_id ? '<p class="small muted">A matrícula não pode ser alterada porque é usada no login.</p>' : ""),
      (a && podeApagarAgente(a) ? [{ txt: "Apagar cadastro", classe: "btn--perigo btn--esq", acao: async function () { await apagarAgente(a); return false; } }] : []).concat([{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var dados = { nome: $("#eNome").value.trim(), territorio: $("#eTerr").value.trim() || null, clinica_id: $("#eCl").value, ativo: $("#eAtivo").checked };
          if (!a || !a.user_id) { dados.matricula = $("#eMat").value.trim(); dados.matricula_exibicao = $("#eMat").value.trim().replace(/^10\s*\//, ""); }
          if (!dados.nome) throw new Error("Informe o nome.");
          if (dados.matricula !== undefined && normMat(dados.matricula).length < 4) throw new Error("Informe a matrícula.");
          if (a) await q(sb.from("agentes").update(dados).eq("id", a.id));
          else await q(sb.from("agentes").insert(dados));
          toast("Agente salvo.", "ok");
          render();
        }
      }]));
  }
  function podeApagarAgente(a) { return isAdmin() || (S.perfil.papel === "supervisor" && S.gestao.indexOf(a.clinica_id) >= 0); }
  async function apagarAgente(a) {
    var ok = await confirmarApagar("Apagar cadastro do agente?",
      "<p>O cadastro de <b>" + esc(a.nome) + "</b> (Mat. " + esc(a.matricula_exibicao || a.matricula) + ") será apagado.</p>" +
      "<p><b>Tudo será perdido:</b> todos os lançamentos dele no FAD-01, no SVS na Rua e nas ações especiais, os FAD-07 semanais, os dados da semana e o expediente" +
      (a.user_id ? ", e também o login de agente dele (ele não consegue mais entrar)" : "") + ".</p>" +
      "<p class='small muted'>Se a ideia é só tirar o agente do consolidado, cancele e desmarque <b>“Agente ativo”</b> no Editar: assim os dados continuam guardados.</p>",
      "Apagar cadastro");
    if (!ok) return;
    try {
      var r = await fnAdmin({ acao: "apagar_agente", agente_id: a.id, confirmacao: PALAVRA_APAGAR });
      toast("Cadastro de " + a.nome + " apagado" + (r && r.lancamentos ? " (" + r.lancamentos + " lançamento(s))" : "") + ".", "ok");
    } catch (e) { toast(traduz(e), "erro"); }
    render();
  }

  function campoSenha(id) {
    var s = gerarSenha();
    return '<label class="campo"><span>Senha inicial</span><div style="display:flex;gap:8px"><input class="inp mono" id="' + id + '" value="' + s + '" minlength="6" autocomplete="off"><button class="mini-btn" type="button" data-gerar="' + id + '">Gerar outra</button></div></label>';
  }
  function mostrarCredenciais(nome, mat, senha) {
    abrirModal("Acesso pronto",
      aviso("ok", "Passe estes dados para <b>" + esc(nome) + "</b>. A senha não fica visível depois que você fechar esta janela.") +
      '<dl class="ficha-ag"><div><dt>Endereço</dt><dd>' + esc(location.origin + location.pathname) + "</dd></div><div><dt>Matrícula</dt><dd>" + esc(mat) + '</dd></div><div><dt>Senha</dt><dd class="mono">' + esc(senha) + "</dd></div></dl>",
      [{
        txt: "Copiar mensagem", classe: "btn--ghost", acao: async function () {
          var msg = "Acesso ao sistema do Complexo Urucânia (FAD-07 e SVS na Rua)\n" + location.origin + location.pathname + "\nMatrícula: " + mat + "\nSenha: " + senha;
          try { await navigator.clipboard.writeText(msg); toast("Mensagem copiada.", "ok"); } catch (_) { toast("Não foi possível copiar. Anote os dados.", "erro"); }
          return false;
        }
      }, { txt: "Fechar", classe: "btn--solid", acao: function () { render(); } }]);
  }
  function criarLoginAgente(a) {
    abrirModal("Criar login · " + a.nome,
      '<p class="small">O agente entra com a matrícula <b>' + esc(a.matricula_exibicao || a.matricula) + "</b> e a senha abaixo.</p>" + campoSenha("nSenha"),
      [{ txt: "Cancelar" }, {
        txt: "Criar login", classe: "btn--solid", acao: async function () {
          var s = $("#nSenha").value;
          await fnAdmin({ acao: "criar", papel: "agente", agente_id: a.id, senha: s });
          await recarregarAgentes();
          mostrarCredenciais(a.nome, a.matricula_exibicao || a.matricula, s);
          return false;
        }
      }]);
  }
  function redefinirSenha(userId, nome, mat) {
    abrirModal("Redefinir senha · " + nome, campoSenha("rSenha"),
      [{ txt: "Cancelar" }, {
        txt: "Redefinir", classe: "btn--solid", acao: async function () {
          var s = $("#rSenha").value;
          await fnAdmin({ acao: "senha", user_id: userId, senha: s });
          mostrarCredenciais(nome, mat, s);
          return false;
        }
      }]);
  }

  /* ---- Usuários (admin) ---- */
  async function subUsuarios() {
    var res = await Promise.all([
      q(sb.from("perfis").select("*").order("papel").order("nome")),
      q(sb.from("supervisor_clinicas").select("*"))
    ]);
    var perfis = res[0], vinc = res[1];
    var ordem = { admin: 0, supervisor: 1, agente: 2 };
    perfis.sort(function (a, b) { return (ordem[a.papel] - ordem[b.papel]) || a.nome.localeCompare(b.nome); });
    var html = '<div class="card"><div class="card__head"><span class="small muted">' + perfis.length + " usuário(s) com login</span>" +
      '<div class="acoes"><button class="btn btn--solid btn--sm" type="button" id="novoSup">+ Novo supervisor</button></div></div>' +
      '<div class="lista">' + perfis.map(function (u) {
        var cl = vinc.filter(function (v) { return v.supervisor_id === u.id; }).map(function (v) { var c = clinica(v.clinica_id); return c ? c.nome_curto : "?"; });
        return '<div class="item"><div class="item__info"><b>' + esc(u.nome) + (u.id === S.perfil.id ? " (você)" : "") + (u.ativo ? "" : ' <span class="badge badge--rascunho">desativado</span>') + "</b>" +
          "<span>" + esc(PAPEIS[u.papel]) + " · Mat. " + esc(u.matricula) + (u.papel === "supervisor" ? " · " + (cl.length ? esc(cl.join(", ")) : "sem clínica vinculada") : "") + "</span></div>" +
          '<div class="item__acoes"><button class="mini-btn" type="button" data-u="' + u.id + '">Editar</button>' +
          '<button class="mini-btn" type="button" data-us="' + u.id + '">Redefinir senha</button>' +
          (u.id !== S.perfil.id ? '<button class="mini-btn" type="button" data-ua="' + u.id + '">' + (u.ativo ? "Desativar" : "Reativar") + "</button>" : "") +
          "</div></div>";
      }).join("") + "</div></div>" +
      aviso("info", "O <b>supervisor</b> vê o consolidado e pode lançar/corrigir dados dos agentes das clínicas marcadas para ele. Logins de <b>agentes</b> são criados na aba <a class=\"lnk\" href=\"#/equipe?aba=agentes\">Agentes</a>.");
    $("#sub").innerHTML = html;
    $("#novoSup").addEventListener("click", function () { novoUsuario(); });
    $$("[data-u]").forEach(function (b) { b.addEventListener("click", function () { editarUsuario(perfis.find(function (u) { return u.id === b.dataset.u; }), vinc); }); });
    $$("[data-us]").forEach(function (b) { b.addEventListener("click", function () { var u = perfis.find(function (x) { return x.id === b.dataset.us; }); redefinirSenha(u.id, u.nome, u.matricula); }); });
    $$("[data-ua]").forEach(function (b) {
      b.addEventListener("click", async function () {
        var u = perfis.find(function (x) { return x.id === b.dataset.ua; });
        var ativar = !u.ativo;
        if (!(await confirmar(ativar ? "Reativar acesso" : "Desativar acesso", "<p>" + (ativar ? "Reativar" : "Desativar") + " o acesso de <b>" + esc(u.nome) + "</b>?</p>" + (ativar ? "" : "<p class='small muted'>Os dados lançados continuam guardados. Ele só não consegue mais entrar.</p>"), ativar ? "Reativar" : "Desativar", ativar ? "btn--solid" : "btn--perigo"))) return;
        try { await fnAdmin({ acao: "atualizar", user_id: u.id, ativo: ativar }); toast("Acesso atualizado.", "ok"); render(); }
        catch (e) { toast(traduz(e), "erro"); }
      });
    });
  }
  function checksClinicas(marcadas) {
    return '<fieldset class="campo" style="border:0;padding:0;margin:0"><span>Clínicas sob responsabilidade</span>' +
      S.clinicas.map(function (c) { return '<label class="check"><input type="checkbox" name="cl" value="' + c.id + '"' + (marcadas.indexOf(c.id) >= 0 ? " checked" : "") + "> " + esc(c.nome) + "</label>"; }).join("") + "</fieldset>";
  }
  function novoUsuario() {
    abrirModal("Novo supervisor",
      '<label class="campo"><span>Nome</span><input class="inp" id="uNome" maxlength="120"></label>' +
      '<div class="grade-2"><label class="campo"><span>Matrícula</span><input class="inp" id="uMat" maxlength="20" inputmode="numeric"></label>' +
      '<label class="campo"><span>Tipo</span><select class="sel" id="uPapel"><option value="supervisor">Supervisor</option><option value="admin">Administrador</option></select></label></div>' +
      checksClinicas(S.clinicas.map(function (c) { return c.id; })) + campoSenha("uSenha"),
      [{ txt: "Cancelar" }, {
        txt: "Cadastrar", classe: "btn--solid", acao: async function () {
          var nome = $("#uNome").value.trim(), mat = $("#uMat").value.trim(), s = $("#uSenha").value;
          if (!nome) throw new Error("Informe o nome.");
          if (normMat(mat).length < 4) throw new Error("Informe a matrícula.");
          var cl = $$("#modalCorpo input[name=cl]:checked").map(function (x) { return x.value; });
          if ($("#uPapel").value === "supervisor" && !cl.length) throw new Error("Marque pelo menos uma clínica.");
          await fnAdmin({ acao: "criar", papel: $("#uPapel").value, nome: nome, matricula: mat, senha: s, clinicas: cl });
          mostrarCredenciais(nome, mat, s);
          return false;
        }
      }]);
  }
  function editarUsuario(u, vinc) {
    var marcadas = vinc.filter(function (v) { return v.supervisor_id === u.id; }).map(function (v) { return v.clinica_id; });
    abrirModal("Editar · " + u.nome,
      '<label class="campo"><span>Nome</span><input class="inp" id="uNome" maxlength="120" value="' + esc(u.nome) + '"></label>' +
      '<label class="campo"><span>Tipo</span><select class="sel" id="uPapel"' + (u.id === S.perfil.id ? " disabled" : "") + ">" +
      ["supervisor", "admin", "agente"].map(function (pp) { return '<option value="' + pp + '"' + (u.papel === pp ? " selected" : "") + ">" + PAPEIS[pp] + "</option>"; }).join("") + "</select></label>" +
      checksClinicas(marcadas) +
      '<p class="small muted">As clínicas só valem para supervisores. O administrador vê todas.</p>',
      (isAdmin() && u.id !== S.perfil.id && u.papel !== "agente" ? [{ txt: "Apagar cadastro", classe: "btn--perigo btn--esq", acao: async function () { await apagarUsuario(u); return false; } }] : []).concat([{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var cl = $$("#modalCorpo input[name=cl]:checked").map(function (x) { return x.value; });
          var body = { acao: "atualizar", user_id: u.id, nome: $("#uNome").value.trim(), clinicas: cl };
          if (u.id !== S.perfil.id) body.papel = $("#uPapel").value;
          await fnAdmin(body);
          if (u.id === S.perfil.id) await carregarBase();
          toast("Usuário atualizado.", "ok");
          render();
        }
      }]));
  }
  async function apagarUsuario(u) {
    var ok = await confirmarApagar("Apagar cadastro de " + PAPEIS[u.papel].toLowerCase() + "?",
      "<p>O cadastro de <b>" + esc(u.nome) + "</b> (" + esc(PAPEIS[u.papel]) + " · Mat. " + esc(u.matricula) + ") será apagado.</p>" +
      "<p><b>Tudo será perdido:</b> o login, o acesso ao sistema e as clínicas vinculadas. Ele não consegue mais entrar.</p>" +
      "<p class='small muted'>Os lançamentos que ele fez ou conferiu continuam no sistema. Se ele também tiver cadastro de agente, esse cadastro continua, só que sem login. Para apenas bloquear o acesso, cancele e use <b>Desativar</b>.</p>",
      "Apagar cadastro");
    if (!ok) return;
    try {
      await fnAdmin({ acao: "apagar_usuario", user_id: u.id, confirmacao: PALAVRA_APAGAR });
      toast("Cadastro de " + u.nome + " apagado.", "ok");
    } catch (e) { toast(traduz(e), "erro"); }
    render();
  }

  /* ---- Clínicas (admin) ---- */
  function subClinicas() {
    $("#sub").innerHTML = '<div class="card"><div class="card__head"><span class="small muted">Dados usados no cabeçalho do FAD-07</span><button class="btn btn--solid btn--sm" type="button" id="novaCl">+ Nova clínica</button></div><div class="lista">' +
      S.clinicas.map(function (c) {
        return '<div class="item"><div class="item__info"><b><i class="' + corClinica(c) + '" style="display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px"></i>' + esc(c.nome) + "</b><span>CUS " + esc(c.cus || "—") + " · Estrato " + esc(c.estrato || "—") + " · CNES " + esc(c.cnes || "—") + " · " + esc(c.endereco || "") + "</span></div>" +
          '<div class="item__acoes"><button class="mini-btn" type="button" data-c="' + c.id + '">Editar</button></div></div>';
      }).join("") + "</div></div>";
    $("#novaCl").addEventListener("click", function () { editarClinica(null); });
    $$("[data-c]").forEach(function (b) { b.addEventListener("click", function () { editarClinica(clinica(b.dataset.c)); }); });
  }
  function editarClinica(c) {
    abrirModal(c ? "Editar clínica" : "Nova clínica",
      '<label class="campo"><span>Nome completo</span><input class="inp" id="cNome" maxlength="120" value="' + esc(c ? c.nome : "") + '"></label>' +
      '<div class="grade-2"><label class="campo"><span>Nome curto</span><input class="inp" id="cCurto" maxlength="40" value="' + esc(c ? c.nome_curto : "") + '"></label>' +
      '<label class="campo"><span>Ordem</span><input class="inp" id="cOrdem" type="number" value="' + esc(c ? c.ordem : S.clinicas.length + 1) + '"></label></div>' +
      '<div class="grade-3"><label class="campo"><span>CUS</span><input class="inp" id="cCus" value="' + esc(c ? c.cus || "" : "") + '"></label>' +
      '<label class="campo"><span>Estrato</span><input class="inp" id="cEst" value="' + esc(c ? c.estrato || "" : "") + '"></label>' +
      '<label class="campo"><span>CNES</span><input class="inp" id="cCnes" value="' + esc(c ? c.cnes || "" : "") + '"></label></div>' +
      '<label class="campo"><span>Endereço</span><input class="inp" id="cEnd" maxlength="200" value="' + esc(c ? c.endereco || "" : "") + '"></label>',
      [{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var d = { nome: $("#cNome").value.trim(), nome_curto: $("#cCurto").value.trim(), ordem: num($("#cOrdem").value), cus: $("#cCus").value.trim() || null, estrato: $("#cEst").value.trim() || null, cnes: $("#cCnes").value.trim() || null, endereco: $("#cEnd").value.trim() || null };
          if (!d.nome || !d.nome_curto) throw new Error("Informe o nome e o nome curto.");
          if (c) await q(sb.from("clinicas").update(d).eq("id", c.id));
          else { d.sigla = d.nome_curto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-") + "-" + Date.now().toString(36); await q(sb.from("clinicas").insert(d)); }
          S.clinicas = await q(sb.from("clinicas").select("*").order("ordem").order("nome"));
          var ctx = await rpc("app_contexto"); S.gestao = ctx.clinicas_gestao || [];
          toast("Clínica salva.", "ok");
          render();
        }
      }]);
  }

  /* ---- Indicadores SVS (admin) ---- */
  function subIndicadores() {
    $("#sub").innerHTML = '<div class="card"><div class="card__head"><span class="small muted">Campos extras do SVS na Rua, além dos campos do FAD-07 (INFOR, VIST, códigos e Outros)</span><button class="btn btn--solid btn--sm" type="button" id="novoInd">+ Novo campo extra</button></div><div class="lista">' +
      S.ind.map(function (i) {
        return '<div class="item"><div class="item__info"><b>' + esc(i.ordem) + ". " + esc(i.nome) + (i.ativo ? "" : ' <span class="badge badge--rascunho">oculto</span>') + "</b><span>" + esc(i.descricao || "") + "</span></div>" +
          '<div class="item__acoes"><button class="mini-btn" type="button" data-i="' + i.id + '">Editar</button></div></div>';
      }).join("") + "</div></div>" +
      aviso("info", "Ocultar um campo não apaga os números já lançados — eles continuam aparecendo no consolidado das ações antigas.");
    $("#novoInd").addEventListener("click", function () { editarIndicador(null); });
    $$("[data-i]").forEach(function (b) { b.addEventListener("click", function () { editarIndicador(S.ind.find(function (i) { return String(i.id) === b.dataset.i; })); }); });
  }
  function editarIndicador(i) {
    abrirModal(i ? "Editar campo extra" : "Novo campo extra do SVS",
      '<label class="campo"><span>Nome</span><input class="inp" id="iNome" maxlength="60" value="' + esc(i ? i.nome : "") + '"></label>' +
      '<label class="campo"><span>Descrição (ajuda para o agente)</span><input class="inp" id="iDesc" maxlength="140" value="' + esc(i ? i.descricao || "" : "") + '"></label>' +
      '<div class="grade-2"><label class="campo"><span>Ordem</span><input class="inp" id="iOrdem" type="number" value="' + esc(i ? i.ordem : S.ind.length + 1) + '"></label>' +
      '<label class="check" style="align-self:end"><input type="checkbox" id="iAtivo"' + (!i || i.ativo ? " checked" : "") + "> Visível para lançamento</label></div>",
      [{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var d = { nome: $("#iNome").value.trim(), descricao: $("#iDesc").value.trim() || null, ordem: num($("#iOrdem").value), ativo: $("#iAtivo").checked };
          if (!d.nome) throw new Error("Informe o nome do campo.");
          if (i) await q(sb.from("svs_indicadores").update(d).eq("id", i.id));
          else await q(sb.from("svs_indicadores").insert(d));
          S.ind = await q(sb.from("svs_indicadores").select("*").order("ordem").order("id"));
          toast("Campo salvo.", "ok");
          render();
        }
      }]);
  }

  /* ---------------- Início ---------------- */
  sb.auth.onAuthStateChange(function (ev) {
    if (ev === "SIGNED_OUT" && S.perfil) { S.perfil = null; telaLogin("Sua sessão terminou. Entre novamente."); }
  });
  iniciar();
})();
