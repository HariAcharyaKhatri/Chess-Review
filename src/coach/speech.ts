import type { Language } from './advice';

const names: Record<string, [string, string]> = {
  K: ['king', 'राजा'],
  Q: ['queen', 'वज़ीर'],
  R: ['rook', 'हाथी'],
  N: ['knight', 'घोड़ा'],
  B: ['bishop', 'ऊँट'],
  P: ['pawn', 'प्यादा'],
};
const files = ['ए', 'बी', 'सी', 'डी', 'ई', 'एफ़', 'जी', 'एच'];
const ranks = ['', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ'];

// Expand SAN inside a sentence. Keep the board's short notation unchanged.
export function spokenMoves(text: string, lang: Language) {
  const hi = lang === 'hi';
  const square = (s: string) =>
    s
      .split('')
      .map((c) =>
        /[a-h]/.test(c) ? (hi ? files[c.charCodeAt(0) - 97] : c.toUpperCase()) : hi ? ranks[+c] : c,
      )
      .join(' ');
  const piece = (p: string) => names[p || 'P'][hi ? 1 : 0];
  const check = (c: string) =>
    c === '#' ? (hi ? ', मात' : ', checkmate') : c === '+' ? (hi ? ', शह' : ', check') : '';
  return text
    .replace(
      /\b(O-O-O|O-O)([+#]?)/g,
      (_, move, suffix) =>
        (move === 'O-O'
          ? hi
            ? 'छोटी किलेबंदी'
            : 'castles kingside'
          : hi
            ? 'लंबी किलेबंदी'
            : 'castles queenside') + check(suffix),
    )
    .replace(
      /\b([KQRBN]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([QRBN]))?([+#]?)(?![a-z0-9])/g,
      (_, p, from, take, to, promotion, suffix) => {
        const source = piece(p) + (from ? ' ' + square(from) : '');
        const move = hi
          ? source + ' ' + square(to) + (take ? ' पर मारता है' : ' पर')
          : source + (take ? ' takes ' : ' to ') + square(to);
        return (
          move +
          (promotion ? (hi ? ', प्रमोशन से ' : ', promotes to ') + piece(promotion) : '') +
          check(suffix)
        );
      },
    );
}
