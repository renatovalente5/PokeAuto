#!/usr/bin/env bash
# O SITE PUBLICADO: os ficheiros do repositório, tal como estão, copiados para a pasta dada. Corre no CI, no
# passo «Juntar o site» do .github/workflows/publicar.yml. Uso: bash .github/scripts/juntar-site.sh _site
#
# Não há gerador nem Jekyll (o .nojekyll já o desligava no GitHub Pages): o site é o index.html, as páginas
# de legal/, o assets/, o data/*.json que o app.js lê (o data/_dimensoes.json também), os sitemaps, o
# robots.txt, o CNAME e o 404.html. Fica de fora o que não é do site e o GitHub Pages servia na mesma: tudo
# o que começa por «.» (o .github, o .pages.yml, o .legal-comum.json, o assets/img/.webp.json…), o que começa
# por «_» na raiz, a documentação (GUIA-BACKOFFICE e qualquer .md ou README), a biblioteca legal-comum/ (só o
# .github/legal.mjs a lê) e, se um dia aparecerem, scripts/, node_modules/ e package*.json.
# Só entram os ficheiros que o git conhece (git ls-files): nada que esteja por gravar numa cópia local.
set -euo pipefail
DEST="${1:?uso: bash .github/scripts/juntar-site.sh <pasta>}"
test ! -e "$DEST" || { echo "::error title=Publicação::${DEST} já existe."; exit 1; }
case "$DEST" in /*) ;; *) DEST="$PWD/$DEST" ;; esac
cd "$(git rev-parse --show-toplevel)"

FORA='(^|/)\.|^_|(^|/)README[^/]*$|\.md$|^(legal-comum|scripts|node_modules)/|(^|/)package(-lock)?\.json$'
mkdir -p "$DEST"
git -c core.quotepath=off ls-files | LC_ALL=C grep -vE "$FORA" | while IFS= read -r f; do
  mkdir -p "$DEST/$(dirname "$f")"
  cp "$f" "$DEST/$f"
done
echo "o site: $(find "$DEST" -type f | wc -l | tr -d ' ') ficheiros"
