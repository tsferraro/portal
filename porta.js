/* porta.js · o Porteiro do Portal Pessoal (porta de conforto: quem protege dado é o árbitro de cada app, não esta página).
   ES5, sem dependência, sem eval. Carregado no <head>, logo depois do config.js, para decidir ANTES do 1º desenho se a página
   abre o Portal ou o Porteiro (atributo data-porta no <html>; o CSS esconde um ou outro).

   Contrato com o servidor (a porta é configurável no config.js: Economia hoje, Porta Pessoal depois da troca; ação quem_sou, que não abre planilha):
     POST PORTA_URL · Content-Type text/plain;charset=utf-8 (o único cabeçalho: outro dispara um preflight que o /exec não responde)
     corpo {"token": <crachá do Google>, "acao": "quem_sou", "dados": {}}
     resposta {"ok":true,"email":…,"origem":…} ou {"ok":false,"motivo":…}; resposta que não é JSON = passageiro.

   O que fica no aparelho: SÓ {"ate": <agora + 30 dias, em ms>} na chave portal.passe do localStorage. Nem e-mail, nem crachá.
   O crachá vive só na memória desta página, e só enquanto serve a um «Tentar de novo» de uma falha passageira.
   Com passe válido a página abre direto, sem rede e sem chamar ninguém (é o que deixa o app instalado abrir sem espera e offline).
   auto_select só para quem já entrou neste aparelho (basta o passe ter existido, mesmo vencido); «Sair» apaga o passe. */
(function (w, d) {
  'use strict';
  var CHAVE = 'portal.passe';
  var DIA_MS = 864e5;
  var VALIDADE_MS = 30 * DIA_MS;
  var GSI = 'https://accounts.google.com/gsi/client';
  var PRAZO_GSI_MS = 8000;    /* o script do Google que não chega em 8 s vira «o Google não respondeu» (se chegar depois, ainda entra) */
  var PRAZO_POST_MS = 25000;  /* o /exec responde em 1 a 5 s; depois disso, «tentar de novo» */
  var cfg = w.PORTAL_CONFIG || {};
  var raiz = d.documentElement;

  /* ---------- a resposta do servidor ---------- */
  var FORA = { email_nao_autorizado: 1, email_nao_verificado: 1, email_ausente: 1 };
  var CRACHA_RUIM = { token_ausente: 1, token_malformado: 1, token_vencido: 1, aud_nao_permitida: 1, iss_invalido: 1, assinatura_invalida: 1 };
  /* passageiros conhecidos: certificados_indisponiveis, limite_excedido, ocupado, erro_interno; motivo desconhecido também é
     tratado como passageiro (nunca abre o Portal, só oferece «Tentar de novo») */
  function classificar(j) {
    if (!j || typeof j !== 'object' || typeof j.ok !== 'boolean') return { tipo: 'passageiro', motivo: 'resposta' };
    if (j.ok === true) return { tipo: 'ok', conta: typeof j.email === 'string' ? j.email.slice(0, 120) : '' };
    var m = String(j.motivo || '');
    if (FORA[m] === 1) return { tipo: 'fora', motivo: m };
    if (CRACHA_RUIM[m] === 1) return { tipo: 'cracha', motivo: m };
    return { tipo: 'passageiro', motivo: m || 'erro' };
  }

  /* ---------- o passe no aparelho ---------- */
  function lerPasse() {
    try {
      var j = JSON.parse(w.localStorage.getItem(CHAVE) || 'null');
      return j && typeof j === 'object' && typeof j.ate === 'number' ? j : null;
    } catch (e) { return null; }
  }
  function passeValido() {
    var p = lerPasse(), agora = Date.now();
    return !!p && p.ate > agora && p.ate <= agora + VALIDADE_MS + DIA_MS;
  }
  function gravarPasse() {
    try { w.localStorage.setItem(CHAVE, JSON.stringify({ ate: Date.now() + VALIDADE_MS })); return true; } catch (e) { return false; }
  }
  function apagarPasse() { try { w.localStorage.removeItem(CHAVE); } catch (e) {} }

  var lembrar = lerPasse() !== null;
  var pedirAoCarregar = true;   /* crítica site r1 A3: depois de «Sair», a janela de contas não abre sozinha */
  raiz.setAttribute('data-porta', passeValido() ? 'aberta' : 'fechada');

  /* ---------- o crachá (JWT): só para saber se ainda vale num «Tentar de novo»; quem confere a assinatura é o servidor ---------- */
  function corpoDe(t) {
    try {
      var p = String(t || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      while (p.length % 4) p += '=';
      var j = JSON.parse(w.atob(p));
      return j && typeof j === 'object' ? j : null;
    } catch (e) { return null; }
  }
  function aindaVale(t) { var c = corpoDe(t); return !!c && typeof c.exp === 'number' && c.exp * 1000 - Date.now() > 60e3; }

  /* ---------- estado da tela ---------- */
  var el = {}, gis = '', cracha = '', indo = false, renovou = false, conta = '', estado = '', montado = false;
  function ligado() {
    return /^https:\/\/[^\s"'<>]+$/.test(String(cfg.PORTA_URL || '')) &&
      /^[0-9A-Za-z-]+\.apps\.googleusercontent\.com$/.test(String(cfg.CLIENT_ID || ''));
  }
  function api() { var g = w.google; return g && g.accounts && g.accounts.id ? g.accounts.id : null; }

  var TELAS = {
    inicio: { aviso: '', acao: '', caixa: true },
    conferindo: { aviso: 'Conferindo a conta…', acao: '', caixa: false },
    renovar: { aviso: 'Vamos pedir a conta de novo.', acao: '', caixa: true },
    fora: { aviso: 'Esta conta não entra no Portal.', acao: 'Usar outra conta', caixa: false },
    falhou: { aviso: 'Não deu para conferir.', acao: 'Tentar de novo', caixa: false },
    google: { aviso: 'O Google não respondeu agora.', acao: 'Tentar de novo', caixa: false },
    servidor: { aviso: 'Não deu para conferir a conta agora.', acao: 'Tentar de novo', caixa: false }
  };
  function mostrar(nome) {
    var t = TELAS[nome] || TELAS.inicio;
    estado = nome;
    if (!el.aviso) return;
    el.aviso.textContent = t.aviso;
    el.aviso.setAttribute('data-estado', nome);
    el.caixa.hidden = !t.caixa;
    el.acao.hidden = !t.acao;
    el.acao.textContent = t.acao;
  }

  /* ---------- o Google (GIS) ---------- */
  function carregar() {
    if (gis === 'pronto' || gis === 'carregando') return;
    if (!ligado() || (w.navigator && w.navigator.onLine === false)) { gis = 'erro'; mostrar('google'); return; }
    gis = 'carregando';
    var s = d.createElement('script'), prazo = null;
    s.src = GSI; s.async = true; s.defer = true;
    function falhou() { if (gis !== 'carregando') return; gis = 'erro'; if (estado !== 'conferindo') mostrar('google'); }
    s.onload = function () {
      try { w.clearTimeout(prazo); } catch (e) {}
      if (gis === 'pronto') return;
      try {
        api().initialize({ client_id: cfg.CLIENT_ID, callback: aoCracha, auto_select: !!lembrar, cancel_on_tap_outside: false,
          itp_support: true, use_fedcm_for_prompt: true, context: 'signin' });
        if (!lembrar) { try { api().disableAutoSelect(); } catch (e) {} }
        gis = 'pronto';
      } catch (e) { gis = 'erro'; mostrar('google'); return; }
      if (estado === 'google') mostrar('inicio');   /* o script chegou depois do prazo: o botão do Google ainda entra */
      pintar();
      if (pedirAoCarregar && raiz.getAttribute('data-porta') === 'fechada' && estado === 'inicio') pedir();
    };
    s.onerror = function () { try { w.clearTimeout(prazo); } catch (e) {} falhou(); };
    prazo = w.setTimeout(falhou, PRAZO_GSI_MS);
    (d.head || d.body).appendChild(s);
  }
  /* o botão do Google no lugar do nosso; se o Google falhar ao desenhar, o nosso fica */
  function pintar() {
    if (gis !== 'pronto' || !el.google) return;
    try {
      var larg = Math.max(200, Math.min(400, Math.round(el.caixa.clientWidth || 300)));
      el.google.innerHTML = '';
      api().renderButton(el.google, { type: 'standard', theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'pill',
        logo_alignment: 'left', locale: 'pt-BR', width: larg });
      el.google.hidden = false;
      el.nosso.hidden = true;
    } catch (e) { el.google.hidden = true; el.nosso.hidden = false; }
  }
  /* a janela de contas do Google (One Tap / FedCM); se ela não abrir, o botão está na tela */
  function pedir() {
    if (gis !== 'pronto') { carregar(); return; }
    try { api().prompt(); } catch (e) {}
  }
  function aoCracha(resp) {
    var t = resp && typeof resp.credential === 'string' ? resp.credential : '';
    if (!t) { mostrar('falhou'); return; }
    enviar(t);
  }

  /* ---------- o pedido ao servidor ---------- */
  function enviar(t) {
    if (indo) return;
    indo = true; cracha = t; mostrar('conferindo');
    var ctl = null, parou = false, timer = null, p;
    try { if (typeof w.AbortController === 'function') ctl = new w.AbortController(); } catch (e) { ctl = null; }
    var opc = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: t, acao: 'quem_sou', dados: {} }), credentials: 'omit', redirect: 'follow', cache: 'no-store' };
    if (ctl) opc.signal = ctl.signal;
    timer = w.setTimeout(function () { parou = true; try { if (ctl) ctl.abort(); } catch (e) {} }, PRAZO_POST_MS);
    try { p = w.fetch(cfg.PORTA_URL, opc); } catch (e) { p = Promise.reject(e); }
    p.then(function (r) { return r.text(); })
      .then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) { /* página HTML do Google, erro do /exec ou resposta cortada */ }
        return classificar(j);
      }, function () { return { tipo: 'passageiro', motivo: parou ? 'demorou' : 'rede' }; })
      .then(function (r) {
        try { w.clearTimeout(timer); } catch (e) {}
        indo = false;
        resultado(r);
      });
  }
  function resultado(r) {
    if (r.tipo === 'ok') {
      cracha = ''; renovou = false; conta = r.conta; lembrar = true;
      gravarPasse();
      abrir();
      return;
    }
    if (r.tipo === 'fora') { cracha = ''; renovou = false; mostrar('fora'); return; }
    if (r.tipo === 'cracha') {
      /* crachá ruim não diz nada da conta: pede o Google de novo uma vez; repetiu = «Não deu para conferir» */
      cracha = '';
      if (!renovou) { renovou = true; mostrar('renovar'); pedir(); } else { renovou = false; mostrar('falhou'); }
      return;
    }
    mostrar('servidor');   /* passageiro do servidor (ou sem rede no pedido): o crachá fica na memória para o «Tentar de novo» */
  }

  /* ---------- abrir, sair, tentar de novo ---------- */
  function abrir() {
    raiz.setAttribute('data-porta', 'aberta');
    if (el.sair && conta) el.sair.title = 'Sair (entrou como ' + conta + ')';
    try { w.scrollTo(0, 0); } catch (e) {}
  }
  function montar(pedirJa) {
    pedirAoCarregar = !!pedirJa;
    if (!el.aviso) return;
    montado = true;
    mostrar('inicio');
    if (gis === 'pronto') { pintar(); if (pedirJa) pedir(); }
    else carregar();
  }
  function sair() {
    apagarPasse();
    lembrar = false; conta = ''; cracha = ''; renovou = false;
    if (el.sair) el.sair.removeAttribute('title');
    try { if (gis === 'pronto') api().disableAutoSelect(); } catch (e) {}
    raiz.setAttribute('data-porta', 'fechada');
    try { w.scrollTo(0, 0); } catch (e) {}
    montar(false);
  }
  function tentarDeNovo() {
    renovou = false;
    if (gis === 'erro') { gis = ''; mostrar('inicio'); carregar(); return; }
    if (cracha && aindaVale(cracha)) { enviar(cracha); return; }
    cracha = '';
    mostrar('inicio');
    pintar();
    pedir();
  }
  function aoAcao() {
    if (estado === 'fora') {
      try { if (gis === 'pronto') api().disableAutoSelect(); } catch (e) {}
      mostrar('inicio');
      pintar();
      return;
    }
    tentarDeNovo();
  }
  function aoNosso() {
    if (gis === 'pronto') { pedir(); return; }
    if (gis === 'erro') { tentarDeNovo(); return; }
    carregar();
  }

  function pronto() {
    el.caixa = d.getElementById('porta-caixa');
    el.google = d.getElementById('porta-google');
    el.nosso = d.getElementById('porta-nosso');
    el.aviso = d.getElementById('porta-aviso');
    el.acao = d.getElementById('porta-acao');
    el.sair = d.getElementById('porta-sair');
    if (!el.caixa || !el.google || !el.nosso || !el.aviso || !el.acao) { el.aviso = null; return; }
    el.nosso.addEventListener('click', aoNosso);
    el.acao.addEventListener('click', aoAcao);
    if (el.sair) el.sair.addEventListener('click', sair);
    w.addEventListener('online', function () {
      if (raiz.getAttribute('data-porta') === 'fechada' && estado === 'google' && gis === 'erro') tentarDeNovo();
    });
    /* «Sair» noutra aba do mesmo aparelho fecha esta também */
    w.addEventListener('storage', function (ev) {
      if (ev.key === CHAVE && !passeValido() && raiz.getAttribute('data-porta') === 'aberta') {
        raiz.setAttribute('data-porta', 'fechada');
        montar(false);
      }
    });
    if (raiz.getAttribute('data-porta') === 'fechada' && !montado) montar(true);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', pronto); else pronto();

  w.PORTAL_PORTA = { classificar: classificar, passeValido: passeValido };
}(window, document));
