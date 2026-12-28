# -*- coding: utf-8 -*-
"""
Pré-render do conteúdo para os motores de busca
===============================================
O site desenha as secções em JavaScript a partir de data/*.json. Um rastreador
que não corra JS via só 701 das 2.624 palavras — no lugar dos serviços, dos
trabalhos e dos catálogos encontrava "A carregar…". O Google até executa JS,
mas numa segunda passagem que pode demorar dias; o Bing e os leitores de links
muitas vezes nem isso.

Este script corre o PRÓPRIO app.js num Chrome headless e grava o resultado
dentro do index.html, entre marcadores <!--pre:id-->…<!--/pre:id-->. Em runtime
o app.js volta a desenhar por cima, portanto o visitante não nota diferença
nenhuma — não há alteração de UI nem de design.

Corre localmente e na GitHub Action (.github/workflows/prerender.yml), que o
dispara sempre que o cliente edita data/*.json no backoffice.

Uso:  python3 .github/scripts/prerender.py [--verificar]
      --verificar  não escreve; devolve 1 se o HTML estiver desatualizado
"""
import http.server
import os
import re
import socket
import socketserver
import sys
import threading
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
sys.path.insert(0, AQUI)
from cdp import Chrome                                        # noqa: E402

PAGINA = os.path.join(RAIZ, 'index.html')

# Zonas que o app.js preenche e que valem indexação
ZONAS = ['servicos-lista', 'lavagens-lista',

         # topo da página: título com realce e fotografia, ambos editáveis no
         # backoffice. Sem congelar isto, quem chega com o JavaScript ainda por
         # correr vê o título antigo — e é o H1, o texto que mais pesa em SEO.
         'hero-titulo', 'hero-foto',

         # faixa de textura entre os Serviços e as Peças
         'faixa',

         # o item do horário: fica vazio quando não há horário, em vez de
         # ser removido do ficheiro (senão não havia bloco para voltar)
         'contacto-horario']


def porta_livre():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class Servidor(socketserver.TCPServer):
    # A fila do socketserver é de 5, e o Chrome abre uma ligação por ficheiro, todas ao mesmo tempo: no macOS (o
    # ensaio do painel) as que passavam da fila levavam RESET. Perdia-se o data/lavagens.json — ficava no HTML a
    # lista congelada da corrida anterior — ou o data/_dimensoes.json — a fotografia saía no original, sem as
    # versões leves. Com 64, nenhuma perdida (1 dez 2026; a prova está no .github/test-scripts.py).
    request_queue_size = 64


def servir(porta):
    handler = lambda *a, **k: Silencioso(*a, directory=RAIZ, **k)   # noqa: E731
    srv = Servidor(('127.0.0.1', porta), handler)
    srv.allow_reuse_address = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# Corre depois de o app.js desenhar: abre tudo o que está colapsado e limpa o
# que é estado de runtime, para o rastreador ver a lista completa.
PREPARAR = r"""
(async () => {
  const dorme = ms => new Promise(r => setTimeout(r, ms));
  const alvos = %s;

  // esperar que as grelhas deixem de dizer "A carregar…"
  for (let i = 0; i < 80; i++) {
    const porFazer = alvos.filter(id => {
      const el = document.getElementById(id);
      return !el || /A carregar/.test(el.textContent);
    });
    if (!porFazer.length) break;
    await dorme(150);
  }
  await dorme(400);

  // abrir todos os "Ver mais": o conteúdo escondido também tem de ser indexado
  // (e, no fim, garantir que nada ficou com hidden — ver a rede lá em baixo)
  for (let volta = 0; volta < 4; volta++) {
    const botoes = [...document.querySelectorAll('.more-btn, .lavagens__btn-mais')]
      .filter(b => !b.hidden && b.getAttribute('aria-expanded') !== 'true'
                   && /Ver mais/i.test(b.textContent));
    if (!botoes.length) break;
    botoes.forEach(b => b.click());
    await dorme(250);
  }

  // Rede de segurança. O HTML congelado é o que serve quem lê sem JavaScript,
  // e aí NÃO há botão nenhum para revelar o que estiver escondido: se sair um
  // hidden na foto, esse conteúdo desaparece do site e do motor de busca sem
  // dar erro. Já aconteceu com as peças, ao acrescentar o «Ver mais».
  document.querySelectorAll('#lavagens-lista [hidden]').forEach(n => { n.hidden = false; });
  // E devolver a lista ao estado inicial: com a classe --js congelada no HTML,
  // a regra de CSS que esconde a partir da sexta ficava desligada e as doze
  // apareciam até o JavaScript arrancar e as recolher — um salto à vista.
  document.querySelectorAll('.lavagens__ul--js').forEach(n => { n.classList.remove('lavagens__ul--js'); });

  // A galeria é distribuída pelo masonry conforme as proporções das imagens JÁ
  // carregadas nesse instante — uma corrida que dava colunas diferentes a cada
  // execução. Aqui redistribuímos por índice, de forma determinística. O
  // app.js volta a fazer o masonry a sério em runtime.
  const galeria = document.getElementById('gallery-grid');
  if (galeria) {
    const colunas = [...galeria.querySelectorAll('.gallery__col')];
    const figuras = [...galeria.querySelectorAll('.gitem')]
      .sort((a, b) => (+a.dataset.i) - (+b.dataset.i));
    if (colunas.length && figuras.length) {
      colunas.forEach(c => { c.innerHTML = ''; });
      figuras.forEach((f, i) => colunas[i %% colunas.length].appendChild(f));
    }
  }

  // limpar estado de runtime que não faz sentido no HTML servido
  document.querySelectorAll('[style*="display"]').forEach(el => {
    if (el.style.display === 'none') el.style.removeProperty('display');
    if (!el.getAttribute('style')) el.removeAttribute('style');
  });
  document.querySelectorAll('.is-in').forEach(el => el.classList.remove('is-in'));

  // Uma zona que o app.js não desenhou (o ficheiro dela não chegou) traz os marcadores que já lá estavam: sem os tirar,
  // ficavam uns dentro dos outros.
  const saida = {};
  alvos.forEach(id => { const el = document.getElementById(id); if (el) saida[id] = el.innerHTML.replace(/<!--\/?pre:[\w-]+-->/g, ''); });
  return JSON.stringify(saida);
})()
""" % ZONAS


def normalizar(html):
    """Whitespace estável, para o --verificar não dar falsos positivos."""
    return re.sub(r'\s+', ' ', html).strip()


def aplicar_site(html, site):
    """Escreve no HTML os contactos que o app.js só corrige em runtime.

    O telefone e a morada visíveis estavam escritos à mão no index.html; o
    app.js reescreve-os a partir do data/site.json quando a página abre. Quem
    não corre JavaScript — e é para esses que este ficheiro existe — via os
    valores antigos. Se o cliente mudasse o telefone no backoffice, o NAP que o
    Google lê deixava de bater com o do perfil de empresa.

    Espelha exactamente o que o app.js faz (app.js:238-260) e devolve também a
    conta das substituições, para o chamador poder desconfiar do silêncio.
    """
    contas = {}
    c = site.get('contactos', {})

    def valor(caminho):
        alvo = site
        for parte in caminho.split('.'):
            if not isinstance(alvo, dict):
                return None
            alvo = alvo.get(parte)
        return alvo

    # [data-site] -> textContent. Nota: se o HTML tiver markup lá dentro e o
    # texto já bater com o JSON, deixa-se estar — achatá-lo só tiraria ênfase
    # ao rastreador sem mudar nada para quem vê a página.
    #
    # UM TEXTO APAGADO SAI DO HTML CONGELADO, como sai do ecrã: o app.js
    # (aplicarTexto) esconde o nó de um valor vazio, mas aqui deixava-se o que
    # lá estava — quem lê sem JavaScript (e a primeira passagem do Google) via o
    # texto antigo. Vazio (ou só espaços, ou a chave nem existe), o nó fica
    # vazio e com hidden; escrito outra vez, volta e o hidden sai. A mesma
    # regra dos cabeçalhos das secções (aplicar_cabecalhos); o
    # .github/test-app.mjs confere que o app.js e isto dizem o mesmo.
    def troca_texto(m):
        inteiro, tag, corpo = m.group(0), m.group(1), m.group(3)
        abre = inteiro[:m.start(3) - m.start(0)]
        v = valor(m.group(2))
        texto = '' if v is None else str(v)
        if not texto.strip():
            novo = com_hidden(abre) + '</%s>' % tag
        else:
            limpo = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', corpo)).strip()
            igual = limpo == re.sub(r'\s+', ' ', texto).strip()
            novo = sem_hidden(abre) + (corpo if igual else escapar(texto)) + '</%s>' % tag
        if novo != inteiro:
            contas['data-site'] = contas.get('data-site', 0) + 1
        return novo

    html = re.sub(r'<(\w+)[^>]*\bdata-site="([^"]+)"[^>]*>(.*?)</\1>',
                  troca_texto, html, flags=re.S)

    def trocar_href(texto, marcador, href):
        """Põe `href` em todas as âncoras que tenham o atributo `marcador`.
        Tem de ser independente da ordem dos atributos — no index.html o href
        vem ANTES do data-tel, e uma regex que exigisse a ordem contrária
        passava sem substituir nada e sem se queixar."""
        contador = [0]

        def uma(m):
            tag = m.group(0)
            if not re.search(r'\b%s(?=[\s=>])' % re.escape(marcador), tag):
                return tag
            contador[0] += 1
            return re.sub(r'href="[^"]*"', 'href="%s"' % href, tag, count=1)

        return re.sub(r'<a\b[^>]*>', uma, texto), contador[0]

    if c.get('telefone_intl'):
        html, contas['data-tel'] = trocar_href(html, 'data-tel', 'tel:+' + c['telefone_intl'])
        html, n = re.subn(r'wa\.me/\d+', 'wa.me/' + c['telefone_intl'], html)
        contas['wa.me'] = n
    # apagados, o email e o Facebook saem também do endereço das ligações (que o
    # site esconde): senão ficavam os antigos no HTML
    html, contas['data-mail'] = trocar_href(html, 'data-mail', 'mailto:' + (c.get('email') or ''))
    if c.get('instagram_url'):
        html, contas['data-ig'] = trocar_href(html, 'data-ig', c['instagram_url'])
    html, contas['data-fb'] = trocar_href(html, 'data-fb', c.get('facebook_url') or '#')

    # a morada do mapa: o app.js lê-a daqui quando se carrega em «Ver o mapa». Sem
    # o «n.º», com que o Google não a encontra (moradaDoMapa, no app.js)
    if c.get('morada_linha1'):
        rua = re.sub(r',?\s*\bn\.?\s?[ºo°]\.?\s*(?=\d)', ' ', c['morada_linha1'], count=1, flags=re.I)
        morada = escapar_xml(', '.join(x for x in (rua, c.get('morada_linha2')) if x))
        html, contas['data-morada'] = re.subn(r'(\bid="mapa" data-morada=")[^"]*"', lambda m: m.group(1) + morada + '"', html)

    return html, contas


def montar_legal(site):
    """O texto de identificação do DL 7/2004 art.10, na forma que a lei exige
    para cada forma jurídica."""
    L = site.get('legal', {}) or {}
    c = site.get('contactos', {}) or {}
    morada = ', '.join([x for x in [c.get('morada_linha1'), c.get('morada_linha2')] if x])
    p = []
    if L.get('forma_juridica') == 'sociedade':
        p.append(L.get('nome_titular') or '[firma por confirmar]')
        if morada:
            p.append('Sede: ' + morada)
        p.append('NIPC ' + (L.get('nipc') or '[por confirmar]'))
        if L.get('conservatoria'):
            p.append('Matriculada na Conservatória do Registo Comercial de '
                     + L['conservatoria']
                     + (' sob o n.º ' + L['matricula'] if L.get('matricula') else ''))
        if L.get('capital_social'):
            p.append('Capital social: ' + L['capital_social'])
    else:
        nome = L.get('nome_titular')
        marca = L.get('designacao_comercial') or 'PokeAuto'
        if nome:
            p.append(nome + ', Empresário em Nome Individual, que usa a designação '
                            'comercial «' + marca + '»')
        else:
            # Sem o nome do titular escreve-se só a designação comercial. O
            # «[nome do titular por confirmar]» que aqui esteve ia parar ao
            # rodapé de todas as páginas, à vista de quem visita o site: um
            # aviso interno publicado. Faltar o nome é uma lacuna a fechar
            # (DL 7/2004, art. 10.º), mas anunciá-la ao visitante não a fecha.
            p.append(marca + ', Empresário em Nome Individual')
        if morada:
            p.append('Estabelecimento: ' + morada)
        if L.get('nif'):
            p.append('NIF ' + L['nif'])
    if c.get('email'):
        p.append('Email: ' + c['email'])
    return escapar(' · '.join(p))


def aplicar_legal(html, site):
    """Escreve o bloco de identificação em TODOS os nós com id="bloco-legal".

    Tem de ser todos: cada página legal tem dois (a caixa do topo e o rodapé), e
    um getElementById em runtime só apanhava o primeiro. E as páginas legais nem
    sequer chegavam a correr esse código — o app.js pedia 'data/site.json' com
    caminho relativo, que a partir de /legal/ dá 404.
    """
    texto = montar_legal(site)
    n = [0]

    def troca(m):
        n[0] += 1
        return m.group(1) + texto + m.group(3)

    html = re.sub(r'(<(\w+)[^>]*\bid="bloco-legal"[^>]*>)(.*?)(</\2>)',
                  lambda m: m.group(1) + texto + m.group(4), html, flags=re.S)
    return html, len(re.findall(r'id="bloco-legal"', html))


def versao_og():
    """?v= do cartão de partilha, para o JSON-LD apontar para o mesmo ficheiro
    que os metadados do Open Graph.

    O `json` é importado aqui dentro porque este módulo não o importa no topo —
    o `except` engolia o NameError e devolvia vazio em silêncio."""
    import json as _j
    try:
        with open(os.path.join(RAIZ, 'assets', 'img', '.og.json'), encoding='utf-8') as f:
            m = _j.load(f).get('assinatura')
        return ('?v=' + m) if m else ''
    except (IOError, ValueError, KeyError):
        return ''


def escapar(t):
    return (t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))


# Etiqueta/título/subtítulo de cada secção: que ficheiro os manda. O app.js faz
# isto em runtime (aplicarHead); aqui grava-se no ficheiro para o rastreador
# não ficar com a versão antiga quando o cliente editar.
CABECALHOS = [
    ('servicos', 'servicos.json', 'head'),
    ('lavagens', 'lavagens.json', 'head'),
    ('contactos', 'site.json', 'contactos_head'),
]
CLASSES = [('etiqueta', 'etiqueta'), ('h-sec', 'titulo'), ('lead', 'lead')]

# O TÍTULO DE UMA SECÇÃO QUE CHEGA VAZIO é o nome dela no menu. Uma secção sem
# título deixava a lista debaixo do título da secção de cima — para quem lê
# com um leitor de ecrã (o aria-labelledby da secção aponta para ele), para o
# Google e para quem chega pelo menu. O app.js tem os mesmos nomes
# (TITULOS_POR_OMISSAO, com as promoções, que não se congelam), e as regras do
# painel também (.github/regras.mjs): o .github/test-app.mjs confere os três.
TITULO_POR_OMISSAO = {'servicos': 'Serviços', 'lavagens': 'Lavagens', 'contactos': 'Contactos'}


def aplicar_dominio(html, rel):
    """Faz o canónico, o og:url e o og:image apontarem sempre para SITE.

    Estavam escritos à mão em cada página. Quando o domínio próprio entrou, os
    sitemaps foram regenerados mas estes ficaram para trás — e o Search Console
    respondeu «URL não permitido» em todos os URLs, porque um sitemap servido em
    pokeauto.pt não pode listar páginas de outro domínio. Passa a haver uma só
    fonte de verdade: a constante SITE, aqui em cima.

    `rel` é o caminho do ficheiro a partir da raiz do site ('index.html',
    'legal/termos.html'). O index é servido como '/' — o canónico tem de dizer
    isso, senão o Google vê duas páginas onde há uma."""
    caminho = '' if rel == 'index.html' else rel
    aqui = SITE + '/' + caminho
    n = 0

    def troca_origem(m):
        """Mantém o caminho e a versão (?v=...), troca só o domínio."""
        resto = re.sub(r'^https?://[^/]+(?:/PokeAuto)?', '', m.group(2))
        return m.group(1) + SITE + resto + m.group(3)

    html, k = re.subn(r'(<link[^>]*rel="canonical"[^>]*href=")([^"]*)(")',
                      lambda m: m.group(1) + aqui + m.group(3), html)
    n += k
    html, k = re.subn(r'(<meta[^>]*property="og:url"[^>]*content=")([^"]*)(")',
                      lambda m: m.group(1) + aqui + m.group(3), html)
    n += k
    for prop in ('og:image', 'twitter:image'):
        html, k = re.subn(r'(<meta[^>]*property="%s"[^>]*content=")([^"]*)(")' % prop,
                          troca_origem, html)
        n += k
    return html, n


def escrever_robots(raiz):
    """O robots.txt anuncia os sitemaps, e tem de os anunciar no domínio certo."""
    destino = os.path.join(raiz, 'robots.txt')
    novo = ('User-agent: *\nAllow: /\n\n'
            'Sitemap: %s/sitemap.xml\n'
            'Sitemap: %s/sitemap-imagens.xml\n' % (SITE, SITE))
    try:
        if open(destino, encoding='utf-8').read() == novo:
            return False
    except IOError:
        pass
    open(destino, 'w', encoding='utf-8').write(novo)
    return True


def aplicar_seo(html, raiz):
    """<title> e meta description a partir do data/site.json.

    São os dois textos que aparecem no resultado do Google — o que faz alguém
    clicar ou passar à frente. Estavam escritos à mão no HTML, portanto o
    cliente não lhes podia tocar, que é precisamente o contrário do que se quer
    num sítio que ele gere sozinho."""
    site = ler_json(os.path.join(raiz, 'data', 'site.json'), 'data/site.json') or {}
    seo = site.get('seo') or {}
    trocas = 0
    t = str(seo.get('titulo') or '').strip()
    if t:
        novo_html, n = re.subn(r'(<title>).*?(</title>)',
                               lambda m: m.group(1) + escapar(t) + m.group(2), html, count=1, flags=re.S)
        if n and novo_html != html:
            html, trocas = novo_html, trocas + 1
    d = str(seo.get('descricao') or '').strip()
    if d:
        for padrao in [r'(<meta name="description" content=")[^"]*(")',
                       r'(<meta property="og:description" content=")[^"]*(")',
                       r'(<meta name="twitter:description" content=")[^"]*(")']:
            novo_html, n = re.subn(padrao, lambda m: m.group(1) + escapar(d) + m.group(2),
                                   html, count=1)
            if n and novo_html != html:
                html, trocas = novo_html, trocas + 1
    if t:
        novo_html, n = re.subn(r'(<meta property="og:title" content=")[^"]*(")',
                               lambda m: m.group(1) + escapar(t) + m.group(2), html, count=1)
        if n and novo_html != html:
            html, trocas = novo_html, trocas + 1
    return html, trocas


def com_hidden(abre):
    """A tag de abertura com o atributo hidden (uma vez só)."""
    if re.search(r'\shidden(?=[\s=>])', abre):
        return abre
    return abre[:-1] + ' hidden>'


def sem_hidden(abre):
    return re.sub(r'\shidden(?:="[^"]*")?(?=[\s>])', '', abre)


def aplicar_cabecalhos(html, raiz):
    """Escreve os cabeçalhos de secção a partir dos data/*.json.

    UM TEXTO APAGADO SAI DO SITE. Antes só se escrevia quando havia texto: um
    título ou um subtítulo esvaziado no backoffice ficava no HTML com o texto
    antigo, e o cliente ficava convencido de que o tinha apagado. Agora:
      · a etiqueta e o subtítulo vazios saem — o elemento fica vazio e com
        hidden (a regra que o app.js já seguia nos [data-site]); escritos
        outra vez, voltam;
      · o título vazio passa a ser o nome da secção no menu
        (TITULO_POR_OMISSAO);
      · uma chave que nem existe no head conta como vazia (há editores que
        tiram a chave em vez de a deixar vazia); um head que não existe no
        ficheiro deixa a secção como está, como o app.js faz.
    Com os textos preenchidos, escreve exactamente o que escrevia."""
    cache, trocas = {}, 0

    for id_seccao, ficheiro, chave in CABECALHOS:
        if ficheiro not in cache:
            cache[ficheiro] = ler_json(os.path.join(raiz, 'data', ficheiro),
                                       'data/' + ficheiro)
        head = (cache[ficheiro] or {}).get(chave)
        if not isinstance(head, dict):
            continue
        m = re.search(r'\bid="%s"' % re.escape(id_seccao), html)
        if not m:
            print('AVISO: secção %s não existe no HTML' % id_seccao)
            continue
        # janela: da abertura da secção até à secção seguinte, para não
        # apanhar por acidente o cabeçalho da secção de baixo
        seguinte = re.search(r'<section\b', html[m.end():])
        fim = m.end() + (seguinte.start() if seguinte else 4000)

        for classe, campo in CLASSES:
            padrao = re.compile(
                r'(<(\w+)[^>]*class="[^"]*\b%s\b[^"]*"[^>]*>)(.*?)(</\2>)' % classe, re.S)
            m2 = padrao.search(html, m.end(), fim)
            if not m2:
                continue
            abre, corpo = m2.group(1), m2.group(3)
            valor = head.get(campo)
            texto = '' if valor is None else str(valor)
            if texto.strip():
                novo_abre, novo_corpo = sem_hidden(abre), escapar(texto)
                igual = (re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', corpo)).strip()
                         == re.sub(r'\s+', ' ', texto).strip())
            elif campo == 'titulo':
                omissao = TITULO_POR_OMISSAO.get(id_seccao)
                if not omissao:
                    continue
                novo_abre, novo_corpo = sem_hidden(abre), escapar(omissao)
                igual = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', corpo)).strip() == omissao
            else:
                novo_abre, novo_corpo = com_hidden(abre), ''
                igual = corpo == ''
            if igual and novo_abre == abre:
                continue
            fim += len(novo_abre) + len(novo_corpo) - len(abre) - len(corpo)
            html = html[:m2.start()] + novo_abre + novo_corpo + m2.group(4) + html[m2.end():]
            trocas += 1

    return html, trocas


# ---------------------------------------------------------------- dados estruturados
# O domínio próprio está no ar desde 6/8/2026, com HTTPS forçado; o endereço
# antigo do GitHub Pages redirecciona para cá com 301.
#
# Isto tem de bater certo com o que o Search Console lê: um sitemap servido em
# pokeauto.pt com URLs de outro domínio dá «URL não permitido» e nenhuma página
# é indexada. Sem barra no fim — é sempre concatenado com caminhos que já a têm.
SITE = 'https://pokeauto.pt'

# Constantes que não vivem no backoffice (são técnicas, o cliente não lhes mexe).
# geo: geocodificação da Rua da Liberdade em São João da Madeira (OpenStreetMap).
# É a rua certa no concelho certo, com precisão de RUA. SUBSTITUIR pelas
# coordenadas exactas do pin assim que existir perfil de empresa do Google:
# botão Partilhar → copiar link → o par !3d!4d do URL longo é o pin.
GEO = {'latitude': 40.8988, 'longitude': -8.4910}
# PLACEHOLDER — o cliente ainda não deu o NIF. Sem ele o site não cumpre o
# DL 7/2004 art.10; é bloqueio de publicação, não detalhe.
NIF = None
# Concelhos de onde a loja recebe clientes. Não inflacionar: listar dezenas de
# localidades é doorway content e o Google penaliza.
# Concelhos vizinhos reais de São João da Madeira. Não inflacionar: listar
# dezenas de localidades é doorway content e o Google penaliza.
AREA = ['São João da Madeira', 'Oliveira de Azeméis', 'Santa Maria da Feira']


def travar(erro):
    """Mensagem de paragem legível. Quem lê o log da Action é o cliente que
    editou o backoffice, não um programador — um traceback de 12 linhas do
    json.decoder não lhe diz o que fazer."""
    print('=' * 70)
    print('A PUBLICAÇÃO FOI TRAVADA — há alguma coisa mal preenchida no backoffice')
    print('=' * 70)
    print(str(erro))
    print()
    print('Nada foi publicado: o site continua com a última versão que passou.')
    print('Corrige no backoffice e grava outra vez.')
    return 6


def ler_json(caminho, rotulo):
    """json.load com erro explicado. Uma gravação truncada no backoffice — o
    cenário exacto para que a mensagem de paragem existe — dava traceback cru."""
    import json as _js
    try:
        with open(caminho, encoding='utf-8') as f:
            return _js.load(f)
    except ValueError as e:
        raise ValueError('O ficheiro %s não é JSON válido (%s). Se a gravação no '
                         'backoffice foi interrompida, volta a gravar essa secção.'
                         % (rotulo, e))
    except OSError as e:
        raise ValueError('Não consegui ler %s (%s).' % (rotulo, e))


def data_do_commit(caminhos):
    """Data ISO do último commit que tocou algum destes ficheiros.

    De propósito NÃO se usa a data de hoje: um <lastmod> que muda sem o conteúdo
    mudar é um lastmod em que o Google deixa de confiar (e ainda gerava um commit
    novo a cada execução do workflow). Sem git disponível, devolve None e o
    <lastmod> é simplesmente omitido — melhor ausente do que inventado."""
    import subprocess
    try:
        r = subprocess.run(['git', 'log', '-1', '--format=%cI', '--'] + list(caminhos),
                           cwd=RAIZ, capture_output=True, text=True, timeout=20)
        return (r.stdout or '').strip() or None
    except Exception:
        return None


# Fontes do <lastmod> de cada página. De propósito SEM o index.html e SEM as
# páginas legais: esses ficheiros são reescritos por este script e commitados pela
# Action, logo a data deles é a do commit do bot. Usá-la fazia o lastmod mudar
# sozinho a cada execução → sitemap reescrito → mais um commit → e, se a execução
# fosse a ronda diária, uma issue a dizer que havia deriva quando não havia.
# O lastmod tem de seguir o CONTEÚDO (data/) e o código que o desenha, nada mais.
FONTES_CONTEUDO = ['data', 'assets/js', 'assets/css']
PAGINAS_SITEMAP = [
    ('/', FONTES_CONTEUDO),
    ('/legal/privacidade.html', ['legal/privacidade.html', 'data/site.json']),
    ('/legal/termos.html', ['legal/termos.html', 'data/site.json']),
    ('/legal/cookies.html', ['legal/cookies.html', 'data/site.json']),
]


def escrever_sitemaps(raiz):
    """sitemap.xml com lastmod real + sitemap-imagens.xml com as fotos próprias.

    O <priority> saiu: o Google ignora-o desde sempre, e mantê-lo dava a ideia
    errada de que estava a fazer alguma coisa."""
    import json as _js

    linhas = ['<?xml version="1.0" encoding="UTF-8"?>',
              '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for caminho, fontes in PAGINAS_SITEMAP:
        d = data_do_commit(fontes)
        linhas.append('  <url><loc>%s%s</loc>%s</url>'
                      % (SITE, caminho, '<lastmod>%s</lastmod>' % d if d else ''))
    linhas.append('</urlset>')
    sitemap = '\n'.join(linhas) + '\n'

    # Sitemap de imagens: as fotografias dos serviços, cada uma com a sua legenda
    # (ou o nome do serviço) como título. Até 28 dez 2026 vinham de uma lista à
    # parte, o data/trabalhos.json, que não aparecia no site e o dono tinha de
    # manter igual a esta: uma fotografia tirada do site continuava no Google.
    servicos = ler_json(os.path.join(raiz, 'data', 'servicos.json'), 'data/servicos.json')
    itens = []
    for s in servicos.get('itens') or []:
        if not isinstance(s, dict):
            continue
        fotos = [f for f in (s.get('fotos') or []) if isinstance(f, dict)]
        if not any(f.get('nome') == s.get('foto') for f in fotos):
            fotos.insert(0, {'nome': s.get('foto'), 'legenda': s.get('legenda_foto')})
        for f in fotos:
            img = str(f.get('nome') or '').strip().lstrip('/')
            # Só entram fotos que existam mesmo em disco: entradas mortas
            # desvalorizam o ficheiro inteiro.
            if not img or any(i['img'] == img for i in itens) or not os.path.isfile(os.path.join(raiz, img)):
                continue
            itens.append({'img': img, 'titulo': str(f.get('legenda') or '').strip() or str(s.get('titulo') or '')})
    img_linhas = ['<?xml version="1.0" encoding="UTF-8"?>',
                  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
                  '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
                  '  <url>', '    <loc>%s/</loc>' % SITE]
    for it in itens:
        # O caminho também tem de ser escapado, não só a legenda: o cliente pode
        # carregar uma foto chamada "T&T logo.jpg" — nome de ficheiro legal — e um
        # & cru torna o XML inválido. O Google rejeita o ficheiro INTEIRO, logo
        # perdiam-se as 24 fotos por causa de uma.
        img_linhas.append('    <image:image><image:loc>%s/%s</image:loc>'
                          '<image:title>%s</image:title></image:image>'
                          % (SITE, escapar_url(it['img']), escapar_xml(it['titulo'])))
    img_linhas += ['  </url>', '</urlset>']
    sitemap_img = '\n'.join(img_linhas) + '\n'

    # Rede de segurança, a mesma ideia do json.loads do JSON-LD: um sitemap
    # inválido é pior do que nenhum, e antes disto o script escrevia-o, imprimia
    # "sitemaps: ok" e saía com 0.
    import xml.etree.ElementTree as _et
    for nome, conteudo in [('sitemap.xml', sitemap), ('sitemap-imagens.xml', sitemap_img)]:
        try:
            _et.fromstring(conteudo)
        except _et.ParseError as e:
            raise ValueError('%s ficou XML inválido (%s). Costuma ser um & ou < '
                             'no nome de um ficheiro ou numa legenda.' % (nome, e))

    escritos = []
    for nome, conteudo in [('sitemap.xml', sitemap),
                           ('sitemap-imagens.xml', sitemap_img)]:
        alvo = os.path.join(raiz, nome)
        antigo = open(alvo, encoding='utf-8').read() if os.path.exists(alvo) else ''
        if antigo != conteudo:
            open(alvo, 'w', encoding='utf-8').write(conteudo)
            escritos.append(nome)
    return escritos, len(itens)


def escapar_xml(t):
    return (str(t).replace('&', '&amp;').replace('<', '&lt;')
            .replace('>', '&gt;').replace('"', '&quot;'))


def escapar_url(caminho):
    """Escapa um caminho para dentro de <loc>. Os caracteres que não são válidos
    num URL passam a percent-encoding; o & e o < passam a entidade XML."""
    import urllib.parse
    return escapar_xml(urllib.parse.quote(caminho, safe='/-_.~'))


# TODO Fase 10: o grafo ainda tem a forma herdada do projecto anterior
# (LocalBusiness+Store, hasOfferCatalog a partir de services.json). Para uma
# oficina que também vende peças o tipo correcto é AutoRepair, e a venda de
# peças declara-se à parte — refazer quando o modelo de dados existir.
def construir_jsonld(raiz):
    """Gera o grafo a partir de data/*.json, para nunca ficar dessincronizado do
    que o cliente edita no backoffice.

    Tipo: AutoRepair + AutoWash. São ambos subtipos de LocalBusiness e a oficina
    faz mesmo as duas coisas — declarar só uma delas deixava metade do negócio
    fora. A venda de peças NÃO é declarada como loja: é montra presencial, não
    comércio à distância, e um AutoPartsStore prometia ao Google uma coisa que o
    site não faz.
    """
    site = ler_json(os.path.join(raiz, 'data', 'site.json'), 'data/site.json')
    servicos = ler_json(os.path.join(raiz, 'data', 'servicos.json'), 'data/servicos.json')
    c = site.get('contactos', {})
    L = site.get('legal', {})

    if L.get('forma_juridica') == 'sociedade':
        faltam = [r for k, r in [('nipc', 'NIPC'), ('conservatoria', 'conservatória'),
                                 ('matricula', 'n.º de matrícula'),
                                 ('capital_social', 'capital social')]
                  if not (L.get(k) or '').strip()]
        if faltam:
            raise ValueError(
                'A forma jurídica está como "sociedade" mas faltam: %s. O artigo 171.º '
                'do Código das Sociedades Comerciais obriga a publicar estes dados nos '
                'sítios na Internet — não é opcional. Preencher no backoffice '
                '(Contactos e dados › Dados legais) ou, se for empresário em nome individual, '
                'mudar a forma jurídica.' % ', '.join(faltam))

    linha2 = (c.get('morada_linha2') or '').strip()
    m_cp = re.match(r'^(\d{4}-\d{3})\s+(\S.*)$', linha2)
    if not m_cp:
        raise ValueError(
            'contactos.morada_linha2 = %r não está no formato "3700-169 São João da '
            'Madeira". Corrigir no backoffice (Contactos e dados › Contactos).' % linha2)
    codigo_postal, localidade = m_cp.group(1), m_cp.group(2).strip()

    horario = []
    for i, bloco in enumerate(site.get('horario') or []):
        if not isinstance(bloco, dict):
            raise ValueError('horario[%d] devia ser uma linha com dias, hora de abrir e '
                             'hora de fechar, e está %r.' % (i, bloco))
        dias = bloco.get('dias') or []
        if isinstance(dias, str):
            dias = [dias]
        abre, fecha = (bloco.get('abre') or '').strip(), (bloco.get('fecha') or '').strip()
        if not dias or not abre or not fecha:
            continue
        for h, nome in ((abre, 'abre'), (fecha, 'fecha')):
            if not re.match(r'^([01]\d|2[0-3]):[0-5]\d$', h):
                raise ValueError('horario[%d].%s = %r não está no formato HH:MM (24h).'
                                 % (i, nome, h))
        horario.append({'@type': 'OpeningHoursSpecification',
                        'dayOfWeek': ['https://schema.org/' + d for d in dias],
                        'opens': abre, 'closes': fecha})

    negocio = {
        '@type': ['AutoRepair', 'AutoWash'],
        '@id': SITE + '/#oficina',
        'name': 'PokeAuto',
        'alternateName': ['Poke Auto'],
        'description': ('Oficina automóvel multimarca em São João da Madeira: mecânica, '
                        'eletricidade, eletrónica automóvel, revisão completa, lavagens '
                        'e higienização do ar condicionado.'),
        'url': SITE + '/',
        'logo': SITE + '/assets/img/logo-760.webp',
        # mesma versão que o og:image, para o Google não guardar duas
        'image': SITE + '/assets/img/og.jpg' + versao_og(),
        'telephone': '+' + (c.get('telefone_intl') or ''),
        'priceRange': '€€',
        'address': {
            '@type': 'PostalAddress',
            'streetAddress': c.get('morada_linha1', ''),
            'postalCode': codigo_postal,
            'addressLocality': localidade,
            'addressRegion': 'Aveiro',
            'addressCountry': 'PT',
        },
        'geo': dict({'@type': 'GeoCoordinates'}, **GEO),
        'areaServed': [{'@type': 'City', 'name': n} for n in AREA],
        'sameAs': [u for u in [c.get('instagram_url'), c.get('facebook_url'),
                               c.get('maps_url')] if u],
        'hasOfferCatalog': {
            '@type': 'OfferCatalog',
            'name': 'Serviços de oficina',
            'itemListElement': [
                {'@type': 'Offer',
                 'itemOffered': {'@type': 'Service', 'name': x['titulo'],
                                 'description': x.get('descricao', '')}}
                for x in servicos.get('itens', [])
            ],
        },
    }
    # o número de quem está à frente do negócio: o NIPC de uma sociedade, e não
    # o NIF que ficou de quando era de um empresário em nome individual
    numero = L.get('nipc') if L.get('forma_juridica') == 'sociedade' else L.get('nif')
    if numero:
        negocio['vatID'] = 'PT' + str(numero).replace('PT', '').strip()
    if c.get('email'):
        negocio['email'] = c['email']
    if horario:
        negocio['openingHoursSpecification'] = horario
    if c.get('maps_url'):
        negocio['hasMap'] = c['maps_url']

    website = {
        '@type': 'WebSite',
        '@id': SITE + '/#site',
        'url': SITE + '/',
        'name': 'PokeAuto',
        'inLanguage': 'pt-PT',
        'publisher': {'@id': SITE + '/#oficina'},
    }

    pagina = {
        '@type': 'WebPage',
        '@id': SITE + '/',
        'url': SITE + '/',
        'name': 'PokeAuto — Oficina auto em São João da Madeira',
        'inLanguage': 'pt-PT',
        'isPartOf': {'@id': SITE + '/#site'},
        'about': {'@id': SITE + '/#oficina'},
    }

    import json as _json
    grafo = {'@context': 'https://schema.org', '@graph': [negocio, website, pagina]}
    # O <script> vem de dentro daqui de propósito: os marcadores <!--pre:...--> TÊM
    # de ficar FORA dele. JSON não admite comentários, e um marcador lá dentro faz
    # o JSON.parse do Google falhar e ignorar o grafo inteiro.
    # Um «<» de um texto do dono («</script>», «<!--») fechava ou comentava o
    # bloco a meio: em JSON escreve-se \u003c, que se lê igual. E um «-->» (uma
    # seta feita com hífenes) ficava solto na página, e o html_sao.py travava
    # todas as publicações a seguir: o «>» escreve-se \u003e.
    return ('<script type="application/ld+json">\n'
            + _json.dumps(grafo, ensure_ascii=False, indent=2).replace('<', '\\u003c').replace('>', '\\u003e')
            + '\n  </script>')

def main():
    verificar = '--verificar' in sys.argv

    # O site é construído por fases. Enquanto não houver conteúdo em data/ nem
    # zonas declaradas, não há nada a congelar — e é melhor dizê-lo do que
    # rebentar a meio ou, pior, escrever um index.html a fingir.
    if not os.path.exists(os.path.join(RAIZ, 'data', 'site.json')):
        print('Ainda não existe data/site.json — nada para pré-renderizar.')
        return 0
    if not ZONAS:
        print('ZONAS está vazio — nenhuma secção desenhada em JS foi declarada ainda.')
        return 0

    original = open(PAGINA, encoding='utf-8').read()

    em_falta = [z for z in ZONAS if '<!--pre:%s-->' % z not in original]
    if em_falta:
        print('ERRO: faltam marcadores no index.html: %s' % ', '.join(em_falta))
        return 2

    porta = porta_livre()
    srv = servir(porta)
    chrome = None
    try:
        chrome = Chrome(porta=porta_livre())
        # Janela fixa: a cor dos autocolantes, o nº de colunas da galeria e o
        # corte do "Ver mais" dependem todos da largura. Sem isto, a saída
        # mudava entre a minha máquina e a do GitHub, gerando commits de ruído
        # a cada execução.
        chrome.cmd('Emulation.setDeviceMetricsOverride', width=1280, height=900,
                   deviceScaleFactor=1, mobile=False)
        chrome.abrir('http://127.0.0.1:%d/' % porta, espera=2.5)
        import json as _json
        bruto = chrome.js(PREPARAR)
        if not bruto:
            print('ERRO: o Chrome não devolveu conteúdo')
            return 3
        zonas = _json.loads(bruto)
    finally:
        if chrome:
            chrome.fechar()
        srv.shutdown()

    novo = original
    resumo = []

    # dados estruturados, gerados a partir do que o cliente edita. Se algum campo
    # do backoffice estiver mal preenchido, dizê-lo em português e em claro — quem
    # vai ler este log é quem editou, não um programador.
    try:
        jsonld = construir_jsonld(RAIZ)
    except ValueError as e:
        return travar(e)
    pad_ld = re.compile(r'(<!--pre:jsonld-->).*?(<!--/pre:jsonld-->)', re.S)
    if pad_ld.search(novo):
        novo = pad_ld.sub(lambda m: m.group(1) + jsonld + m.group(2), novo, count=1)
        resumo.append('json-ld: %d KB' % (len(jsonld) // 1024))
    else:
        print('AVISO: marcador de json-ld em falta')

    lavagens = ler_json(os.path.join(RAIZ, 'data', 'lavagens.json'), 'data/lavagens.json')
    tem_lavagens = bool([x for x in (lavagens.get('itens') or []) if x and x.get('nome')])

    for z in ZONAS:
        conteudo = zonas.get(z)
        if conteudo is None:
            # a secção de peças desaparece em runtime quando não há peças; não é
            # avaria, é o comportamento pedido
            if not (z == 'lavagens-lista' and not tem_lavagens):
                print('AVISO: zona %s não veio do browser' % z)
            continue
        padrao = re.compile(r'(<!--pre:%s-->).*?(<!--/pre:%s-->)' % (z, z), re.S)
        if not padrao.search(novo):
            print('AVISO: marcador de %s desapareceu' % z)
            continue
        novo = padrao.sub(lambda m: m.group(1) + conteudo + m.group(2), novo, count=1)
        resumo.append('%s: %d KB' % (z, len(conteudo) // 1024))

    # contactos: o que o app.js corrige em runtime passa a estar no ficheiro
    try:
        site_dados = ler_json(os.path.join(RAIZ, 'data', 'site.json'), 'data/site.json')
        novo, contas = aplicar_site(novo, site_dados)
        novo, n_legal = aplicar_legal(novo, site_dados)
    except ValueError as e:
        return travar(e)
    esperado = len(re.findall(r'data-site="', novo))
    if not contas.get('wa.me'):
        print('AVISO: não encontrei nenhum link wa.me para actualizar')
    resumo.append('contactos: %s' % (', '.join('%s×%d' % (k, v) for k, v in sorted(contas.items()))
                                     or 'já em dia (%d nós data-site)' % esperado))

    # A secção de peças NÃO é removida daqui. Editar destrutivamente o index.html
    # significava que, no dia em que o cliente acrescentasse a primeira peça, a
    # secção já não existia no ficheiro para voltar. Em vez disso o app.js desenha
    # um estado vazio honesto, que também é o que fica no HTML servido.
    resumo.append('peças: %d' % (len(lavagens.get('itens') or [])))

    # título e descrição da página — o que aparece no Google
    novo, n_seo = aplicar_seo(novo, RAIZ)
    novo, n_dom = aplicar_dominio(novo, 'index.html')
    resumo.append('canónico e og: %s' % ('%d referências ao domínio' % n_dom if n_dom else 'nada a fazer'))
    resumo.append('título/descrição: %s' % ('%d actualizados' % n_seo if n_seo else 'já em dia'))

    # etiquetas/títulos/subtítulos das secções
    try:
        novo, n_heads = aplicar_cabecalhos(novo, RAIZ)
    except ValueError as e:
        return travar(e)
    resumo.append('cabeçalhos de secção: %s' % ('%d actualizados' % n_heads if n_heads else 'já em dia'))

    # Rede de segurança: o grafo TEM de ser JSON válido. Já aconteceu ficar um
    # marcador HTML dentro do <script>, o que invalidou o JSON e fez o Google
    # ignorar os dados estruturados todos — sem nada disto dar erro.
    import json as _jv
    blocos = re.findall(r'<script type="application/ld\+json">(.*?)</script>', novo, re.S)
    if not blocos:
        print('ERRO: o HTML não tem nenhum bloco application/ld+json')
        return 4
    for b in blocos:
        try:
            _jv.loads(b)
        except ValueError as e:
            print('ERRO: JSON-LD inválido — %s' % e)
            print('      início do bloco: %r' % b[:140])
            return 5

    mudou = normalizar(novo) != normalizar(original)
    if verificar:
        print('HTML pré-renderizado está %s' % ('DESATUALIZADO' if mudou else 'em dia'))
        return 1 if mudou else 0

    if mudou:
        open(PAGINA, 'w', encoding='utf-8').write(novo)

    # As páginas legais também levam o bloco de identificação e os contactos.
    # São elas que têm a caixa "Identificação (DL n.º 7/2004, art. 10.º)" — deixá-la
    # a dizer "[por confirmar]" para sempre era o pior sítio possível para falhar.
    import glob as _glob
    n_legais = 0
    for f in sorted(_glob.glob(os.path.join(RAIZ, 'legal', '*.html'))):
        antes_txt = open(f, encoding='utf-8').read()
        depois, _ = aplicar_legal(antes_txt, site_dados)
        depois, _ = aplicar_site(depois, site_dados)
        depois, _ = aplicar_dominio(depois, 'legal/' + os.path.basename(f))
        if depois != antes_txt:
            open(f, 'w', encoding='utf-8').write(depois)
            n_legais += 1
    resumo.append('páginas legais: %s' % ('%d actualizadas' % n_legais if n_legais else 'já em dia'))

    try:
        sitemaps, n_fotos = escrever_sitemaps(RAIZ)
    except ValueError as e:
        return travar(e)
    print('  sitemaps: %s (%d fotos no de imagens)'
          % (', '.join(sitemaps) if sitemaps else 'já em dia', n_fotos))
    print('  robots.txt: %s' % ('actualizado' if escrever_robots(RAIZ) else 'já em dia'))

    # quanto texto passou a ser visível sem JavaScript
    sem_js = re.sub(r'<script.*?</script>|<style.*?</style>', '', novo, flags=re.S)
    palavras = len(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', sem_js)).split())
    print('  ' + '\n  '.join(resumo))
    print('\n%s — %d palavras visíveis sem JavaScript'
          % ('index.html atualizado' if mudou else 'index.html já estava em dia', palavras))
    return 0


if __name__ == '__main__':
    sys.exit(main())
