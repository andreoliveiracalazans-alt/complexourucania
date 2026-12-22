/* Complexo Urucânia · Calendário Epidemiológico (Controle Vetorial · Arboviroses)
   Fonte: calendários oficiais da Prefeitura do Rio (SMS) de 2026 e 2027.

   Regras que valem para qualquer ano (conferidas nos dois calendários):
   - SE (semana epidemiológica): domingo a sábado; a SE 1 é a que contém o dia 4 de janeiro.
   - Mês da SE: o mês que tem a maior parte dos dias da semana (= mês da quarta-feira).
   - Ciclo de rotina: bimestre do mês da SE (jan-fev = 1, mar-abr = 2 … nov-dez = 6).
   - Ovitrampa / SESPAR / PC: número do mês da SE (1 a 12).
   - Visita PE: de duas em duas SE (SE 1-2 = 1, SE 3-4 = 2 … SE 51-52 = 26).
   - SVS na Rua (Dia Nacional de Combate à Dengue): todas as quintas-feiras.
   O que muda de um ano para o outro (feriados, LIRAa e semanas de ovitrampa) está em ANOS. */
(function (global) {
  "use strict";
  var DIA = 86400000;
  var MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  var ANOS = {
    2026: {
      fonte: "calendario-epidemiologico-2026.pdf",
      liraa: [
        { n: 1, se: 10, ini: "2026-03-09", fim: "2026-03-13" },
        { n: 2, se: 18, ini: "2026-05-04", fim: "2026-05-08" },
        { n: 3, se: 45, ini: "2026-11-09", fim: "2026-11-13" }
      ],
      feriados: {
        "2026-02-17": "Carnaval", "2026-04-03": "Paixão de Cristo", "2026-04-21": "Tiradentes", "2026-04-23": "Dia de São Jorge",
        "2026-05-01": "Dia do Trabalho", "2026-06-04": "Corpus Christi", "2026-09-07": "Independência do Brasil",
        "2026-10-12": "Nossa Senhora Aparecida", "2026-11-02": "Finados", "2026-11-15": "Proclamação da República",
        "2026-11-20": "Dia da Consciência Negra", "2026-12-25": "Natal", "2027-01-01": "Confraternização Universal"
      },
      // semanas de colocação e retirada de ovitrampa (a 1ª de cada par é a colocação; a 2ª, a retirada)
      ovt: [[2, 3], [5, 6], [11, 12], [14, 15], [19, 20], [23, 24], [27, 28], [31, 32], [36, 37], [40, 41], [46, 47], [49, 50]]
    },
    2027: {
      fonte: "calendario-epidemiologico-2027.pdf",
      liraa: [
        { n: 1, se: 17, ini: "2027-04-26", fim: "2027-04-30" },
        { n: 2, se: 32, ini: "2027-08-09", fim: "2027-08-13" },
        { n: 3, se: 43, ini: "2027-10-25", fim: "2027-10-29" }
      ],
      feriados: {
        "2027-01-20": "Dia de São Sebastião", "2027-02-09": "Carnaval", "2027-03-26": "Paixão de Cristo", "2027-04-21": "Tiradentes",
        "2027-04-23": "Dia de São Jorge", "2027-05-01": "Dia do Trabalho", "2027-05-27": "Corpus Christi",
        "2027-09-07": "Independência do Brasil", "2027-10-12": "Nossa Senhora Aparecida", "2027-11-02": "Finados",
        "2027-11-15": "Proclamação da República", "2027-11-20": "Dia da Consciência Negra", "2027-12-25": "Natal",
        "2028-01-01": "Confraternização Universal"
      },
      ovt: [[2, 3], [7, 8], [10, 11], [14, 15], [19, 20], [23, 24], [28, 29], [33, 34], [36, 37], [40, 41], [45, 46], [49, 50]]
    }
  };

  function meioDia(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0); }
  function parse(x) {
    if (x instanceof Date) return meioDia(x);
    var p = String(x).slice(0, 10).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0, 0);
  }
  function soma(d, n) { var r = meioDia(d); r.setDate(r.getDate() + n); return r; }
  function iso(d) {
    d = meioDia(d);
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (dd < 10 ? "0" : "") + dd;
  }
  function inicioSE1(ano) { var j4 = new Date(ano, 0, 4, 12); return soma(j4, -j4.getDay()); }
  function semana(d) {
    d = parse(d);
    var dom = soma(d, -d.getDay()), ano = d.getFullYear() + 1;
    while (dom < inicioSE1(ano)) ano--;
    return { se: Math.round((dom - inicioSE1(ano)) / (7 * DIA)) + 1, ano: ano, inicio: dom, fim: soma(dom, 6) };
  }
  function semanasDoAno(ano) { return Math.round((inicioSE1(ano + 1) - inicioSE1(ano)) / (7 * DIA)); }

  // tudo o que o calendário diz sobre a SE de uma data
  function info(d) {
    var s = semana(d), meio = soma(s.inicio, 3), mes = meio.getMonth(), dados = ANOS[s.ano] || null;
    var r = {
      se: s.se, ano: s.ano, inicio: s.inicio, fim: s.fim,
      mes: mes, mesNome: MESES[mes], ciclo: Math.floor(mes / 2) + 1, ovtNum: mes + 1, pe: Math.ceil(s.se / 2),
      temDados: !!dados, liraa: null, ovt: null, feriados: []
    };
    if (dados) {
      dados.liraa.forEach(function (l) { if (l.se === s.se) r.liraa = l; });
      dados.ovt.forEach(function (par) { if (par[0] === s.se) r.ovt = "colocacao"; else if (par[1] === s.se) r.ovt = "retirada"; });
    }
    for (var i = 0; i < 7; i++) {
      var dia = iso(soma(s.inicio, i)), f = feriado(dia);
      if (f) r.feriados.push({ data: dia, nome: f });
    }
    return r;
  }
  function feriado(d) {
    var k = typeof d === "string" ? d.slice(0, 10) : iso(d);
    for (var a in ANOS) if (ANOS[a].feriados[k]) return ANOS[a].feriados[k];
    return null;
  }
  // o que acontece num dia: feriado, LIRAa, SVS na Rua (quinta) e semana de ovitrampa
  function dia(d) {
    d = parse(d);
    var k = iso(d), i = info(d), lir = i.liraa && k >= i.liraa.ini && k <= i.liraa.fim ? i.liraa : null;
    return {
      data: k, info: i, feriado: feriado(k), liraa: lir,
      svs: d.getDay() === 4 && !lir,
      ovt: i.ovt && d.getDay() >= 1 && d.getDay() <= 5 ? i.ovt : null
    };
  }
  // as SE de um ano, já com tudo calculado
  function ano(a) {
    var lista = [], n = semanasDoAno(a);
    for (var se = 1; se <= n; se++) lista.push(info(soma(inicioSE1(a), (se - 1) * 7)));
    return lista;
  }

  global.CalendarioEpi = {
    ANOS: ANOS, MESES: MESES, anosDisponiveis: Object.keys(ANOS).map(Number).sort(),
    semana: semana, info: info, dia: dia, ano: ano, feriado: feriado, inicioSE1: inicioSE1, iso: iso, parse: parse, soma: soma
  };
})(window);
