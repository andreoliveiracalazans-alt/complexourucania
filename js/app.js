/* ============================================================
   COMPLEXO URUCÂNIA · SISTEMA
   FAD-07 semanal (seg–sex + extra) · SVS na Rua (quintas)
   Consolidado por agente, por clínica e por ação · Admin
   ============================================================ */
(function () {
  "use strict";

  var CFG = window.URUCANIA_CONFIG;
  var D = window.Datas;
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
  var STATUS = { rascunho: "Rascunho", enviado: "Enviado", conferido: "Conferido", pendente: "Pendente" };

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
    return m;
  }
  async function q(p) { var r = await p; if (r.error) throw new Error(traduz(r.error)); return r.data; }
  async function rpc(nome, args) { return q(sb.rpc(nome, args || {})); }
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
    fad: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M8 8h8M8 12h8M8 16h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    rua: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="9.5" r="2.5" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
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
    if (S.agente || isGestor()) lista.push({ id: "fad7", txt: "FAD-07 semanal", ico: ICO.fad });
    if (S.agente || isGestor()) lista.push({ id: "svs", txt: "SVS na Rua", ico: ICO.rua });
    if (isGestor()) lista.push({ id: "consolidado", txt: "Consolidado FAD-07", ico: ICO.soma });
    if (isGestor()) lista.push({ id: "svs-consolidado", txt: "Consolidado SVS", ico: ICO.grafico });
    if (isGestor()) lista.push({ id: "equipe", txt: isAdmin() ? "Admin" : "Equipe", ico: ICO.equipe });
    return lista;
  }
  function rotaPadrao() { return isGestor() ? "consolidado" : "fad7"; }

  function desenharAbas(atual) {
    var lista = abas();
    $("#appTabs").hidden = !lista.length;
    $("#appTabsIn").innerHTML = lista.map(function (a) {
      return '<a class="app-tab' + (a.id === atual ? " is-on" : "") + '" href="#/' + a.id + '">' + a.ico + esc(a.txt) + "</a>";
    }).join("");
  }

  async function render() {
    if (!S.perfil) return;
    var r = rota();
    var permitidas = abas().map(function (a) { return a.id; });
    var nome = permitidas.indexOf(r.nome) >= 0 ? r.nome : rotaPadrao();
    desenharAbas(nome);
    window.scrollTo(0, 0);
    try {
      if (nome === "fad7") await telaFad7(r.p);
      else if (nome === "svs") await telaSvs(r.p);
      else if (nome === "consolidado") await telaConsolidado(r.p);
      else if (nome === "svs-consolidado") await telaSvsConsolidado(r.p);
      else if (nome === "equipe") await telaEquipe(r.p);
      else $("#view").innerHTML = '<div class="vazio-box">Seu usuário ainda não tem acesso a nenhuma tela. Fale com o administrador.</div>';
    } catch (e) {
      console.error(e);
      $("#view").innerHTML = aviso("erro", "<b>Não foi possível carregar esta tela.</b><br>" + esc(traduz(e)) +
        '<br><button class="lnk" type="button" id="tentar">Tentar de novo</button>');
      var t = $("#tentar"); if (t) t.addEventListener("click", render);
    }
  }
  window.addEventListener("hashchange", render);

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

  async function iniciar() {
    var sess = await sb.auth.getSession();
    if (!sess.data.session) return telaLogin();
    try {
      carregando("Carregando seus dados…");
      await carregarBase();
      render();
    } catch (e) {
      await sb.auth.signOut().catch(function () {});
      S.perfil = null;
      telaLogin(traduz(e));
    }
  }

  $("#btnSair").addEventListener("click", async function () {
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
      "<h1>Entrar no sistema</h1><p>FAD-07 semanal e SVS na Rua · CF Lenice · CF Lourenço · CMS Décio</p></div>" +
      (msgErro ? aviso("erro", esc(msgErro)) : "") +
      '<div class="card">' +
      '<form id="fLogin" autocomplete="on">' +
      '<label class="campo"><span>Matrícula</span><input class="inp" id="lMat" name="username" inputmode="numeric" autocomplete="username" placeholder="Ex.: 231041-5" required></label>' +
      '<label class="campo"><span>Senha</span><input class="inp" id="lSenha" name="password" type="password" autocomplete="current-password" required></label>' +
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

    $("#fLogin").addEventListener("submit", async function (e) {
      e.preventDefault();
      var btn = $("#lBtn"), mat = normMat($("#lMat").value), senha = $("#lSenha").value;
      if (mat.length < 4) { toast("Informe a matrícula.", "erro"); return; }
      ocupado(btn, true, "Entrando…");
      try {
        var r = await sb.auth.signInWithPassword({ email: mat + "@" + CFG.dominioLogin, password: senha });
        if (r.error) throw r.error;
        await carregarBase();
        render();
      } catch (err) {
        await sb.auth.signOut().catch(function () {});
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
      ocupado(btn, true, "Criando…");
      try {
        await fnAdmin({ acao: "bootstrap", matricula: mat, senha: s1, nome: $("#bNome").value, codigo: $("#bCod").value });
        var r = await sb.auth.signInWithPassword({ email: mat + "@" + CFG.dominioLogin, password: s1 });
        if (r.error) throw r.error;
        await carregarBase();
        toast("Administrador criado. Bem-vindo!", "ok");
        ir("equipe", { aba: "usuarios" });
      } catch (err) { toast(traduz(err), "erro"); ocupado(btn, false); }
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

  /* ================================================================
     FAD-07 — LANÇAMENTO SEMANAL
     ================================================================ */
  async function telaFad7(p) {
    var seg = D.segunda(p.get("semana") ? D.parse(p.get("semana")) : D.hoje());
    var agId = agenteInicial(p);
    if (!agId) {
      $("#view").innerHTML = cabecalho("FAD-07 · Resumo semanal", "Lançar semana", "") +
        '<div class="vazio-box">Nenhum agente vinculado a você ainda. ' + (isGestor() ? 'Cadastre a equipe em <a class="lnk" href="#/equipe">Equipe</a>.' : "Fale com o administrador.") + "</div>";
      return;
    }
    carregando();
    var ag = agente(agId) || S.agente;
    var cl = clinica(ag.clinica_id);
    var semana = await q(sb.from("fad7_semanas").select("*, fad7_dias(*)").eq("agente_id", agId).eq("semana_inicio", D.iso(seg)).maybeSingle());
    var gestor = isAdmin() || S.gestao.indexOf(ag.clinica_id) >= 0;
    var status = semana ? semana.status : "rascunho";
    var travado = status === "conferido" && !gestor;
    var dias = {};
    (semana && semana.fad7_dias || []).forEach(function (d) { dias[d.dia] = d; });
    // SVS na Rua da quinta desta semana: preenche a linha de quinta (dia 4)
    var quiIso = D.iso(D.soma(seg, 3));
    var acaoQui = await q(sb.from("svs_acoes").select("id").eq("data", quiIso).maybeSingle());
    var svsQui = acaoQui ? await q(sb.from("svs_lancamentos").select("infor,vist,cod_1exp,cod_2exp,outros").eq("acao_id", acaoQui.id).eq("agente_id", agId).maybeSingle()) : null;
    if (svsQui && !travado) dias[4] = Object.assign({}, dias[4] || {}, svsQui);
    var linkSvs = "#/svs?" + new URLSearchParams({ data: quiIso, agente: agId }).toString();
    var tt = tituloSemana(seg);
    var se = D.se(seg);
    var ehProprio = S.agente && S.agente.id === agId;

    var html = cabecalho("FAD-07 · Resumo semanal",
      ehProprio ? "Minha semana" : "Lançar semana de " + ag.nome,
      "Preencha de segunda a sexta-feira e envie ao supervisor na sexta. O supervisor recebe o consolidado por agente e por clínica.");

    html += '<div class="filtros">' + seletorHtml("selSemana", tt.t, tt.s) + seletorAgente("selAgente", agId) + "</div>";

    html += '<div class="card"><div class="card__head"><h2 style="margin:0">' + esc(ag.nome) + "</h2>" + (semana ? badge(status) : badge("pendente")) + "</div>" +
      '<dl class="ficha-ag">' +
      "<div><dt>Matrícula</dt><dd>" + esc(ag.matricula_exibicao || ag.matricula) + "</dd></div>" +
      "<div><dt>Território</dt><dd>" + esc(ag.territorio || "—") + "</dd></div>" +
      "<div><dt>Unidade</dt><dd>" + esc(cl ? cl.nome_curto : "—") + "</dd></div>" +
      "<div><dt>CUS / Estrato</dt><dd>" + esc(cl ? (cl.cus || "—") + " / " + (cl.estrato || "—") : "—") + "</dd></div>" +
      "<div><dt>Semana</dt><dd>SE " + se.se + "</dd></div>" +
      (ehProprio && S.supervisores.length ? "<div><dt>Supervisor</dt><dd>" + esc(S.supervisores.join(", ")) + "</dd></div>" : "") +
      "</dl>" +
      (semana && semana.enviado_em ? '<p class="small muted" style="margin-top:10px">Enviado em ' + esc(new Date(semana.enviado_em).toLocaleString("pt-BR")) + "</p>" : "") +
      "</div>";

    if (travado) html += aviso("ok", "<b>Semana conferida pelo supervisor.</b> Para corrigir algo, fale com ele — só o supervisor pode alterar agora.");
    else if (status === "conferido") html += aviso("info", "Esta semana já está <b>conferida</b>. Como supervisor, você ainda pode corrigir e salvar.");
    else if (status === "enviado") html += aviso("info", "Semana <b>enviada</b> ao supervisor. Você ainda pode corrigir e enviar de novo até ele conferir.");

    // dias
    var opts = opcoesCodigos();
    html += '<div class="dias" id="dias"><div class="dias__cab"><span>Dia</span><span>INFOR</span><span>VIST</span><span>Cód. 1º exp</span><span>Cód. 2º exp</span><span>Outros</span></div>';
    DIAS.forEach(function (d) {
      var reg = dias[d.n] || {};
      var data = d.n <= 5 ? D.soma(seg, d.n - 1) : null;
      var extra = d.n === 6;
      var vinc = d.n === 4 && svsQui && !travado;
      html += '<div class="dia' + (d.n === 4 ? " is-svs" : "") + (extra ? " is-extra" : "") + '" data-dia="' + d.n + '"' + (vinc ? ' data-svs="1"' : "") + ">" +
        '<div class="dia__tit"><b>' + esc(extra ? "Extra" : d.longo) + "</b>" +
        (extra ? '<span class="mono">fim de semana</span>' : '<span class="mono">' + D.dm(data) + (d.n === 4 ? ' · <span class="badge badge--svs badge--plain">SVS na Rua</span>' : "") + "</span>") +
        (d.n === 4 && !travado ? (vinc
          ? '<a class="vinculo" href="' + linkSvs + '">Vem do SVS na Rua · alterar lá</a>'
          : '<a class="vinculo vinculo--vazio" href="' + linkSvs + '">Preenchida ao lançar o SVS na Rua</a>') : "") +
        "</div>" +
        '<label class="campo c-inf"><span>INFOR</span><input class="inp inp--num" data-c="infor" type="number" inputmode="numeric" min="0" step="1" value="' + esc(reg.infor || "") + '"></label>' +
        '<label class="campo c-vis"><span>VIST</span><input class="inp inp--num" data-c="vist" type="number" inputmode="numeric" min="0" step="1" value="' + esc(reg.vist || "") + '"></label>' +
        '<label class="campo c-c1"><span>Cód. just. 1º exp</span><select class="sel" data-c="cod_1exp">' + opts + "</select></label>" +
        '<label class="campo c-c2"><span>Cód. just. 2º exp</span><select class="sel" data-c="cod_2exp">' + opts + "</select></label>" +
        '<label class="campo c-out"><span>Outros</span><input class="inp" data-c="outros" maxlength="200" value="' + esc(reg.outros || "") + '"></label>' +
        "</div>";
    });
    html += "</div>";

    html += '<div class="barra-fixa"><div class="totais">' +
      '<div class="totais__n"><div><small>TOTAL INFOR</small><b id="totInf">0</b></div><div><small>TOTAL VIST</small><b id="totVis">0</b></div></div>' +
      (travado ? "" :
        '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnRasc" style="border-color:#fff;color:#fff">Salvar<span class="rotulo-longo">rascunho</span></button>' +
        '<button class="btn btn--jade btn--sm" type="button" id="btnEnviar">' +
        (status === "conferido" ? '<span class="rotulo-longo">Salvar correção</span><span class="rotulo-curto">Corrigir</span>'
          : status === "enviado" ? '<span class="rotulo-longo">Reenviar ao supervisor</span><span class="rotulo-curto">Reenviar</span>'
          : '<span class="rotulo-longo">Enviar ao supervisor</span><span class="rotulo-curto">Enviar</span>') + "</button></div>") +
      "</div></div>";

    html += '<div class="card" style="margin-top:16px"><label class="campo"><span>Observações da semana</span><textarea class="txt" id="obs" maxlength="1000" placeholder="Ex.: mudança de território, ocorrências, etc.">' + esc(semana ? semana.observacoes || "" : "") + "</textarea></label>" +
      (travado ? "" : '<div class="acoes" style="margin-top:12px"><button class="mini-btn" type="button" id="btnCod10">Marcar código 10 (dia completo) nos dias úteis sem código</button><button class="mini-btn" type="button" id="btnLimpar">Limpar campos</button></div>') +
      '<details class="codigos"><summary>Ver tabela de códigos de justificativa</summary><ol class="codigos__lista">' +
      S.just.map(function (j) { return "<li><b>" + pad2(j.codigo) + "</b>" + esc(j.descricao) + "</li>"; }).join("") +
      "</ol></details></div>";

    $("#view").innerHTML = html;

    // valores dos selects
    DIAS.forEach(function (d) {
      var reg = dias[d.n] || {};
      var linha = $('.dia[data-dia="' + d.n + '"]');
      $('[data-c="cod_1exp"]', linha).value = reg.cod_1exp == null ? "" : String(reg.cod_1exp);
      $('[data-c="cod_2exp"]', linha).value = reg.cod_2exp == null ? "" : String(reg.cod_2exp);
    });
    if (travado) $$("#dias input, #dias select, #obs").forEach(function (el) { el.disabled = true; });
    $$('#dias .dia[data-svs="1"] input, #dias .dia[data-svs="1"] select').forEach(function (el) { el.disabled = true; });

    function totais() {
      var ti = 0, tv = 0;
      $$("#dias .dia").forEach(function (l) { ti += num($('[data-c="infor"]', l).value); tv += num($('[data-c="vist"]', l).value); });
      $("#totInf").textContent = fmtN(ti); $("#totVis").textContent = fmtN(tv);
    }
    totais();
    $("#dias").addEventListener("input", totais);

    ligarSeletor("selSemana", seg, 7, D.segunda, function (nova) { ir("fad7", { semana: D.iso(nova), agente: agId }); });
    var sa = $("#selAgente");
    if (sa) sa.addEventListener("change", function () { ir("fad7", { semana: D.iso(seg), agente: sa.value }); });

    function coletar() {
      var lista = [];
      $$("#dias .dia").forEach(function (l) {
        var o = { dia: num(l.dataset.dia) };
        $$("[data-c]", l).forEach(function (el) { o[el.dataset.c] = el.value.trim(); });
        if (o.infor || o.vist || o.cod_1exp || o.cod_2exp || o.outros) lista.push(o);
      });
      return lista;
    }
    function validar(lista) {
      for (var i = 0; i < lista.length; i++) {
        var o = lista[i];
        if ((o.infor && !/^\d+$/.test(o.infor)) || (o.vist && !/^\d+$/.test(o.vist))) {
          throw new Error("INFOR e VIST aceitam apenas números inteiros (" + DIAS[o.dia - 1].longo + ").");
        }
      }
    }
    async function salvar(enviar, btn) {
      var lista = coletar();
      validar(lista);
      if (enviar) {
        var semNada = DIAS.slice(0, 5).filter(function (d) {
          return !lista.some(function (o) { return o.dia === d.n && (o.infor || o.vist || o.cod_1exp || o.cod_2exp || o.outros); });
        }).map(function (d) { return d.longo; });
        if (semNada.length) {
          var ok = await confirmar("Enviar mesmo assim?",
            "<p>Estes dias estão sem produção e sem código de justificativa:</p><p><b>" + esc(semNada.join(", ")) + "</b></p><p class='small muted'>Você pode voltar e preencher, ou enviar assim mesmo.</p>",
            "Enviar assim");
          if (!ok) return;
        }
      }
      ocupado(btn, true, enviar ? "Enviando…" : "Salvando…");
      try {
        var r = await rpc("fad7_salvar", { p_agente: agId, p_semana: D.iso(seg), p_dias: lista, p_observacoes: $("#obs").value, p_enviar: !!enviar });
        toast(r.status === "enviado" ? "FAD-07 enviado ao supervisor." : r.status === "conferido" ? "Correção salva." : "Rascunho salvo.", "ok");
        render();
      } catch (e) { toast(traduz(e), "erro"); ocupado(btn, false); }
    }
    var br = $("#btnRasc"), be = $("#btnEnviar");
    if (br) br.addEventListener("click", function () { salvar(false, br).catch(function (e) { toast(traduz(e), "erro"); }); });
    if (be) be.addEventListener("click", function () { salvar(true, be).catch(function (e) { toast(traduz(e), "erro"); }); });
    var b10 = $("#btnCod10");
    if (b10) b10.addEventListener("click", function () {
      var n = 0;
      $$("#dias .dia").forEach(function (l) {
        if (num(l.dataset.dia) > 5) return;
        var c1 = $('[data-c="cod_1exp"]', l), c2 = $('[data-c="cod_2exp"]', l);
        if (!c1.disabled && !c1.value && !c2.value) { c1.value = "10"; c2.value = "10"; n++; }
      });
      toast(n ? "Código 10 marcado em " + n + " dia(s)." : "Todos os dias úteis já têm código.");
    });
    var bl = $("#btnLimpar");
    if (bl) bl.addEventListener("click", async function () {
      if (!(await confirmar("Limpar campos?", "<p>Os campos desta tela serão esvaziados. Nada é apagado do sistema até você salvar.</p>", "Limpar"))) return;
      $$("#dias input:not(:disabled), #dias select:not(:disabled)").forEach(function (el) { el.value = ""; });
      totais();
    });
  }

  function cabecalho(eyebrow, titulo, sub, extraHtml) {
    return '<div class="pg-head"><div><p class="eyebrow">' + esc(eyebrow) + "</p><h1>" + esc(titulo) + "</h1>" +
      (sub ? "<p>" + esc(sub) + "</p>" : "") + "</div>" + (extraHtml || "") + "</div>";
  }

  /* ================================================================
     SVS NA RUA — LANÇAMENTO (quintas-feiras)
     Mesmos campos do FAD-07 (INFOR, VIST, códigos, Outros)
     + campos extras configuráveis (ex.: Pessoas orientadas)
     ================================================================ */
  function opcoesCodigos() {
    return '<option value="">—</option>' + S.just.map(function (j) {
      return '<option value="' + j.codigo + '">' + pad2(j.codigo) + " · " + esc(j.descricao) + "</option>";
    }).join("");
  }
  function extrasSvs(lancs) {
    // campos extras visíveis + ocultos que já tenham números lançados
    return S.ind.filter(function (i) {
      return i.ativo || (lancs || []).some(function (l) { return l && l.valores && l.valores[String(i.id)] != null; });
    });
  }

  async function telaSvs(p) {
    var qui = p.get("data") ? D.quintaDaSemana(D.parse(p.get("data"))) : D.ultimaQuinta(D.hoje());
    var agId = agenteInicial(p);
    if (!agId) {
      $("#view").innerHTML = cabecalho("SVS na Rua", "Lançar quinta-feira", "") +
        '<div class="vazio-box">Nenhum agente vinculado a você ainda.</div>';
      return;
    }
    carregando();
    var ag = agente(agId) || S.agente;
    var cl = clinica(ag.clinica_id);
    var acao = await q(sb.from("svs_acoes").select("*").eq("data", D.iso(qui)).maybeSingle());
    var lanc = acao ? await q(sb.from("svs_lancamentos").select("*").eq("acao_id", acao.id).eq("agente_id", agId).maybeSingle()) : null;
    var valores = lanc ? lanc.valores || {} : {};
    var extras = S.ind.filter(function (i) { return i.ativo; });
    var ehProprio = S.agente && S.agente.id === agId;
    var futuro = qui > D.hoje();

    var html = cabecalho("SVS na Rua · quintas-feiras",
      ehProprio ? "Meu trabalho na quinta" : "Lançar SVS de " + ag.nome,
      "Toda quinta-feira acontece o SVS na Rua. Lance o trabalho do dia com os mesmos campos do FAD-07 — o sistema soma por agente, por clínica e a ação das três clínicas juntas.");
    html += '<div class="filtros">' + seletorHtml("selQui", "Quinta, " + D.dma(qui), (acao && (acao.local || acao.bairro)) ? [acao.local, acao.bairro].filter(Boolean).join(" · ") : "SVS na Rua") +
      seletorAgente("selAgente", agId) + "</div>";

    if (futuro) html += aviso("alerta", "Esta quinta-feira ainda não chegou. Você pode deixar preenchido, mas confira no dia.");

    html += '<div class="card"><div class="card__head"><h2 style="margin:0">Ação de ' + esc(D.dm(qui)) + "</h2>" +
      (lanc ? '<span class="badge badge--enviado">Lançado</span>' : '<span class="badge badge--pendente">Sem lançamento</span>') + "</div>" +
      '<dl class="ficha-ag">' +
      "<div><dt>Local</dt><dd>" + esc(acao && acao.local || "—") + "</dd></div>" +
      "<div><dt>Bairro</dt><dd>" + esc(acao && acao.bairro || "—") + "</dd></div>" +
      "<div><dt>Agente</dt><dd>" + esc(ag.nome) + "</dd></div>" +
      "<div><dt>Matrícula</dt><dd>" + esc(ag.matricula_exibicao || ag.matricula) + "</dd></div>" +
      "<div><dt>Território</dt><dd>" + esc(ag.territorio || "—") + "</dd></div>" +
      "<div><dt>Unidade</dt><dd>" + esc(cl ? cl.nome_curto : "—") + "</dd></div>" +
      "</dl>" +
      (acao && acao.observacoes ? '<p class="small muted" style="margin-top:10px">' + esc(acao.observacoes) + "</p>" : "") +
      (isGestor() ? '<div class="acoes" style="margin-top:12px"><button class="mini-btn" type="button" id="btnAcao">Editar local e bairro da ação</button></div>' : "") +
      "</div>";

    html += '<div class="card"><h2>Produção do dia</h2>' +
      '<p class="small muted" style="margin:-4px 0 12px">Ao salvar, estes números preenchem sozinhos a linha de <b>quinta-feira</b> do FAD-07 ' + (ehProprio ? "da sua semana" : "deste agente") + ".</p>" +
      '<div class="dias"><div class="dias__cab"><span>Dia</span><span>INFOR</span><span>VIST</span><span>Cód. 1º exp</span><span>Cód. 2º exp</span><span>Outros</span></div>' +
      '<div class="dia is-svs" id="svsLinha">' +
      '<div class="dia__tit"><b>Quinta</b><span class="mono">' + D.dm(qui) + ' · <span class="badge badge--svs badge--plain">SVS na Rua</span></span></div>' +
      '<label class="campo c-inf"><span>INFOR</span><input class="inp inp--num" id="sInf" type="number" inputmode="numeric" min="0" step="1" value="' + (lanc && lanc.infor ? esc(lanc.infor) : "") + '"></label>' +
      '<label class="campo c-vis"><span>VIST</span><input class="inp inp--num" id="sVis" type="number" inputmode="numeric" min="0" step="1" value="' + (lanc && lanc.vist ? esc(lanc.vist) : "") + '"></label>' +
      '<label class="campo c-c1"><span>Cód. just. 1º exp</span><select class="sel" id="sC1">' + opcoesCodigos() + "</select></label>" +
      '<label class="campo c-c2"><span>Cód. just. 2º exp</span><select class="sel" id="sC2">' + opcoesCodigos() + "</select></label>" +
      '<label class="campo c-out"><span>Outros</span><input class="inp" id="sOut" maxlength="200" value="' + esc(lanc && lanc.outros || "") + '"></label>' +
      "</div></div>" +
      (extras.length ? '<div class="indicadores" style="margin-top:14px">' + extras.map(function (i) {
        var v = valores[String(i.id)];
        return '<div class="indicador"><label for="ind' + i.id + '">' + esc(i.nome) + "</label>" +
          "<small>" + esc(i.descricao || "") + "</small>" +
          '<input class="inp inp--num" id="ind' + i.id + '" data-ind="' + i.id + '" type="number" inputmode="numeric" min="0" step="1" value="' + (v == null ? "" : esc(v)) + '"></div>';
      }).join("") + "</div>" : "") +
      '<div class="acoes acoes--fim" style="margin-top:14px">' +
      (lanc ? '<button class="btn btn--perigo btn--sm" type="button" id="btnRemover">Remover lançamento</button>' : "") +
      '<button class="btn btn--jade" type="button" id="btnSvs">' + (lanc ? "Salvar alterações" : "Salvar lançamento") + "</button></div>" +
      '<details class="codigos"><summary>Ver tabela de códigos de justificativa</summary><ol class="codigos__lista">' +
      S.just.map(function (j) { return "<li><b>" + pad2(j.codigo) + "</b>" + esc(j.descricao) + "</li>"; }).join("") +
      "</ol></details></div>";

    $("#view").innerHTML = html;
    $("#sC1").value = lanc && lanc.cod_1exp != null ? String(lanc.cod_1exp) : "";
    $("#sC2").value = lanc && lanc.cod_2exp != null ? String(lanc.cod_2exp) : "";

    ligarSeletor("selQui", qui, 7, D.quintaDaSemana, function (nova) { ir("svs", { data: D.iso(nova), agente: agId }); });
    var sa = $("#selAgente");
    if (sa) sa.addEventListener("change", function () { ir("svs", { data: D.iso(qui), agente: sa.value }); });

    $("#btnSvs").addEventListener("click", async function () {
      var btn = this, vals = {}, erro = null;
      var inf = $("#sInf").value.trim(), vis = $("#sVis").value.trim();
      var c1 = $("#sC1").value, c2 = $("#sC2").value, out = $("#sOut").value.trim();
      if ((inf && !/^\d+$/.test(inf)) || (vis && !/^\d+$/.test(vis))) erro = "INFOR e VIST aceitam apenas números inteiros.";
      // preserva números de campos extras que foram ocultados
      Object.keys(valores).forEach(function (k) { if (!extras.some(function (i) { return String(i.id) === k; })) vals[k] = valores[k]; });
      $$("[data-ind]").forEach(function (el) {
        var v = el.value.trim();
        if (v === "") return;
        if (!/^\d+$/.test(v)) erro = "Use apenas números inteiros.";
        vals[el.dataset.ind] = num(v);
      });
      if (erro) { toast(erro, "erro"); return; }
      if (!inf && !vis && !c1 && !c2 && !out && !$$("[data-ind]").some(function (el) { return el.value.trim() !== ""; })) {
        toast("Preencha pelo menos um campo.", "erro"); return;
      }
      ocupado(btn, true);
      try {
        var a = acao || await rpc("svs_acao_garantir", { p_data: D.iso(qui) });
        var rs = await rpc("svs_salvar", {
          p_acao: a.id, p_agente: agId, p_valores: vals, p_observacoes: lanc ? lanc.observacoes : null,
          p_infor: num(inf), p_vist: num(vis),
          p_cod_1exp: c1 ? num(c1) : null, p_cod_2exp: c2 ? num(c2) : null, p_outros: out || null
        });
        toast(rs && rs.fad7 === "conferido"
          ? "SVS salvo. A quinta do FAD-07 não mudou porque a semana já foi conferida pelo supervisor."
          : "SVS na Rua salvo e quinta-feira do FAD-07 preenchida.", "ok");
        render();
      } catch (e) { toast(traduz(e), "erro"); ocupado(btn, false); }
    });
    var br = $("#btnRemover");
    if (br) br.addEventListener("click", async function () {
      if (!(await confirmar("Remover lançamento?", "<p>O lançamento de <b>" + esc(ag.nome) + "</b> no SVS na Rua de " + D.dma(qui) + " será apagado. A linha de quinta do FAD-07 também é limpa, se ainda estiver igual ao SVS.</p>", "Remover", "btn--perigo"))) return;
      try { await rpc("svs_remover", { p_acao: acao.id, p_agente: agId }); toast("Lançamento removido.", "ok"); render(); }
      catch (e) { toast(traduz(e), "erro"); }
    });
    var ba = $("#btnAcao");
    if (ba) ba.addEventListener("click", function () { editarAcao(acao, qui); });
  }

  function editarAcao(acao, qui) {
    abrirModal("SVS na Rua · " + D.dma(qui),
      '<label class="campo"><span>Local / ponto de encontro</span><input class="inp" id="aLocal" maxlength="160" value="' + esc(acao && acao.local || "") + '"></label>' +
      '<label class="campo"><span>Bairro / comunidade</span><input class="inp" id="aBairro" maxlength="120" value="' + esc(acao && acao.bairro || "") + '"></label>' +
      '<label class="campo"><span>Observações da ação</span><textarea class="txt" id="aObs" maxlength="1000">' + esc(acao && acao.observacoes || "") + "</textarea></label>",
      [{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var a = acao || await rpc("svs_acao_garantir", { p_data: D.iso(qui) });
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
    var semanas = await q(sb.from("fad7_semanas").select("*, fad7_dias(*)").eq("semana_inicio", D.iso(seg)));
    await recarregarAgentes();
    var porAgente = {};
    semanas.forEach(function (s) { porAgente[s.agente_id] = s; });
    var blocos = clinicasGestao().map(function (c) {
      var ags = S.agentes.filter(function (a) {
        var s = porAgente[a.id];
        return s ? s.clinica_id === c.id : (a.ativo && a.clinica_id === c.id);
      });
      var linhas = ags.map(function (a) {
        var s = porAgente[a.id] || null;
        return { ag: a, sem: s, soma: somaDias(s), status: s ? s.status : "pendente" };
      });
      var tot = { infor: 0, vist: 0, porDia: {}, cods: {}, enviados: 0, conferidos: 0, pendentes: 0, n: linhas.length };
      DIAS.forEach(function (d) { tot.porDia[d.n] = { infor: 0, vist: 0 }; });
      linhas.forEach(function (l) {
        tot.infor += l.soma.infor; tot.vist += l.soma.vist;
        DIAS.forEach(function (d) { var x = l.soma.porDia[d.n]; if (x) { tot.porDia[d.n].infor += x.infor || 0; tot.porDia[d.n].vist += x.vist || 0; } });
        Object.keys(l.soma.cods).forEach(function (k) { tot.cods[k] = (tot.cods[k] || 0) + l.soma.cods[k]; });
        if (l.status === "enviado") tot.enviados++;
        else if (l.status === "conferido") tot.conferidos++;
        else tot.pendentes++;
      });
      return { cl: c, linhas: linhas, tot: tot };
    });
    return { semanas: semanas, blocos: blocos };
  }

  async function telaConsolidado(p) {
    var seg = D.segunda(p.get("semana") ? D.parse(p.get("semana")) : D.hoje());
    var filtro = p.get("clinica") || "";
    carregando("Consolidando a semana…");
    var dados = await dadosConsolidado(seg);
    var blocos = dados.blocos.filter(function (b) { return !filtro || b.cl.id === filtro; });
    var tt = tituloSemana(seg);

    var g = { infor: 0, vist: 0, n: 0, env: 0, conf: 0, pend: 0 };
    blocos.forEach(function (b) { g.infor += b.tot.infor; g.vist += b.tot.vist; g.n += b.tot.n; g.env += b.tot.enviados; g.conf += b.tot.conferidos; g.pend += b.tot.pendentes; });

    var html = cabecalho("Supervisor · FAD-07", "Consolidado da semana",
      "Soma dos resumos enviados pelos agentes — por agente, por clínica e total geral.",
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnCsv">Baixar planilha (CSV)</button><button class="btn btn--solid btn--sm" type="button" id="btnImp">Imprimir FAD-07</button></div>');
    html += '<div class="filtros">' + seletorHtml("selSemana", tt.t, tt.s) + filtroClinicasHtml(filtro) + "</div>";

    html += '<div class="kpis">' +
      '<div class="kpi"><small>Enviaram</small><b>' + (g.env + g.conf) + "/" + g.n + "</b><span>agentes</span></div>" +
      '<div class="kpi"><small>Conferidos</small><b>' + g.conf + "</b><span>pelo supervisor</span></div>" +
      '<div class="kpi kpi--claro"><small>Pendentes</small><b>' + g.pend + "</b><span>sem envio</span></div>" +
      '<div class="kpi kpi--claro"><small>Total INFOR</small><b>' + fmtN(g.infor) + "</b><span>" + (blocos.length > 1 ? blocos.length + " unidades" : "unidade") + "</span></div>" +
      '<div class="kpi kpi--claro"><small>Total VIST</small><b>' + fmtN(g.vist) + "</b><span>" + (blocos.length > 1 ? blocos.length + " unidades" : "unidade") + "</span></div>" +
      "</div>";

    if (!blocos.length) html += '<div class="vazio-box">Nenhuma clínica vinculada ao seu usuário. Peça ao administrador para vincular.</div>';

    blocos.forEach(function (b) {
      var c = b.cl;
      var aConferir = b.linhas.filter(function (l) { return l.status === "enviado"; });
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2><i class="' + corClinica(c) + '"></i>' + esc(c.nome) + "</h2>" +
        '<div class="acoes"><span class="small muted mono">CUS ' + esc(c.cus || "—") + " · Estrato " + esc(c.estrato || "—") + "</span>" +
        (aConferir.length ? '<button class="mini-btn" type="button" data-conferir="' + c.id + '">Conferir ' + aConferir.length + " enviado(s)</button>" : "") +
        "</div></div>";
      html += '<div class="tabela-wrap"><table class="tabela"><thead><tr><th class="col-fixa">Agente</th>' +
        DIAS.map(function (d) { return '<th class="n">' + esc(d.curto) + (d.n <= 5 ? " " + D.dm(D.soma(seg, d.n - 1)) : "") + "</th>"; }).join("") +
        '<th class="n">INFOR</th><th class="n">VIST</th><th>Justificativas</th><th>Status</th></tr></thead><tbody>';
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
          "<td>" + (Object.keys(l.soma.cods).sort(function (a, z) { return a - z; }).map(function (k) { return '<span class="cod" title="' + esc((S.just.find(function (j) { return String(j.codigo) === k; }) || {}).descricao || "") + '">' + codTxt(k) + "×" + l.soma.cods[k] + "</span>"; }).join("") || '<span class="vazio">—</span>') + "</td>" +
          "<td>" + badge(l.status) + "</td></tr>";
      });
      html += "</tbody><tfoot><tr><td class=\"col-fixa\">TOTAL DA UNIDADE</td>" +
        DIAS.map(function (d) { var x = b.tot.porDia[d.n]; return '<td class="n"><span class="iv">' + x.infor + " <i>·</i> " + x.vist + "</span></td>"; }).join("") +
        '<td class="n">' + fmtN(b.tot.infor) + '</td><td class="n">' + fmtN(b.tot.vist) + "</td><td colspan=\"2\" class=\"small\">" + (b.tot.enviados + b.tot.conferidos) + "/" + b.tot.n + " enviaram</td></tr></tfoot></table></div>";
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
        '<div class="tabela-wrap"><table class="tabela"><thead><tr><th class="col-fixa">Unidade</th><th class="n">Agentes</th><th class="n">Enviaram</th><th class="n">Conferidos</th>' +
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
    html += '<p class="small muted">Nas colunas dos dias: <b class="mono">INFOR · VIST</b> e, abaixo, os códigos do 1º/2º expediente. Toque em um agente para abrir o FAD-07 dele.</p>';

    $("#view").innerHTML = html;
    ligarSeletor("selSemana", seg, 7, D.segunda, function (nova) { ir("consolidado", { semana: D.iso(nova), clinica: filtro }); });
    $$("#filtroCl [data-cl]").forEach(function (b) { b.addEventListener("click", function () { ir("consolidado", { semana: D.iso(seg), clinica: b.dataset.cl }); }); });
    $$("tr[data-ag]").forEach(function (tr) { tr.addEventListener("click", function () { ir("fad7", { semana: D.iso(seg), agente: tr.dataset.ag }); }); });
    $$("[data-conferir]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        var b = blocos.find(function (x) { return x.cl.id === btn.dataset.conferir; });
        var ids = b.linhas.filter(function (l) { return l.status === "enviado"; }).map(function (l) { return l.sem.id; });
        if (!(await confirmar("Conferir semana", "<p>Marcar como <b>conferidos</b> os " + ids.length + " FAD-07 enviados da " + esc(b.cl.nome_curto) + "?</p><p class='small muted'>Depois de conferido, o agente não consegue mais alterar. Você continua podendo corrigir.</p>", "Conferir"))) return;
        try { await rpc("fad7_conferir", { p_ids: ids, p_conferir: true }); toast("Semana conferida.", "ok"); render(); }
        catch (e) { toast(traduz(e), "erro"); }
      });
    });
    $("#btnCsv").addEventListener("click", function () { csvFad7(seg, blocos); });
    $("#btnImp").addEventListener("click", function () { imprimirFad7(seg, blocos); });
  }

  function baixarCsv(nome, linhas) {
    var txt = "﻿" + linhas.map(function (l) {
      return l.map(function (v) { v = v == null ? "" : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(";");
    }).join("\r\n");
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
        if (!l.sem) { L.push([D.dma(seg), se.se, b.cl.nome, b.cl.cus, b.cl.estrato, l.ag.matricula_exibicao || l.ag.matricula, l.ag.nome, l.ag.territorio, "", "", "", "", "", "", "", "Pendente"]); return; }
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
          html += '<tr class="fp-tot"><td colspan="2">TOTAL</td><td>' + l.soma.infor + "</td><td>" + l.soma.vist + '</td><td colspan="3" class="l">' + (l.sem ? esc(STATUS[l.status]) : "NÃO ENVIADO") + "</td></tr></tbody></table></div>";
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
     CONSOLIDADO SVS NA RUA (supervisor / admin)
     ================================================================ */
  function cardCodigos(cods) {
    var ks = Object.keys(cods).sort(function (a, z) { return a - z; });
    if (!ks.length) return "";
    return '<div class="just-resumo">' + ks.map(function (k) {
      var j = S.just.find(function (x) { return String(x.codigo) === k; });
      return "<span><b>" + codTxt(k) + "</b> " + esc(j ? j.descricao : "") + ": " + cods[k] + " exp.</span>";
    }).join("") + "</div>";
  }

  async function telaSvsConsolidado(p) {
    var qui = p.get("data") ? D.quintaDaSemana(D.parse(p.get("data"))) : D.ultimaQuinta(D.hoje());
    var filtro = p.get("clinica") || "";
    carregando("Consolidando o SVS na Rua…");
    var res = await Promise.all([
      q(sb.from("svs_acoes").select("*").eq("data", D.iso(qui)).maybeSingle()),
      q(sb.from("svs_acoes").select("id,data,local,bairro,svs_lancamentos(infor,vist,clinica_id)").order("data", { ascending: false }).limit(12)),
      recarregarAgentes()
    ]);
    var acao = res[0], hist = res[1];
    var lancs = acao ? await q(sb.from("svs_lancamentos").select("*").eq("acao_id", acao.id)) : [];
    var inds = extrasSvs(lancs);
    var porAg = {}; lancs.forEach(function (l) { porAg[l.agente_id] = l; });

    function novoTot() { var t = { infor: 0, vist: 0, cods: {}, ext: {} }; inds.forEach(function (i) { t.ext[i.id] = 0; }); return t; }
    function somar(t, l) {
      t.infor += l.infor || 0; t.vist += l.vist || 0;
      [l.cod_1exp, l.cod_2exp].forEach(function (c) { if (c != null) t.cods[c] = (t.cods[c] || 0) + 1; });
      inds.forEach(function (i) { t.ext[i.id] += num(l.valores && l.valores[String(i.id)]); });
    }

    var blocos = clinicasGestao().filter(function (c) { return !filtro || c.id === filtro; }).map(function (c) {
      var ags = S.agentes.filter(function (a) { var l = porAg[a.id]; return l ? l.clinica_id === c.id : (a.ativo && a.clinica_id === c.id); });
      var linhas = ags.map(function (a) { return { ag: a, l: porAg[a.id] || null }; });
      var tot = novoTot(), lancaram = 0;
      linhas.forEach(function (x) { if (x.l) { lancaram++; somar(tot, x.l); } });
      return { cl: c, linhas: linhas, tot: tot, lancaram: lancaram };
    });
    var geral = novoTot(), nAg = 0, nLanc = 0;
    blocos.forEach(function (b) {
      nAg += b.linhas.length; nLanc += b.lancaram;
      geral.infor += b.tot.infor; geral.vist += b.tot.vist;
      Object.keys(b.tot.cods).forEach(function (k) { geral.cods[k] = (geral.cods[k] || 0) + b.tot.cods[k]; });
      inds.forEach(function (i) { geral.ext[i.id] += b.tot.ext[i.id]; });
    });

    var html = cabecalho("Supervisor · SVS na Rua", "Consolidado da ação",
      "Trabalho de quinta-feira somado por agente, por clínica e da ação com as três clínicas juntas.",
      '<div class="acoes"><button class="btn btn--ghost btn--sm" type="button" id="btnCsv">Baixar planilha (CSV)</button><button class="btn btn--solid btn--sm" type="button" id="btnImp">Imprimir</button></div>');
    html += '<div class="filtros">' + seletorHtml("selQui", "Quinta, " + D.dma(qui), acao && (acao.local || acao.bairro) ? [acao.local, acao.bairro].filter(Boolean).join(" · ") : "SVS na Rua") + filtroClinicasHtml(filtro) + "</div>";

    html += '<div class="card card--tight"><div class="card__head" style="margin:0"><div><b>Local:</b> ' + esc(acao && acao.local || "não informado") + " · <b>Bairro:</b> " + esc(acao && acao.bairro || "não informado") + "</div>" +
      '<button class="mini-btn" type="button" id="btnAcao">Editar dados da ação</button></div></div>';

    html += '<div class="kpis"><div class="kpi"><small>Lançaram</small><b>' + nLanc + "/" + nAg + "</b><span>agentes</span></div>" +
      '<div class="kpi kpi--claro"><small>Total INFOR</small><b>' + fmtN(geral.infor) + "</b><span>total da ação</span></div>" +
      '<div class="kpi kpi--claro"><small>Total VIST</small><b>' + fmtN(geral.vist) + "</b><span>total da ação</span></div>" +
      inds.map(function (i) { return '<div class="kpi kpi--claro"><small>' + esc(i.nome) + "</small><b>" + fmtN(geral.ext[i.id]) + "</b><span>total da ação</span></div>"; }).join("") + "</div>";

    if (!acao) html += aviso("info", "Ainda não há lançamentos para esta quinta-feira. Os agentes lançam em <b>SVS na Rua</b>; você também pode lançar por eles.");

    blocos.forEach(function (b) {
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2><i class="' + corClinica(b.cl) + '"></i>' + esc(b.cl.nome) + '</h2><span class="small muted">' + b.lancaram + "/" + b.linhas.length + " lançaram</span></div>" +
        '<div class="tabela-wrap"><table class="tabela tabela--ind"><thead><tr><th class="col-fixa">Agente</th>' +
        '<th class="n">INFOR</th><th class="n">VIST</th><th class="n">Cód. 1º exp</th><th class="n">Cód. 2º exp</th><th>Outros</th>' +
        inds.map(function (i) { return '<th class="n" title="' + esc(i.descricao || "") + '">' + esc(i.nome) + "</th>"; }).join("") +
        "<th>Situação</th></tr></thead><tbody>" +
        (b.linhas.length ? b.linhas.map(function (x) {
          var l = x.l;
          return '<tr class="is-link" data-ag="' + x.ag.id + '"><td class="col-fixa"><b>' + esc(x.ag.nome) + '</b><span class="sub">' + esc(x.ag.matricula_exibicao || x.ag.matricula) + " · " + esc(x.ag.territorio || "—") + "</span></td>" +
            (l ? '<td class="n">' + fmtN(l.infor) + '</td><td class="n">' + fmtN(l.vist) + '</td><td class="n">' + (codTxt(l.cod_1exp) || '<span class="vazio">—</span>') + '</td><td class="n">' + (codTxt(l.cod_2exp) || '<span class="vazio">—</span>') + "</td><td>" + (l.outros ? esc(l.outros) : '<span class="vazio">—</span>') + "</td>"
              : '<td class="n vazio">—</td><td class="n vazio">—</td><td class="n vazio">—</td><td class="n vazio">—</td><td class="vazio">—</td>') +
            inds.map(function (i) { var v = l ? l.valores[String(i.id)] : null; return v == null ? '<td class="n vazio">—</td>' : '<td class="n">' + fmtN(v) + "</td>"; }).join("") +
            "<td>" + (l ? '<span class="badge badge--enviado">Lançado</span>' : badge("pendente")) + "</td></tr>";
        }).join("") : '<tr><td colspan="' + (inds.length + 7) + '" class="muted">Nenhum agente nesta unidade.</td></tr>') +
        '</tbody><tfoot><tr><td class="col-fixa">TOTAL DA UNIDADE</td><td class="n">' + fmtN(b.tot.infor) + '</td><td class="n">' + fmtN(b.tot.vist) + "</td><td></td><td></td><td></td>" +
        inds.map(function (i) { return '<td class="n">' + fmtN(b.tot.ext[i.id]) + "</td>"; }).join("") + "<td></td></tr></tfoot></table></div>" +
        cardCodigos(b.tot.cods) + "</section>";
    });

    if (blocos.length > 1) {
      html += '<section class="clinica-bloco"><div class="clinica-bloco__cab"><h2>Total da ação · ' + blocos.length + " clínicas juntas</h2></div>" +
        '<div class="tabela-wrap"><table class="tabela tabela--ind"><thead><tr><th class="col-fixa">Unidade</th><th class="n">Lançaram</th><th class="n">INFOR</th><th class="n">VIST</th>' +
        inds.map(function (i) { return '<th class="n">' + esc(i.nome) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        blocos.map(function (b) {
          return '<tr><td class="col-fixa"><b>' + esc(b.cl.nome_curto) + '</b></td><td class="n">' + b.lancaram + "/" + b.linhas.length + '</td><td class="n">' + fmtN(b.tot.infor) + '</td><td class="n">' + fmtN(b.tot.vist) + "</td>" +
            inds.map(function (i) { return '<td class="n">' + fmtN(b.tot.ext[i.id]) + "</td>"; }).join("") + "</tr>";
        }).join("") +
        '<tr class="total-geral"><td class="col-fixa">TOTAL DA AÇÃO</td><td class="n">' + nLanc + "/" + nAg + '</td><td class="n">' + fmtN(geral.infor) + '</td><td class="n">' + fmtN(geral.vist) + "</td>" +
        inds.map(function (i) { return '<td class="n">' + fmtN(geral.ext[i.id]) + "</td>"; }).join("") + "</tr>" +
        "</tbody></table></div>" + cardCodigos(geral.cods) + "</section>";
    }

    // histórico
    html += '<section class="card"><h2>Últimas ações</h2>' + (hist.length ? '<div class="lista">' + hist.map(function (h) {
      var ls = h.svs_lancamentos || [], ti = 0, tv = 0;
      ls.forEach(function (l) { ti += l.infor || 0; tv += l.vist || 0; });
      return '<a class="item" href="#/svs-consolidado?data=' + h.data + '"><div class="item__info"><b>Quinta, ' + D.dma(h.data) + "</b><span>" + esc([h.local, h.bairro].filter(Boolean).join(" · ") || "Local não informado") + "</span></div>" +
        '<span class="small mono">' + ls.length + " lançamento(s) · INFOR " + fmtN(ti) + " · VIST " + fmtN(tv) + "</span></a>";
    }).join("") + "</div>" : '<p class="muted small">Nenhuma ação registrada ainda.</p>') + "</section>";

    $("#view").innerHTML = html;
    ligarSeletor("selQui", qui, 7, D.quintaDaSemana, function (nova) { ir("svs-consolidado", { data: D.iso(nova), clinica: filtro }); });
    $$("#filtroCl [data-cl]").forEach(function (b) { b.addEventListener("click", function () { ir("svs-consolidado", { data: D.iso(qui), clinica: b.dataset.cl }); }); });
    $$("tr[data-ag]").forEach(function (tr) { tr.addEventListener("click", function () { ir("svs", { data: D.iso(qui), agente: tr.dataset.ag }); }); });
    $("#btnAcao").addEventListener("click", function () { editarAcao(acao, qui); });

    $("#btnCsv").addEventListener("click", function () {
      var L = [["Data", "Local", "Bairro", "Unidade", "Matrícula", "Agente", "Território", "INFOR", "VIST", "Cód. 1º exp", "Cód. 2º exp", "Outros"].concat(inds.map(function (i) { return i.nome; }))];
      blocos.forEach(function (b) {
        b.linhas.forEach(function (x) {
          if (!x.l) return;
          L.push([D.dma(qui), acao && acao.local || "", acao && acao.bairro || "", b.cl.nome, x.ag.matricula_exibicao || x.ag.matricula, x.ag.nome, x.ag.territorio || "",
            x.l.infor, x.l.vist, codTxt(x.l.cod_1exp), codTxt(x.l.cod_2exp), x.l.outros || ""]
            .concat(inds.map(function (i) { var v = x.l.valores[String(i.id)]; return v == null ? "" : v; })));
        });
        L.push([D.dma(qui), "", "", b.cl.nome, "", "TOTAL DA UNIDADE", "", b.tot.infor, b.tot.vist, "", "", ""].concat(inds.map(function (i) { return b.tot.ext[i.id]; })));
      });
      L.push([D.dma(qui), "", "", "", "", "TOTAL DA AÇÃO", "", geral.infor, geral.vist, "", "", ""].concat(inds.map(function (i) { return geral.ext[i.id]; })));
      baixarCsv("svs-na-rua-" + D.iso(qui) + ".csv", L);
    });

    $("#btnImp").addEventListener("click", function () {
      var cab = "<tr><th>Mat.</th><th>Agente</th><th>Território</th><th>INFOR</th><th>VIST</th><th>Cód. 1º exp</th><th>Cód. 2º exp</th><th>Outros</th>" + inds.map(function (i) { return "<th>" + esc(i.nome) + "</th>"; }).join("") + "</tr>";
      var h = '<div class="fp-pag"><h2>SVS NA RUA · QUINTA-FEIRA ' + D.dma(qui) + " · COMPLEXO URUCÂNIA (CAP 5.3)</h2>" +
        "<p>Local: <b>" + esc(acao && acao.local || "—") + "</b> · Bairro: <b>" + esc(acao && acao.bairro || "—") + "</b></p>";
      blocos.forEach(function (b) {
        h += '<h2 style="font-size:10pt;margin-top:4mm">' + esc(b.cl.nome.toUpperCase()) + " · CUS " + esc(b.cl.cus || "") + " · ESTRATO " + esc(b.cl.estrato || "") + "</h2><table><thead>" + cab + "</thead><tbody>" +
          b.linhas.map(function (x) {
            var l = x.l || {};
            return "<tr><td>" + esc(x.ag.matricula_exibicao || x.ag.matricula) + '</td><td class="l">' + esc(x.ag.nome) + "</td><td>" + esc(x.ag.territorio || "") + "</td>" +
              "<td>" + (x.l ? l.infor : "") + "</td><td>" + (x.l ? l.vist : "") + "</td><td>" + codTxt(l.cod_1exp) + "</td><td>" + codTxt(l.cod_2exp) + '</td><td class="l">' + esc(l.outros || "") + "</td>" +
              inds.map(function (i) { var v = x.l ? l.valores[String(i.id)] : null; return "<td>" + (v == null ? "" : v) + "</td>"; }).join("") + "</tr>";
          }).join("") +
          '<tr class="fp-tot"><td colspan="3">TOTAL DA UNIDADE</td><td>' + b.tot.infor + "</td><td>" + b.tot.vist + '</td><td colspan="3"></td>' + inds.map(function (i) { return "<td>" + b.tot.ext[i.id] + "</td>"; }).join("") + "</tr></tbody></table>";
      });
      h += '<h2 style="font-size:10pt;margin-top:5mm">TOTAL DA AÇÃO (' + blocos.length + ' UNIDADE' + (blocos.length > 1 ? "S" : "") + ')</h2><table><thead><tr><th>Lançaram</th><th>INFOR</th><th>VIST</th>' + inds.map(function (i) { return "<th>" + esc(i.nome) + "</th>"; }).join("") + "</tr></thead><tbody><tr class=\"fp-tot\"><td>" + nLanc + "/" + nAg + "</td><td>" + geral.infor + "</td><td>" + geral.vist + "</td>" + inds.map(function (i) { return "<td>" + geral.ext[i.id] + "</td>"; }).join("") + "</tr></tbody></table>" +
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
    if (isAdmin()) subs.push({ id: "usuarios", txt: "Supervisores e usuários" }, { id: "clinicas", txt: "Clínicas" }, { id: "indicadores", txt: "Campos extras do SVS" });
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
      [{ txt: "Cancelar" }, {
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
      }]);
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
      [{ txt: "Cancelar" }, {
        txt: "Salvar", classe: "btn--solid", acao: async function () {
          var cl = $$("#modalCorpo input[name=cl]:checked").map(function (x) { return x.value; });
          var body = { acao: "atualizar", user_id: u.id, nome: $("#uNome").value.trim(), clinicas: cl };
          if (u.id !== S.perfil.id) body.papel = $("#uPapel").value;
          await fnAdmin(body);
          if (u.id === S.perfil.id) await carregarBase();
          toast("Usuário atualizado.", "ok");
          render();
        }
      }]);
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
