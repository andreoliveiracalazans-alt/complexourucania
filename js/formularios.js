/* ==================================================================
   Formulários oficiais preenchidos pelo sistema
   - PEBA · controle semanal (1 página, paisagem)
   - FAD-07 · resumo semanal dos boletins (2 páginas; a 2ª sai em branco)
   Os PDFs originais ficam em assets/docs/ e o texto é escrito por cima
   de cada campo com a biblioteca pdf-lib (carregada só quando precisa).
   ================================================================== */
(function (raiz) {
  "use strict";

  // ficam no bucket privado "documentos" do Supabase; o app informa o link temporário (api.resolverUrl)
  var MODELOS = {
    peba: "peba-controle-semanal.pdf",
    resumo: "fad-07-resumo-semanal.pdf"
  };
  var LIB = "js/vendor/pdf-lib.min.js";
  var cacheModelo = {};

  function carregarLib() {
    if (raiz.PDFLib) return Promise.resolve(raiz.PDFLib);
    return new Promise(function (ok, erro) {
      var s = document.createElement("script");
      s.src = LIB;
      s.onload = function () { raiz.PDFLib ? ok(raiz.PDFLib) : erro(new Error("Gerador de PDF indisponível.")); };
      s.onerror = function () { erro(new Error("Não foi possível carregar o gerador de PDF. Verifique a internet.")); };
      document.head.appendChild(s);
    });
  }
  async function carregarModelo(tipo) {
    if (cacheModelo[tipo]) return cacheModelo[tipo];
    var url = api.resolverUrl ? await api.resolverUrl(MODELOS[tipo]) : "assets/docs/" + MODELOS[tipo];
    var r = await fetch(url);
    if (!r.ok) throw new Error("Formulário em branco não encontrado (" + MODELOS[tipo] + ").");
    cacheModelo[tipo] = await r.arrayBuffer();
    return cacheModelo[tipo];
  }

  /* ---------- texto ---------- */
  function txt(v) {
    if (v == null) return "";
    return String(v).replace(/[✓✔]/g, "X").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[^\x20-\x7E -ÿ–—…€]/g, "");
  }
  function n(v) { return v == null || v === "" ? "" : String(v); }
  function dec(v) {
    if (v == null || v === "" || isNaN(Number(v))) return "";
    var s = (Math.round(Number(v) * 100) / 100).toFixed(2).replace(/\.?0+$/, "");
    return s.replace(".", ",");
  }
  function um(v) { return v == null ? "" : (Math.round(Number(v) * 10) / 10).toFixed(1).replace(".", ","); }
  function somaExp(a, b) {
    if (!a && !b) return null;
    a = a || { prog: 0, trab: 0, outros: 0 }; b = b || { prog: 0, trab: 0, outros: 0 };
    return { prog: a.prog + b.prog, trab: a.trab + b.trab, outros: a.outros + b.outros };
  }
  function pct(v) { return v == null ? "" : String(v).replace(".", ",") + "%"; }
  function ajustar(fonte, t, tam, larg, min) {
    t = txt(t);
    var s = tam;
    while (s > min && fonte.widthOfTextAtSize(t, s) > larg) s -= 0.25;
    if (fonte.widthOfTextAtSize(t, s) > larg) {
      while (t.length > 1 && fonte.widthOfTextAtSize(t + "…", s) > larg) t = t.slice(0, -1);
      t = t.replace(/[\s,;·-]+$/, "") + "…";
    }
    return { t: t, s: s, w: fonte.widthOfTextAtSize(t, s) };
  }

  /* ================================================================
     PEBA · controle semanal (vetorial, 842 × 595,6 pt)
     Coordenadas medidas no PDF: x em pt, y = distância do topo.
     ================================================================ */
  var PEBA = {
    alt: 595.56,
    linhas1: [91.5, 110.55, 129.55, 148.65, 167.65, 186.25], total1: 205.75,
    linhas2: [259.2, 278.2, 297.2, 316.2, 335.2, 353.9], total2: 373.4,
    linhas3: [420.8, 443.3, 465.7, 488.2, 510.7, 533.2], total3: 555.3,
    dia: { x: 58.5, w: 32 },
    col1: [
      ["R", 109.4, 33], ["C", 144.2, 33], ["TB", 178.4, 33], ["PE", 212.9, 33], ["O", 247.2, 33], ["TOTAL", 282.4, 34],
      ["INFOR", 317.6, 33], ["FECH", 352.1, 33], ["ABAND", 386.6, 33], ["VAZIO", 420.2, 30], ["PTOTAL", 453.2, 32],
      ["LARV", 487.3, 32], ["FOCAL", 521.7, 33], ["ALTER", 556.1, 32], ["INSP", 590.8, 33], ["FOCO", 624.3, 30], ["CAPA", 656.2, 30]
    ],
    quart: { x: 674.5, w: 109 },
    // absenteísmo: PROG, TRAB, outros e TOTAL (= outros)
    col3: [["prog", 108.7, 32], ["trab", 143.2, 32], ["outros", 452.0, 31], ["total", 486.5, 31]],
    col2: [
      ["iA1", 109.4, 33], ["iA2", 144.2, 33], ["iB", 178.4, 33], ["iC", 212.9, 33], ["iD1", 247.2, 33], ["iD2", 282.4, 34],
      ["iE", 317.6, 33], ["iTot", 352.1, 33], ["tA1", 386.6, 33], ["tA2", 420.2, 30], ["tB", 453.2, 32], ["tC", 487.3, 32],
      ["tD1", 521.7, 33], ["tD2", 556.1, 32], ["tE", 590.8, 33], ["tTot", 624.3, 30], ["elim", 656.2, 30],
      ["dCaixa", 689.2, 31], ["dOutros", 723.6, 33], ["semNec", 763.5, 43]
    ],
    cab: {
      territorio: [108.5, 36.6, 152], nome: [87.5, 50.2, 175], cus: [308.5, 37.6, 56], estrato: [304, 50.2, 60],
      localidade: [423, 37.6, 212], subloc: [436, 50.2, 200], semana: [679, 38.6, 106]
    }
  };

  function valoresPeba(s, total) {
    // s = soma de um dia (ou da semana); total = linha de total (imprime zeros)
    var v = {};
    if (!s) return v;
    function q(k, x) { v[k] = x ? String(x) : (total ? "0" : ""); }
    q("R", s.res_residencia); q("C", s.res_comercio); q("TB", s.res_tb); q("O", s.res_outros);
    v.TOTAL = String(s.res_total || 0);
    q("INFOR", s.imoveis_informados); q("FECH", s.pend_fechado); q("ABAND", s.pend_abandonado); q("VAZIO", s.pend_vazio);
    v.PTOTAL = String(s.pend_total || 0);
    v.LARV = s.larv_qtd ? dec(s.larv_qtd) : (total ? "0" : "");
    v.INSP = String(s.res_total || 0);
    ["a1", "a2", "b", "c", "d1", "d2", "e"].forEach(function (t) {
      var k = t.toUpperCase();
      q("i" + k, s["insp_" + t]); q("t" + k, s["trat_" + t]);
    });
    v.iTot = String(s.insp_total || 0); v.tTot = String(s.trat_total || 0);
    q("elim", s.eliminados); q("dCaixa", s.dificil_caixa); q("dOutros", s.dificil_outros); q("semNec", s.sem_necessidade);
    return v;
  }

  function desenharPeba(L, pag, f, fb, folha, tinta) {
    var H = PEBA.alt;
    function esq(t, x, topo, larg, tam, fonte) {
      var a = ajustar(fonte || f, t, tam, larg, 5);
      if (a.t) pag.drawText(a.t, { x: x, y: H - topo - a.s * 0.36, size: a.s, font: fonte || f, color: tinta });
    }
    function centro(t, cx, topo, larg, tam, fonte) {
      var a = ajustar(fonte || f, t, tam, larg - 2, 5);
      if (a.t) pag.drawText(a.t, { x: cx - a.w / 2, y: H - topo - a.s * 0.36, size: a.s, font: fonte || f, color: tinta });
    }
    var c = folha.cab, k = PEBA.cab;
    function cabTxt(campo, valor) { var p = k[campo]; esq(valor, p[0], p[1] - 3.2, p[2], 9, fb); }
    cabTxt("territorio", c.territorio); cabTxt("nome", c.nomePeba); cabTxt("cus", c.cus); cabTxt("estrato", c.estrato);
    cabTxt("localidade", c.bairro); cabTxt("subloc", c.subloc); cabTxt("semana", c.semanaTxt);

    function bloco(linhas, totTopo, cols, extra) {
      folha.dias.forEach(function (d, i) {
        var topo = linhas[i];
        centro(d.rotulo, PEBA.dia.x + PEBA.dia.w / 2, topo, PEBA.dia.w, 7, fb);
        if (!d.s) return;
        var v = valoresPeba(d.s, false);
        cols.forEach(function (col) { if (v[col[0]]) centro(v[col[0]], col[1], topo, col[2], 8.5, f); });
        if (extra) extra(d, topo);
      });
      var vt = valoresPeba(folha.tot, true);
      cols.forEach(function (col) { if (vt[col[0]] != null && vt[col[0]] !== "") centro(vt[col[0]], col[1], totTopo, col[2], 8.5, fb); });
    }
    bloco(PEBA.linhas1, PEBA.total1, PEBA.col1, function (d, topo) {
      if (d.quartConcl) esq(d.quartConcl, PEBA.quart.x, topo, PEBA.quart.w, 7.5, f);
    });
    if (folha.quartConclTotal) esq(folha.quartConclTotal, PEBA.quart.x, PEBA.total1, PEBA.quart.w, 7.5, fb);
    bloco(PEBA.linhas2, PEBA.total2, PEBA.col2);
    folha.dias.forEach(function (d, i) { centro(d.rotulo, PEBA.dia.x + PEBA.dia.w / 2, PEBA.linhas3[i], PEBA.dia.w, 7, fb); });

    // absenteísmo: segunda a sexta + EXTRA (sábado e domingo somados)
    var ex = folha.expediente || { dias: [], total: null };
    var linhasExp = [ex.dias[0], ex.dias[1], ex.dias[2], ex.dias[3], ex.dias[4], somaExp(ex.dias[5], ex.dias[6])];
    function linhaExp(e, topo, fonte) {
      if (!e) return;
      var v = { prog: um(e.prog), trab: um(e.trab), outros: um(e.outros), total: um(e.outros) };
      PEBA.col3.forEach(function (col) { centro(v[col[0]], col[1], topo, col[2], 8.5, fonte); });
    }
    linhasExp.forEach(function (e, i) { linhaExp(e, PEBA.linhas3[i], f); });
    linhaExp(ex.total, PEBA.total3, fb);
  }

  /* ================================================================
     FAD-07 · Resumo semanal (digitalizado a 300 dpi, conteúdo deitado)
     Células medidas na imagem "em pé" (3483 × 2448 px).
     Ponto (u, v) da imagem em pé → PDF: x = v, y = u, texto girado 90°.
     ================================================================ */
  var K = 72 / 300;
  var RES = {"ra":[168,337,135,54],"bairro":[433,335,542,54],"subloc":[1244,334,564,53],"unidade":[2140,332,563,55],"estrato":[2851,332,166,53],"territorio":[3195,333,213,53],"ciclo":[203,396,160,57],"semana":[532,395,162,57],"LI":[1126,393,112,57],"RT":[1623,393,112,57],"PVE":[1841,393,112,57],"OVT":[2154,392,111,57],"quarteirao":[2566,391,279,57],"tpPve":[311,457,664,57],"codigo":[1361,456,418,55],"visita":[2059,454,624,57],"mes":[3065,454,343,56],"tpAcao":[311,519,664,56],"principal":[1151,517,112,56],"apoio":[1391,518,111,54],"nomeEvento":[1894,516,606,56],"qtNotif":[3099,516,309,55],"R":[190,912,225,55],"C":[419,912,225,53],"TB":[648,912,225,53],"O":[877,911,225,54],"resTotal":[1107,910,225,54],"tratL1":[1338,910,223,54],"tratL2":[1566,910,224,53],"perifocal":[1795,910,223,53],"aeroImovel":[2025,909,222,54],"aeroComodo":[2252,908,223,55],"inspecionados":[2482,908,413,54],"amostras":[2901,908,414,54],"informados":[191,1187,385,55],"recusado":[583,1186,386,55],"fechado":[974,1185,387,55],"abandonado":[1366,1185,386,54],"vazio":[1757,1185,385,54],"recuperado":[2147,1184,387,54],"pendTotal":[2538,1184,386,53],"pendPct":[2929,1183,386,54],"l1Tipo":[191,1521,256,55],"l1Qtd":[452,1521,257,54],"l1Un":[713,1520,256,54],"l1Dep":[974,1519,255,54],"l2Tipo":[1236,1519,255,54],"l2Qtd":[1496,1519,256,54],"l2Un":[1757,1519,255,53],"l2Dep":[2017,1518,255,54],"iA1":[452,1796,142,54],"iA2":[599,1795,143,55],"iB":[747,1795,142,54],"iC":[894,1795,143,54],"iD1":[1042,1794,142,55],"iD2":[1189,1794,143,55],"iE":[1337,1794,142,54],"iTot":[1484,1794,141,54],"tA1":[452,1855,142,53],"tA2":[599,1855,143,53],"tB":[747,1854,142,54],"tC":[894,1854,143,53],"tD1":[1042,1854,142,53],"tD2":[1189,1854,143,53],"tE":[1337,1854,142,53],"tTot":[1484,1853,141,54],"elim":[1632,1853,332,54],"vedados":[1969,1852,332,54],"dificil":[2306,1852,334,54],"semNec":[2644,1851,333,54],"semAcao":[2982,1851,332,54],"respNome":[666,2068,1798,56],"respMat":[2667,2068,335,53],"respData":[2667,2127,335,53]};
  // "( )" das marcações, centro em px da imagem em pé
  var MARCAS = { concSim: [3095, 421], concNao: [3259, 421], supervisor: [702, 2157], agente: [982, 2157] };
  // página 2 · Resumo do absenteísmo: linhas Domingo…Sábado e Total (centro em px), colunas [x, largura]
  var ABS = {
    linhas: { 6: 1120.5, 0: 1179.5, 1: 1238, 2: 1297.5, 3: 1356.5, 4: 1416, 5: 1474.5 }, total: 1533.5,
    cols: { prog: [335, 251], trab: [591, 250], outros: [2884, 250], total: [3139, 249] }
  };
  var ESQUERDA = { bairro: 1, subloc: 1, unidade: 1, quarteirao: 1, tpPve: 1, codigo: 1, visita: 1, mes: 1, tpAcao: 1, nomeEvento: 1, respNome: 1 };

  function desenharResumo(L, pags, f, fb, folha, tinta) {
    var rot = L.degrees(90), pag = pags[0];
    function escrever(t, u0, vBase, tam, fonte, alvo) {
      (alvo || pag).drawText(t, { x: vBase, y: u0, size: tam, font: fonte, color: tinta, rotate: rot });
    }
    function cel(nome, valor, tam, fonte) {
      var r = RES[nome];
      if (!r || valor == null || valor === "") return;
      fonte = fonte || f;
      var largura = r[2] * K - 5;
      var a = ajustar(fonte, valor, tam || 9, largura, 5);
      var u0 = ESQUERDA[nome] ? r[0] * K + 3 : (r[0] + r[2] / 2) * K - a.w / 2;
      var vBase = (r[1] + r[3] / 2) * K + a.s * 0.36;
      escrever(a.t, u0, vBase, a.s, fonte);
    }
    function marca(nome) {
      var p = MARCAS[nome], tam = 9;
      var w = fb.widthOfTextAtSize("X", tam);
      escrever("X", p[0] * K - w / 2, p[1] * K + tam * 0.36, tam, fb);
    }
    var c = folha.cab, t = folha.tot;
    cel("ra", c.ra, 9, fb); cel("bairro", c.bairro, 9, fb); cel("subloc", c.subloc, 9, fb); cel("unidade", c.unidade, 8.5, fb);
    cel("estrato", c.estrato, 9, fb); cel("territorio", c.territorio, 8.5, fb); cel("ciclo", c.ciclo, 9, fb); cel("semana", c.semana, 9, fb);
    ["LI", "RT", "PVE", "OVT"].forEach(function (a) { if (c.acoes && c.acoes[a]) cel(a, "X", 10, fb); });
    cel("quarteirao", c.quarteirao, 8.5);
    if (c.concluido === true) marca("concSim"); else if (c.concluido === false) marca("concNao");
    cel("tpPve", c.tpPve, 8.5); cel("codigo", c.codigo, 8.5); cel("visita", c.visita, 8.5); cel("mes", c.mes, 8.5);
    cel("tpAcao", c.tpAcao, 8.5); if (c.principal) cel("principal", "X", 10, fb); if (c.apoio) cel("apoio", "X", 10, fb);
    cel("nomeEvento", c.nomeEvento, 8.5); cel("amostras", c.amostras || "", 9.5, fb); cel("qtNotif", c.qtNotif || "");

    cel("R", n(t.res_residencia || 0)); cel("C", n(t.res_comercio || 0)); cel("TB", n(t.res_tb || 0)); cel("O", n(t.res_outros || 0));
    cel("resTotal", n(t.res_total || 0), 9.5, fb); cel("inspecionados", n(t.res_total || 0), 9.5, fb);

    cel("informados", n(t.imoveis_informados || 0), 9.5, fb);
    cel("recusado", n(t.pend_recusado || 0)); cel("fechado", n(t.pend_fechado || 0)); cel("abandonado", n(t.pend_abandonado || 0)); cel("vazio", n(t.pend_vazio || 0));
    cel("pendTotal", n(t.pend_total || 0), 9.5, fb); cel("pendPct", pct(t.pend_pct), 9.5, fb);

    var lv = folha.larvicidas || [];
    [["l1", lv[0]], ["l2", lv[1]]].forEach(function (p) {
      var x = p[1]; if (!x) return;
      cel(p[0] + "Tipo", x.tipo, 8.5); cel(p[0] + "Qtd", dec(x.qtd)); cel(p[0] + "Un", x.unidade, 8.5); cel(p[0] + "Dep", x.dep ? String(x.dep) : "");
    });

    ["a1", "a2", "b", "c", "d1", "d2", "e"].forEach(function (d) {
      var k = d.toUpperCase();
      cel("i" + k, n(t["insp_" + d] || 0)); cel("t" + k, n(t["trat_" + d] || 0));
    });
    cel("iTot", n(t.insp_total || 0), 9.5, fb); cel("tTot", n(t.trat_total || 0), 9.5, fb);
    cel("elim", n(t.eliminados || 0)); cel("vedados", n(t.vedados || 0));
    cel("dificil", n((t.dificil_caixa || 0) + (t.dificil_outros || 0)) + ((t.dificil_caixa || t.dificil_outros) ? "  (caixa " + (t.dificil_caixa || 0) + " · outros " + (t.dificil_outros || 0) + ")" : ""), 8.5);
    cel("semNec", n(t.sem_necessidade || 0)); cel("semAcao", n(t.sem_acao || 0), 9.5, fb);

    var r = folha.responsavel || {};
    cel("respNome", r.nome, 9, fb); cel("respMat", r.matricula, 9, fb);
    cel("respData", folha.dataAcao || "", 9, fb); // só nos FAD-07 de trabalhos (SVS, PVE, ovitrampa)
    if (r.funcao === "supervisor") marca("supervisor"); else if (r.funcao === "agente") marca("agente");

    // página 2: absenteísmo (programado, trabalhado, outros e total = outros)
    var p2 = pags[1], ex = folha.expediente;
    if (!p2 || !ex) return;
    function celAbs(col, yc, valor, fonte) {
      if (valor === "") return;
      var c2 = ABS.cols[col], tam = 9.5;
      var w = fonte.widthOfTextAtSize(valor, tam);
      escrever(valor, (c2[0] + c2[1] / 2) * K - w / 2, yc * K + tam * 0.36, tam, fonte, p2);
    }
    function linhaAbs(e, yc, fonte) {
      if (!e) return;
      celAbs("prog", yc, um(e.prog), fonte); celAbs("trab", yc, um(e.trab), fonte);
      celAbs("outros", yc, um(e.outros), fonte); celAbs("total", yc, um(e.outros), fonte);
    }
    for (var i = 0; i < 7; i++) linhaAbs(ex.dias[i], ABS.linhas[i], f);
    linhaAbs(ex.total, ABS.total, fb);
  }

  /* ================================================================ */
  async function gerar(tipo, folhas, opcoes) {
    opcoes = opcoes || {};
    if (!MODELOS[tipo]) throw new Error("Formulário desconhecido: " + tipo);
    if (!folhas || !folhas.length) throw new Error("Nada para imprimir.");
    var L = opcoes.lib || await carregarLib();
    var bytes = opcoes.modelo || await carregarModelo(tipo);
    var modelo = await L.PDFDocument.load(bytes);
    var doc = await L.PDFDocument.create();
    doc.setTitle(opcoes.titulo || (tipo === "peba" ? "PEBA - controle semanal" : "FAD-07 - resumo semanal"));
    doc.setCreator("Sistema Complexo Urucânia");
    doc.setProducer("Complexo Urucânia · pdf-lib");
    var f = await doc.embedFont(L.StandardFonts.Helvetica);
    var fb = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var tinta = L.rgb(0.05, 0.16, 0.5);
    var indices = modelo.getPageIndices();
    var comVerso = tipo === "resumo" && opcoes.verso !== false;
    for (var i = 0; i < folhas.length; i++) {
      var pags = await doc.copyPages(modelo, comVerso ? indices : [0]);
      pags.forEach(function (p) { doc.addPage(p); });
      if (tipo === "peba") desenharPeba(L, pags[0], f, fb, folhas[i], tinta);
      else desenharResumo(L, pags, f, fb, folhas[i], tinta);
    }
    return doc.save();
  }

  var api = { gerar: gerar, MODELOS: MODELOS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Formularios = api;
})(typeof window !== "undefined" ? window : globalThis);
