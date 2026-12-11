/* ==================================================================
   Documentos protegidos (boletins, FAD-07, EDL, planilha)
   Os arquivos ficam no Supabase Storage (bucket privado "documentos").
   Só quem entrou no sistema recebe um link temporário para ver ou baixar.
   ================================================================== */
(function () {
  "use strict";
  var BUCKET = "documentos";
  var VALIDADE = 300; // segundos de validade do link
  var cliente = null;

  function carregarScript(src) {
    return new Promise(function (ok, erro) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = function () { erro(new Error("Não foi possível carregar " + src + ". Verifique a internet.")); };
      document.head.appendChild(s);
    });
  }

  async function obterCliente() {
    if (cliente) return cliente;
    if (!window.supabase) await carregarScript("js/vendor/supabase.js");
    if (!window.URUCANIA_CONFIG) await carregarScript("js/config.js");
    var c = window.URUCANIA_CONFIG;
    cliente = window.supabase.createClient(c.supabaseUrl, c.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "urucania-auth" }
    });
    return cliente;
  }

  function SemLogin() { this.semLogin = true; this.message = "É preciso entrar no sistema."; }

  // devolve um link temporário; sem login, lança SemLogin
  async function url(nome, baixar) {
    var sb = await obterCliente();
    var s = await sb.auth.getSession();
    if (!s || !s.data || !s.data.session) throw new SemLogin();
    var r = await sb.storage.from(BUCKET).createSignedUrl(nome, VALIDADE, baixar ? { download: nome } : undefined);
    if (r.error || !r.data) {
      var msg = r.error && r.error.message || "";
      if (/not.?found|não encontrado|404/i.test(msg)) throw new Error("Documento não encontrado.");
      if (/jwt|auth|token|permission|denied|403/i.test(msg)) throw new SemLogin();
      throw new Error("Não foi possível abrir o documento agora. Tente de novo.");
    }
    return r.data.signedUrl;
  }

  /* ---------- avisos (sem depender do CSS de cada página) ---------- */
  function estilos() {
    if (document.getElementById("docsProtCss")) return;
    var st = document.createElement("style");
    st.id = "docsProtCss";
    st.textContent =
      ".dp-fundo{position:fixed;inset:0;background:rgba(10,20,16,.55);display:flex;align-items:center;justify-content:center;z-index:9999;padding:18px;}" +
      ".dp-caixa{background:#fffdf8;color:#14201b;max-width:380px;width:100%;border-radius:18px;padding:22px 20px 18px;box-shadow:0 20px 60px rgba(0,0,0,.3);font-family:inherit;}" +
      ".dp-caixa h3{margin:0 0 8px;font-size:1.15rem;}" +
      ".dp-caixa p{margin:0 0 16px;font-size:.95rem;line-height:1.45;color:#3b4a43;}" +
      ".dp-acoes{display:flex;gap:10px;flex-wrap:wrap;}" +
      ".dp-acoes a,.dp-acoes button{flex:1 1 120px;padding:12px 14px;border-radius:999px;font-weight:700;font-size:.95rem;text-align:center;text-decoration:none;cursor:pointer;border:1.5px solid #1f3a30;}" +
      ".dp-entrar{background:#1f3a30;color:#fff;}" +
      ".dp-fechar{background:transparent;color:#1f3a30;}" +
      ".dp-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#14201b;color:#fff;padding:11px 18px;border-radius:999px;font-size:.92rem;z-index:9999;box-shadow:0 8px 30px rgba(0,0,0,.25);}";
    document.head.appendChild(st);
  }
  function voltarPara() {
    var pagina = location.pathname.split("/").pop() || "index.html";
    return pagina + (location.hash || "");
  }
  function pedirLogin() {
    estilos();
    var antigo = document.getElementById("dpLogin");
    if (antigo) antigo.remove();
    var f = document.createElement("div");
    f.className = "dp-fundo"; f.id = "dpLogin";
    f.innerHTML = '<div class="dp-caixa" role="dialog" aria-modal="true" aria-labelledby="dpTit">' +
      '<h3 id="dpTit">Entre para ver o documento</h3>' +
      "<p>Os documentos do Complexo Urucânia têm dados de moradores e da equipe. Só quem entra no sistema pode ver ou baixar.</p>" +
      '<div class="dp-acoes"><a class="dp-entrar" href="app.html?voltar=' + encodeURIComponent(voltarPara()) + '">Entrar</a>' +
      '<button type="button" class="dp-fechar">Agora não</button></div></div>';
    document.body.appendChild(f);
    var fechar = function () { f.remove(); };
    f.querySelector(".dp-fechar").addEventListener("click", fechar);
    f.addEventListener("click", function (e) { if (e.target === f) fechar(); });
    f.querySelector(".dp-entrar").focus();
  }
  function aviso(txt) {
    estilos();
    var t = document.createElement("div");
    t.className = "dp-toast"; t.textContent = txt;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }
  function tratarErro(e) {
    if (e && e.semLogin) pedirLogin();
    else aviso((e && e.message) || "Não foi possível abrir o documento.");
  }

  /* ---------- botões "Baixar" ---------- */
  document.addEventListener("click", async function (ev) {
    var a = ev.target.closest && ev.target.closest("[data-baixar]");
    if (!a) return;
    ev.preventDefault();
    if (a.dataset.ocupado) return;
    a.dataset.ocupado = "1";
    try { location.href = await url(a.dataset.baixar, true); }
    catch (e) { tratarErro(e); }
    finally { delete a.dataset.ocupado; }
  });

  window.DocsProtegidos = { url: url, pedirLogin: pedirLogin, tratarErro: tratarErro };
})();
