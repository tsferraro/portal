/* sw.js · service worker da casca do Portal Pessoal (escopo ./).
   Rede primeiro para a navegação e para index.html, config.js e porta.js: a versão nova chega sem «limpar cache»; sem rede, o cache.
   Cache primeiro para imagem (ícones, marca). Fontes do Google num cache próprio (só GET; a resposta pode ser opaca).
   NUNCA passa por aqui: POST (o pedido ao servidor), o login do Google (accounts.google.com), o /exec do Apps Script
   (script.google.com, googleusercontent.com) nem outro endereço de fora. Trocar a casca = subir a VERSAO. */
'use strict';
var VERSAO = 'portal-d4ad6c55ef34';
var FONTES = 'portal-fontes-v1';
var CASCA = ['./', 'index.html', 'config.js', 'porta.js', 'manifest.webmanifest', 'marca.svg',
  'icone-192.png', 'icone-512.png', 'icone-maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png'];
var NUNCA = /(^|\.)(accounts\.google\.com|script\.google\.com|googleusercontent\.com)$/;
var HOST_FONTES = /^(fonts\.googleapis\.com|fonts\.gstatic\.com)$/;
var REDE_PRIMEIRO = /(^|\/)(index\.html|config\.js|porta\.js|manifest\.webmanifest)$/;

self.addEventListener('install', function (ev) {
  ev.waitUntil(caches.open(VERSAO).then(function (c) {
    /* um por um: um arquivo que falte não impede o resto de entrar no cache */
    return Promise.all(CASCA.map(function (u) { return c.add(new Request(u, { cache: 'reload' })).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(caches.keys().then(function (nomes) {
    return Promise.all(nomes.filter(function (n) { return n !== VERSAO && n !== FONTES; })
      .map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

function guarda(nome, req, res) {
  if (res && (res.ok || res.type === 'opaque')) {
    var copia = res.clone();
    caches.open(nome).then(function (c) { return c.put(req, copia); }).catch(function () {});
  }
  return res;
}

function redePrimeiro(req, navegacao) {
  var url = navegacao ? new URL('./', self.registration.scope).href : req.url;
  return fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    .then(function (res) {
      if (!res.ok) throw new Error('http_' + res.status);
      return guarda(VERSAO, navegacao ? url : req, res);
    })
    .catch(function () {
      return caches.match(navegacao ? url : req, { ignoreSearch: true }).then(function (r) {
        return r || caches.match('index.html', { ignoreSearch: true }).then(function (r2) {
          return r2 || new Response('Sem rede e sem cópia guardada.', { status: 503, headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
        });
      });
    });
}

function cachePrimeiro(nome, req) {
  return caches.match(req).then(function (r) {
    return r || fetch(req).then(function (res) { return guarda(nome, req, res); });
  });
}

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (NUNCA.test(url.hostname)) return;
  if (HOST_FONTES.test(url.hostname)) { ev.respondWith(cachePrimeiro(FONTES, req)); return; }
  if (url.origin !== self.location.origin) return;
  if (/(^|\/)sw\.js$/.test(url.pathname)) return;
  if (req.mode === 'navigate') { ev.respondWith(redePrimeiro(req, true)); return; }
  if (REDE_PRIMEIRO.test(url.pathname)) { ev.respondWith(redePrimeiro(req, false)); return; }
  if (req.destination === 'image' || /\.(png|svg|ico|webp|jpg)$/.test(url.pathname)) { ev.respondWith(cachePrimeiro(VERSAO, req)); return; }
  ev.respondWith(redePrimeiro(req, false));
});
