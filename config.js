/* config.js · Portal Pessoal: os 2 valores públicos que o Porteiro (porta.js) usa.
   Nenhum é segredo: o id do cliente OAuth é público por natureza (vai a todo navegador que abre a página) e o endereço /exec só
   responde «ok» a quem mostra um crachá do Google de uma das contas da família. Quem decide quem entra é o servidor, não esta
   página: o Porteiro é porta de conforto; quem protege o dado é o árbitro de cada app.
   Mesmo cliente e mesma origem (https://tsferraro.github.io) da Economia Doméstica. */
window.PORTAL_CONFIG = {
  CLIENT_ID: '29508449638-7a4jkrvmn3ddira5t6ltin0oq6c77r74.apps.googleusercontent.com',
  PORTA_URL: 'https://script.google.com/macros/s/AKfycby1e0pFTENYzDscAB6zVkwgOhUb4eZ2gtqtkPGRqJsmvaybvaTka2lmjlnN7LWFOGDL/exec'
};
