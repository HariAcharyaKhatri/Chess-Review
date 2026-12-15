export type OpeningCategoryGroup =
  | 'Open Games'
  | 'Semi-Open Games'
  | 'Closed Games'
  | 'Indian Defenses'
  | 'Flank Openings & Systems';

export interface OpeningLesson {
  id: string;
  eco: string;
  name: string;
  category: OpeningCategoryGroup;
  moves: string[];
  pawnStructure: string;
  keySquares: string[];
  mainIdeas: string[];
  commonMistakes: string[];
  levelNotes: {
    beginner: string;
    intermediate: string;
    advanced: string;
  };
  sampleVariations: Array<{ label: string; moves: string[] }>;
}

export interface OpeningTrap {
  id: string;
  name: string;
  opening: string;
  eco: string;
  trapMoves: string[];
  blunderMoveIndex: number; // 0-based index in trapMoves where the victim errs
  whyTrapWorks: string;
  safeDefenseMoves: string[]; // full valid sequence from move 1 showing the safe defense/refutation
  soundnessNote: string;
}

export const OPENING_LESSONS: OpeningLesson[] = [
  {
    id: 'lesson_italian',
    eco: 'C50',
    name: 'Italian Game',
    category: 'Open Games',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'],
    pawnStructure: 'Symmetrical e4/e5 center with White preparing c3 and d4 breaks.',
    keySquares: ['d4', 'd5', 'f7'],
    mainIdeas: [
      'Rapidly develop kingside pieces toward f7 and castling early.',
      'Build a two-pawn center with c3 followed by d4, or play d3 Giuoco Pianissimo with Nbd2-f1-g3.',
    ],
    commonMistakes: [
      'Playing d4 prematurely before supporting the e4 pawn.',
      'Allowing ...Bg4 pin without h3 or Re1 preparation.',
    ],
    levelNotes: {
      beginner: 'Develop your knight and bishop toward the center, castle early, and watch the vulnerable f7 square.',
      intermediate: 'Choose between tactical c3-d4 open breaks and patient d3-c3-Nbd2 maneuvering setups.',
      advanced: 'Precision around ...a6/...Ba7 prophylaxis against Na4 preserves the dark-squared bishop on the g1-a7 diagonal.',
    },
    sampleVariations: [
      { label: 'Giuoco Pianissimo', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6'] },
      { label: 'Two Knights Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5'] },
    ],
  },
  {
    id: 'lesson_ruy_lopez',
    eco: 'C60',
    name: 'Ruy Lopez (Spanish Opening)',
    category: 'Open Games',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7'],
    pawnStructure: 'Fixed e4 vs e5 center; White often maintains tension with Re1, c3, and d4.',
    keySquares: ['e5', 'd4', 'f5'],
    mainIdeas: [
      'Apply indirect pressure against Black’s e5 pawn via the defender on c6.',
      'Maintain bishop on the a2-g8 diagonal after c3 and Bb3.',
    ],
    commonMistakes: [
      'Trying to win e5 on move 4 with Bxc6 dxc6 Nxe5? which loses to 5...Qd4.',
      'Neglecting c3 before playing ...Na5.',
    ],
    levelNotes: {
      beginner: 'Put pressure on the knight guarding e5 and finish kingside castling smoothly.',
      intermediate: 'Coordinate Re1, c3, and d4 while routing Nb1-d2-f1-g3 toward the kingside.',
      advanced: 'Understand Berlin (...Nf6), Marshall (...d5), and Chigorin (...Na5) structural imbalances.',
    },
    sampleVariations: [
      { label: 'Closed Morphy Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6'] },
    ],
  },
  {
    id: 'lesson_sicilian_najdorf',
    eco: 'B90',
    name: 'Sicilian Defense: Najdorf',
    category: 'Semi-Open Games',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
    pawnStructure: 'Asymmetrical central pawns (e4 vs d6/e6 or e5); Black holds an extra center pawn after cxd4.',
    keySquares: ['d5', 'd4', 'c4'],
    mainIdeas: [
      'Unbalance the game early with asymmetrical wing activity (Black queenside on the c-file vs White kingside).',
      '...a6 prevents Bb5+/Ndb5 while preparing ...b5 or ...e5.',
    ],
    commonMistakes: [
      'Black delaying king safety while grabbing flank pawns.',
      'White allowing ...d5 break prematurely without piece coordination.',
    ],
    levelNotes: {
      beginner: 'Trade your c-pawn for White’s d-pawn to create central imbalance and active open files.',
      intermediate: 'Watch White’s English Attack (Be3, f3, Qd2) vs Classical (Be2) plans.',
      advanced: 'Manage the d5 hole when playing ...e5 vs flexible ...e6 Scheveningen structures.',
    },
    sampleVariations: [
      { label: 'English Attack Setup', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5', 'Nb3', 'Be6'] },
    ],
  },
  {
    id: 'lesson_french',
    eco: 'C00',
    name: 'French Defense',
    category: 'Semi-Open Games',
    moves: ['e4', 'e6', 'd4', 'd5'],
    pawnStructure: 'Solid central pawn chain; Black challenges d4 directly with ...c5 and ...f6.',
    keySquares: ['d4', 'e5', 'c5'],
    mainIdeas: [
      'Attack the base of White’s pawn chain with ...c5 rather than settling passively.',
      'Resolve the c8 light-squared bishop either via ...Bd7-a4 or pawn exchanges.',
    ],
    commonMistakes: [
      'Forgetting to challenge White’s d4 pawn with ...c5, leaving the c8 bishop trapped behind e6.',
    ],
    levelNotes: {
      beginner: 'Support ...d5 with ...e6, then strike back at White’s center using ...c5.',
      intermediate: 'Learn Advance (3. e5 c5), Tarrasch (3. Nd2), and Classical (3. Nc3) responses.',
      advanced: 'Evaluate dark-square counterplay vs White’s space advantage on the kingside.',
    },
    sampleVariations: [
      { label: 'Advance Variation', moves: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6', 'Nf3', 'Qb6'] },
    ],
  },
  {
    id: 'lesson_caro_kann',
    eco: 'B10',
    name: 'Caro-Kann Defense',
    category: 'Semi-Open Games',
    moves: ['e4', 'c6', 'd4', 'd5'],
    pawnStructure: 'Solid central counter-punch keeping the c8 bishop free to develop outside the pawn chain.',
    keySquares: ['d5', 'e4', 'f5'],
    mainIdeas: [
      'Develop the light-squared bishop cleanly (e.g. ...Bf5) before playing ...e6.',
      'Maintain a sound endgame pawn structure.',
    ],
    commonMistakes: [
      'Leaving the king uncastled too long in the Advance Variation after ...c5.',
    ],
    levelNotes: {
      beginner: 'Prepare ...d5 with ...c6 so your light-squared bishop is not blocked in.',
      intermediate: 'Understand Classical (3. Nc3 dxe4 4. Nxe4 Bf5) vs Advance (3. e5 Bf5) motifs.',
      advanced: 'Balance slow queenside development with timely ...c5 breaks.',
    },
    sampleVariations: [
      { label: 'Classical Variation', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6'] },
    ],
  },
  {
    id: 'lesson_queens_gambit',
    eco: 'D06',
    name: "Queen's Gambit",
    category: 'Closed Games',
    moves: ['d4', 'd5', 'c4'],
    pawnStructure: 'Classic flank challenge to Black’s central d5 pawn.',
    keySquares: ['c4', 'd5', 'e4'],
    mainIdeas: [
      'Challenge Black’s d5 pawn with c4 to open lines and fight for central e4 control.',
      'If Black takes dxc4, White easily recovers the pawn with e3/e4 and Qa4+.',
    ],
    commonMistakes: [
      'As Black, trying to cling to c4 with ...b5? and losing an exchange after a4 c6 axb5 cxb5 Qf3!',
    ],
    levelNotes: {
      beginner: 'Defend d5 solidly with ...e6 (QGD) or ...c6 (Slav) instead of greedily trying to keep the c4 pawn.',
      intermediate: 'Learn minority attack ideas (b4-b5 vs c6) in the Exchange Variation.',
      advanced: 'Navigate Carlsbad, Orthodox, and Tartakower central tension breaks.',
    },
    sampleVariations: [
      { label: 'Queen’s Gambit Declined', moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O'] },
      { label: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5'] },
    ],
  },
  {
    id: 'lesson_kings_indian',
    eco: 'E60',
    name: "King's Indian Defense",
    category: 'Indian Defenses',
    moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6'],
    pawnStructure: 'White claims central space (c4-d4-e4); Black fianchettoes g7 and counterattacks with ...e5 or ...c5.',
    keySquares: ['d4', 'e5', 'f4'],
    mainIdeas: [
      'Concede space temporarily, complete kingside castling, and strike at the center.',
      'After d5, Black launches kingside play with ...Nh5 and ...f5 while White attacks on the c-file.',
    ],
    commonMistakes: [
      'Allowing White’s central pawns to roll freely without striking back with ...e5 or ...c5.',
    ],
    levelNotes: {
      beginner: 'Put your knight on f6, bishop on g7, castle, and strike the center with ...e5.',
      intermediate: 'Understand opposite-wing races in the Mar del Plata Classical (c5 vs ...f5).',
      advanced: 'Handle Sämisch (f3), Fianchetto (g3), and Four Pawns Attack move orders.',
    },
    sampleVariations: [
      { label: 'Mar del Plata Classical', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5', 'O-O', 'Nc6', 'd5', 'Ne7'] },
    ],
  },
  {
    id: 'lesson_nimzo_indian',
    eco: 'E20',
    name: 'Nimzo-Indian Defense',
    category: 'Indian Defenses',
    moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'],
    pawnStructure: 'Flexible center; Black fights for control of e4 and is willing to double White’s c-pawns after ...Bxc3+.',
    keySquares: ['e4', 'c4', 'd5'],
    mainIdeas: [
      'Pin the c3-knight immediately to stop e4 and achieve quick piece development.',
      'Adjust pawn structure dynamically (...c5, ...d5, ...b6) based on White’s response.',
    ],
    commonMistakes: [
      'Trading on c3 unnecessarily without winning central dark-square compensation.',
    ],
    levelNotes: {
      beginner: 'Pin the c3 knight with ...Bb4 and castle quickly while challenging the center.',
      intermediate: 'Target doubled c4 pawns in Classical/Rubinstein lines with ...b6 and ...Ba6.',
      advanced: 'Balance bishop-pair concessions against static structural gains.',
    },
    sampleVariations: [
      { label: 'Rubinstein System', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'] },
    ],
  },
  {
    id: 'lesson_london',
    eco: 'D02',
    name: 'London System',
    category: 'Flank Openings & Systems',
    moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5', 'c3'],
    pawnStructure: 'Triangle c3-d4-e3 supporting a central dark-square outpost on e5.',
    keySquares: ['e5', 'c4', 'd4'],
    mainIdeas: [
      'Develop the dark-squared bishop to f4 before locking it inside the e3 pawn chain.',
      'Build a harmonious setup with Nf3, Nbd2, Bd3, and potential Ne5.',
    ],
    commonMistakes: [
      'Playing auto-pilot moves when Black challenges early with ...c5 and ...Qb6 targeting b2.',
    ],
    levelNotes: {
      beginner: 'Put pawns on d4-e3-c3, bishop on f4, knight on f3, and build a sturdy triangle.',
      intermediate: 'Meet ...c5 and ...Qb6 flexibly without hanging the b2 pawn.',
      advanced: 'Switch plans between Jobava-style Nc3 attacks and quiet e4/c4 transpositions.',
    },
    sampleVariations: [
      { label: 'Classical Setup', moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'Bd6', 'Bg3', 'O-O'] },
    ],
  },
  {
    id: 'lesson_english',
    eco: 'A10',
    name: 'English Opening',
    category: 'Flank Openings & Systems',
    moves: ['c4', 'e5', 'Nc3', 'Nf6'],
    pawnStructure: 'Reversed Sicilian or Symmetrical structure; heavy fighting over d5 and light squares.',
    keySquares: ['d5', 'e4', 'c4'],
    mainIdeas: [
      'Control d5 from the flank and combine with g3-Bg2 long-diagonal pressure.',
      'Maintain high flexibility to transpose into d4 structures.',
    ],
    commonMistakes: [
      'Allowing Black to build an unchallenged e5/d5 center without flank counterplay.',
    ],
    levelNotes: {
      beginner: 'Open with c4, bring your knight to c3, and fianchetto your king’s bishop on g2.',
      intermediate: 'Play a Reversed Sicilian with an extra tempo.',
      advanced: 'Use d3 vs d4 move-order nuances to steer into favorable Hedgehog or Botvinnik structures.',
    },
    sampleVariations: [
      { label: 'Four Knights Fianchetto', moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2'] },
    ],
  },
];

export const OPENING_TRAPS: OpeningTrap[] = [
  {
    id: 'trap_scholars_mate',
    name: "Scholar's Mate Defense",
    opening: 'King’s Pawn / Wayward Queen',
    eco: 'C20',
    trapMoves: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'],
    blunderMoveIndex: 5, // 3...Nf6?? allows Qxf7#
    whyTrapWorks: 'Queen and bishop both target the only pawn defended solely by the Black king (f7). Playing 3...Nf6 blocks the queen’s defense of f7? Wait: Nf6 leaves f7 undefended!',
    safeDefenseMoves: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'g6', 'Qf3', 'Nf6'],
    soundnessNote: 'Unsound as a surprise against accurate defense: 2...Nc6 then 3...g6 and ...Nf6 leaves White losing time with the Queen.',
  },
  {
    id: 'trap_legal_mate',
    name: "Légal's Mate",
    opening: 'Philidor / Italian Opening',
    eco: 'C41',
    trapMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'd6', 'Nc3', 'Bg4', 'h3', 'Bh5', 'Nxe5', 'Bxd1', 'Bxf7+', 'Ke7', 'Nd5#'],
    blunderMoveIndex: 11, // 6...Bxd1?? falls into mate instead of 6...Nxe5!
    whyTrapWorks: 'If Black greedily captures the pinned-looking Queen on d1, Bxf7+ Ke7 Nd5# delivers a clean minor-piece checkmate.',
    safeDefenseMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'd6', 'Nc3', 'Bg4', 'h3', 'Bh5', 'Nxe5', 'Nxe5', 'Qxh5', 'Nxc4'],
    soundnessNote: 'Légal’s sacrifice works ONLY if Black blunders 6...Bxd1??. After 6...Nxe5!, Black simply wins a piece.',
  },
  {
    id: 'trap_englund_gambit',
    name: 'Englund Gambit Smother/Fork Trap',
    opening: 'Englund Gambit',
    eco: 'A40',
    trapMoves: ['d4', 'e5', 'dxe5', 'Nc6', 'Nf3', 'Qe7', 'Bf4', 'Qb4+', 'Bd2', 'Qxb2', 'Bc3', 'Bb4', 'Qd2', 'Bxc3', 'Qxc3', 'Qc1#'],
    blunderMoveIndex: 12, // 7.Qd2?? allows Bxc3 Qxc3 Qc1# (White should play e4/Rb1 or avoid 5.Bd2 trap lines properly)
    whyTrapWorks: 'White tries to trap the b2 queen with Bc3 without noticing the pin from Bb4 onto d2 and the unguarded back rank.',
    safeDefenseMoves: ['d4', 'e5', 'dxe5', 'Nc6', 'Nf3', 'Qe7', 'Qd5', 'f6', 'exf6', 'Nxf6', 'Qb3'],
    soundnessNote: 'The Englund Gambit is unsound (~+1.5 for White) when White refuses the greedy b2 complications or plays 4.Qd5 / 5.Nc3.',
  },
  {
    id: 'trap_blackburne_shilling',
    name: 'Blackburne-Shilling Gambit Trap',
    opening: 'Italian Game (Rare)',
    eco: 'C50',
    trapMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1', 'Qxe4+', 'Be2', 'Nf3#'],
    blunderMoveIndex: 6, // 4.Nxe5?! allows Qg5 complications (and 5.Nxf7?? leads to disaster)
    whyTrapWorks: 'White greedily grabs two pawns (Nxe5 and Nxf7??) leaving g2 and the king vulnerable to Qg5-xg2-xe4+.',
    safeDefenseMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxd4', 'exd4', 'O-O'],
    soundnessNote: 'Pure trick gambit: 4.Nxd4! exd4 leaves White clearly better with fast development and a clean central lead.',
  },
  {
    id: 'trap_elephant_qgd',
    name: 'Elephant Trap (QGD)',
    opening: "Queen's Gambit Declined",
    eco: 'D51',
    trapMoves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Nbd7', 'cxd5', 'exd5', 'Nxd5', 'Nxd5', 'Bxd8', 'Bb4+', 'Qd2', 'Bxd2+', 'Kxd2', 'Kxd8'],
    blunderMoveIndex: 10, // 6.Nxd5?? walks into 6...Nxd5! winning a piece after 7...Bb4+
    whyTrapWorks: 'White thinks d5 is free because Nf6 is pinned to the queen, overlooking the counter-check 7...Bb4+ winning the c3+d8 sequence for a full minor piece.',
    safeDefenseMoves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Nbd7', 'e3', 'c6', 'Nf3'],
    soundnessNote: 'Classic tactical motif to remember in QGD: Black’s e6-d5 pawn + ...Bb4+ makes the pin pseudo-legal only.',
  },
  {
    id: 'trap_noahs_ark',
    name: "Noah's Ark Trap",
    opening: 'Ruy Lopez',
    eco: 'C77',
    trapMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'd6', 'd4', 'b5', 'Bb3', 'Nxd4', 'Nxd4', 'exd4', 'Qxd4', 'c5', 'Qd5', 'Be6', 'Qc6+', 'Bd7', 'Qd5', 'c4'],
    blunderMoveIndex: 14, // 8.Qxd4?? walks into c5 -> c4 trapping the Bb3 bishop!
    whyTrapWorks: 'Reclaiming the d4 pawn immediately with Qxd4 allows Black to gain tempi with ...c5, ...Be6, and ...c4, trapping White’s b3 bishop on the edge.',
    safeDefenseMoves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'd6', 'd4', 'b5', 'Bb3', 'Nxd4', 'Nxd4', 'exd4', 'Bd5', 'Rb8', 'Qxd4'],
    soundnessNote: 'Avoid taking directly on d4 when ...b5/...c5/...Be6/...c4 traps your bishop — play 8.Bd5 or 6.c3 first.',
  },
];
