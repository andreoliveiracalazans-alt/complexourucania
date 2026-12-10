/* Complexo Urucânia · utilitários de data
   Semana epidemiológica (SE): domingo a sábado. A SE 1 é a semana que
   contém o dia 4 de janeiro (regra do calendário epidemiológico/SINAN). */
(function (global) {
  "use strict";
  var DIA = 86400000;
  var DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  var DIAS_LONGOS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
  var DIAS_FORM = ["Dom", "2ª", "3ª", "4ª", "5ª", "6ª", "Sáb"];

  function meioDia(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0); }
  function hoje() { return meioDia(new Date()); }
  function parse(iso) {
    if (iso instanceof Date) return meioDia(iso);
    var p = String(iso).slice(0, 10).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0, 0);
  }
  function iso(d) {
    d = meioDia(d);
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (dd < 10 ? "0" : "") + dd;
  }
  function soma(d, n) { var r = meioDia(d); r.setDate(r.getDate() + n); return r; }
  function segunda(d) { d = meioDia(d); var dow = d.getDay(); return soma(d, dow === 0 ? -6 : 1 - dow); }
  function quintaDaSemana(d) { return soma(segunda(d), 3); }
  // quinta-feira mais recente (hoje, se hoje for quinta)
  function ultimaQuinta(d) { d = meioDia(d); var dow = d.getDay(); return soma(d, -((dow - 4 + 7) % 7)); }
  function proximaQuinta(d) { d = meioDia(d); var dow = d.getDay(); return soma(d, (4 - dow + 7) % 7); }

  function inicioSE1(ano) { var j4 = new Date(ano, 0, 4, 12); return soma(j4, -j4.getDay()); }
  function se(d) {
    d = meioDia(d);
    var dom = soma(d, -d.getDay());
    var ano = d.getFullYear() + 1;
    while (dom < inicioSE1(ano)) ano--;
    return { se: Math.round((dom - inicioSE1(ano)) / (7 * DIA)) + 1, ano: ano, inicio: dom, fim: soma(dom, 6) };
  }

  function dm(d) { d = parse(d); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1); }
  function dma(d) { d = parse(d); return dm(d) + "/" + d.getFullYear(); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function longa(d) {
    d = parse(d);
    return DIAS_LONGOS[d.getDay()] + ", " + d.getDate() + " de " +
      d.toLocaleDateString("pt-BR", { month: "long" }) + " de " + d.getFullYear();
  }

  global.Datas = {
    hoje: hoje, parse: parse, iso: iso, soma: soma, segunda: segunda,
    quintaDaSemana: quintaDaSemana, ultimaQuinta: ultimaQuinta, proximaQuinta: proximaQuinta,
    se: se, dm: dm, dma: dma, longa: longa,
    DIAS_CURTOS: DIAS_CURTOS, DIAS_LONGOS: DIAS_LONGOS, DIAS_FORM: DIAS_FORM
  };
})(window);
