/* =============================================================
   POKEAUTO — app.js
   Desenha as secções a partir de data/*.json (o que o cliente edita no
   backoffice) e trata dos comportamentos: navbar que encolhe, menu de ecrã
   inteiro, mapa por clique.

   Nota de arquitectura: o HTML servido já traz este conteúdo congelado pelo
   .github/scripts/prerender.py, entre marcadores <!--pre:id-->. Este ficheiro
   redesenha por cima em runtime. Por isso os .catch() são silenciosos: se um
   fetch falhar, o que já está no HTML fica de pé — substituí-lo por "não foi
   possível carregar" seria pior, porque é ISSO que o Google indexaria.
   ============================================================= */
/* As visitas do site: a página e de onde se veio, sem cookies nem nada guardado no browser. Recarregar ou voltar atrás não é outra visita. */
try { if (!navigator.webdriver) navigator.sendBeacon('/visita', JSON.stringify({ c: location.pathname, o: /^(reload|back_forward)$/.test((performance.getEntriesByType('navigation')[0] || {}).type) ? location.hostname : document.referrer ? new URL(document.referrer).hostname : '' })); } catch (e) { /* contar nunca estraga a página */ }

(function () {
  'use strict';
  var doc = document;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* A raiz do site, calculada a partir do caminho do próprio script. Sem isto,
     'data/site.json' resolvia para /legal/data/site.json nas páginas legais —
     404 engolido pelo .catch — e o bloco de identificação legal ficava para
     sempre a dizer "[por confirmar]", precisamente nas páginas onde a caixa se
     intitula "Identificação (DL n.º 7/2004)". */
  var RAIZ = (function () {
    var e = doc.currentScript || doc.querySelector('script[src*="app.js"]');
    var src = e ? e.getAttribute('src') : '';
    return src.replace(/assets\/js\/app\.js.*$/, '');
  })();
  function getJSON(url) {
    return fetch(RAIZ + url, { cache: 'default' }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }
  function el(id) { return doc.getElementById(id); }

  /* Dimensões reais das imagens, geradas no build por dimensoes.py. Sem
     width/height o browser não reserva espaço, as fotos colapsam todas dentro
     do primeiro ecrã e o loading="lazy" deixa de adiar seja o que for. */
  var DIMS = {};
  /* O número do WhatsApp: o do data/site.json, que o backoffice muda. Até ele
     chegar vale o que a página traz escrito (o prerender.py põe-no em cada
     publicação), e não um escrito aqui à mão, que um telefone novo deixava no
     antigo. */
  var TELEFONE_INTL = ((doc.querySelector('a[data-tel]') || {}).href || '').replace(/\D/g, '');
  var dimsProntas = getJSON('data/_dimensoes.json')
    .then(function (d) { DIMS = d || {}; })
    .catch(function () { });
  function attrsDim(src) {
    var d = DIMS[String(src).replace(/^\/+/, '').split('?')[0]];
    return d ? ' width="' + d[0] + '" height="' + d[1] + '"' : '';
  }

  /* ------------------------------------------------------- FOTOGRAFIAS

     O backoffice guarda o que o cliente escolheu na biblioteca de imagens —
     um caminho completo, com extensão, e às vezes já com largura no nome:

         assets/img/trabalhos/porsche.jpg
         assets/img/trabalhos/porsche-840.webp
         porsche                                (o formato antigo, à mão)

     O site precisa do NOME BASE para poder montar o srcset a partir das
     variantes que o webp.py gerou. Isto normaliza os três casos. Sem esta
     função, uma fotografia carregada pelo cliente aparecia partida — e o
     backoffice deixava de ser autónomo na prática. */
  var LARGURAS_FOTO = [320, 400, 420, 480, 560, 640, 760, 840, 960, 1280, 1800];

  function baseDaFoto(valor) {
    var v = String(valor || '').trim();
    if (!v) return '';
    v = v.split('?')[0].split('/').pop();          /* tira a pasta */
    v = v.replace(/\.(webp|jpe?g|png|avif)$/i, ''); /* tira a extensão */
    v = v.replace(/-\d{2,4}$/, '');                 /* tira a largura, se lá estiver */
    return v;
  }

  /* Devolve {src, srcset, larguras} para um valor do backoffice, ou null se
     não houver nenhuma variante gerada para aquele nome. */
  function resolverFoto(valor, pasta, minimo) {
    var base = baseDaFoto(valor);
    if (!base) return null;
    var raiz = 'assets/img/' + (pasta || 'trabalhos') + '/' + base;
    var disp = LARGURAS_FOTO.filter(function (w) { return DIMS[raiz + '-' + w + '.webp']; });
    if (!disp.length) {
      /* Sem variantes ainda (o workflow pode não ter corrido): serve-se o
         original tal como veio, que é melhor do que uma imagem partida. */
      var cru = String(valor || '').trim();
      if (cru && cru.indexOf('/') !== -1) return { src: cru, srcset: '', larguras: [] };
      return null;
    }
    /* O `src` é só o recurso de recurso — com srcset+sizes o browser escolhe da
       lista. Mesmo assim, numa imagem servida a 100vw uma miniatura de 640 como
       fallback dava uma primeira pintura desfocada em quem não tem srcset. */
    var alvo = minimo || 640;
    return {
      src: raiz + '-' + (disp.filter(function (w) { return w >= alvo; })[0] || disp[disp.length - 1]) + '.webp',
      srcset: disp.map(function (w) { return raiz + '-' + w + '.webp ' + w + 'w'; }).join(', '),
      larguras: disp
    };
  }

  /* Escreve a <img> completa a partir do valor do backoffice. */
  function imgDe(valor, alt, sizes, pasta, extra) {
    var f = resolverFoto(valor, pasta);
    if (!f) return '';
    return '<img src="' + esc(f.src) + '"' +
      (f.srcset ? ' srcset="' + esc(f.srcset) + '" sizes="' + esc(sizes || '100vw') + '"' : '') +
      ' alt="' + esc(alt || '') + '" loading="lazy" decoding="async"' +
      attrsDim(f.src) + (extra || '') + ' />';
  }

  /* ------------------------------------------------- revelação ao entrar */
  var revIO = ('IntersectionObserver' in window) ? new IntersectionObserver(function (ens, o) {
    ens.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add('is-in'); o.unobserve(e.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: .05 }) : null;
  function revelar(escopo) {
    var els = (escopo || doc).querySelectorAll('[data-reveal]:not(.is-in)');
    if (!revIO) { els.forEach(function (e) { e.classList.add('is-in'); }); return; }
    els.forEach(function (e) {
      var r = e.getBoundingClientRect();
      if (r.top < (window.innerHeight || 0) && r.bottom > 0) e.classList.add('is-in');
      else revIO.observe(e);
    });
  }

  /* ==================================================== NAVBAR + MENU */
  var nav = doc.querySelector('.nav');
  var toggle = el('nav-toggle');
  var menu = el('menu');

  /* O logótipo entra grande e encolhe ao descer (pedido do cliente). O limiar
     tem histerese — 90px para encolher, 40px para voltar a crescer — senão a
     barra tremia quem parasse o scroll em cima do valor exacto. */
  if (nav) {
    var encolhida = false;
    var aplicarNav = function () {
      var y = window.scrollY || doc.documentElement.scrollTop;
      if (!encolhida && y > 90) { encolhida = true; nav.classList.add('is-scrolled'); }
      else if (encolhida && y < 40) { encolhida = false; nav.classList.remove('is-scrolled'); }
      /* O botão flutuante do WhatsApp não aparece no topo: ali já há dois
         botões grandes no hero, e um terceiro a flutuar por cima só tapava a
         fotografia. A classe vive no <html> para o CSS a poder usar em
         qualquer sítio da página. */
      doc.documentElement.classList.toggle('desceu', y > 260);
    };
    var pendente = false;
    window.addEventListener('scroll', function () {
      if (pendente) return;
      pendente = true;
      requestAnimationFrame(function () { aplicarNav(); pendente = false; });
    }, { passive: true });
    aplicarNav();
  }

  /* O painel tapa o ecrã todo mas o resto da página continuava a existir para o
     teclado: ao 8.º Tab o foco saltava para trás do painel preto, sem anel
     visível e arrastando o scroll. Agora o fundo fica inerte e a tabulação dá a
     volta dentro do painel. */
  var FOCAVEIS = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';
  var fundo = [doc.querySelector('main'), doc.querySelector('.rodape'),
               doc.querySelector('.barra-acao'), doc.querySelector('.salta-para')].filter(Boolean);

  function fundoInerte(sim) {
    fundo.forEach(function (n) {
      if (sim) { n.setAttribute('inert', ''); n.setAttribute('aria-hidden', 'true'); }
      else { n.removeAttribute('inert'); n.removeAttribute('aria-hidden'); }
    });
  }

  function fecharMenu() {
    if (!doc.body.classList.contains('menu-aberto')) return;
    doc.body.classList.remove('menu-aberto');
    fundoInerte(false);
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Abrir menu');
    }
  }
  if (toggle && menu) {
    toggle.addEventListener('click', function () {
      var aberto = doc.body.classList.toggle('menu-aberto');
      toggle.setAttribute('aria-expanded', aberto ? 'true' : 'false');
      /* O botão não tem texto visível, portanto o aria-label é o único nome que
         um leitor de ecrã anuncia. Deixá-lo em "Abrir menu" com o menu aberto
         faz o nome contradizer o estado. */
      toggle.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
      fundoInerte(aberto);
      if (aberto) {
        var p = el('menu-fechar') || menu.querySelector('a');
        if (p) p.focus({ preventScroll: true });
      }
    });

    /* prender o foco: Tab no último volta ao primeiro, Shift+Tab no primeiro
       vai para o último. O botão de fechar entra no ciclo. */
    doc.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab' || !doc.body.classList.contains('menu-aberto')) return;
      var itens = [].slice.call(menu.querySelectorAll(FOCAVEIS))
        .filter(function (n) { return n.offsetParent !== null; });
      if (!itens.length) return;
      var primeiro = itens[0], ultimo = itens[itens.length - 1];
      if (e.shiftKey && doc.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && doc.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
      else if (itens.indexOf(doc.activeElement) === -1) { e.preventDefault(); primeiro.focus(); }
    });
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) fecharMenu();
    });
    /* O painel está acima da navbar, por isso o hambúrguer fica por trás dele e
       não se pode clicar. O fecho é um botão próprio, dentro do painel. */
    var btFechar = el('menu-fechar');
    if (btFechar) btFechar.addEventListener('click', function () {
      fecharMenu();
      if (toggle) toggle.focus({ preventScroll: true });
    });

    /* tocar no logótipo com o menu aberto tem de o fechar */
    doc.querySelectorAll('[data-fecha-menu]').forEach(function (n) {
      n.addEventListener('click', fecharMenu);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && doc.body.classList.contains('menu-aberto')) {
        fecharMenu();
        toggle.focus();
      }
    });
    /* Se rodar o telemóvel e passar a caber o menu normal, o de ecrã inteiro
       tem de sair — senão fica um painel preto por cima de um site que já tem
       navegação visível. */
    window.matchMedia('(min-width: 861px)').addEventListener('change', function (e) {
      if (e.matches) fecharMenu();
    });
  }

  /* Marca no menu a secção em que o visitante está */
  var alvos = [].slice.call(doc.querySelectorAll('main section[id]'));
  if (alvos.length && 'IntersectionObserver' in window) {
    var links = {};
    doc.querySelectorAll('.nav__link[href^="#"]').forEach(function (a) {
      links[a.getAttribute('href').slice(1)] = a;
    });
    /* Guarda-se o conjunto das secções dentro da banda e decide-se a partir
       dele. Antes só se marcava ao ENTRAR numa secção: no topo da página só o
       hero está na banda, e o hero não tem link — logo nada limpava a marca e
       «Serviços» ficava aceso depois de o visitante voltar ao início. */
    var visiveis = {};
    var io = new IntersectionObserver(function (ens) {
      ens.forEach(function (e) {
        if (e.isIntersecting) visiveis[e.target.id] = true;
        else delete visiveis[e.target.id];
      });
      /* a secção mais acima na página é a que manda */
      var actual = null;
      for (var i = 0; i < alvos.length; i++) {
        if (visiveis[alvos[i].id] && links[alvos[i].id]) { actual = alvos[i].id; break; }
      }
      Object.keys(links).forEach(function (k) {
        links[k].classList.toggle('is-actual', k === actual);
        if (k === actual) links[k].setAttribute('aria-current', 'true');
        else links[k].removeAttribute('aria-current');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    alvos.forEach(function (s) { io.observe(s); });
  }

  /* ============================================ CONTEÚDO EDITÁVEL (site) */
  Promise.all([getJSON('data/site.json'), dimsProntas]).then(function (rr) {
    var site = rr[0];

    /* --- topo da página: título com realce, fotografia e cabeçalho ------- */
    /* O realce é uma expressão que o cliente escreve à parte, em vez de HTML.
       Se a expressão não existir no título, o título aparece inteiro sem
       realce — nunca com <em> a meio de uma palavra. */
    var h1 = el('hero-titulo');
    if (h1 && site.hero && site.hero.titulo) {
      var t = String(site.hero.titulo);
      var dq = String(site.hero.destaque || '').trim();
      var k = dq ? t.toLowerCase().indexOf(dq.toLowerCase()) : -1;
      h1.innerHTML = (k === -1)
        ? esc(t)
        : esc(t.slice(0, k)) + '<em>' + esc(t.slice(k, k + dq.length)) + '</em>' + esc(t.slice(k + dq.length));
    }
    var heroFundo = doc.querySelector('.hero__fundo');
    if (heroFundo && site.hero && site.hero.foto) {
      var hf = resolverFoto(site.hero.foto, 'trabalhos', 1280);
      if (hf) {
        heroFundo.innerHTML = '<img src="' + esc(hf.src) + '"' +
          (hf.srcset ? ' srcset="' + esc(hf.srcset) + '" sizes="100vw"' : '') +
          ' alt=""' + attrsDim(hf.src) + ' fetchpriority="high" />';
      }
    }
    aplicarHead(el('contactos'), site.contactos_head);

    /* --- faixa de textura ----------------------------------------------- */
    var faixa = doc.querySelector('.faixa');
    if (faixa && site.faixa) {
      var ff = resolverFoto(site.faixa.foto, 'trabalhos', 1280);
      var ftx = String(site.faixa.texto || '');
      var fdq = String(site.faixa.destaque || '').trim();
      var fk = fdq ? ftx.toLowerCase().indexOf(fdq.toLowerCase()) : -1;
      var frase = (fk === -1) ? esc(ftx)
        : esc(ftx.slice(0, fk)) + '<em>' + esc(ftx.slice(fk, fk + fdq.length)) + '</em>' + esc(ftx.slice(fk + fdq.length));
      faixa.innerHTML =
        (ff ? '<img src="' + esc(ff.src) + '"' +
          (ff.srcset ? ' srcset="' + esc(ff.srcset) + '" sizes="100vw"' : '') +
          ' alt="" loading="lazy"' + attrsDim(ff.src) + ' />' : '') +
        '<div class="faixa__txt"><p>' + frase + '</p></div>';
    }

    var c = site.contactos || {};
    if (c.telefone_intl) TELEFONE_INTL = c.telefone_intl;
    if (c.morada_linha1 && el('mapa')) el('mapa').setAttribute('data-morada', moradaDoMapa(c));

    function val(caminho) {
      return caminho.split('.').reduce(function (o, k) { return o && o[k]; }, site);
    }
    /* Um campo apagado no backoffice TEM de desaparecer do site. Antes o
       `if (v)` deixava lá o texto antigo, e o cliente ficava convencido de que
       tinha apagado. Se o valor vier vazio, o nó é escondido (aplicarTexto). */
    doc.querySelectorAll('[data-site]').forEach(function (n) {
      aplicarTexto(n, val(n.getAttribute('data-site')));
    });

    if (c.telefone_intl) {
      doc.querySelectorAll('[data-tel]').forEach(function (a) {
        a.setAttribute('href', 'tel:+' + c.telefone_intl);
      });
      doc.querySelectorAll('a[href*="wa.me/"]').forEach(function (a) {
        a.setAttribute('href', a.getAttribute('href').replace(/wa\.me\/\d+/, 'wa.me/' + c.telefone_intl));
      });
    }
    if (c.email) {
      doc.querySelectorAll('[data-mail]').forEach(function (a) {
        a.setAttribute('href', 'mailto:' + c.email);
      });
    }
    if (c.instagram_url) {
      doc.querySelectorAll('[data-ig]').forEach(function (a) { a.setAttribute('href', c.instagram_url); });
    }
    /* O Facebook só existe se houver URL. Um ícone que leva a lado nenhum é
       pior do que ícone nenhum. */
    doc.querySelectorAll('[data-fb]').forEach(function (a) {
      if (c.facebook_url) { a.setAttribute('href', c.facebook_url); a.hidden = false; }
      else a.remove();
    });

    /* horário: só aparece se estiver preenchido. Um horário errado é pior do
       que horário nenhum — manda gente à porta fechada. */
    /* O item do horário é preenchido por inteiro (ícone + lista) ou fica vazio.
       Um horário errado manda gente à porta fechada, por isso vazio é melhor do
       que inventado — e um contentor vazio some por CSS. */
    var horBox = el('contacto-horario');
    if (horBox) {
      var DIAS = { Monday: 'Segunda', Tuesday: 'Terça', Wednesday: 'Quarta',
                   Thursday: 'Quinta', Friday: 'Sexta', Saturday: 'Sábado', Sunday: 'Domingo' };
      var ORDEM = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
      var blocos = (site.horario || []).filter(function (b) {
        return b && b.dias && b.dias.length && b.abre && b.fecha;
      });
      if (!blocos.length) {
        horBox.innerHTML = '';
      } else {
        function rotuloDe(dias) {
          /* "Segunda a Sexta" só se os dias forem MESMO seguidos. Segunda,
             quarta e sexta não é um intervalo. */
          var brutos = (typeof dias === 'string' ? [dias] : dias).slice()
            .sort(function (x, y) { return ORDEM.indexOf(x) - ORDEM.indexOf(y); });
          var seguidos = brutos.every(function (d, i) {
            return i === 0 || ORDEM.indexOf(d) === ORDEM.indexOf(brutos[i - 1]) + 1;
          });
          var ds = brutos.map(function (d) { return DIAS[d] || d; });
          return (seguidos && ds.length > 2) ? ds[0] + ' a ' + ds[ds.length - 1]
               : ds.length === 2 ? ds.join(' e ') : ds.join(', ');
        }
        /* Uma linha por CONJUNTO DE DIAS, não por bloco de horas. Quem fecha
           para almoço tem dois blocos nos mesmos dias, e listá-los em separado
           dava «Segunda a Sexta» escrito duas vezes seguidas — parecia dois
           horários diferentes em vez de um com intervalo. */
        var porDias = [], indice = {};
        blocos.forEach(function (b) {
          var rot = rotuloDe(b.dias);
          if (!(rot in indice)) { indice[rot] = porDias.length; porDias.push({ rot: rot, horas: [] }); }
          porDias[indice[rot]].horas.push(b.abre + '–' + b.fecha);
        });
        var linhas = porDias.map(function (g) {
          return '<li><span>' + esc(g.rot) + '</span> <span class="mono">' +
                 esc(g.horas.join(' · ')) + '</span></li>';
        }).join('');
        horBox.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 1.9"/></svg>' +
          '<div><strong>Horário</strong><ul class="meta">' + linhas + '</ul></div>';
      }
    }

    montarLegal(site);
  }).catch(function () { });

  /* --------------------------------------------------------- bloco legal */
  /* O que aparece muda com a forma jurídica. Não é preferência: o Código das
     Sociedades Comerciais art.171 obriga uma sociedade a publicar NIPC,
     conservatória, matrícula e capital social nos sítios na Internet; um
     empresário em nome individual não tem esse dever. */
  function montarLegal(site) {
    var alvo = el('bloco-legal');
    if (!alvo) return;
    var L = site.legal || {};
    var c = site.contactos || {};
    var morada = [c.morada_linha1, c.morada_linha2].filter(Boolean).join(', ');
    var p = [];

    if (L.forma_juridica === 'sociedade') {
      p.push(esc(L.nome_titular || '[firma por confirmar]'));
      if (morada) p.push('Sede: ' + esc(morada));
      p.push('NIPC ' + esc(L.nipc || '[por confirmar]'));
      if (L.conservatoria) p.push('Matriculada na Conservatória do Registo Comercial de ' +
        esc(L.conservatoria) + (L.matricula ? ' sob o n.º ' + esc(L.matricula) : ''));
      if (L.capital_social) p.push('Capital social: ' + esc(L.capital_social));
    } else {
      var marca = esc(L.designacao_comercial || 'PokeAuto');
      /* Sem o nome do titular escreve-se só a designação comercial. O
         «[nome do titular por confirmar]» que aqui esteve ia parar ao rodapé de
         todas as páginas, à vista de quem visita o site: um aviso interno
         publicado. Faltar o nome é uma lacuna a fechar (DL 7/2004, art. 10.º),
         mas anunciá-la ao visitante não a fecha. Tem de bater certo com o que o
         prerender.py escreve, senão o JavaScript repunha o aviso por cima. */
      p.push(L.nome_titular
        ? esc(L.nome_titular) + ', Empresário em Nome Individual, que usa a ' +
          'designação comercial «' + marca + '»'
        : marca + ', Empresário em Nome Individual');
      if (morada) p.push('Estabelecimento: ' + esc(morada));
      if (L.nif) p.push('NIF ' + esc(L.nif));
    }
    if (c.email) p.push('Email: ' + esc(c.email));
    alvo.innerHTML = p.join(' · ');
  }

  /* ======================================== CONSENTIMENTO E MAPA ========
     O site não instala cookies nenhuns por si. O único caso é o mapa do Google,
     e por isso o consentimento é pedido só para isso — não há categorias a
     fingir nem "cookies de desempenho" que não existem.

     A escolha é guardada em localStorage. Guardar a própria escolha é
     estritamente necessário para cumprir o dever de a respeitar: sem isso o
     banner voltava a aparecer a cada visita e o "recusar" não valia nada.
     ==================================================================== */
  var CHAVE = 'pokeauto-cookies';

  function escolha() {
    try { return localStorage.getItem(CHAVE); } catch (e) { return null; }
  }
  function guardar(v) {
    try { localStorage.setItem(CHAVE, v); } catch (e) { /* modo privado */ }
  }

  /* A morada como o Google a encontra: com «n.º 53» o mapa abria noutro sítio, e
     com «53» abre na oficina (visto a 28 dez 2026). O prerender.py faz o mesmo. */
  function moradaDoMapa(c) {
    return [String(c.morada_linha1 || '').replace(/,?\s*\bn\.?\s?[ºo°]\.?\s*(?=\d)/i, ' '), c.morada_linha2].filter(Boolean).join(', ');
  }

  function carregarMapa() {
    var caixa = el('mapa');
    if (!caixa || caixa.querySelector('iframe')) return;
    var morada = caixa.getAttribute('data-morada') || 'PokeAuto São João da Madeira';
    var ifr = doc.createElement('iframe');
    /* z=16 mostrava meia vila: a oficina ficava um alfinete entre restaurantes.
       z=17 põe a rua como assunto sem perder as referências à volta. */
    ifr.src = 'https://maps.google.com/maps?q=' + encodeURIComponent(morada) +
              '&z=17&hl=pt&output=embed';
    ifr.title = 'Mapa com a localização da PokeAuto';
    ifr.loading = 'lazy';
    ifr.referrerPolicy = 'no-referrer-when-downgrade';
    caixa.innerHTML = '';
    caixa.appendChild(ifr);
  }

  var painel = el('cookies');
  var focoAnterior = null;

  /* O aviso fica preso ao fundo do ecrã e, sem mais nada, tapava o fim da
     página — o rodapé, com o botão do Livro de Reclamações, que a lei quer
     «visível» (DL 156/2005, art. 5.º-B). Ele e o botão do WhatsApp saem de
     cena quando a última linha do rodapé chega até eles, e voltam ao subir: a
     página acaba no rodapé, sem espaço vazio por baixo. */
  var ultimaLinha = doc.querySelector('.rodape__barra');
  var waFlutua = doc.querySelector('.wa-flutua');
  function fimDoRodape() {
    if (!ultimaLinha) return;
    var r = ultimaLinha.getBoundingClientRect(), alto = window.innerHeight;
    [painel, waFlutua].forEach(function (e) {
      if (!e || e.hidden) return;
      // e ficam fora até ao fim da página: por baixo dessa linha só há a faixa da R-Digital
      var q = e.getBoundingClientRect();
      e.classList.toggle('no-fim', r.top < alto && r.left < q.right && r.right > q.left);
    });
  }
  window.addEventListener('scroll', fimDoRodape, { passive: true });
  window.addEventListener('resize', fimDoRodape);
  if ('ResizeObserver' in window) new ResizeObserver(fimDoRodape).observe(doc.body);

  function mostrarPainel() {
    if (!painel) return;
    focoAnterior = doc.activeElement;
    painel.hidden = false;
    fimDoRodape();
    var b = el('cookies-aceitar');
    if (b) b.focus({ preventScroll: true });
  }
  function fecharPainel() {
    if (!painel) return;
    painel.hidden = true;
    if (focoAnterior && focoAnterior.focus) focoAnterior.focus({ preventScroll: true });
  }
  function decidir(v) {
    guardar(v);
    fecharPainel();
    if (v === 'sim') carregarMapa();
  }

  if (painel) {
    var e1 = el('cookies-aceitar'), e2 = el('cookies-recusar'), e3 = el('cookies-abrir');
    if (e1) e1.addEventListener('click', function () { decidir('sim'); });
    if (e2) e2.addEventListener('click', function () { decidir('nao'); });
    /* Reabrir as definições tem de ser tão fácil como aceitar (RGPD art.7/3).
       O botão está na fila dos links legais, em todas as páginas. */
    if (e3) e3.addEventListener('click', function () { mostrarPainel(); });
    /* Escape fecha SEM decidir: fechar não é consentir. */
    doc.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !painel.hidden) fecharPainel();
    });

    var j = escolha();
    if (j === 'sim') carregarMapa();
    else if (j !== 'nao') mostrarPainel();
  }

  /* O botão sobre a fotografia carrega o mapa e regista o consentimento — é a
     mesma decisão, tomada no sítio onde ela interessa. */
  var btMapa = el('mapa-aceitar');
  if (btMapa) btMapa.addEventListener('click', function () { decidir('sim'); });

  /* ================================================================ SERVIÇOS */
  var svcGrid = el('servicos-lista');
  if (svcGrid) {
    Promise.all([getJSON('data/servicos.json'), dimsProntas]).then(function (r) {
      var d = r[0];
      aplicarHead(el('servicos'), d.head);
      var itens = (d && d.itens) || [];

      svcGrid.innerHTML = itens.map(function (s) {
        var capa = resolverFoto(s.foto, 'trabalhos');
        var src = capa ? capa.src : '';
        var ss = capa ? capa.srcset : '';
        /* âncoras antigas: os serviços que foram agrupados mantêm o id, senão
           um link que já ande por aí deixa de ir a lado nenhum */
        var alias = (s.alias || []).map(function (a) {
          return '<span id="servico-' + esc(a) + '"></span>'; }).join('');
        /* Galeria do detalhe. Só fotografias que existem mesmo. Todas entram na
           pista com o mesmo recorte: num carrossel de uma fotografia por vista
           não há «larga» nem «estreita» — quem manda é a vista, não o ficheiro. */
        var galeria = (s.fotos && s.fotos.length ? s.fotos : (s.foto ? [{ nome: s.foto, legenda: s.legenda_foto }] : []))
          .map(function (f) {
            var r = resolverFoto(f.nome, 'trabalhos');
            if (!r) return '';
            var fs = r.srcset, fsrc = r.src;
            return '<figure class="folha__foto">' +
              '<img src="' + esc(fsrc) + '"' +
              /* 42rem e não 20rem: a folha tem 46rem menos as goteiras, e a
                 fotografia ocupa-as todas. Com 20rem o browser escolhia um
                 ficheiro de 480px para uma caixa de 670 e saía desfocado. */
              (fs ? ' srcset="' + esc(fs) + '" sizes="(max-width:48rem) 92vw, 42rem"' : '') +
              ' alt="' + esc(f.legenda || s.titulo) + '" loading="lazy" decoding="async"' +
              attrsDim(fsrc) + ' />' +
              (f.legenda ? '<figcaption>' + esc(f.legenda) + '</figcaption>' : '') +
              '</figure>';
          }).join('');
        /* Carrossel. A pista é um scroller com scroll-snap: no telemóvel
           arrasta-se com o dedo e no teclado navega-se com as setas, tudo
           nativo. As setas e os pontos são só um atalho por cima disso — sem
           JavaScript o CSS empilha as fotografias e esconde os controlos. */
        var nFotos = (galeria.match(/<figure/g) || []).length;
        var carrossel = '';
        if (nFotos) {
          var pontos = '';
          if (nFotos > 1) {
            for (var k = 0; k < nFotos; k++) {
              pontos += '<button class="carrossel__ponto" type="button" data-ir="' + k + '"' +
                (k === 0 ? ' aria-current="true"' : '') +
                ' aria-label="Fotografia ' + (k + 1) + ' de ' + nFotos + '"></button>';
            }
          }
          /* Os PONTOS saem de dentro do .carrossel e ficam a seguir a ele. É o
             que permite ao nome do serviço cobrir o fundo da fotografia, como
             no cartão, sem ficar por cima dos pontos. Quem os procura é o
             ligarCarrossel(), que passou a procurá-los na raiz do painel. */
          carrossel = '<div class="carrossel" data-carrossel>' +
            '<div class="carrossel__pista" tabindex="0" role="group" aria-label="Fotografias — ' + esc(s.titulo) + '">' +
            galeria + '</div>' +
            (nFotos > 1
              ? '<button class="carrossel__seta carrossel__seta--ant" type="button" data-passo="-1" aria-label="Fotografia anterior">' +
                  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
                '<button class="carrossel__seta carrossel__seta--seg" type="button" data-passo="1" aria-label="Fotografia seguinte">' +
                  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>'
              : '') +
            '</div>' +
            /* Ranhura para a legenda da fotografia que está à vista. As legendas
               continuam dentro de cada <figure> — é lá que pertencem, e é de lá
               que quem lê sem JavaScript as recebe — mas com o nome do serviço a
               cobrir o fundo da fotografia ficavam por baixo dele. Aqui têm sítio
               próprio, e o aria-live anuncia a mudança a quem não vê a imagem. */
            '<p class="folha__legenda" aria-live="polite"></p>' +
            (nFotos > 1 ? '<div class="carrossel__pontos">' + pontos + '</div>' : '');
        }

        /* A lista do que inclui saiu do painel e do cartão, a pedido: eram
           três etiquetas a repetir o que o título e a descrição já dizem. */
        var tempo = s.tempo ? '<p class="folha__tempo">Tempo médio: ' + esc(s.tempo) + '</p>' : '';
        var texto = s.detalhe ? '<p class="folha__texto">' + esc(s.detalhe) + '</p>' : '';

        /* O painel fica FORA da .placa de propósito: qualquer overflow, filtro
           ou opacidade dentro da subárvore com preserve-3d achata o 3D — foi o
           que já aconteceu no iPhone com o mix-blend-mode. */
        var painel =
          '<details class="ficha__det" id="detalhe-' + esc(s.id) + '">' +
          '<summary>Ver detalhe — ' + esc(s.titulo) + '</summary>' +
          '<div class="ficha__det-corpo">' +
          '<h4 class="folha__tit" tabindex="-1">' + esc(s.titulo) + '</h4>' +
          '<p class="folha__desc">' + esc(s.descricao) + '</p>' + texto + tempo +
          carrossel + '</div></details>';

        /* Todos os cartões abrem o painel; o das lavagens leva TAMBÉM um
           segundo botão para a tabela de preços. Com duas acções no mesmo
           cartão deixa de fazer sentido a ligação esticada por cima dele: dois
           alvos sobrepostos são um alvo ambíguo. Os botões passam a ser a
           única forma de agir, e o título volta a ser só um título. */
        /* Uma fila só de acções, no fundo do degradê: «Ver detalhe» à esquerda
           e, quando existe, a saída para a tabela de preços à direita. Nunca ao
           lado do nome — o nome tem a linha só para ele.

           Tem de continuar a ser um <button> a sério: é ele que a delegação em
           [data-abrir] apanha, e é por ele que quem usa teclado abre o detalhe.
           Quando isto aqui esteve pela primeira vez era um <span aria-hidden>,
           porque o cartão INTEIRO era uma ligação; hoje não é. */
        var accoes =
          '<div class="serv__accoes">' +
          '<button class="serv__accao" type="button" ' +
          'data-abrir="' + esc(s.id) + '">Ver detalhe' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M5 12h13M13 6l6 6-6 6"/></svg></button>' +
          (s.ligacao
            ? '<a class="btn btn--vermelho serv__btn" href="' + esc(s.ligacao) + '">' +
              esc(s.ligacao_texto || 'Ver mais') + '</a>'
            : '') +
          '</div>';

        /* O nome já não partilha linha com nada, por isso não precisa de
           invólucro: o .serv__cabeca desapareceu. */
        var cabeca = '<h3 class="serv__tit">' + esc(s.titulo) + '</h3>';

        return '<article class="serv" id="servico-' + esc(s.id) + '" data-reveal>' + alias +
          /* A capa é decorativa: o título ao lado já diz tudo, e um alt repetido
             faz o leitor de ecrã anunciar o serviço duas vezes seguidas. */
          '<div class="serv__capa" aria-hidden="true">' +
          (capa ? '<img src="' + esc(src) + '"' +
            (ss ? ' srcset="' + esc(ss) + '" sizes="(max-width:700px) 92vw, (max-width:1100px) 46vw, 24rem"' : '') +
            ' alt="" loading="lazy" decoding="async"' + attrsDim(src) + ' />' : '') +
          '</div>' +
          '<div class="serv__corpo">' +
          cabeca +
          accoes +
          '</div>' +
          painel + '</article>';
      }).join('');


      revelar(svcGrid);
      ligarFolha(svcGrid);
    }).catch(function () { });
  }

  /* ========================================== FOLHA DE DETALHE DOS SERVIÇOS

     Um <dialog> partilhado: folha que sobe de baixo no telemóvel, caixa
     centrada no computador. O conteúdo é MOVIDO do <details> para cá e
     devolvido ao fechar — copiar duplicaria o texto para o motor de busca.

     Porquê <details> como origem e não um <dialog> por serviço: um <dialog>
     fechado é display:none, sai da árvore de acessibilidade e o Ctrl+F do
     browser não o encontra. Um <details> fechado é encontrável, o browser
     abre-o sozinho na pesquisa, e sem JavaScript o site continua inteiro. */
  var folha = el('folha');
  var folhaCorpo = el('folha-corpo');
  var folhaOrigem = null;      /* o <details> de onde veio o conteúdo */
  var folhaGatilho = null;     /* para devolver o foco a quem abriu */
  var fecharPorHistorico = false;
  var fundoNoBackdrop = false;
  var btFolhaX = el('folha-fechar');

  function podeFolha() {
    return !!(folha && folhaCorpo && typeof folha.showModal === 'function');
  }

  function abrirFolha(det, gatilho) {
    if (!podeFolha() || folha.open) return false;
    var corpo = det.querySelector('.ficha__det-corpo');
    if (!corpo) return false;
    /* dois modais ao mesmo tempo, com lógicas de inert diferentes, desorientam */
    fecharMenu();
    folhaOrigem = det;
    folhaGatilho = gatilho || null;
    folhaCorpo.appendChild(corpo);
    var t = corpo.querySelector('.folha__tit');
    folha.setAttribute('aria-label', t ? t.textContent : 'Detalhe do serviço');
    doc.documentElement.classList.add('folha-aberta');
    folha.showModal();
    /* DEPOIS do showModal(), e não antes: com o <dialog> ainda fechado a pista
       tem clientWidth 0, e o carrossel estaria a decidir qual é a fotografia
       corrente a partir de uma caixa sem largura. Acertava por acaso. */
    ligarCarrossel(corpo);
    /* O showModal() foca o primeiro focável, que é o X — o leitor de ecrã diria
       "Fechar" em vez do nome do serviço. Passa-se o foco para o título.
       Dois frames porque o Safari mexe no foco depois do primeiro; e um
       setTimeout por cima porque com o separador em segundo plano o
       requestAnimationFrame não chega a correr. */
    var focarTitulo = function () {
      if (!t || !folha.open) return;
      if (folhaCorpo.contains(doc.activeElement) && doc.activeElement !== btFolhaX) return;
      try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); }
    };
    requestAnimationFrame(function () { requestAnimationFrame(focarTitulo); });
    setTimeout(focarTitulo, 60);
    try { history.pushState({ folha: det.id }, ''); } catch (e) { }
    return true;
  }

  /* Devolve o conteúdo ao <details> de origem. Tem de poder ser chamada duas
     vezes sem estragar nada: há caminhos de fecho que se sobrepõem. */
  function restaurarFolha() {
    var corpo = folhaCorpo.firstElementChild;
    if (corpo && folhaOrigem) folhaOrigem.appendChild(corpo);
    doc.documentElement.classList.remove('folha-aberta');
    if (folhaOrigem) folhaOrigem.open = false;
    if (folhaGatilho) { try { folhaGatilho.focus({ preventScroll: true }); } catch (e) { } }
    folhaOrigem = null; folhaGatilho = null;
  }

  /* O fecho é explícito e não espera pelo evento `close` do <dialog>.

     CORRECÇÃO ao que aqui esteve escrito: o evento DISPARA. A medição que dizia
     o contrário estava errada — chamava .close() sobre um diálogo que já estava
     fechado, e aí não dispara mesmo. Sobre um diálogo aberto dispara sempre.

     A razão de não depender dele mantém-se, e é outra: o evento chega depois,
     e no meio pode acontecer coisa nenhuma ou pode acontecer o utilizador
     reabrir. Arrumar já, de forma síncrona, deixa o estado certo em qualquer
     ordem. O listener de `close` fica como rede — restaurarFolha() é
     idempotente, por isso correr duas vezes não faz mal. */
  function fecharFolha() {
    if (!podeFolha()) return;
    var tinhaHistorico = !fecharPorHistorico && history.state && history.state.folha;
    if (folha.open) folha.close();
    restaurarFolha();
    /* A entrada que se empilhou ao abrir tem de sair, senão o botão Voltar do
       telemóvel fica preso a fechar uma folha que já está fechada. */
    if (tinhaHistorico) { try { history.back(); } catch (e) { } }
    fecharPorHistorico = false;
  }

  if (podeFolha()) {
    folha.addEventListener('close', restaurarFolha);

    /* ESC: o browser dispara `cancel` antes de fechar. Trava-se aí para o fecho
       passar pelo mesmo caminho de todos os outros. */
    folha.addEventListener('cancel', function (e) { e.preventDefault(); fecharFolha(); });

    /* As setas do teclado passam a fotografia a partir de QUALQUER ponto da folha.
       Ao abrir, o foco está no título — obrigar a andar de Tab até à pista para as
       setas começarem a valer era um passo que ninguém adivinha. O carrossel trata
       das teclas que lhe chegam directamente; aqui só se encaminham as outras. */
    folha.addEventListener('keydown', function (e) {
      if (e.target.closest && e.target.closest('[data-carrossel]')) return;
      var car = folhaCorpo.querySelector('[data-carrossel]');
      if (car && car.__tecla) car.__tecla(e);
    });

    window.addEventListener('popstate', function () {
      if (folha.open) { fecharPorHistorico = true; fecharFolha(); }
    });

    if (btFolhaX) btFolhaX.addEventListener('click', fecharFolha);

    /* Clicar fora fecha. Compara-se também o pointerdown para um arrasto que
       comece dentro e acabe no fundo não fechar sem querer. */
    folha.addEventListener('pointerdown', function (e) { fundoNoBackdrop = (e.target === folha); });
    folha.addEventListener('click', function (e) {
      if (e.target === folha && fundoNoBackdrop) fecharFolha();
    });

    /* ---------------------------------------- ARRASTAR PARA BAIXO A FECHAR

       No telemóvel a folha sobe de baixo, e num telemóvel o que se faz a uma
       folha que subiu de baixo é empurrá-la para baixo outra vez. O X continua
       lá para quem não conhece o gesto e para quem usa teclado.

       Onde se pode agarrar: na faixa do topo sempre, e em qualquer ponto do
       conteúdo desde que ele já esteja no início — senão o gesto de rolar para
       cima dentro do painel fechava a folha sem querer. */
    var caixa = folha.querySelector('.folha__caixa');
    var soTelemovel = window.matchMedia('(max-width: 47.999rem)');
    var arr = null;

    function podeArrastar(e) {
      if (!soTelemovel.matches || e.button) return false;
      if (e.target.closest('.folha__pega')) return true;
      /* dentro dos controlos do carrossel o gesto é horizontal, não é nosso */
      if (e.target.closest('.carrossel__pista, .folha__x, a, button')) return false;
      return folhaCorpo.scrollTop <= 0;
    }

    caixa.addEventListener('pointerdown', function (e) {
      if (!podeArrastar(e)) return;
      arr = { y0: e.clientY, dy: 0, id: e.pointerId, activo: false,
              ultimoY: e.clientY, ultimoT: Date.now(), vel: 0 };
    });

    caixa.addEventListener('pointermove', function (e) {
      if (!arr || e.pointerId !== arr.id) return;
      var dy = e.clientY - arr.y0;
      /* Só se assume o gesto depois de 6px para baixo: abaixo disso ainda pode
         ser um toque, e roubar o evento faria os links deixarem de funcionar. */
      if (!arr.activo) {
        if (dy < 6) { if (dy < -6) arr = null; return; }
        arr.activo = true;
        folha.classList.add('a-arrastar');
        try { caixa.setPointerCapture(arr.id); } catch (er) { }
      }
      /* Velocidade medida no último trecho, não desde o início do gesto: um
         arrasto lento que acaba num piparote tem de fechar, e a média desde o
         princípio esconderia exactamente isso. */
      var agora = Date.now(), dt = agora - arr.ultimoT;
      if (dt > 0) {
        var v = (e.clientY - arr.ultimoY) / dt;
        arr.vel = arr.vel ? arr.vel * 0.4 + v * 0.6 : v;   /* suaviza o ruído do dedo */
        arr.ultimoY = e.clientY; arr.ultimoT = agora;
      }
      arr.dy = Math.max(0, dy);
      folha.style.translate = '0 ' + arr.dy + 'px';
      /* o fundo clareia à medida que a folha sai, para o gesto ter resposta */
      folha.style.setProperty('--fundo-op', String(Math.max(0, 1 - arr.dy / 420)));
      e.preventDefault();
    });

    function largar(e) {
      if (!arr || (e && e.pointerId !== arr.id)) return;
      var d = arr.dy, vel = arr.vel, activo = arr.activo, parado = Date.now() - arr.ultimoT;
      arr = null;
      folha.classList.remove('a-arrastar');
      folha.style.translate = '';
      folha.style.removeProperty('--fundo-op');
      if (!activo) return;
      /* Fecha se foi longe, ou se foi curto mas ainda em movimento — um
         piparote conta. Se o dedo ficou parado mais de 120ms antes de largar,
         já não é piparote nenhum e só a distância decide. */
      var altura = caixa.getBoundingClientRect().height || 1;
      var piparote = parado < 120 && vel > 0.35 && d > 30;
      if (d > Math.min(120, altura * 0.28) || piparote) fecharFolha();
    }
    caixa.addEventListener('pointerup', largar);
    caixa.addEventListener('pointercancel', largar);
  }

  /* --------------------------------------------------------- CARROSSEL
     A pista já rola sozinha (scroll-snap + overflow-x). Isto é só o atalho:
     setas, pontos, e manter os dois em sincronia com o que o dedo fez. */
  function ligarCarrossel(raiz) {
    var car = raiz.querySelector('[data-carrossel]');
    if (!car) return;
    var pista = car.querySelector('.carrossel__pista');
    var fotos = [].slice.call(pista.children);
    /* Os pontos vivem FORA do .carrossel — foram para lá para o nome do serviço
       poder cobrir o fundo da fotografia sem os tapar. Procuram-se na raiz. */
    var pontos = [].slice.call(raiz.querySelectorAll('.carrossel__ponto'));
    var setas = [].slice.call(car.querySelectorAll('.carrossel__seta'));
    if (fotos.length < 2) return;

    /* Já ligado: os listeners sobrevivem à mudança de pai, mas o ESTADO não.
       Abrir a folha move o nó com appendChild, e mover um scroller no DOM põe-lhe
       o scrollLeft a zero SEM disparar evento de scroll — medido: 1366 -> 0, zero
       eventos. Como só o listener de scroll chamava o sincronizar(), as setas e os
       pontos ficavam a descrever a fotografia onde a pessoa tinha saído.

       Quem fechasse na última fotografia reabria com a seta «seguinte» ainda
       disabled — e disabled aqui é `opacity: 0; pointer-events: none`, ou seja
       invisível E sem alvo de clique. Pior, era um beco sem saída: a seta anterior
       fica presa em 0, um scrollTo(0) com a pista já em 0 não gera evento nenhum,
       e portanto nada voltava a sincronizar. Só um clique num ponto, um arrasto,
       ou recarregar a página. Daí o «às vezes deixa de funcionar».

       Repõe-se explicitamente na primeira fotografia em vez de se ler a posição:
       assim não depende de haver layout, e pode ser chamado antes ou depois de o
       <dialog> abrir sem mudar de resultado. */
    if (car.dataset.ligado) {
      pista.scrollLeft = 0;
      if (car.__sincronizar) car.__sincronizar(0);
      return;
    }
    car.dataset.ligado = '1';

    var suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    /* A fotografia PEDIDA, que não é a mesma coisa que a fotografia por baixo do
       scroll neste instante. Deduzir o índice da posição a cada clique fazia com
       que dois cliques seguidos valessem um só: o segundo lia a pista a meio do
       percurso, concluía que ainda estava na de origem, e mandava-a para o mesmo
       destino. Guardando o pedido, os cliques encadeiam-se durante o voo. */
    var alvo = 0;

    function actual() {
      var meio = pista.scrollLeft + pista.clientWidth / 2;
      var melhor = 0, dist = Infinity;
      fotos.forEach(function (f, i) {
        var c = f.offsetLeft + f.offsetWidth / 2;
        var d = Math.abs(c - meio);
        if (d < dist) { dist = d; melhor = i; }
      });
      return melhor;
    }
    function irPara(i) {
      i = Math.max(0, Math.min(fotos.length - 1, i));
      pista.scrollTo({ left: fotos[i].offsetLeft, behavior: suave ? 'smooth' : 'auto' });
      /* Pintar já, sem esperar pelo evento de scroll: se o destino for a posição
         onde a pista já está, esse evento nunca chega. */
      sincronizar(i);
    }
    /* Sem argumento, lê a posição — é o caso do dedo e da roda do rato. Com
       argumento, é um destino pedido, que pode ainda estar a caminho. */
    /* Com JavaScript, as legendas de dentro das <figure> escondem-se e passa a
       haver uma só, por baixo, a descrever a fotografia à vista. */
    var legenda = raiz.querySelector('.folha__legenda');
    if (legenda) car.classList.add('carrossel--js');

    function sincronizar(i) {
      if (i == null) i = actual();
      alvo = i;
      if (legenda) {
        var cap = fotos[i] && fotos[i].querySelector('figcaption');
        legenda.textContent = cap ? cap.textContent : '';
      }
      pontos.forEach(function (p, k) {
        if (k === i) p.setAttribute('aria-current', 'true');
        else p.removeAttribute('aria-current');
      });
      setas.forEach(function (b) {
        var passo = +b.dataset.passo;
        var desligar = (passo < 0 && i === 0) || (passo > 0 && i === fotos.length - 1);
        /* Desligar o botão que tem o foco atira o foco para o <body>, e quem
           navega por teclado fica sem sítio de onde continuar. Passa-se-lhe a
           seta oposta ANTES: com duas ou mais fotografias, a oposta está sempre
           activa quando esta deixa de estar. */
        if (desligar && !b.disabled && doc.activeElement === b) {
          var outra = setas.filter(function (o) { return o !== b; })[0];
          if (outra) { try { outra.focus({ preventScroll: true }); } catch (e) { } }
        }
        b.disabled = desligar;
      });
    }
    /* As setas do teclado passam a fotografia. A pista é um scroller com
       tabindex, e por isso o browser já respondia às setas — mas com uns 40px de
       cada vez, contra o scroll-snap, o que dava um solavanco e não uma
       fotografia. Com preventDefault o passo passa a ser uma fotografia inteira.
       Home e End vão aos extremos, como em qualquer lista. */
    function tecla(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var i;
      if (e.key === 'ArrowRight') i = alvo + 1;
      else if (e.key === 'ArrowLeft') i = alvo - 1;
      else if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = fotos.length - 1;
      else return;
      e.preventDefault();
      irPara(i);
    }
    car.addEventListener('keydown', tecla);
    car.__tecla = tecla;
    car.__sincronizar = sincronizar;

    setas.forEach(function (b) {
      b.addEventListener('click', function () { irPara(alvo + (+b.dataset.passo)); });
    });
    pontos.forEach(function (p) {
      p.addEventListener('click', function () { irPara(+p.dataset.ir); });
    });
    var pendente;
    pista.addEventListener('scroll', function () {
      clearTimeout(pendente);
      /* Envolvido de propósito: sincronizar() passou a aceitar um índice, e um
         setTimeout(sincronizar, 70) arrisca-se a chamá-lo com um argumento que
         não é um índice. */
      pendente = setTimeout(function () { sincronizar(); }, 70);
    }, { passive: true });
    sincronizar();
  }

  function ligarFolha(grelha) {
    /* Sem <dialog> (browser muito antigo) os <details> voltam a aparecer e
       abrem no lugar — o serviço nunca fica inacessível. */
    if (!podeFolha()) { doc.documentElement.classList.add('sem-folha'); return; }
    doc.documentElement.classList.add('tem-folha');
    /* Delegado no contentor, mas só no botão «Ver detalhe». O cartão inteiro
       deixou de ser clicável quando passou a ter duas acções: com o botão da
       tabela de preços ao lado, um clique em qualquer ponto do cartão não tem
       resposta óbvia — e a ligação esticada ficaria por cima do outro botão. */
    grelha.addEventListener('click', function (e) {
      var botao = e.target.closest ? e.target.closest('[data-abrir]') : null;
      if (!botao) return;
      var cartao = botao.closest('.serv');
      var det = cartao && cartao.querySelector('.ficha__det');
      if (!det) return;
      e.preventDefault();
      abrirFolha(det, botao);
    });
    /* Sem <dialog>, o <summary> do fallback também tem de levar à folha em vez
       de abrir no lugar. */
    grelha.querySelectorAll('.ficha__det > summary').forEach(function (sum) {
      sum.addEventListener('click', function (e) {
        e.preventDefault();
        abrirFolha(sum.parentElement, sum);
      });
    });
  }

  /* ========================================================== PROMOÇÕES ====
     Anunciar uma redução de preço em Portugal é matéria regulada — DL 70/2007,
     alterado pelo DL 109-G/2021, que transpôs a directiva Omnibus. O art. 2.º
     estende-o à prestação de serviços, portanto apanha lavagens e mecânica.

     O que isso obriga, e que este código faz cumprir em vez de pedir por favor:

     1. Das três modalidades, esta oficina só pode praticar «Promoção». «Saldos»
        exige declaração prévia à ASAE e tem tecto anual; «Liquidação» exige um
        facto justificativo taxativo. A palavra é escrita AQUI, nunca pelo
        cliente, e uma campanha que traga as outras duas no texto não é desenhada.

     2. Numa redução de preço tem de aparecer o preço mais baixo praticado nos
        30 dias anteriores. A percentagem pode substituir o preço NOVO — foi
        confirmado com a ASAE — mas nunca o anterior. Por isso uma campanha de
        desconto sem esse valor não é desenhada.

     O guard do workflow não serve para isto: o GitHub Pages serve o branch main,
     por isso o que o cliente grava fica público em segundos e a guarda só
     chegaria depois, como alarme. Quem tem de recusar é quem desenha — e como a
     campanha só existe aqui, este é o sítio certo. */
  var promosLista = el('promocoes-lista');
  if (promosLista) {
    getJSON('data/promocoes.json').then(function (d) {
      var seccao = el('promocoes');
      aplicarHead(seccao, d && d.head);

      /* A data de hoje em Lisboa, no formato em que o backoffice as grava, para
         se compararem como texto — sem aritmética de fusos nem parsing. O
         `sv-SE` dá sempre AAAA-MM-DD. Importa porque o Chrome do pré-render
         corre em UTC e o telemóvel do cliente não: às 23:30 de 31 de Agosto em
         UTC já é dia 1 em Lisboa, e é o dia de Lisboa que manda. */
      var hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' }).format(new Date());

      var PROIBIDAS = /\b(saldos?|liquida[çc][ãa]o|liquida[çc][õo]es)\b/i;

      function valida(p) {
        if (!p || !p.titulo) return false;
        if (p.fim && p.fim < hoje) return false;          /* acabou */
        if (p.inicio && p.inicio > hoje) return false;    /* ainda não começou */
        if (PROIBIDAS.test(p.titulo + ' ' + (p.oferta || '') + ' ' + (p.condicoes || ''))) return false;
        if (p.tipo === 'desconto') return !!(p.percentagem && p.antes);
        return !!p.oferta;
      }

      var itens = ((d && d.itens) || []).filter(valida);
      if (!itens.length) { promosLista.innerHTML = ''; return; }

      function dia(iso) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
        if (!m) return '';
        var MES = ['janeiro','fevereiro','março','abril','maio','junho','julho',
                   'agosto','setembro','outubro','novembro','dezembro'];
        return String(+m[3]) + ' de ' + MES[+m[2] - 1] + ' de ' + m[1];
      }
      function validade(p) {
        if (p.inicio && p.fim) return 'De ' + dia(p.inicio) + ' a ' + dia(p.fim);
        if (p.fim) return 'Até ' + dia(p.fim);
        return '';
      }

      promosLista.innerHTML = itens.map(function (p) {
        var desconto = p.tipo === 'desconto';
        var selo = desconto
          ? '<span class="promo__selo promo__selo--pct">&minus;' + esc(String(p.percentagem).replace(/\s*%\s*$/, '')) + '%</span>'
          : '<span class="promo__selo">Oferta</span>';
        /* O «antes» é o preço mais baixo praticado nos 30 dias anteriores, e é
           um preço final ao consumidor — com IVA.

           Aqui esteve, por baixo, a frase «preço mais baixo praticado nos 30
           dias anteriores, com IVA». Saiu a pedido, e podia sair: o que o DL
           70/2007 obriga é a INDICAR esse preço, não a explicar o que ele é. O
           «antes» riscado é a forma corrente de o indicar.

           O VALOR não pode sair. Confirmado com a ASAE: numa redução de preço a
           percentagem pode substituir o preço NOVO, nunca o anterior. Um cartão
           só com «−20%» é a prática que a lei deixou de admitir em 2021.

           Chegou a estar aqui «20 € + IVA (24,60 €)», para o cartão bater certo
           com a tabela. Legalmente servia — o valor final lá estava — mas lia-se
           mal e foi retirado. Fica só o valor final, riscado. */
        var linha = desconto
          ? '<p class="promo__preco"><small>antes</small>' +
            '<span class="promo__antes">' + esc(p.antes) + '</span></p>'
          : '<p class="promo__oferta">' + esc(p.oferta) + '</p>';
        var v = validade(p);
        var msg = encodeURIComponent('Olá! Queria aproveitar a promoção: ' + p.titulo);
        return '<article class="promo" data-reveal>' +
          '<p class="promo__tag">Promoção</p>' + selo +
          '<h3 class="promo__tit">' + esc(p.titulo) + '</h3>' + linha +
          (v ? '<p class="promo__validade">' + esc(v) + '</p>' : '') +
          (p.condicoes ? '<p class="promo__cond">' + esc(p.condicoes) + '</p>' : '') +
          '<a class="btn promo__btn" href="https://wa.me/' + TELEFONE_INTL +
          '?text=' + msg + '" target="_blank" rel="noopener" ' +
          'aria-label="Marcar pelo WhatsApp: ' + esc(p.titulo) + '">Marcar</a>' +
          '</article>';
      }).join('');
      revelar(promosLista);
    }).catch(function () { });
  }

  /* ================================================== LAVAGEM E ESTÉTICA */
  var lavagensLista = el('lavagens-lista');
  if (lavagensLista) {
    Promise.all([getJSON('data/lavagens.json'), dimsProntas]).then(function (r) {
      var d = r[0];
      var itens = ((d && d.itens) || []).filter(function (p) { return p && p.nome; });
      var seccao = el('lavagens');

      /* O site NÃO faz contas com o IVA, a pedido do cliente: mostra o valor
         que está no backoffice, tal e qual, com «+ IVA» ao lado. Já cá esteve
         a conta feita em JavaScript e foi retirada — o que se escreve na
         tabela é o que aparece.

         A única coisa que se mexe no número é o espaço antes do €, que sai:
         é o que o cliente quer ver, e normaliza-se aqui em vez de depender de
         ele escrever sempre da mesma maneira no backoffice. */
      function precoLimpo(txt) {
        return String(txt || '').replace(/\s+€/g, '€');
      }

      aplicarHead(seccao, d.head);

      /* Sem serviços na lista, a secção mostra um estado honesto em vez de um vazio.
         Antes eu removia a secção inteira — mas o pré-render escreve o resultado
         de volta no index.html, e isso apagava a secção do ficheiro de origem:
         no dia em que o cliente acrescentasse o primeiro serviço, já não havia
         secção para voltar. Um convite a telefonar também converte melhor do que
         um buraco. */
      if (!itens.length) {
        var filtrosVazio = el('lavagens-filtros');
        if (filtrosVazio) filtrosVazio.innerHTML = '';
        lavagensLista.innerHTML =
          '<div class="lavagens__vazio">' +
          '<p><strong>Ainda não temos a tabela publicada aqui.</strong></p>' +
          '<p>Fazemos lavagem por dentro e por fora, higienização do ar condicionado, ' +
          'estofos e cera. Diga-nos o que precisa e o carro que tem, e dizemos-lhe ' +
          'quanto custa e quanto tempo demora.</p>' +
          '<a class="lavagem__btn" href="https://wa.me/' + TELEFONE_INTL +
          '?text=' + encodeURIComponent('Olá! Queria marcar uma lavagem. ') +
          '" target="_blank" rel="noopener">Pedir orçamento</a>' +
          '</div>';
        return;
      }

      var cats = [];
      itens.forEach(function (p) {
        if (p.categoria && cats.indexOf(p.categoria) === -1) cats.push(p.categoria);
      });

      /* Categoria -> nome do ficheiro da ilustração. Sem acentos nem espaços,
         e sem depender de o cliente escrever a categoria sempre igual. */
      function slugCat(c) {
        var t = String(c || '').toLowerCase()
          .replace(/[áàâã]/g, 'a').replace(/[éê]/g, 'e').replace(/í/g, 'i')
          .replace(/[óôõ]/g, 'o').replace(/[úü]/g, 'u').replace(/ç/g, 'c');
        if (t.indexOf('lava') === 0) return 'lavagens';
        if (t.indexOf('interior') === 0) return 'interior';
        /* «Extras» é a palavra do cliente para o que aqui se chamava
           «Tratamentos» — cera, ar condicionado, óticas, jantes. Partilham a
           mesma ilustração, que é um frasco de spray. */
        if (t.indexOf('trat') === 0 || t.indexOf('extra') === 0) return 'tratamentos';
        return 'lavagens';
      }

      function linha(p) {
        /* A fotografia do cliente vem do backoffice como caminho completo; passa
           pelo mesmo resolvedor dos serviços, para servir a variante do tamanho
           certo em vez do original de 4000px que saiu do telemóvel. */
        var f = p.foto ? resolverFoto(p.foto, 'lavagens', 128) : null;
        if (!f) {
          /* Sem fotografia, a ilustração da categoria. É um DESENHO e não uma
             fotografia de propósito: uma foto genérica daria a entender que
             aquele serviço em concreto dá aquele resultado. */
          var base = 'assets/img/lavagens/cat-' + slugCat(p.categoria);
          if (DIMS[base + '-128.webp']) {
            f = { src: base + '-128.webp',
                  srcset: base + '-128.webp 128w, ' + base + '-192.webp 192w' };
          }
        }
        var fig = f
          ? '<div class="lavagem__fig"><img src="' + esc(f.src) + '"' +
            (f.srcset ? ' srcset="' + esc(f.srcset) + '" sizes="64px"' : '') +
            ' alt="" loading="lazy" decoding="async"' + attrsDim(f.src) + ' /></div>'
          : '<div class="lavagem__fig lavagem__fig--vazia" aria-hidden="true">' + ICONE_PECA + '</div>';
        /* O que o serviço inclui é o que faz alguém escolher entre a lavagem de
           20 € e a de 30 €. Vai a seguir ao nome, e a duração à frente do preço
           — quem marca uma lavagem quer saber quanto tempo fica sem o carro. */
        var meta = [];
        if (p.inclui) meta.push(esc(p.inclui));
        /* As tarifas vivem em DUAS COLUNAS de largura fixa, iguais em todas as
           linhas: é isso que as faz alinhar em coluna de cima a baixo da lista.
           Antes cada número ocupava o espaço do seu próprio texto, e um preço
           único acabava debaixo da coluna dos SUV — os 10 € da cera líquida
           liam-se como sendo o preço da carrinha.

           O rótulo vai debaixo de cada preço, e não num cabeçalho da lista: quem
           está a olhar para um número quer a resposta ao lado do número, não a
           dez linhas de distância. Uma barra vertical separa os dois.

           A nota do IVA saiu das linhas todas: já está no subtítulo da secção,
           e repetida dez vezes era o que mais se lia numa lista de preços. */
        var nota = [];
        if (p.duracao) nota.push(esc(p.duracao));
        if (p.unidade) nota.push(esc(p.unidade));
        nota = nota.length ? '<small class="lavagem__nota">' + nota.join(' · ') + '</small>' : '';
        /* O valor mostrado é o BASE, com «+ IVA» ao lado, a pedido do cliente —
           é assim que ele trabalha e é a tabela que ele conhece. O «+ IVA» vai
           em letra pequena colado ao número, e não numa linha própria, para a
           célula continuar com duas linhas: número e tipo de carro. */
        function tarifa(valor, rotulo) {
          return '<span class="lavagem__tarifa"><b>' + esc(precoLimpo(valor)) +
            '<span class="lavagem__iva"> + IVA</span></b>' +
            '<small>' + rotulo + '</small></span>';
        }
        var preco;
        if (p.preco && p.preco_grande) {
          /* «SUV/carrinha» e não só «SUV»: é o rótulo que decide qual dos dois
             preços a pessoa paga, e quem tem uma carrinha tem de se ver ali sem
             ter de ir ler o subtítulo. É o mais comprido dos dois, e é por causa
             dele que as colunas têm a largura que têm. */
          preco = '<span class="lavagem__preco">' +
            tarifa(p.preco, 'Ligeiro') +
            tarifa(p.preco_grande, 'SUV/carrinha') + nota + '</span>';
        } else if (p.preco) {
          /* Um preço só vale para qualquer carro, e por isso fica CENTRADO sobre
             as duas colunas em vez de encostado a uma delas. */
          preco = '<span class="lavagem__preco">' +
            '<b class="lavagem__unico">' + esc(precoLimpo(p.preco)) +
            '<span class="lavagem__iva"> + IVA</span></b>' + nota + '</span>';
        } else {
          preco = '<span class="lavagem__preco">' +
            '<b class="lavagem__unico lavagem__consulta">Sob consulta</b>' + nota + '</span>';
        }
        /* A mensagem já leva o serviço escrito: quem recebe sabe logo do que se
           trata, e quem envia não tem de o explicar. Com duas tarifas não se
           manda nenhuma — a oficina pergunta o carro, e mandar só a do ligeiro
           era prometer o preço mais baixo a quem tem uma carrinha. */
        var msg = encodeURIComponent('Olá! Queria marcar: ' + p.nome +
                  /* A mensagem leva o preço tal como está no site, com o «+ IVA»
                     — senão quem recebe fica a achar que já é o total. */
                  (p.preco && !p.preco_grande ? ' (' + precoLimpo(p.preco) + ' + IVA' +
                    (p.unidade ? ' ' + p.unidade : '') + ')' : ''));
        /* o número vem do backoffice, não escrito à mão — senão mudá-lo em
           Contactos deixava estes botões todos no número antigo */
        var wa = 'https://wa.me/' + TELEFONE_INTL;
        return '<li class="lavagem" data-cat="' + esc(p.categoria || '') + '">' + fig +
          '<div><div class="lavagem__nome">' + esc(p.nome) + '</div>' +
          (meta.length ? '<div class="lavagem__meta">' + meta.join(' · ') + '</div>' : '') +
          '</div><div class="lavagem__dir">' + preco +
          /* O texto visível é só «Marcar» para não encher a linha, mas o nome
             acessível leva o serviço: onze ligações iguais no rotor do
             VoiceOver não se distinguem umas das outras. */
          '<a class="lavagem__btn" href="' + wa + '?text=' + msg +
          '" target="_blank" rel="noopener" aria-label="Marcar: ' + esc(p.nome) +
          '">Marcar</a></div></li>';
      }

      /* <ul>/<li> e não doze <div>: sem isso o leitor de ecrã não anuncia
         «lista com 12 itens» nem permite saltar de item em item. */
      lavagensLista.innerHTML = '<ul class="lavagens__ul">' + itens.map(linha).join('') + '</ul>';

      /* ------------------------------------------------- VER MAIS / VER MENOS

         Mostra os primeiros LIMITE serviços e esconde o resto atrás de um botão.
         O estado escondido é aplicado AQUI, em runtime, e o botão vive fora dos
         marcadores de pré-render: sem JavaScript a lista aparece inteira, que é
         o que interessa para quem lê sem ele e para o motor de busca. */
      var LIMITE = 5;
      var caixaMais = el('lavagens-mais');
      var aviso = el('lavagens-aviso');   /* lido pelo aplicar(), declarado antes dele */
      var filtroActual = '';
      var expandido = false;

      /* No estado inicial — sem filtro e por expandir — quem esconde os serviços a
         partir da sexta é o CSS, por :nth-child. Assim já vêm escondidas da
         primeira pintura e a lista não salta quando o JavaScript arranca. A
         partir da primeira interacção o JavaScript assume: põe a classe
         --js no <ul>, que desliga a regra do CSS, e passa a usar `hidden`
         serviço a serviço — que é o que o filtro obriga, porque aí as visíveis já
         não são as primeiras cinco. */
      var ul = lavagensLista.querySelector('.lavagens__ul');

      function aplicar(anunciar, interagiu) {
        var todas = [].slice.call(lavagensLista.querySelectorAll('.lavagem'));
        var naCategoria = todas.filter(function (l) {
          return !filtroActual || l.getAttribute('data-cat') === filtroActual;
        });
        var mostradas = expandido ? naCategoria.length : Math.min(LIMITE, naCategoria.length);
        if (interagiu && ul) {
          ul.classList.add('lavagens__ul--js');
          todas.forEach(function (l) {
            var i = naCategoria.indexOf(l);
            /* hidden e não display:none — sai da árvore de acessibilidade e do
               Ctrl+F do browser da mesma maneira, mas diz-se sozinho no HTML */
            l.hidden = (i === -1 || i >= mostradas);
          });
        }

        var escondidas = naCategoria.length - mostradas;
        if (!caixaMais) return;
        if (naCategoria.length <= LIMITE) {
          caixaMais.innerHTML = '';
        } else {
          caixaMais.innerHTML =
            '<button class="btn btn--fantasma lavagens__btn-mais" type="button" ' +
            'aria-expanded="' + (expandido ? 'true' : 'false') + '" ' +
            'aria-controls="lavagens-lista">' +
            (expandido ? 'Ver menos' : 'Ver mais ' + escondidas +
              (escondidas === 1 ? ' serviço' : ' serviços')) +
            '</button>';
        }
        if (anunciar && aviso) {
          aviso.textContent = naCategoria.length +
            (naCategoria.length === 1 ? ' serviço' : ' serviços') +
            (filtroActual ? ' em ' + filtroActual : '') +
            (escondidas > 0 ? ', ' + mostradas + ' à vista' : '');
        }
      }

      if (caixaMais) {
        caixaMais.addEventListener('click', function (e) {
          var b = e.target.closest('.lavagens__btn-mais');
          if (!b) return;
          var aRecolher = expandido;
          expandido = !expandido;
          aplicar(true, true);
          if (aRecolher) {
            /* ao recolher, a lista encurta debaixo dos pés: se o topo já ficou
               acima do ecrã, o visitante ficava a olhar para outra secção */
            var topo = lavagensLista.getBoundingClientRect().top;
            if (topo < 0) lavagensLista.scrollIntoView({ block: 'start', behavior: 'smooth' });
            var bt = caixaMais.querySelector('.lavagens__btn-mais');
            if (bt) bt.focus({ preventScroll: true });
          } else {
            /* ao expandir, o foco vai para o primeiro serviço que acabou de surgir */
            var novas = lavagensLista.querySelectorAll('.lavagem:not([hidden]) .lavagem__btn');
            var alvo = novas[Math.min(LIMITE, novas.length - 1)];
            if (alvo) alvo.focus({ preventScroll: true });
          }
        });
      }

      aplicar(false, false);

      /* filtros só a partir de 9 serviços: com 4 são ruído */
      var caixaFiltros = el('lavagens-filtros');
      if (caixaFiltros) {
        if (itens.length < 9 || cats.length < 2) {
          caixaFiltros.remove();
        } else {
          /* aria-pressed e não só a classe: o filtro activo distinguia-se apenas
             pelo fundo, e um leitor de ecrã não tem como saber qual está ligado
             — a lista encolhe sem explicação. */
          caixaFiltros.setAttribute('role', 'group');
          caixaFiltros.setAttribute('aria-label', 'Filtrar serviços por categoria');
          caixaFiltros.innerHTML =
            '<button class="filtro is-on" type="button" aria-pressed="true" data-f="">Todas ' +
            '<span class="mono">' + itens.length + '</span><span class="visually-hidden"> serviços</span></button>' +
            cats.map(function (c) {
              var n = itens.filter(function (p) { return p.categoria === c; }).length;
              return '<button class="filtro" type="button" aria-pressed="false" data-f="' + esc(c) + '">' +
                     esc(c) + ' <span class="mono">' + n + '</span>' +
                     '<span class="visually-hidden"> serviços</span></button>';
            }).join('');
          caixaFiltros.addEventListener('click', function (e) {
            var b = e.target.closest('.filtro');
            if (!b) return;
            caixaFiltros.querySelectorAll('.filtro').forEach(function (x) {
              x.classList.remove('is-on');
              x.setAttribute('aria-pressed', 'false');
            });
            b.classList.add('is-on');
            b.setAttribute('aria-pressed', 'true');
            filtroActual = b.getAttribute('data-f');
            /* mudar de categoria recolhe a lista: senão bastava expandir uma vez
               para todas as categorias seguintes abrirem já esticadas */
            expandido = false;
            aplicar(true, true);
          });
        }
      }
    }).catch(function () { });
  }

  var ICONE_PECA = '<svg viewBox="0 0 24 24" focusable="false" fill="none" stroke="currentColor" ' +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v2.3M12 18.2v2.3M20.5 12h-2.3M5.8 12H3.5' +
    'M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6"/></svg>';

  /* ------------------------------------------------------------ auxiliares */
  /* UM TEXTO QUE O DONO ESCREVE NO BACKOFFICE (os [data-site]; a etiqueta e o
     subtítulo de uma secção): com texto, aparece; vazio — ou só espaços, ou a
     chave nem existe — o nó fica vazio e escondido, e volta quando se escreve.
     O prerender.py faz o mesmo no HTML congelado (aplicar_site e
     aplicar_cabecalhos), e o .github/test-app.mjs confere que dizem o mesmo. */
  function aplicarTexto(n, v) {
    var t = v == null ? '' : String(v);
    if (t.trim()) { n.textContent = t; n.hidden = false; }
    else { n.textContent = ''; n.hidden = true; }
  }

  /* OS TÍTULOS DE UMA SECÇÃO. Um texto apagado no backoffice sai do site — a
     mesma regra dos [data-site], lá em cima. Antes só se escrevia o que tinha
     texto, e um título ou um subtítulo apagado ficava com o que lá estava:
       · a etiqueta e o subtítulo vazios escondem-se (e voltam quando se
         escrevem);
       · o título vazio passa a ser o nome da secção no menu. Uma secção sem
         título deixava a lista debaixo do título da secção de cima — para o
         leitor de ecrã (o aria-labelledby da secção aponta para ele), para o
         Google e para quem chega pelo menu.
     Sem head nenhum (o ficheiro não abriu) fica o que está. O prerender.py faz
     o mesmo no HTML congelado (TITULO_POR_OMISSAO), e as regras do painel dizem
     os mesmos nomes: o .github/test-app.mjs confere os três. */
  var TITULOS_POR_OMISSAO = { servicos: 'Serviços', promocoes: 'Promoções', lavagens: 'Lavagens', contactos: 'Contactos' };
  function aplicarHead(escopo, head) {
    if (!escopo || !head || typeof head !== 'object') return;
    [['.etiqueta', 'etiqueta'], ['.h-sec', 'titulo'], ['.lead', 'lead']].forEach(function (par) {
      var n = escopo.querySelector(par[0]);
      if (!n) return;
      var v = head[par[1]] == null ? '' : String(head[par[1]]);
      if (par[1] === 'titulo' && !v.trim()) { n.textContent = TITULOS_POR_OMISSAO[escopo.id] || n.textContent; n.hidden = false; }
      else aplicarTexto(n, v);
    });
  }

  /* ano do rodapé */
  doc.querySelectorAll('[data-ano]').forEach(function (n) {
    n.textContent = new Date().getFullYear();
  });

  revelar();
})();

/* ——— assinatura-r-digital 1.5.0: vem de ~/Websites/_ferramentas/assinatura-r-digital; atualiza-se com o instalar.mjs de lá ——— */
/* No iPhone, por trás da barra do Safari vê-se a página até ao fundo do ecrã; por baixo do fim dela, só a cor de fundo da página: a faixa parecia cortada.
   Ao chegar devagar, o fundo da página passa a ser o da faixa, e a cor de sempre fica por cima dele, numa imagem lisa: à vista não muda nada, e por baixo
   da faixa a cor segue. Mas o Safari mostra o fundo em tudo o que ainda não pintou, e mudá-lo obriga-o a pintar tudo: num impulso, o ecrã ficava escuro 0,1 s.
   Por isso, num impulso até ao fim, e com a página parada nele, a cor vem de uma tira fixa de 12 px, que o Safari estica até ao fundo do ecrã.
   Nos outros programas do iPhone, e com ele deitado, em que os lados também mostram o fundo, há só a tira, que entra quando a faixa a tapa. Por baixo da
   faixa vai mais um bocado da mesma cor, que só se vê no ressalto. Num rodapé em cartão não faz nada.
   Em todos os aparelhos, o <html> tem a classe assinatura-rd-rodape enquanto o rodapé está no ecrã, e assinatura-rd-vista enquanto está a faixa: com a
   primeira sai a barra de compra, com a segunda desviam-se os botões. O ponto e vírgula do princípio separa-o do que o site tiver antes. */
;(function () {
  var html = document.documentElement, body = document.body, faixa = document.querySelector('.assinatura-rd'), rodape, safari, tira, cauda, cimo, pagina = '', escrito, fechada = false, posta = false, dentro = false,
    suja = false, olhou = -1e3, prazo = 0, vez, desce = false, calmo = true, pressa = 0, sobe = 0, toques, andou, dedo, passos = [[0, 0]], seguidas = 0, impulso = 0, partida = 0, tocou = 0, entrada = 0, vem, calma,
    capa, menu, corDoMenu, atento, quadro, espera;
  if (!faixa || !window.IntersectionObserver) return;
  rodape = faixa.closest('footer') || faixa;
  function diz(quem, classe) { new IntersectionObserver(function (es) { html.classList.toggle(classe, es[es.length - 1].isIntersecting); }).observe(quem); }
  diz(faixa, 'assinatura-rd-vista');
  if (!window.CSS || !CSS.supports('-webkit-touch-callout', 'none')) return diz(rodape, 'assinatura-rd-rodape'); // no iPhone é o ver() que a põe
  safari = /iPhone.+Version\/(2[6-9]|[3-9]\d)\./.test(navigator.userAgent); // o Safari com a barra por cima da página: desde o iOS 26
  // a cor de um elemento tal como se vê: o véu dele por cima do que tiver atrás
  function cor(e) {
    var soma = [0, 0, 0], falta = 1, c, n, k, i;
    for (; falta > .001; e = e && e.parentElement) {
      c = e === body && pagina || (e ? getComputedStyle(e).backgroundColor : 'rgb(255, 255, 255)');
      n = (c.match(/[\d.]+(?:e-?\d+)?/g) || []).map(Number); k = /^rgb/.test(c) ? 1 : /^color\(srgb /.test(c) ? 255 : 0;
      if (!k || n.length < 3) return '';
      if (n.length < 4) n[3] = 1;
      for (i = 0; i < 3; i++) soma[i] += n[i] * k * n[3] * falta;
      falta *= 1 - n[3];
    }
    return 'rgb(' + soma.map(Math.round).join(', ') + ')';
  }
  // o que está preso a uma altura do ecrã, de lado a lado: é a meio dela que o Safari lê
  function largo(e) { return e.offsetWidth >= innerWidth * .9; }
  function preso(e) { return largo(e) && /fixed|sticky/.test(getComputedStyle(e).position); }
  function presoEm(y) { for (var e = document.elementFromPoint(innerWidth / 2, y); e; e = e.parentElement) if (e !== tira && preso(e)) return e; }
  // A faixa da hora é ele que a pinta, com a cor do que estiver preso no cimo. Mas se essa cor for meio transparente, ou se houver desfoque, entra nela a do
  // fundo da página: enquanto essa for a da faixa, uma peça que não se vê, por cima do cabeçalho, dá-lhe a cor que lá estava. Por baixo de um menu aberto, não.
  // Num cabeçalho sem cor nenhuma ele não a pinta (vê-se a página a passar), e a peça não entra
  function doCimo() {
    var e = document.elementFromPoint(innerWidth / 2, 4), z = 'auto', turva, c, s;
    if (!presoEm(4)) e = [].find.call(document.querySelectorAll('header'), function (h) { var r = h.getBoundingClientRect(); return preso(h) && r.top < 4 && r.bottom > 4; }); // não se deixa tocar
    for (;; e = e.parentElement) {
      if (!e || e === body) return;
      s = getComputedStyle(e);
      if ((s.backdropFilter || s.webkitBackdropFilter || 'none') !== 'none') turva = true;
      else if (!c && largo(e) && !/, 0\)$/.test(s.backgroundColor)) c = e;
      if ((turva || c) && preso(e)) break;
    }
    if (!turva && /^rgb\(/.test(getComputedStyle(c).backgroundColor)) return;
    cimo.style.backgroundColor = cor(turva ? body : c);
    for (; e; e = e.parentElement) if ((s = getComputedStyle(e).zIndex) !== 'auto') z = s;
    cimo.style.zIndex = z; cimo.style.display = 'block';
  }
  // Por baixo do fim da página o Safari mostra a cor do <body> por cima da do <html>, e às imagens não liga: por isso a cor de sempre passa a imagem, no
  // <html>, que fica atrás de tudo
  function fundo(c) {
    var i = getComputedStyle(html).backgroundImage, d = c && cor(body), h = html.style, b = body.style;
    if (!c === !pagina || c && !d) return;
    cimo.style.display = 'none';
    if (c) { doCimo(); escrito = [h.backgroundColor, h.backgroundImage, b.backgroundColor]; }
    pagina = d;
    h.backgroundColor = c || escrito[0]; b.backgroundColor = c ? 'transparent' : escrito[2];
    h.backgroundImage = c ? (i === 'none' ? '' : i + ', ') + 'linear-gradient(' + d + ', ' + d + ')' : escrito[1];
  }
  // A tira entra na página e sai dela (display), e não só da vista: o Safari só torna a ler o que está fixo na borda de baixo quando uma peça fixa entra ou sai
  function por(c) {
    tira.style.display = 'none';
    if (!c) return;
    tira.getBoundingClientRect(); tira.style.backgroundColor = c; tira.style.display = 'block';
  }
  function presa() { return !!presoEm(innerHeight - 4); }
  // Uma barra de compra ou um aviso que saem a deslizar continuam a existir, e o Safari guardava a cor deles por trás da barra dele. Com o sítio livre, e fora
  // do ressalto (onde não lê), a tira entra um instante com a cor do que lá está a passar e sai: ele larga a cor, e torna a ver-se a página. Se ela for a
  // caminho do fim num impulso, espera: a tira vai entrar para ficar, e faz o mesmo
  function larga() {
    cancelAnimationFrame(vez); if (!posta) por(''); prazo = performance.now() + 2000;
    vez = requestAnimationFrame(function tenta() {
      if (!dentro || posta) return;
      if (presa() || pressa > 4 && entrada < 1 / 0 || scrollY > html.scrollHeight - innerHeight + .5) { if (performance.now() < prazo) vez = requestAnimationFrame(tenta); return; }
      por(cor([faixa, rodape].filter(function (e) { return e.getBoundingClientRect().top < innerHeight + 30; })[0] || body));
      vez = requestAnimationFrame(function () { if (posta) return; por(''); suja = presa(); if (suja) vez = requestAnimationFrame(tenta); });
    });
  }
  // De pé, no Safari, de onde vem a cor: 1 do fundo da página, 2 da tira, 0 de lado nenhum. Até 4 px por ms é o fundo, que só muda com o rodapé a entrar (ou
  // um pouco antes, se ele for baixo): o que aparece por pintar enquanto o Safari pinta tudo outra vez já é o rodapé, e não a página clara
  function sitio(falta, vista, ressalta) {
    var ja = posta ? 2 : pagina ? 1 : 0, livre = scrollY > 0 || !scrollY && (calmo || desce); // em cima, ao puxar a página para baixo, também se vê o fundo
    if (ressalta) return ja || 1; // aqui o Safari não lê a tira: não se troca nada
    if (calmo) return falta > 160 ? 0 : falta > 1 && livre ? 1 : 2;
    if (desce) return ja || (pressa > 4 ? performance.now() > entrada ? 2 : 0 : vista || falta < pressa * 150 + 130 ? 1 : 0);
    // a subir devagar, já é o fundo; num impulso, é a tira até o fim da página sair de trás da barra
    return !ja || falta > 160 ? 0 : livre && sobe < (posta ? .5 : 2) ? 1 : falta < 120 ? 2 : 0;
  }
  function ver() {
    var f = faixa.getBoundingClientRect(), topo = rodape.getBoundingClientRect().top, alto = html.scrollHeight, dePe = safari && innerHeight > innerWidth, t = performance.now(), tapada = f.top <= innerHeight - 11.5, c,
      fecha = f.bottom + scrollY >= alto - 1 && f.width >= html.clientWidth - 1, // a faixa tem de fechar a página, de lado a lado
      lugar = !fecha ? 0 : dePe ? sitio(f.bottom - innerHeight, topo - pressa * 40 < innerHeight, scrollY > alto - innerHeight + .5) : tapada ? 2 : 0, quer = lugar > 1,
      entra = dePe && quer || topo - pressa * 120 < innerHeight && (dentro || !dePe || pressa <= 4 || entrada === 1 / 0); // com a tira a caminho, é quando ela entrar
    if (safari && !suja && (entra !== dentro || t - olhou > 250)) { olhou = t; suja = presa(); }
    if (entra !== dentro) { // já, e não quando o observador avisar: a barra de compra tem de largar o sítio antes de o Safari ler
      html.classList.toggle('assinatura-rd-rodape', dentro = entra);
      if (suja && entra) larga();
    }
    c = fecha ? cor(faixa) : '';
    fundo(lugar === 1 ? c : '');
    if (fecha !== fechada || quer !== posta) { cauda.style.color = c; cauda.style.display = c ? 'block' : 'none'; } // a cauda está sempre posta: a meio de um impulso, o Safari já não a mostrava a tempo
    fechada = fecha;
    if (quer === posta) return;
    posta = quer; por(quer ? c : '');
    if (safari && !quer) { suja = presa(); if (suja && dentro) larga(); }
  }
  function peca(nome, onde) { var e = document.createElement('i'); e.className = 'assinatura-rd__' + nome; e.setAttribute('aria-hidden', 'true'); e.style.display = 'none'; return onde.appendChild(e); }
  tira = peca('tira', faixa); cauda = peca('cauda', faixa); cimo = peca('cimo', body);
  new IntersectionObserver(ver, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] }).observe(rodape);
  addEventListener('resize', ver);
  // Num impulso forte, o Safari só diz por onde vai a página de 100 em 100 ms, ou menos vezes ainda: a primeira notícia já vinha do fim. Por isso conta-se com a
  // pressa e faz-se a conta às horas: um impulso a tantos px por ms ainda anda 499 vezes isso, sempre a abrandar. A tira entra com o rodapé, mas nunca mais de
  // 0,2 s nem menos de 0,11 s antes de a página chegar ao fim. Se afinal ela parar antes, volta tudo atrás; acabado de largar o dedo espera-se mais, que com o
  // telemóvel ocupado ela pode demorar a mexer-se
  function corre(v, largou) {
    var t = performance.now(), x, fim;
    function hora(d) { return d <= 0 ? t : d < x ? t + Math.log(x / (x - d)) * 499 : 1 / 0; } // a que horas já terá andado d px
    calmo = false; pressa = Math.max(0, Math.min(v, 12)); sobe = Math.max(0, -v); x = pressa * 499; fim = hora(faixa.getBoundingClientRect().bottom - innerHeight);
    entrada = Math.max(fim - 200, Math.min(fim - 110, hora(rodape.getBoundingClientRect().top - innerHeight)));
    ver(); clearTimeout(vem); clearTimeout(calma);
    if (entrada > t && entrada < t + 300) vem = setTimeout(ver, entrada - t + 5); // mais do que isto sem notícias é a página que ainda não arrancou
    calma = setTimeout(function () { clearTimeout(vem); calmo = true; pressa = sobe = 0; ver(); }, Math.abs(v) > 1 ? largou ? 1000 : 400 : 200);
  }
  // Sem dedo há pouco tempo, é a própria página que anda: ao deslizar, com um link do menu, avisa a cada desenho; um salto de uma vez só não tem pressa.
  // A pressa mede-se em 60 ms, ou na última notícia se vier de mais longe: entre duas seguidas, um atraso do telemóvel fazia-a parecer metade, ou o dobro.
  // Depois de um impulso do dedo há uma conta mais segura, que não depende das horas: por cada 499 px andados perdeu 1 px por ms. Vale a maior das duas
  addEventListener('scroll', function () {
    var t = performance.now(), u = passos[passos.length - 1], d = scrollY - u[1], w = impulso - (scrollY - partida) / 499, a, v;
    passos = passos.filter(function (x) { return x === u || t - x[0] < 60 && (u[1] - x[1]) * d > 0; }).concat([[t, scrollY]]);
    a = passos[0]; v = (scrollY - a[1]) / Math.max(16, Math.min(t - a[0], calmo ? 100 : 400)); // parada, não se sabe quando arrancou
    if (d && !toques && u[1] >= 0 && u[1] <= html.scrollHeight - innerHeight) desce = d > 0; // o regresso de um ressalto não conta
    if (!toques && t - Math.max(u[0], tocou) > 1500) dedo = false;
    seguidas = t - u[0] < 40 ? seguidas + 1 : 0;
    if (d && (dedo || seguidas > 1)) corre(w * impulso > 0 && w / v > 1 ? w : v); else ver();
  }, { passive: true });
  if (safari) ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (nome, i) {
    addEventListener(nome, function (e) {
      var y = i < 2 ? e.touches[0].clientY : 0, d, a; // o clientY, que é a posição do dedo no ecrã: o pageY e o screenY andam com a página
      if (i < 1) { toques = []; andou = false; dedo = true; impulso = 0; }
      if (i < 2) {
        toques = (toques || []).concat([[e.timeStamp, y]]).slice(-6); d = toques[0][1] - y;
        if (Math.abs(d) <= 10) return; // um dedo a tremer
        andou = true; desce = d > 0;
      }
      a = (toques || []).filter(function (x) { return e.timeStamp - x[0] < 100; }); if (i > 1) toques = null; tocou = performance.now(); partida = scrollY;
      dedo = i < 2 || i < 3 && andou; // um toque num link não é impulso: o salto que se segue é da própria página
      impulso = dedo && a[1] ? (a[0][1] - a[a.length - 1][1]) / Math.max(16, e.timeStamp - a[0][0]) : 0;
      if (andou) corre(impulso, i > 1);
    }, { passive: true });
  });
  // Um menu que vai de cima a baixo do ecrã fica com a cor que o Safari já tiver para a borda de baixo, em vez de lhe dar a dele: aberto no fim da página, ficava
  // por baixo dele uma barra da cor da faixa. E se só mudar de sítio ou de opacidade, sem entrar na página nem sair dela, o Safari nem torna a ler. Por isso,
  // depois de cada toque olha-se para a borda e, no desenho em que o menu lá chega, entra por cima dele uma peça da cor dele, que não se vê nem se deixa tocar:
  // a essa o Safari lê-a sempre. Quando o menu já não se vê, a peça sai, e ele torna a ler o que lá estava.
  // O visto() diz se um menu chega à borda, a meio dela, e se tem mais do que tanto de opacidade. O elementFromPoint não chega para isso: num <dialog>, também dá
  // com o véu que ele põe à volta, e não dá com um menu que, ao fechar, já não se deixa tocar
  function visto(e, tanto) {
    var r = e.getBoundingClientRect(), s = getComputedStyle(e), x = innerWidth / 2, y = innerHeight - 4;
    if (r.left > x || r.right < x || r.top > y || r.bottom < y || s.visibility !== 'visible') return;
    if (s.clipPath !== 'none' && s.pointerEvents !== 'none' && !e.contains(document.elementFromPoint(x, y))) return; // um que se feche em círculo larga a borda antes de sair
    for (y = 1; e; e = e.parentElement) y *= getComputedStyle(e).opacity;
    return y > tanto;
  }
  function alto(e) { return e.offsetHeight > innerHeight * .8; }
  function tapa() {
    for (var e = document.elementFromPoint(innerWidth / 2, innerHeight - 4), c, s; e; e = e.parentElement) {
      s = getComputedStyle(e);
      if (!c && e.offsetWidth > innerWidth / 2 && /^rgb\(|^color\([^/]+$|[,/] 0?\.9\d*\)$/.test(s.backgroundColor)) c = e; // um véu, que deixa ver a página, não conta
      // preso ao ecrã, ou pendurado de um cabeçalho que o está; uma secção que pare a meio da página (sticky, da altura do ecrã) não é um menu
      if (c && (s.position === 'fixed' || s.position === 'sticky' && !alto(e) && alto(c))) return (alto(e) || alto(c)) && visto(c, .5) && { menu: c, cor: cor(c) };
    }
  }
  // Por cima de um <dialog> só fica o que está dentro dele (um popover também ficaria, mas o Safari não o lê). O estilo vai aqui, para o do menu não lhe chegar
  function cobre(c) {
    corDoMenu = c;
    if (capa) capa.remove();
    if (!c) return;
    capa = peca('capa', menu.closest('dialog') || body);
    capa.style.cssText = ['all:initial', 'position:fixed', 'inset:auto 0 0', 'z-index:2147483647', 'height:12px', 'pointer-events:none', '-webkit-background-clip:text', 'background-clip:text', 'background-color:' + c, ''].join('!important;');
  }
  function olha() {
    var t = tapa();
    if (t && t.cor) { if (t.menu !== menu || t.cor !== corDoMenu) { menu = t.menu; cobre(t.cor); } } else if (menu && !visto(menu, .05)) { menu = null; cobre(''); }
    clearTimeout(espera); cancelAnimationFrame(quadro);
    if (performance.now() < atento) quadro = requestAnimationFrame(olha); else if (menu) espera = setTimeout(olha, 150); // com ele aberto, para o caso de se fechar sem um toque
  }
  if (safari) addEventListener('click', function () { atento = performance.now() + 1500; cancelAnimationFrame(quadro); quadro = requestAnimationFrame(olha); }, true);
  // acabou de sair o que estava fixo por cima: o Safari tem de tornar a ler
  addEventListener('transitionend', function (e) {
    var q = e.target;
    if (q.nodeType !== 1 || getComputedStyle(q).position !== 'fixed') return;
    if (posta) por(cor(faixa));
    else if (safari && q.offsetWidth >= innerWidth * .9 && q.getBoundingClientRect().top > innerHeight / 2) { suja = true; larga(); }
  });
})();
/* ——— fim da assinatura-r-digital ——— */
