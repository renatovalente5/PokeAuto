// Avisos de segurança para as fichas dos produtos (Reg. (UE) 2023/988, «GPSR», art. 19.º, al. d): na venda à distância,
// os «alertas ou informações de segurança» têm de estar na oferta, claros e à vista, na língua do país).
//
// São frases nossas, curtas, a partir das notas de `research_notes/Multas reais e leis dos sites` (22 dez 2026): a
// campanha europeia dos porta-chupetas (CASP 2024), a Decisão 2010/376/UE (artigos para o berço), a lista das
// «imitações perigosas» da ASAE e as normas das velas. A lei não fixa as palavras. Um aviso não torna segura uma peça que
// não o é: o ensaio, o rótulo e a marcação CE são de quem a faz ou a vende.
//
// Vão no infinitivo («Não deixar…»), como nos rótulos: serve um site que trata por «tu» e outro que trata por «você».

export const AVISOS = Object.freeze({
  // ——— bebé ———
  'prende-chupeta': 'Ver a peça antes de cada uso e deitá-la fora ao primeiro sinal de dano. Nunca a prolongar com fitas, cordões ou laços. Não a deixar no berço nem com o bebé sozinho.',
  'protetor-de-berco': 'Confirmar que serve no berço e prender todos os laços por fora das grades, justos e com as pontas fora do alcance do bebé. Tirar quando o bebé já se sentar sozinho.',
  'roupa-de-berco': 'Não usar com bebés de menos de 12 meses a dormir: pode tapar-lhes a cara.',
  ninho: 'Usar só com um adulto a ver. Não deixar o bebé a dormir sozinho no ninho, nem pôr o ninho dentro do berço ou na cama dos pais. Fitas fora do alcance do bebé.',
  almofada: 'Almofada de decoração: tirar do berço quando o bebé dorme.',
  'manta-saco': 'Cara do bebé sempre destapada e fitas fora do alcance dele. Não deixar o bebé a dormir sozinho dentro da manta.',
  'tapa-ovo': 'Usar por cima dos cintos, nunca por baixo. Não tapar a cara do bebé. Tirar dentro do carro e em sítios quentes.',
  bandeirolas: 'Decoração, não é um brinquedo. Pendurar na parede, fora do alcance das crianças.',
  'decoracao-infantil': 'Decoração, não é um brinquedo. Manter fora do alcance das crianças.',
  // ——— chama e cera ———
  vela: 'Não deixar a vela acesa sem ninguém a ver. Usar numa base estável que aguente o calor, longe de crianças, animais e tudo o que arda.',
  'vela-enfeitada': 'Afastar da chama os laços, as flores e os outros enfeites antes de acender. Não deixar a vela acesa sem ninguém a ver, nem perto de crianças, animais ou de algo que arda.',
  chama: 'Leva chama e fica quente. Usar numa base estável que aguente o calor, longe de crianças, animais e tudo o que arda, e nunca sem ninguém a ver.',
  incenso: 'O incenso fica em brasa e a cinza cai quente. Usar numa base estável que aguente o calor, longe de crianças, animais e tudo o que arda, e nunca sem ninguém a ver.',
  'cera-que-parece-comida': 'É cera, não se come. Manter fora do alcance das crianças e dos animais.',
  // ——— lembranças ———
  'nao-se-come': 'Não se come. Manter fora do alcance das crianças pequenas.',
  ambientador: 'Não beber. Manter fora do alcance das crianças e dos animais.',
  iman: 'Tem um íman: não é um brinquedo. Manter fora do alcance das crianças pequenas.',
});

/* Os mesmos avisos em inglês e em francês, para as lojas com essas línguas: o aviso tem de estar na língua de quem compra. */
const EM_INGLES = Object.freeze({
  'prende-chupeta': 'Check it before each use and throw it away at the first sign of damage. Never lengthen it with ribbons, cords or loops. Do not leave it in the cot or with the baby unattended.',
  'protetor-de-berco': 'Check that it fits the cot and fasten every tie on the outside of the bars, tight and with the ends out of the baby’s reach. Remove it once the baby can sit up alone.',
  'roupa-de-berco': 'Not for sleeping babies under 12 months: it can cover their face.',
  ninho: 'Use only with an adult watching. Do not leave the baby to sleep alone in the nest, or put the nest inside the cot or in the parents’ bed. Keep the ties out of the baby’s reach.',
  almofada: 'Decorative cushion: take it out of the cot when the baby sleeps.',
  'manta-saco': 'Keep the baby’s face uncovered and the ties out of reach. Do not leave the baby to sleep alone inside the blanket.',
  'tapa-ovo': 'Use over the harness, never under it. Do not cover the baby’s face. Remove it inside the car and in warm places.',
  bandeirolas: 'Decoration, not a toy. Hang it on the wall, out of children’s reach.',
  'decoracao-infantil': 'Decoration, not a toy. Keep out of children’s reach.',
  vela: 'Never leave a burning candle unattended. Use a stable, heat-resistant base, away from children, pets and anything that can burn.',
  'vela-enfeitada': 'Move ribbons, flowers and other decorations away from the flame before lighting. Never leave a burning candle unattended, or near children, pets or anything that can burn.',
  chama: 'Holds a flame and gets hot. Use it on a stable, heat-resistant base, away from children, pets and anything that can burn, and never unattended.',
  incenso: 'Incense smoulders and the ash falls hot. Use it on a stable, heat-resistant base, away from children, pets and anything that can burn, and never unattended.',
  'cera-que-parece-comida': 'This is wax, not food. Keep out of reach of children and pets.',
  'nao-se-come': 'Not edible. Keep out of small children’s reach.',
  ambientador: 'Do not drink. Keep out of reach of children and pets.',
  iman: 'Contains a magnet: not a toy. Keep out of small children’s reach.',
});
const EM_FRANCES = Object.freeze({
  'prende-chupeta': 'Vérifier l’attache avant chaque utilisation et la jeter au premier signe d’usure. Ne jamais la rallonger avec des rubans, des cordons ou des lacets. Ne pas la laisser dans le lit ni avec le bébé sans surveillance.',
  'protetor-de-berco': 'Vérifier qu’il convient au lit et attacher tous les liens à l’extérieur des barreaux, bien serrés et les bouts hors de portée du bébé. Le retirer dès que le bébé s’assied seul.',
  'roupa-de-berco': 'Ne pas utiliser pour le sommeil des bébés de moins de 12 mois : peut leur couvrir le visage.',
  ninho: 'Utiliser uniquement sous la surveillance d’un adulte. Ne pas laisser le bébé dormir seul dans le nid, ni placer le nid dans le lit du bébé ou dans celui des parents. Garder les liens hors de portée du bébé.',
  almofada: 'Coussin décoratif : le retirer du lit quand le bébé dort.',
  'manta-saco': 'Garder le visage du bébé toujours découvert et les liens hors de sa portée. Ne pas laisser le bébé dormir seul dans la couverture.',
  'tapa-ovo': 'Utiliser par-dessus le harnais, jamais en dessous. Ne pas couvrir le visage du bébé. Retirer dans la voiture et dans les endroits chauds.',
  bandeirolas: 'Décoration, ce n’est pas un jouet. Accrocher au mur, hors de portée des enfants.',
  'decoracao-infantil': 'Décoration, ce n’est pas un jouet. Garder hors de portée des enfants.',
  vela: 'Ne jamais laisser une bougie allumée sans surveillance. Utiliser un support stable résistant à la chaleur, loin des enfants, des animaux et de tout ce qui peut brûler.',
  'vela-enfeitada': 'Éloigner de la flamme les rubans, les fleurs et les autres décorations avant d’allumer. Ne jamais laisser une bougie allumée sans surveillance, ni près des enfants, des animaux ou de ce qui peut brûler.',
  chama: 'Contient une flamme et devient chaud. Utiliser sur un support stable résistant à la chaleur, loin des enfants, des animaux et de tout ce qui peut brûler, et jamais sans surveillance.',
  incenso: 'L’encens reste incandescent et la cendre tombe chaude. L’utiliser sur un support stable qui résiste à la chaleur, loin des enfants, des animaux et de tout ce qui peut brûler, et jamais sans surveillance.',
  'cera-que-parece-comida': 'C’est de la cire, cela ne se mange pas. Garder hors de portée des enfants et des animaux.',
  'nao-se-come': 'Ne se mange pas. Garder hors de portée des jeunes enfants.',
  ambientador: 'Ne pas boire. Garder hors de portée des enfants et des animaux.',
  iman: 'Contient un aimant : ce n’est pas un jouet. Garder hors de portée des jeunes enfants.',
});
/** Os avisos por língua: pt, en e fr, com as mesmas chaves. */
export const AVISOS_POR_LINGUA = Object.freeze({ pt: AVISOS, en: EM_INGLES, fr: EM_FRANCES });

/* O que o nome de uma peça de bebé diz dela: nas lojas em que é a dona a juntar peças no painel, uma peça nova traz logo o
   aviso, sem ninguém se lembrar. Só o que não deixa dúvida: «almofada» ou «vela» servem para muita coisa, e essas
   escolhe-as cada loja. */
const PELO_NOME = Object.freeze([
  ['prende-chupeta', /\b(prende|porta|segura)[- ]?chu(peta|cha)s?\b|\b(prendedor(es)?|corrente|clipe?|fita) (de|da|para)( a)? chu(peta|cha)s?\b/],
  ['protetor-de-berco', /\b(protetor(es)?|protector(es)?|contorno|resguardo|tranca|rolo) (de|do|para)( o| a| as)? (berco|grades|cama de grades)\b/],
  ['roupa-de-berco', /\b(edredao|edredon|edredoes|colcha|colchas)\b/],
  ['ninho', /\bninhos?\b/],
  ['manta-saco', /\b(manta[- ]saco|saco[- ]manta|saco de (dormir|enrolar)|manta de enrolar)\b/],
  ['tapa-ovo', /\btapa[- ]?ovos?\b|\bcapa (de|para)( o)? (ovo|ovinho|babycoque)\b/],
  ['bandeirolas', /\bbandeirolas?\b/],
]);
const semAcentos = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * As chaves dos avisos que o nome (ou os detalhes) de uma peça de bebé pede, por ordem; [] se nenhuma.
 * @param {string|string[]} texto o nome, ou o nome e os detalhes, em português
 * @returns {string[]}
 */
export function avisosPeloNome(texto) {
  const t = semAcentos([texto].flat().join(' · '));
  return PELO_NOME.filter(([, r]) => r.test(t)).map(([c]) => c);
}

/**
 * O texto de um ou mais avisos, sem repetir frases iguais.
 * @param {string|string[]} chaves as chaves de AVISOS (uma ou várias)
 * @param {{ extra?: string, lingua?: 'pt'|'en'|'fr' }} [opcoes] uma frase própria da peça (a medida, por exemplo), que vai no fim,
 *   e a língua (por omissão, o português)
 * @returns {string} texto simples; quem o põe na página escapa-o como o resto
 */
export function avisoDe(chaves, { extra = '', lingua = 'pt' } = {}) {
  const avisos = AVISOS_POR_LINGUA[lingua];
  if (!avisos) throw new Error(`Não há avisos em «${lingua}» (há ${Object.keys(AVISOS_POR_LINGUA).join(', ')})`);
  const lista = (Array.isArray(chaves) ? chaves : [chaves]).filter(Boolean);
  if (!lista.length) throw new Error('avisoDe precisa de pelo menos uma chave de AVISOS');
  const frases = [];
  for (const c of lista) {
    if (!Object.hasOwn(AVISOS, c)) throw new Error(`Aviso desconhecido: ${c} (há ${Object.keys(AVISOS).join(', ')})`);
    for (const f of avisos[c].match(/[^.]+\./g)) if (!frases.includes(f.trim())) frases.push(f.trim());
  }
  if (extra.trim()) frases.push(extra.trim());
  return frases.join(' ');
}
