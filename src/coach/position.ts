import { Chess, Color, PieceSymbol, Square } from 'chess.js';
import type { MoveAnalysis } from '../types/chess';

const weight = { k: 99, q: 9, r: 5, b: 3, n: 3, p: 1 };
const file = (s: Square) => s.charCodeAt(0) - 97;
const rank = (s: Square) => Number(s[1]);
const distance = (a: Square, b: Square) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));
const middle = (s: Square) => /^[de][45]$/.test(s);
const centreDistance = (s: Square) => Math.abs(file(s) - 3.5) + Math.abs(rank(s) - 4.5);
function ray(board: Chess, from: Square, dx: number, dy: number) {
  const out: Square[] = [];
  for (let x = file(from) + dx, y = rank(from) + dy; x >= 0 && x < 8 && y >= 1 && y <= 8; x += dx, y += dy) {
    const sq = ('abcdefgh'[x] + y) as Square;
    if (board.get(sq)) out.push(sq);
  }
  return out;
}

export function facts(m: MoveAnalysis, uci: string, history: MoveAnalysis[] = []) {
  const before = new Chess(m.fenBefore);
  const after = new Chess(m.fenBefore);
  const move = after.move(uci);
  const { color: us, from, to, piece, captured, promotion } = move;
  if (us !== m.turn) throw Error('Side mismatch');
  const them = after.turn();
  const direction = us === 'w' ? 1 : -1;
  const relative = (s: Square) => (us === 'w' ? rank(s) : 9 - rank(s));
  const r = relative(to),
    f = file(to);
  const own = (type: PieceSymbol, board = after) => board.findPiece({ color: us, type });
  const enemy = (type: PieceSymbol, board = after) => board.findPiece({ color: them, type });
  const king = own('k')[0],
    rival = enemy('k')[0];
  if (!king || !rival) throw Error('Missing king');
  const friendly = (sq: Square) => after.get(sq)?.color === us;
  const type = (sq: Square) => after.get(sq)?.type;
  const attacks = (sq: Square) => after.attackers(sq, us).includes(to);
  const targets = after
    .board()
    .flat()
    .filter((p) => p && p.color === them && attacks(p.square))
    .map((p) => p!)
    .sort((a, b) => weight[b.type] - weight[a.type]);
  const majors = targets.filter((t) => t.type !== 'p');
  const hits = (t: PieceSymbol) => targets.some((p) => p.type === t);
  const threatens = (t: PieceSymbol) =>
    targets.some((p) => p.type === t && !before.attackers(p.square, us).includes(from));
  const minor = piece === 'b' || piece === 'n';
  const opening = m.phase === 'opening',
    end = m.phase === 'endgame';
  const home = relative(from) === 1;
  const develops = minor && home && r > 1 && opening;
  const prev = history[m.ply - 2],
    last = history[m.ply - 3];
  const repeat =
    opening &&
    last?.uci.slice(2, 4) === from &&
    piece !== 'p' &&
    !(move.isKingsideCastle() || move.isQueensideCastle());
  const sleeping = [...own('b'), ...own('n')].filter((s) => relative(s) === 1).length;
  const pawns = own('p'),
    foes = enemy('p');
  const onFile = (s: Square) => file(s) === f;
  const open = !pawns.some(onFile) && !foes.some(onFile);
  const semi = !pawns.some(onFile) && foes.some(onFile);
  const adjacent = pawns.filter((s) => Math.abs(file(s) - f) === 1);
  const passed = (s: Square, color: Color) =>
    (color === us ? foes : pawns).every(
      (p) => Math.abs(file(p) - file(s)) > 1 || (relative(p) - relative(s)) * (color === us ? 1 : -1) <= 0,
    );
  const supported = after.attackers(to, us);
  const pawnGuard = supported.some((s) => type(s) === 'p');
  const attackers = after.attackers(to, them);
  const checking = after.attackers(rival, us);
  const check = checking.length > 0,
    mate = after.isCheckmate();
  const escapesCheck = before.inCheck();
  const central = middle(to);
  const forward = ray(after, to, 0, direction),
    rear = ray(after, to, 0, -direction);
  const rook = (s?: Square) => !!s && friendly(s) && type(s) === 'r';
  const queen = (s?: Square) => !!s && friendly(s) && type(s) === 'q';
  const heavy = piece === 'q' || piece === 'r';
  const gun =
    (piece === 'q' && rook(forward[0]) && rook(forward[1])) ||
    (piece === 'r' && ((rook(forward[0]) && queen(rear[0])) || (rook(rear[0]) && queen(rear[1]))));
  const doubled = piece === 'r' && (rook(forward[0]) || rook(rear[0]));
  const battery =
    (piece === 'q' && (rook(forward[0]) || rook(rear[0]))) ||
    (piece === 'r' && (queen(forward[0]) || queen(rear[0])));
  const lines: Square[][] = [];
  if ('brq'.includes(piece)) {
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        if (!dx && !dy) continue;
        if ((piece === 'r' && dx && dy) || (piece === 'b' && !(dx && dy))) continue;
        const l = ray(after, to, dx, dy);
        if (l.length >= 2 && !friendly(l[0]) && !friendly(l[1])) lines.push(l);
      }
  }
  const lightPieces = [...own('b'), ...own('n')];
  const defending = [...lightPieces, ...own('q'), ...own('r')].filter(
    (s) => attacks(s) && after.isAttacked(s, them) && !before.attackers(s, us).includes(from),
  );
  const opposite =
    own('b').length === 1 &&
    enemy('b').length === 1 &&
    after.squareColor(own('b')[0]) !== after.squareColor(enemy('b')[0]);
  const centreGain = centreDistance(to) < centreDistance(from);
  const kingDistance = distance(king, rival);
  const nearKing = distance(to, rival) <= 2;
  const pawnChase = foes.some((p) => Math.abs(file(p) - f) === 1 && relative(p) > r);
  const captures = !!captured;
  const blocker = forward[0] && relative(forward[0]) === r + 1 ? forward[0] : undefined;
  const takesBack = captures && prev?.uci.slice(2, 4) === to && prev.san.includes('x');
  const slider = targets.some((p) => 'qrb'.includes(p.type) && !after.isAttacked(p.square, them));
  const mateThreat = !mate && check && after.moves().length === 1;
  const change = captured ? weight[piece] - weight[captured] : 0;
  const connected = (b: Chess) => {
    const rooks = own('r', b);
    return rooks.length === 2 && b.attackers(rooks[0], us).includes(rooks[1]);
  };
  const joins = !connected(before) && connected(after);
  const castle = move.isKingsideCastle() || move.isQueensideCastle();
  const pawn = piece === 'p';
  const bishop = piece === 'b',
    knight = piece === 'n',
    tower = piece === 'r',
    royal = piece === 'k';
  const far = (s: Square) => distance(s, rival) >= 4;
  const advanced = r >= 5;
  const bishopPair = own('b').length === 2 && enemy('b').length < 2;
  const flank = f <= 1 || f >= 6;
  return {
    before,
    after,
    move,
    us,
    them,
    from,
    to,
    piece,
    captured,
    promotion,
    relative,
    r,
    f,
    own,
    enemy,
    king,
    rival,
    friendly,
    type,
    attacks,
    targets,
    majors,
    hits,
    threatens,
    minor,
    opening,
    end,
    home,
    develops,
    repeat,
    sleeping,
    pawns,
    foes,
    onFile,
    open,
    semi,
    adjacent,
    passed,
    supported,
    pawnGuard,
    attackers,
    checking,
    check,
    mate,
    escapesCheck,
    central,
    forward,
    rear,
    heavy,
    gun,
    doubled,
    battery,
    lines,
    lightPieces,
    defending,
    opposite,
    centreGain,
    kingDistance,
    nearKing,
    pawnChase,
    captures,
    blocker,
    takesBack,
    slider,
    mateThreat,
    change,
    joins,
    castle,
    pawn,
    bishop,
    knight,
    tower,
    royal,
    far,
    advanced,
    bishopPair,
    flank,
    file,
    rank,
    distance,
    weight,
    rook,
    queen,
    prev,
    isBook: m.isBook && uci === m.uci,
    forced: m.isForced && uci === m.uci,
  };
}
export type Facts = ReturnType<typeof facts>;
