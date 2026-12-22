import { Chess } from 'chess.js';
import { spokenMoves } from './speech';
import type { GameAnalysisResult, MoveAnalysis, MoveClassification } from '../types/chess';
import { buildValidatedContinuation } from '../chess/turningPointSelector';
import { facts, type Facts } from './position';
import { principles } from './principles';

export type Language = 'en' | 'hi';
const verdicts: Record<MoveClassification, [string, string]> = {
  blunder: ['Blunder', 'बड़ी भूल'],
  mistake: ['Mistake', 'गलती'],
  inaccuracy: ['Inaccuracy', 'चूक'],
  brilliant: ['Brilliant', 'शानदार'],
  great: ['Great move', 'बहुत अच्छी चाल'],
  best: ['Best move', 'सर्वश्रेष्ठ चाल'],
  good: ['Good move', 'अच्छी चाल'],
  excellent: ['Excellent', 'बेहतरीन'],
  missed_win: ['Missed win', 'जीत का मौका छूटा'],
  forced: ['Forced', 'मजबूर चाल'],
  book: ['Book move', 'ओपनिंग की चाल'],
  unevaluated: ['Unanalysed', 'विश्लेषण बाकी'],
};
export const mistake = (m: MoveAnalysis) =>
  ['blunder', 'mistake', 'missed_win', 'inaccuracy'].includes(m.classification);
export function engineLine(m: MoveAnalysis) {
  if (!m.isEvaluated || m.evalBefore?.evalUnavailable || !m.bestMove) return [];
  const pv = m.evalBefore?.pv || [];
  return buildValidatedContinuation(m.fenBefore, pv[0] === m.bestMove ? pv : [m.bestMove], 1, m.fenBefore, 8);
}
const notation = (m: MoveAnalysis) => m.fenBefore.split(' ')[5] + (m.turn === 'b' ? '...' : '.') + m.san;
const pieces = { k: 'king', q: 'queen', r: 'rook', n: 'knight', b: 'bishop', p: 'pawn' };
const hindi = { k: 'राजा', q: 'वज़ीर', r: 'हाथी', n: 'घोड़ा', b: 'ऊँट', p: 'प्यादा' };
const concrete = new Set([
  'Checkmate',
  'Smothered mate',
  'Back-rank mate',
  'Double-check mate',
  'Stalemate',
  'Insufficient material',
  'Double check',
  'Royal fork',
  'Knight fork',
  'Pawn fork',
  'Skewer check',
  'Absolute pin',
  'Discovered check',
  'Discovered attack',
  'Alekhine’s Gun',
  'Double rooks on an open file',
  'Queen in front',
  'Develop with tempo',
  'Develop with check',
  'Seventh-rank pair',
  'Queen behind a rook',
  'Bishop takes the h-pawn with check',
  'Rook cuts off the king',
  'Intermediate check',
  'Create an escape square',
  'Repeated development',
]);

function explain(c: Facts) {
  const matches = principles.filter((p) => p.matches(c));
  const top =
    matches.find((p) => concrete.has(p.title)) ??
    (c.end ? matches.find((p) => p.topic === 'Endgame') : undefined) ??
    matches.find((p) => p.topic !== 'Opening' || p.title !== 'Book continuation') ??
    matches[0];
  if (!top) return null;
  const targets = c.targets
    .slice(0, 2)
    .map((t) => t.square)
    .join(' & ');
  const evidence = /fork|double attack/i.test(top.title)
    ? targets
    : /pin|skewer/i.test(top.title)
      ? c.lines
          .find((l) =>
            top.title === 'Absolute pin'
              ? c.type(l[1]) === 'k'
              : top.title === 'Relative pin'
                ? c.type(l[1]) === 'q'
                : c.type(l[0]) === (top.title === 'Queen skewer' ? 'q' : 'k'),
          )
          ?.slice(0, 2)
          .join(' → ')
      : top.title === 'Develop with tempo'
        ? c.targets.find((t) => t.type === 'q')?.square
        : c.gun
          ? [...c.own('q'), ...c.own('r')]
              .filter(c.onFile)
              .sort((a, b) => c.relative(a) - c.relative(b))
              .join(' → ')
          : '';
  return { title: top.title + (evidence ? ' · ' + evidence : ''), en: top.en, hi: top.hi, topic: top.topic };
}

// A rook left en prise is not proof of a sacrifice. Require a legal accepting
// reply in the actual game, a material deficit and concrete engine support.
function sacrifice(c: Facts, m: MoveAnalysis, moves: MoveAnalysis[]) {
  const response = moves[m.ply];
  if (
    !c.tower ||
    c.mate ||
    !m.isEvaluated ||
    m.isForced ||
    c.captured === 'q' ||
    c.captured === 'r' ||
    !response ||
    response.fenBefore !== m.fenAfter ||
    m.uci !== m.bestMove ||
    m.centipawnLoss > 15 ||
    mistake(m)
  )
    return;
  const score = m.evalAfter?.score;
  if (
    !score ||
    !Number.isFinite(score.value) ||
    m.evalAfter.evalUnavailable ||
    (m.turn === 'w' ? score.value : -score.value) < (score.type === 'mate' ? 1 : 100)
  )
    return;
  try {
    const b = new Chess(m.fenAfter);
    const takes = b.move(response.uci);
    if (takes.captured !== 'r' || takes.to !== c.to) return;
    const pv = m.evalAfter.pv || [];
    if (pv[0] !== response.uci || !pv[1]) return;
    const continuation = b.move(pv[1]);
    const reclaimed =
      (c.captured ? c.weight[c.captured] : 0) + (continuation.captured ? c.weight[continuation.captured] : 0);
    if (reclaimed >= 5 && !b.isCheckmate()) return;
    const line = takes.san + ' ' + continuation.san;
    return {
      title: 'Rook sacrifice',
      en:
        'Beautiful rook sacrifice! After ' +
        line +
        (b.isCheckmate()
          ? ' it’s checkmate.'
          : ' the engine still favours your side despite the material cost.'),
      hi:
        'शानदार हाथी का बलिदान! ' +
        line +
        (b.isCheckmate()
          ? ' से मात है।'
          : ' के बाद कम मोहरों के बावजूद इंजन तुम्हारी स्थिति बेहतर मानता है।'),
    };
  } catch {
    return;
  }
}

export function coachMove(result: GameAnalysisResult, ply: number, language: Language) {
  const m = result.moves[ply - 1];
  if (!m || !m.uci || m.ply !== ply) return null;
  const hi = language === 'hi';
  const line = engineLine(m);
  const best = line[0]?.san;
  const different = !!best && line[0].uci !== m.uci;
  const bad = mistake(m) && !!m.isEvaluated;
  const side = m.turn === 'w' ? (hi ? 'सफ़ेद' : 'White') : hi ? 'काला' : 'Black';
  const label = verdicts[m.isEvaluated ? m.classification : 'unevaluated']?.[hi ? 1 : 0] ?? '';
  try {
    const c = facts(m, m.uci, result.moves);
    if (c.after.fen().split(' ').slice(0, 4).join(' ') !== m.fenAfter.split(' ').slice(0, 4).join(' '))
      return null;
    const played = sacrifice(c, m, result.moves) || explain(c);
    const better = different ? facts(m, line[0].uci, result.moves) : null;
    let alternative = better ? explain(better) : null;
    const replyLine = buildValidatedContinuation(m.fenAfter, m.evalAfter?.pv || [], 1, m.fenAfter, 4);
    const reply = replyLine[0];
    let title = played?.title || (hi ? 'चाल का विचार' : 'Move idea');
    let text =
      played?.[language] ||
      (hi
        ? hindi[c.piece] + ' ' + c.from + ' से ' + c.to + ' पर आया। अब सामने वाले की शह, मार और धमकी जाँचो।'
        : 'The ' +
          pieces[c.piece] +
          ' moves from ' +
          c.from +
          ' to ' +
          c.to +
          '. Check the opponent’s forcing replies.');
    if (bad && !c.mate) {
      const mate = reply?.san.endsWith('#') ? reply.san : c.after.moves().find((s) => s.endsWith('#'));
      const lost = reply && c.after.get(reply.uci.slice(2, 4) as Facts['to']);
      if (mate) {
        // Compare legal replies from the alternative board, not the game board.
        if (better && !better.after.moves().some((s) => s.endsWith('#'))) {
          const target = better.targets.find((t) => t.type === 'q');
          alternative = {
            title: hi ? 'मात का बचाव' : 'Prevent mate',
            topic: 'Tactics',
            en: 'This stops ' + mate + (target ? ' and attacks the queen on ' + target.square : '') + '.',
            hi:
              'इससे ' +
              mate +
              ' रुकती है' +
              (target ? ' और ' + target.square + ' के वज़ीर पर हमला होता है' : '') +
              '।',
          };
        }
        title = hi ? 'एक चाल में मात' : 'Mate in one';
        text = hi
          ? 'इससे सामने वाला ' + mate + ' खेलकर तुरंत मात दे सकता है।'
          : 'This lets your opponent play ' + mate + ' immediately.';
      } else if (
        lost &&
        reply &&
        lost.color === m.turn &&
        !c.after.isAttacked(reply.uci.slice(2, 4) as Facts['to'], c.us)
      ) {
        title = hi ? 'बिना बचाव का मोहरा' : 'Undefended ' + pieces[lost.type];
        text = hi
          ? 'जवाब में ' +
            reply.san +
            ' से ' +
            hindi[lost.type] +
            ' मारा जा सकता है। उस खाने पर सीधा बचाव नहीं है।'
          : 'After ' +
            reply.san +
            ' your ' +
            pieces[lost.type] +
            ' is taken on ' +
            reply.uci.slice(2, 4) +
            ' with no direct defender.';
      } else if (reply) {
        const response = explain(
          facts(
            { ...m, fenBefore: m.fenAfter, turn: c.them, ply: m.ply + 1, isBook: false, isForced: false },
            reply.uci,
            result.moves,
          ),
        );
        title = response?.title || (hi ? 'विरोधी का जवाब' : 'Opponent’s reply');
        const explanation = response?.[language] || '';
        // Second-person instructions belong to the mover, never to the opponent.
        const neutral = /\byou|तुम|अपन/i.test(explanation) ? '' : explanation;
        text =
          (hi ? 'विरोधी का मज़बूत जवाब है ' : 'A strong reply is ') +
          reply.san +
          '. ' +
          (neutral ||
            (replyLine.length > 1
              ? (hi ? 'संभावित लाइन · ' : 'One line is ') + replyLine.map((s) => s.san).join(' ')
              : ''));
      } else if (alternative && !c.after.isGameOver()) {
        title = hi ? 'बेहतर योजना' : 'Better plan';
        text = hi
          ? 'इस फैसले की तुलना इंजन की चाल से करो।'
          : 'Compare the position with the engine choice below.';
      }
    }
    const why = different && alternative && (bad || alternative.title !== title) ? alternative[language] : '';
    const alternativeTitle = why ? alternative?.title : '';
    const alternativeText = different
      ? (bad ? (hi ? 'बेहतर चाल ' : 'Best move ') : hi ? 'इंजन की पसंद ' : 'Engine choice ') +
        best +
        '. ' +
        why
      : '';
    const heading = side + ' · ' + notation(m);
    return {
      m,
      heading,
      label,
      bad,
      title,
      text,
      best,
      different,
      why,
      alternativeTitle,
      line,
      speech: spokenMoves([side, m.san, label, text, alternativeText].join('. '), language),
    };
  } catch {
    return null;
  }
}
