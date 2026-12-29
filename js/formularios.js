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
    resumo: "fad-07-resumo-semanal.pdf",
    boletim: "fad-01-producao-diaria.pdf", // FAD-01: Boletim diário (frente) + Resumo do trabalho de campo (verso)
    relatorio: "relatorio-tecnico-arboviroses.pdf", // Relatório Técnico de Vigilância Ambiental em Saúde - Arboviroses
    ferias: "requerimento-ferias.pdf" // Solicitação de férias (S/SUBPAV/CAP-5.3/CGA/DRH)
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
  // largura do texto como ele sai no PDF: o drawText não aplica kerning, mas o widthOfTextAtSize aplica
  // (em MAIÚSCULAS a diferença passa de 1%); por isso mede letra por letra
  function medir(fonte, t, s) {
    t = String(t == null ? "" : t);
    var c = fonte.__larg || (fonte.__larg = {}), w = 0;
    for (var i = 0; i < t.length; i++) {
      var ch = t[i];
      if (c[ch] == null) c[ch] = fonte.widthOfTextAtSize(ch, 1000) / 1000;
      w += c[ch];
    }
    return w * s;
  }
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
    while (s > min && medir(fonte, t, s) > larg) s -= 0.25;
    if (medir(fonte, t, s) > larg) {
      while (t.length > 1 && medir(fonte, t + "…", s) > larg) t = t.slice(0, -1);
      t = t.replace(/[\s,;·-]+$/, "") + "…";
    }
    return { t: t, s: s, w: medir(fonte, t, s) };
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
      ["INFOR", 310.3, 15], ["RECUS", 325.8, 15], ["FECH", 352.1, 33], ["ABAND", 386.6, 33], ["VAZIO", 420.2, 30], ["PTOTAL", 453.2, 32],
      ["LARV", 487.3, 32], ["FOCAL", 521.7, 33], ["ALTER", 556.1, 32], ["INSP", 590.8, 33], ["FOCO", 624.3, 30], ["CAPA", 656.2, 30]
    ],
    quart: { x: 674.5, w: 109 },
    // absenteísmo: PROG, TRAB, outros e TOTAL (= outros)
    col3: [["prog", 108.7, 32], ["trab", 143.2, 32], ["outros", 452.0, 31], ["total", 486.5, 31]],
    // OBSERVAÇÕES do absenteísmo (linhas de 22,6 pt): descrição do "Outros"
    obs: { x: 502.8, w: 282.2, alt: 22.6 },
    col2: [
      ["iA1", 109.4, 33], ["iA2", 144.2, 33], ["iB", 178.4, 33], ["iC", 212.9, 33], ["iD1", 247.2, 33], ["iD2", 282.4, 34],
      ["iE", 317.6, 33], ["iTot", 352.1, 33], ["tA1", 386.6, 33], ["tA2", 420.2, 30], ["tB", 453.2, 32], ["tC", 487.3, 32],
      ["tD1", 521.7, 33], ["tD2", 556.1, 32], ["tE", 590.8, 33], ["tTot", 624.3, 30], ["elim", 656.2, 30],
      ["dCaixa", 689.2, 31], ["dOutros", 723.6, 33], ["semNec", 751.3, 21], ["semAcao", 773.9, 21]
    ],
    // coluna "SEM Necessidade" do modelo, dividida em "Sem necess." e "Sem ação"
    divSemNec: { x0: 740.38, x1: 784.78, meio: 762.58, topoCab: 226.85, fimCab: 249.29, fim: 383.95 },
    // coluna "INFOR" do modelo, dividida em "INF" (imóveis informados) e "REC" (recusado)
    divInfor: { x0: 302.57, x1: 333.53, meio: 318.05, topoCab: 68.54, fimCab: 81.62, fim: 214.25 },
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
    q("INFOR", s.imoveis_informados); q("RECUS", s.pend_recusado); q("FECH", s.pend_fechado); q("ABAND", s.pend_abandonado); q("VAZIO", s.pend_vazio);
    v.PTOTAL = String(s.pend_total || 0);
    v.LARV = s.larv_qtd ? dec(s.larv_qtd) : (total ? "0" : "");
    v.INSP = String(s.res_total || 0);
    ["a1", "a2", "b", "c", "d1", "d2", "e"].forEach(function (t) {
      var k = t.toUpperCase();
      q("i" + k, s["insp_" + t]); q("t" + k, s["trat_" + t]);
    });
    v.iTot = String(s.insp_total || 0); v.tTot = String(s.trat_total || 0);
    q("elim", s.eliminados); q("dCaixa", s.dificil_caixa); q("dOutros", s.dificil_outros); q("semNec", s.sem_necessidade);
    q("semAcao", s.sem_acao);
    return v;
  }

  // divide a coluna "SEM Necessidade" do PEBA em duas: "Sem necess." e "Sem ação"
  function dividirSemNecessidade(L, pag, f) {
    var H = PEBA.alt, d = PEBA.divSemNec, preto = L.rgb(0, 0, 0);
    pag.drawRectangle({ x: d.x0 + 0.3, y: H - d.fimCab + 0.2, width: d.x1 - d.x0 - 0.6, height: d.fimCab - d.topoCab - 0.4, color: L.rgb(1, 1, 1) });
    pag.drawLine({ start: { x: d.meio, y: H - d.topoCab }, end: { x: d.meio, y: H - d.fim }, thickness: 0.72, color: preto });
    var tam = 5.7, meioE = (d.x0 + d.meio) / 2, meioD = (d.meio + d.x1) / 2;
    var cab = function (t, cx, base) { pag.drawText(t, { x: cx - medir(f, t, tam) / 2, y: H - base, size: tam, font: f, color: preto }); };
    cab("Sem", meioE, 235.6); cab("necess.", meioE, 243.6);
    cab("Sem", meioD, 235.6); cab("ação", meioD, 243.6);
  }

  // divide a coluna "INFOR" do PEBA em "INF" (informados) e "REC" (recusado), que o modelo não tem
  function dividirInfor(L, pag, f) {
    var H = PEBA.alt, d = PEBA.divInfor, preto = L.rgb(0, 0, 0);
    pag.drawRectangle({ x: d.x0 + 0.3, y: H - d.fimCab + 0.2, width: d.x1 - d.x0 - 0.6, height: d.fimCab - d.topoCab - 0.4, color: L.rgb(1, 1, 1) });
    pag.drawLine({ start: { x: d.meio, y: H - d.topoCab }, end: { x: d.meio, y: H - d.fim }, thickness: 0.72, color: preto });
    var tam = 6.4, base = H - (d.topoCab + d.fimCab) / 2 - tam * 0.36;
    [["INF", (d.x0 + d.meio) / 2], ["REC", (d.meio + d.x1) / 2]].forEach(function (x) {
      pag.drawText(x[0], { x: x[1] - medir(f, x[0], tam) / 2, y: base, size: tam, font: f, color: preto });
    });
  }

  function desenharPeba(L, pag, f, fb, folha, tinta) {
    var H = PEBA.alt;
    dividirSemNecessidade(L, pag, f);
    dividirInfor(L, pag, f);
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

    // OBSERVAÇÕES: o que foi o "Outros" de cada dia (sábado e domingo juntos na linha EXTRA)
    var obsDe = function (d, pre) { return d && d.obs ? d.obs.map(function (t) { return pre + t; }) : []; };
    var obsLinhas = [0, 1, 2, 3, 4].map(function (i) { return obsDe(ex.dias[i], ""); });
    obsLinhas.push(obsDe(ex.dias[5], "Sáb ").concat(obsDe(ex.dias[6], "Dom ")));
    obsLinhas.forEach(function (itens, i) { desenharObs(pag, f, itens, PEBA.linhas3[i], H, tinta); });
  }

  // Escreve as descrições numa célula de Observações: cada item começa numa linha e quebra por palavras.
  // Começa em 7 pt e diminui até caber (2 linhas; 3 linhas a partir de 6 pt); se ainda não couber, corta com "…".
  function quebrarObs(fonte, itens, s, larg) {
    var linhas = [];
    itens.forEach(function (item) {
      var atual = "";
      txt(item).split(" ").forEach(function (p) {
        var tenta = atual ? atual + " " + p : p;
        if (!atual || medir(fonte, tenta, s) <= larg) atual = tenta;
        else { linhas.push(atual); atual = p; }
      });
      if (atual) linhas.push(atual);
    });
    return linhas;
  }
  function desenharObs(pag, fonte, itens, centro, H, tinta) {
    if (!itens || !itens.length) return;
    var larg = PEBA.obs.w - 6, s = 7, linhas, max;
    for (; s >= 5; s -= 0.25) {
      max = s <= 6 ? 3 : 2;
      linhas = quebrarObs(fonte, itens, s, larg);
      if (linhas.length <= max && linhas.every(function (l) { return medir(fonte, l, s) <= larg; })) break;
    }
    if (s < 5) {
      s = 5; max = 3; linhas = quebrarObs(fonte, itens, s, larg);
      if (linhas.length > max) { linhas = linhas.slice(0, max); linhas[max - 1] += "…"; }
      linhas = linhas.map(function (l) {
        if (medir(fonte, l, s) <= larg) return l;
        while (l.length > 1 && medir(fonte, l + "…", s) > larg) l = l.slice(0, -1);
        return l + "…";
      });
    }
    var gap = s * 1.15, meio = H - centro, topo = meio + (linhas.length * gap) / 2;
    linhas.forEach(function (l, k) {
      pag.drawText(l, { x: PEBA.obs.x + 3, y: topo - gap * k - gap * 0.78, size: s, font: fonte, color: tinta });
    });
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
    // célula que aceita duas linhas quando o texto não cabe em uma (ex.: Nome do evento com nº do Sinan e do chamado)
    function celDuasLinhas(nome, valor, tam) {
      var r = RES[nome];
      if (!r || valor == null || valor === "") return;
      var t = txt(valor), largura = r[2] * K - 5, s;
      if (medir(f, t, 7) <= largura) { cel(nome, t, tam); return; }
      var pal = t.split(" "), melhor = null;
      for (s = 7; s >= 4.5 && !melhor; s -= 0.25) {
        for (var i = 1; i < pal.length; i++) {
          var l1 = pal.slice(0, i).join(" "), l2 = pal.slice(i).join(" ");
          if (medir(f, l1, s) <= largura && medir(f, l2, s) <= largura) { melhor = [l1, l2, s]; break; }
        }
      }
      if (!melhor) { cel(nome, t, tam); return; }
      var meio = (r[1] + r[3] / 2) * K, gap = melhor[2] * 1.12;
      [melhor[0], melhor[1]].forEach(function (l, k) {
        escrever(l, r[0] * K + 3, meio + (k === 0 ? -gap / 2 : gap / 2) + melhor[2] * 0.36, melhor[2], f);
      });
    }
    function marca(nome) {
      var p = MARCAS[nome], tam = 9;
      var w = medir(fb, "X", tam);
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
    celDuasLinhas("nomeEvento", c.nomeEvento, 8.5); cel("amostras", c.amostras || "", 9.5, fb); cel("qtNotif", c.qtNotif || "");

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
    cel("respData", folha.dataAcao || "", 9, fb); // data escolhida na pergunta "Antes de imprimir"
    if (r.funcao === "supervisor") marca("supervisor"); else if (r.funcao === "agente") marca("agente");

    // página 2: absenteísmo (programado, trabalhado, outros e total = outros)
    var p2 = pags[1], ex = folha.expediente;
    if (!p2 || !ex) return;
    function celAbs(col, yc, valor, fonte) {
      if (valor === "") return;
      var c2 = ABS.cols[col], tam = 9.5;
      var w = medir(fonte, valor, tam);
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

  /* ================================================================
     FAD-01 · Boletim diário (frente) e Resumo do trabalho de campo (verso)
     Mesmo esquema do FAD-07: digitalizado a 300 dpi, células [u, v, largura, altura]
     medidas na imagem "em pé" (3483 × 2448 px).
     ================================================================ */
  var BOL = {
    ra: [187, 305, 132, 60], bairro: [442, 305, 526, 60], subloc: [1225, 305, 523, 60], unidade: [2074, 305, 590, 60],
    estrato: [2806, 305, 148, 60], territorio: [3125, 305, 306, 60],
    ciclo: [217, 365, 103, 62], semana: [482, 365, 111, 62], LI: [649, 365, 111, 62], PVE: [858, 365, 110, 62],
    RT: [1100, 365, 110, 62], OVT: [1407, 365, 109, 62], tpPve: [1725, 365, 650, 62], nomeEvento: [2765, 365, 667, 62],
    mes: [483, 427, 110, 59], visita: [858, 427, 110, 59], tpAcao: [1180, 427, 546, 59], principal: [1892, 427, 94, 59],
    apoio: [2107, 427, 94, 59], qtNotif: [2553, 427, 190, 59], codigo: [3121, 427, 310, 59], quarteirao: [3121, 118, 310, 70]
  };
  var BOL_MARCAS = { concSim: [3156, 223], concNao: [3319, 223] };
  // linhas da tabela (topo de cada linha) e colunas [u, largura]
  var BOL_LINHAS = [757, 820, 885, 950, 1015, 1080, 1145, 1210, 1274, 1339, 1404, 1469, 1534, 1599], BOL_ALT = 63;
  var BOL_COLS = { logradouro: [114, 734], numero: [848, 138], tipo: [986, 107], situacao: [1093, 105] };
  var BOL2 = {
    LI: [490, 231, 119, 59], PVE: [1015, 231, 118, 59], RT: [1516, 231, 118, 59], OVT: [1841, 231, 118, 59], quarteirao: [2272, 231, 495, 59],
    R: [53, 504, 151, 58], C: [204, 504, 152, 58], TB: [356, 504, 150, 58], O: [506, 504, 152, 58], resTotal: [658, 504, 150, 58],
    informados: [1906, 504, 216, 58], recusa: [2122, 504, 175, 58], fechado: [2297, 504, 176, 58], aband: [2473, 504, 175, 58],
    vazio: [2648, 504, 175, 58], recup: [2823, 504, 176, 58], pendTotal: [2999, 504, 175, 58],
    nome: [1744, 2261, 1087, 56], matricula: [3027, 2261, 341, 56], data: [3027, 2320, 341, 55]
  };
  var BOL2_MARCAS = { concSim: [3038, 262], concNao: [3201, 262] };
  var BOL_ESQ = { bairro: 1, subloc: 1, unidade: 1, tpPve: 1, nomeEvento: 1, tpAcao: 1, codigo: 1, quarteirao: 1, territorio: 1, nome: 1, logradouro: 1 };

  // escreve deitado (girado 90°) dentro de uma célula [u, v, w, h] da imagem em pé
  function celDeitada(L, pag, caixa, valor, tam, fonte, tinta, esquerda) {
    if (!caixa || valor == null || valor === "") return;
    var a = ajustar(fonte, valor, tam || 9, caixa[2] * K - 5, 4.5);
    var u0 = esquerda ? caixa[0] * K + 3 : (caixa[0] + caixa[2] / 2) * K - a.w / 2;
    var vBase = (caixa[1] + caixa[3] / 2) * K + a.s * 0.36;
    pag.drawText(a.t, { x: vBase, y: u0, size: a.s, font: fonte, color: tinta, rotate: L.degrees(90) });
  }
  function marcaDeitada(L, pag, p, fb, tinta) {
    var tam = 9, w = medir(fb, "X", tam);
    pag.drawText("X", { x: p[1] * K + tam * 0.36, y: p[0] * K - w / 2, size: tam, font: fb, color: tinta, rotate: L.degrees(90) });
  }

  function desenharBoletim(L, pags, f, fb, folha, tinta) {
    var c = folha.cab, t = folha.tot, b = folha.boletim || {}, p1 = pags[0], p2 = pags[1];
    var cel = function (pag, mapa, nome, valor, tam, fonte) { celDeitada(L, pag, mapa[nome], valor, tam, fonte || f, tinta, BOL_ESQ[nome]); };
    // frente: cabeçalho
    cel(p1, BOL, "ra", c.ra, 9, fb); cel(p1, BOL, "bairro", c.bairro, 9, fb); cel(p1, BOL, "subloc", c.subloc, 9, fb);
    cel(p1, BOL, "unidade", c.unidade, 8.5, fb); cel(p1, BOL, "estrato", c.estrato, 9, fb); cel(p1, BOL, "territorio", c.territorio, 8.5, fb);
    cel(p1, BOL, "ciclo", c.ciclo, 9, fb); cel(p1, BOL, "semana", c.semana, 9, fb);
    ["LI", "RT", "PVE", "OVT"].forEach(function (a) { if (c.acoes && c.acoes[a]) cel(p1, BOL, a, "X", 10, fb); });
    cel(p1, BOL, "tpPve", c.tpPve, 8.5); cel(p1, BOL, "nomeEvento", c.nomeEvento, 8.5); cel(p1, BOL, "mes", b.mes || c.mes, 8.5);
    cel(p1, BOL, "visita", c.visita, 8.5); cel(p1, BOL, "tpAcao", c.tpAcao, 8.5);
    if (c.principal) cel(p1, BOL, "principal", "X", 10, fb); if (c.apoio) cel(p1, BOL, "apoio", "X", 10, fb);
    cel(p1, BOL, "qtNotif", c.qtNotif || ""); cel(p1, BOL, "codigo", c.codigo, 8.5); cel(p1, BOL, "quarteirao", c.quarteirao, 9, fb);
    if (c.concluido === true) marcaDeitada(L, p1, BOL_MARCAS.concSim, fb, tinta); else if (c.concluido === false) marcaDeitada(L, p1, BOL_MARCAS.concNao, fb, tinta);
    // frente: uma linha por visita (logradouro, nº, tipo, situação)
    (b.linhas || []).slice(0, BOL_LINHAS.length).forEach(function (ln, i) {
      var v0 = BOL_LINHAS[i];
      Object.keys(BOL_COLS).forEach(function (k) {
        var col = BOL_COLS[k];
        celDeitada(L, p1, [col[0], v0, col[1], BOL_ALT], ln[k], k === "logradouro" ? 8.5 : 9, f, tinta, BOL_ESQ[k]);
      });
    });
    if (!p2) return;
    // verso: Resumo do trabalho de campo
    ["LI", "RT", "PVE", "OVT"].forEach(function (a) { if (c.acoes && c.acoes[a]) cel(p2, BOL2, a, "X", 10, fb); });
    cel(p2, BOL2, "quarteirao", c.quarteirao, 9, fb);
    if (c.concluido === true) marcaDeitada(L, p2, BOL2_MARCAS.concSim, fb, tinta); else if (c.concluido === false) marcaDeitada(L, p2, BOL2_MARCAS.concNao, fb, tinta);
    cel(p2, BOL2, "R", n(t.res_residencia || 0)); cel(p2, BOL2, "C", n(t.res_comercio || 0)); cel(p2, BOL2, "TB", n(t.res_tb || 0));
    cel(p2, BOL2, "O", n(t.res_outros || 0)); cel(p2, BOL2, "resTotal", n(t.res_total || 0), 9.5, fb);
    cel(p2, BOL2, "informados", n(t.imoveis_informados || 0)); cel(p2, BOL2, "recusa", n(t.pend_recusado || 0));
    cel(p2, BOL2, "fechado", n(t.pend_fechado || 0)); cel(p2, BOL2, "aband", n(t.pend_abandonado || 0)); cel(p2, BOL2, "vazio", n(t.pend_vazio || 0));
    cel(p2, BOL2, "pendTotal", n(t.pend_total || 0), 9.5, fb);
    var r = folha.responsavel || {};
    cel(p2, BOL2, "nome", r.nome, 9, fb); cel(p2, BOL2, "matricula", r.matricula, 9, fb); cel(p2, BOL2, "data", folha.dataAcao || "", 9, fb);
  }

  /* ================================================================
     Monitoramento por Ovitrampa (desenhado do zero, A4 deitado 842 × 595 pt)
     Só sai na retirada. Uma página por agente (até 24 ovitrampas).
     ================================================================ */
  var MON_COLS = [
    ["CÓD. DA OVT", 40, "codigo"], ["ACOMP APOIO", 24, "", 1], ["RA", 18, "ra", 1], ["CÓD BAIRRO", 22, "bairro", 1], ["CÓD SUB LOC", 22, "subloc", 1],
    ["ESTRATO", 22, "estrato", 1], ["UNID. SAÚDE", 22, "cus", 1], ["TERRITÓRIO", 48, "territorio"], ["DATA COLOCAÇÃO", 42, "colocacao"],
    ['STATUS?? ("1"/"2"/"3")', 22, "status", 1], ["PROBL NA COLOCAÇÃO", 22, "problCol", 1], ["Nº DO IMÓVEL EM QUE FOI INSTALADO", 32, "imovel"],
    ["TIPO DE IMÓVEL", 22, "tipo", 1], ["NOME DO MORADOR", 90, "morador"], ["DATA RETIRADA", 42, "retirada"], ["PROBL NA RETIRADA", 22, "problRet", 1],
    ['CÓD "VIGIDADOS" (9999999-9999999-O99999-99)', 80, ""], ["DATA LEITURA", 50, ""], ["QTD. DE OVOS NA PALETA", 32, ""], ["QTD. DE OVOS VIÁVEIS", 30, ""],
    ["Ae aegypti", 26, "", 0, 1], ["Ae albop", 26, "", 0, 1], ["Outras espécies", 28, "", 0, 1], ["QTD. DE OVOS NÃO ECLODIDOS", 32, ""]
  ];
  var MON_LINHAS = 24;
  var MON_LEGENDA = [
    ["STATUS?? (1/2/3): ", '1 - Ovitrampa "instalada no Local Cadastrado"; 2 - Ovitrampa "Instalada no imóvel ao lado"; 3 - Ovitrampa "Não instalada";'],
    ["PROBL NA COLOCAÇÃO: ", "1-Não Instalada devido a Área de Risco; 2-Imóvel Fechado ou Recusado (no cadastrado e nos imóveis ao lado); 10-Outros (Justificar no verso)"],
    ["PROBL NA RETIRADA: ", '3-Ovitrampa e/ou Paleta desaparecida; 4-Intervalo entre "Colocação" e "Retirada" MENOR que 7 dias; 5-Intervalo entre "Colocação" e "Retirada" MAIOR que 7 dias;'],
    ["", "6-Ovitrampa ou Paleta quebrada; 7-Ovitrampa ou Paleta movida; 8-Ovitrampa seca/virada; 9-Sem acesso ao imóvel (Retornar outro dia);"],
    ["Tipo de Imovel: ", '"Res", "Com", "TB", "Out"']
  ];
  function quebrar(fonte, t, tam, larg) {
    var palavras = txt(t).split(" "), linhas = [], atual = "";
    palavras.forEach(function (p) {
      var teste = atual ? atual + " " + p : p;
      if (medir(fonte, teste, tam) <= larg || !atual) atual = teste; else { linhas.push(atual); atual = p; }
    });
    if (atual) linhas.push(atual);
    return linhas;
  }
  // maior tamanho (até 6,3) em que cada palavra cabe na largura e o texto cabe em "maxLinhas" linhas
  function tamCabe(fonte, t, larg, maxLinhas) {
    var tam = 6.3;
    while (tam > 4.2) {
      var cabe = txt(t).split(" ").every(function (p) { return medir(fonte, p, tam) <= larg; });
      if (cabe && quebrar(fonte, t, tam, larg).length <= maxLinhas) return tam;
      tam -= 0.2;
    }
    return tam;
  }
  function desenharMonitoramento(L, doc, f, fb, grupo, linhas, tinta) {
    var W = 842, H = 595.28, pag = doc.addPage([W, H]), preto = L.rgb(0, 0, 0), cinza = L.rgb(0.85, 0.85, 0.85);
    var x0 = 13, larg = W - 26, topo = H - 16;
    var ret = function (x, yTopo, w, h, fundo) { pag.drawRectangle({ x: x, y: yTopo - h, width: w, height: h, borderColor: preto, borderWidth: 0.7, color: fundo }); };
    var texto = function (t, x, y, tam, fonte, cor) { pag.drawText(txt(t), { x: x, y: y, size: tam, font: fonte, color: cor || preto }); };
    // título e ciclo
    var hT = 24; ret(x0, topo, larg, hT);
    var ciclo = 150; pag.drawLine({ start: { x: x0 + larg - ciclo, y: topo }, end: { x: x0 + larg - ciclo, y: topo - hT }, thickness: 0.7, color: preto });
    var tit = "MONITORAMENTO POR OVITRAMPA", tt = 12;
    texto(tit, x0 + (larg - ciclo - medir(fb, tit, tt)) / 2, topo - hT / 2 - tt * 0.36, tt, fb);
    texto("CICLO OVT:", x0 + larg - ciclo + 8, topo - hT / 2 - 3.5, 9.5, fb);
    if (grupo.ciclo) texto(grupo.ciclo, x0 + larg - ciclo + 70, topo - hT / 2 - 3.8, 11, fb, tinta);
    else texto("/20____", x0 + larg - 48, topo - hT / 2 - 3.5, 9.5, fb);
    // agente e técnico de laboratório
    var y2 = topo - hT, h2 = 17, lab = 300;
    ret(x0, y2, larg, h2);
    pag.drawLine({ start: { x: x0 + larg - lab, y: y2 }, end: { x: x0 + larg - lab, y: y2 - h2 }, thickness: 0.7, color: preto });
    texto("Matrícula / Nome do Agente:", x0 + 4, y2 - h2 / 2 - 3, 8.5, fb);
    var ag = ajustar(fb, grupo.agente || "", 9, larg - lab - 140, 6);
    texto(ag.t, x0 + 132, y2 - h2 / 2 - 3, ag.s, fb, tinta);
    texto("Mat. Téc. de Lab:", x0 + larg - lab + 4, y2 - h2 / 2 - 3, 8.5, fb);
    // cabeçalho da tabela
    var y3 = y2 - h2, hc = 74, hEcl = 22, ux = x0;
    MON_COLS.forEach(function (col, i) {
      var w = col[1], vertical = col[3], ecl = col[4];
      if (ecl) {
        if (i === 20) { // faixa "ECLOSÃO: QTD. DE LARVAS" sobre as 3 colunas
          ret(ux, y3, 80, hEcl, cinza);
          var e = "ECLOSÃO: QTD. DE LARVAS", te = tamCabe(fb, e, 76, 1);
          texto(e, ux + (80 - medir(fb, e, te)) / 2, y3 - hEcl / 2 - 2.2, te, fb);
        }
        ret(ux, y3 - hEcl, w, hc - hEcl, cinza);
        var tE = tamCabe(fb, col[0], w - 3, 4), lsE = quebrar(fb, col[0], tE, w - 3);
        lsE.forEach(function (l, k) { texto(l, ux + (w - medir(fb, l, tE)) / 2, y3 - hEcl - (hc - hEcl) / 2 + (lsE.length / 2 - k - 0.8) * (tE + 0.9), tE, fb); });
      } else {
        ret(ux, y3, w, hc, cinza);
        if (vertical) {
          var maxV = Math.max(1, Math.floor((w - 4) / 7)), tv = tamCabe(fb, col[0], hc - 12, maxV), lsV = quebrar(fb, col[0], tv, hc - 12);
          lsV.forEach(function (l, k) {
            var lw = medir(fb, l, tv);
            pag.drawText(txt(l), { x: ux + w / 2 + (k - (lsV.length - 1) / 2) * (tv + 0.9) + tv * 0.36, y: y3 - hc / 2 - lw / 2, size: tv, font: fb, color: preto, rotate: L.degrees(90) });
          });
        } else {
          var th = tamCabe(fb, col[0], w - 3, 7), ls = quebrar(fb, col[0], th, w - 3);
          ls.forEach(function (l, k) { texto(l, ux + (w - medir(fb, l, th)) / 2, y3 - hc / 2 + (ls.length / 2 - k - 0.8) * (th + 0.9), th, fb); });
        }
      }
      ux += w;
    });
    // linhas
    var hl = 15.2, y4 = y3 - hc;
    for (var r = 0; r < MON_LINHAS; r++) {
      var dado = linhas[r], cx = x0, yt = y4 - r * hl;
      MON_COLS.forEach(function (col) {
        ret(cx, yt, col[1], hl);
        var v = dado && col[2] ? dado[col[2]] : "";
        if (v !== "" && v != null) {
          var a = ajustar(f, v, 7.5, col[1] - 3, 4.5);
          var esq = col[2] === "morador" || col[2] === "territorio";
          texto(a.t, esq ? cx + 2 : cx + (col[1] - a.w) / 2, yt - hl / 2 - a.s * 0.36, a.s, f, tinta);
        }
        cx += col[1];
      });
    }
    // legenda
    var y5 = y4 - MON_LINHAS * hl, hlg = 12.4;
    MON_LEGENDA.forEach(function (lg, i) {
      var yt = y5 - i * hlg;
      ret(x0, yt, larg, hlg);
      var x = x0 + 4;
      if (lg[0]) { texto(lg[0], x, yt - hlg / 2 - 2.6, 7.4, fb); x += medir(fb, txt(lg[0]), 7.4); }
      var a = ajustar(f, lg[1], 7.4, larg - (x - x0) - 6, 5);
      texto(a.t, x, yt - hlg / 2 - 2.6, a.s, f);
    });
    return pag;
  }

  // Ovitrampa, por agente: um FAD-07 (frente e verso) para cada armadilha e o FAD-01 com todas as visitas
  // (Boletim diário na frente, Resumo do trabalho de campo no verso). No fim, um Monitoramento por Ovitrampa
  // para cada endereço, com uma página em branco entre eles (cada um sai sozinho na folha no frente e verso).
  async function gerarOvitrampa(pacote, opcoes) {
    opcoes = opcoes || {};
    var blocos = (pacote && pacote.blocos) || [];
    if (!blocos.length) throw new Error("Nada para imprimir.");
    var L = opcoes.lib || await carregarLib();
    var mRes = await L.PDFDocument.load(opcoes.modeloResumo || await carregarModelo("resumo"));
    var mBol = await L.PDFDocument.load(opcoes.modeloBoletim || await carregarModelo("boletim"));
    var doc = await L.PDFDocument.create();
    doc.setTitle(opcoes.titulo || "Ovitrampa - FAD-07, FAD-01 e monitoramento");
    doc.setCreator("Sistema Complexo Urucânia");
    doc.setProducer("Complexo Urucânia · pdf-lib");
    var f = await doc.embedFont(L.StandardFonts.Helvetica);
    var fb = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var tinta = L.rgb(0.05, 0.16, 0.5);
    for (var b = 0; b < blocos.length; b++) {
      for (var i = 0; i < blocos[b].fad07.length; i++) {
        var pr = await doc.copyPages(mRes, mRes.getPageIndices());
        pr.forEach(function (p) { doc.addPage(p); });
        desenharResumo(L, pr, f, fb, blocos[b].fad07[i], tinta);
      }
      for (var j = 0; j < blocos[b].boletins.length; j++) {
        var pb = await doc.copyPages(mBol, mBol.getPageIndices());
        pb.forEach(function (p) { doc.addPage(p); });
        desenharBoletim(L, pb, f, fb, blocos[b].boletins[j], tinta);
      }
    }
    var nMon = 0;
    (pacote.monitoramento || []).forEach(function (g) {
      for (var k = 0; k < g.linhas.length; k += MON_LINHAS) {
        if (nMon > 0) doc.addPage([842, 595.28]); // página em branco: separa um monitoramento do outro
        desenharMonitoramento(L, doc, f, fb, g, g.linhas.slice(k, k + MON_LINHAS), tinta);
        nMon++;
      }
    });
    var bytes = await doc.save();
    return { bytes: bytes, paginas: doc.getPageCount(), monitoramento: nMon };
  }

  /* ================================================================
     Relatório Técnico de Vigilância Ambiental em Saúde - Arboviroses
     (A4 retrato, 595,3 × 841 pt; y = distância do topo, medido no PDF)
     ================================================================ */
  var RTA = {
    alt: 841.011,
    marcas: { bloqueio: [565.15, 32.3], "1746": [565.15, 60.1], pe: [565.15, 86.3], outros: [565.15, 105.1] },
    sinan: [491, 46.3, 82], chamado: [507, 76.8, 66],
    // [x 1ª linha, base 1ª linha, largura 1ª linha, x 2ª linha, base 2ª linha, largura 2ª linha]
    origem: [91, 161, 193, 56, 172.6, 228],
    imovel: [152, 211.3, 370, 56, 224.3, 466],
    endereco: [98, 239.3, 424, 56, 250.8, 466],
    responsavel: [147, 265.6, 375, 56, 277.2, 466],
    data: [349, 161, 172], territorio: [101, 188.5, 183], quart: [318, 187.5, 204], resp: [56, 759.3, 466],
    // caixas de texto: [topo, fundo]
    descricao: [295, 368.5], problemas: [385, 458.5], recomendacoes: [595.5, 674.5], observacoes: [688.5, 736.5],
    caixaX: 56, caixaLarg: 464,
    depX: [[84.7, 116.7], [151.5, 184.6], [219.6, 252.7], [287.6, 320.6], [355.6, 388.7], [423.6, 456.6], [491.6, 524.6]],
    depY: { insp: [475.7, 489.9], elim: [505.8, 520.1], trat: [536, 550.2], pos: [566.1, 580.4] }
  };
  var DEP_TIPOS = ["a1", "a2", "b", "c", "d1", "d2", "e"];

  // quebra por palavras respeitando as linhas que a pessoa escreveu (Enter)
  function quebrarTexto(fonte, t, s, larg) {
    var linhas = [];
    String(t == null ? "" : t).split(/\r?\n/).forEach(function (par) {
      par = txt(par).replace(/\s+/g, " ").trim();
      if (!par) return;
      var atual = "";
      par.split(" ").forEach(function (p) {
        var tenta = atual ? atual + " " + p : p;
        if (!atual || medir(fonte, tenta, s) <= larg) atual = tenta;
        else { linhas.push(atual); atual = p; }
      });
      if (atual) linhas.push(atual);
    });
    return linhas;
  }
  // texto em caixa (várias linhas): começa em 8,5 pt e diminui até caber; no mínimo, corta com "…"
  function caixaTexto(pag, fonte, t, x, topo, fundo, larg, H, tinta) {
    if (!t) return;
    var alt = fundo - topo, s, ls, gap;
    for (s = 8.5; s >= 6; s -= 0.25) {
      gap = s * 1.2; ls = quebrarTexto(fonte, t, s, larg);
      if (ls.length * gap <= alt) break;
    }
    if (s < 6) {
      s = 6; gap = s * 1.2; ls = quebrarTexto(fonte, t, s, larg);
      var max = Math.floor(alt / gap);
      if (ls.length > max) { ls = ls.slice(0, max); ls[max - 1] = ajustar(fonte, ls[max - 1] + "…", s, larg, s).t; }
    }
    ls.forEach(function (l, k) { pag.drawText(l, { x: x, y: H - topo - s - gap * k, size: s, font: fonte, color: tinta }); });
  }
  // campo de até duas linhas: a 1ª ao lado do rótulo, a 2ª embaixo, em toda a largura
  function campoDuplo(pag, fonte, t, c, H, tinta) {
    t = txt(String(t || "").replace(/\s+/g, " ").trim());
    if (!t) return;
    for (var s = 9; s >= 6.5; s -= 0.25) {
      if (medir(fonte, t, s) <= c[2]) { pag.drawText(t, { x: c[0], y: H - c[1], size: s, font: fonte, color: tinta }); return; }
      var pal = t.split(" "), l1 = "";
      while (pal.length && medir(fonte, l1 ? l1 + " " + pal[0] : pal[0], s) <= c[2]) l1 = l1 ? l1 + " " + pal.shift() : pal.shift();
      var l2 = pal.join(" ");
      if (l1 && medir(fonte, l2, s) <= c[5]) {
        pag.drawText(l1, { x: c[0], y: H - c[1], size: s, font: fonte, color: tinta });
        pag.drawText(l2, { x: c[3], y: H - c[4], size: s, font: fonte, color: tinta });
        return;
      }
    }
    var a = ajustar(fonte, t, 6.5, c[5], 6.5);
    pag.drawText(a.t, { x: c[3], y: H - c[4], size: a.s, font: fonte, color: tinta });
  }
  function campoLinha(pag, fonte, t, c, H, tinta, tam) {
    if (t == null || t === "") return;
    var a = ajustar(fonte, t, tam || 9, c[2], 6);
    pag.drawText(a.t, { x: c[0], y: H - c[1], size: a.s, font: fonte, color: tinta });
  }
  function desenharRelatorio(L, pag, f, fb, r, tinta) {
    var H = RTA.alt;
    (r.origem_tipos || []).forEach(function (k) {
      var m = RTA.marcas[k]; if (!m) return;
      var w = medir(fb, "X", 10);
      pag.drawText("X", { x: m[0] - w / 2, y: H - m[1] - 3.6, size: 10, font: fb, color: tinta });
    });
    campoLinha(pag, f, r.sinan, RTA.sinan, H, tinta, 8);
    campoLinha(pag, f, r.chamado, RTA.chamado, H, tinta, 8);
    campoDuplo(pag, f, r.origem, RTA.origem, H, tinta);
    campoLinha(pag, f, r.dataAcao, RTA.data, H, tinta);
    campoLinha(pag, f, r.territorio, RTA.territorio, H, tinta);
    campoLinha(pag, f, r.quarteirao, RTA.quart, H, tinta);
    campoDuplo(pag, f, r.imovel, RTA.imovel, H, tinta);
    campoDuplo(pag, f, r.endereco, RTA.endereco, H, tinta);
    campoDuplo(pag, f, r.responsavel, RTA.responsavel, H, tinta);
    ["descricao", "problemas", "recomendacoes", "observacoes"].forEach(function (k) {
      caixaTexto(pag, f, r[k], RTA.caixaX, RTA[k][0], RTA[k][1], RTA.caixaLarg, H, tinta);
    });
    Object.keys(RTA.depY).forEach(function (lin) {
      var y = RTA.depY[lin], vals = r[lin] || {};
      DEP_TIPOS.forEach(function (t, i) {
        var v = vals[t];
        if (!Number(v)) return; // só os campos preenchidos
        var x = RTA.depX[i], a = ajustar(f, String(v), 10, x[1] - x[0] - 3, 6);
        pag.drawText(a.t, { x: (x[0] + x[1] - a.w) / 2, y: H - (y[0] + y[1]) / 2 - a.s * 0.36, size: a.s, font: f, color: tinta });
      });
    });
    campoLinha(pag, f, r.responsavelInfo, RTA.resp, H, tinta);
  }
  // fotos: 4 por página (2 × 2), depois do relatório
  async function paginasFotos(doc, f, fb, r, fotos) {
    var W = 595.3, H = 841.0, m = 40, gx = 16, topo = 96;
    var cw = (W - 2 * m - gx) / 2, ch = (H - topo - m - gx) / 2;
    for (var i = 0; i < fotos.length; i += 4) {
      var pag = doc.addPage([W, H]);
      pag.drawText(txt("Imagens · Relatório Técnico de Vigilância Ambiental em Saúde - Arboviroses"), { x: m, y: H - 52, size: 11.5, font: fb });
      var sub = ajustar(f, [r.endereco, r.dataAcao ? "Data da ação: " + r.dataAcao : "", r.responsavelInfo].filter(Boolean).join(" · "), 9, W - 2 * m, 6.5);
      pag.drawText(sub.t, { x: m, y: H - 68, size: sub.s, font: f });
      if (r.evento) { var ev = ajustar(fb, r.evento, 9, W - 2 * m, 6.5); pag.drawText(ev.t, { x: m, y: H - 82, size: ev.s, font: fb }); }
      for (var k = 0; k < 4 && i + k < fotos.length; k++) {
        var ft = fotos[i + k], img;
        try { img = ft.tipo === "png" ? await doc.embedPng(ft.bytes) : await doc.embedJpg(ft.bytes); } catch (e) { continue; }
        var col = k % 2, lin = Math.floor(k / 2);
        var x0 = m + col * (cw + gx), y0 = H - topo - lin * (ch + gx) - ch;
        var esc = Math.min(cw / img.width, ch / img.height), w = img.width * esc, h = img.height * esc;
        pag.drawImage(img, { x: x0 + (cw - w) / 2, y: y0 + (ch - h) / 2, width: w, height: h });
      }
    }
  }
  // Relatório técnico preenchido + páginas de fotos (se houver) + FAD-07 do atendimento (frente e verso), em quantas vias pedir
  async function gerarRelatorio(pacote, opcoes) {
    opcoes = opcoes || {};
    if (!pacote || !pacote.rel) throw new Error("Nada para imprimir.");
    var L = opcoes.lib || await carregarLib();
    var mRel = await L.PDFDocument.load(opcoes.modeloRelatorio || await carregarModelo("relatorio"));
    var mRes = await L.PDFDocument.load(opcoes.modeloResumo || await carregarModelo("resumo"));
    var doc = await L.PDFDocument.create();
    doc.setTitle(opcoes.titulo || "Relatório técnico - arboviroses");
    doc.setCreator("Sistema Complexo Urucânia");
    doc.setProducer("Complexo Urucânia · pdf-lib");
    var f = await doc.embedFont(L.StandardFonts.Helvetica);
    var fb = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var tinta = L.rgb(0.05, 0.16, 0.5);
    var pr = await doc.copyPages(mRel, [0]);
    doc.addPage(pr[0]);
    desenharRelatorio(L, pr[0], f, fb, pacote.rel, tinta);
    if (pacote.fotos && pacote.fotos.length) await paginasFotos(doc, f, fb, pacote.rel, pacote.fotos);
    var vias = pacote.fad07 ? (pacote.vias || 2) : 0;
    for (var v = 0; v < vias; v++) {
      var pf = await doc.copyPages(mRes, mRes.getPageIndices());
      pf.forEach(function (p) { doc.addPage(p); });
      desenharResumo(L, pf, f, fb, pacote.fad07, tinta);
    }
    var bytes = await doc.save();
    return { bytes: bytes, paginas: doc.getPageCount(), fotos: (pacote.fotos || []).length, vias: vias };
  }

  /* ================================================================
     Solicitação de férias (A4 retrato, 595,5 × 842 pt; y = distância do topo)
     ================================================================ */
  var FER = {
    alt: 841.98,
    unidade: [47.3, 164.5, 366], cargo: [422.6, 164.5, 128], nome: [47.3, 198.5, 366], matricula: [422.6, 198.5, 128],
    marcas: { 1: [148.6, 242.2], 2: [147.2, 262.9], 3: [148.4, 283.6] },
    // centro do "De", centro do "a", base — por período
    periodos: [[118.5, 229.7, 365.4], [118.5, 229.7, 400.1], [118.5, 229.7, 434.7]],
    pa: [374, 496.2, 365.4],
    data: [277.6, 304.6, 336.6, 574.6]
  };
  function desenharFerias(L, pag, f, fb, r, tinta) {
    var H = FER.alt;
    function linha(t, c) { var a = ajustar(f, t, 10, c[2], 7); pag.drawText(a.t, { x: c[0], y: H - c[1], size: a.s, font: f, color: tinta }); }
    function centro(t, x, base, tam) { t = txt(t); var w = medir(f, t, tam); pag.drawText(t, { x: x - w / 2, y: H - base, size: tam, font: f, color: tinta }); }
    linha(r.unidade, FER.unidade); linha(r.cargo, FER.cargo); linha(r.nome, FER.nome); linha(r.matricula, FER.matricula);
    var m = FER.marcas[r.parcelas];
    if (m) { var w = medir(fb, "X", 10); pag.drawText("X", { x: m[0] - w / 2, y: H - m[1] - 3.6, size: 10, font: fb, color: tinta }); }
    (r.periodos || []).forEach(function (p, i) {
      var c = FER.periodos[i]; if (!c || !p) return;
      centro(p[0], c[0], c[2], 10.5); centro(p[1], c[1], c[2], 10.5);
    });
    if (r.pa) { centro(r.pa[0], FER.pa[0], FER.pa[2], 10.5); centro(r.pa[1], FER.pa[1], FER.pa[2], 10.5); }
    if (r.data) {
      var d = String(r.data).split("/");
      centro(d[0], FER.data[0], FER.data[3], 10.5); centro(d[1], FER.data[1], FER.data[3], 10.5); centro(d[2], FER.data[2], FER.data[3], 10.5);
    }
  }
  async function gerarFerias(dados, opcoes) {
    opcoes = opcoes || {};
    var L = opcoes.lib || await carregarLib();
    var modelo = await L.PDFDocument.load(opcoes.modelo || await carregarModelo("ferias"));
    var doc = await L.PDFDocument.create();
    doc.setTitle(opcoes.titulo || "Solicitação de férias");
    doc.setCreator("Sistema Complexo Urucânia");
    doc.setProducer("Complexo Urucânia · pdf-lib");
    var f = await doc.embedFont(L.StandardFonts.Helvetica);
    var fb = await doc.embedFont(L.StandardFonts.HelveticaBold);
    var pags = await doc.copyPages(modelo, [0]);
    doc.addPage(pags[0]);
    desenharFerias(L, pags[0], f, fb, dados, L.rgb(0.05, 0.16, 0.5));
    return doc.save();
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

  var api = { gerar: gerar, gerarOvitrampa: gerarOvitrampa, gerarRelatorio: gerarRelatorio, gerarFerias: gerarFerias, MODELOS: MODELOS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Formularios = api;
})(typeof window !== "undefined" ? window : globalThis);
