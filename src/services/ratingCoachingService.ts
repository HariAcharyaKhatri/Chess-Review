export interface RecommendedBook {
  title: string;
  author: string;
  reason: string;
}

export interface RatingBandGuidance {
  band: string;
  label: string;
  priorities: string[];
  books: RecommendedBook[];
}

export type EstimateConfidenceBand =
  | 'insufficient'
  | 'preliminary'
  | 'developing'
  | 'supported';

export function getEstimateConfidenceBand(eligibleGames: number): {
  band: EstimateConfidenceBand;
  label: string;
} {
  if (eligibleGames < 10) {
    return {
      band: 'insufficient',
      label: 'Insufficient data (requires at least 10 analysed games)',
    };
  }
  if (eligibleGames < 20) {
    return { band: 'preliminary', label: 'Preliminary estimate (10–19 games)' };
  }
  if (eligibleGames < 50) {
    return { band: 'developing', label: 'Developing estimate (20–49 games)' };
  }
  return { band: 'supported', label: 'Supported estimate (50+ games)' };
}

export function getRatingBandGuidance(rating?: number | null): RatingBandGuidance {
  const elo = typeof rating === 'number' && Number.isFinite(rating) ? rating : 1000;

  if (elo < 800) {
    return {
      band: 'below_800',
      label: 'Below 800 (Foundation)',
      priorities: ['Basic checkmates', 'Hanging pieces', 'Board vision', 'Basic opening principles'],
      books: [
        {
          title: 'Logical Chess: Move by Move',
          author: 'Irving Chernev',
          reason: 'Explains every single move in plain language with development and king-safety habits.',
        },
        {
          title: 'Winning Chess Tactics',
          author: 'Yasser Seirawan',
          reason: 'Builds instant recognition of forks, pins, skewers, and undefended pieces.',
        },
      ],
    };
  }

  if (elo < 1200) {
    return {
      band: '800_1200',
      label: '800–1200 (Tactical Focus)',
      priorities: ['Tactical patterns', 'Calculation discipline', 'Piece development', 'Basic endgames'],
      books: [
        {
          title: 'Winning Chess Tactics',
          author: 'Yasser Seirawan',
          reason: 'Systematically covers the tactical motifs that decide games at this level.',
        },
        {
          title: "Silman's Complete Endgame Course",
          author: 'Jeremy Silman',
          reason: 'Structured by rating band so you learn only the endgames needed right now.',
        },
      ],
    };
  }

  if (elo < 1600) {
    return {
      band: '1200_1600',
      label: '1200–1600 (Structure & Planning)',
      priorities: ['Pawn structures', 'Positional understanding', 'Candidate moves', 'Intermediate endgames'],
      books: [
        {
          title: "The Amateur's Mind",
          author: 'Jeremy Silman',
          reason: 'Diagnoses common club-player misconceptions about space, activity, and pawn weaknesses.',
        },
        {
          title: 'Discovering Chess Openings',
          author: 'John Emms',
          reason: 'Teaches opening ideas and plans rather than rote memorization.',
        },
      ],
    };
  }

  if (elo < 2000) {
    return {
      band: '1600_2000',
      label: '1600–2000 (Calculation & Strategy)',
      priorities: ['Advanced calculation', 'Strategic planning', 'Opening preparation', 'Conversion technique'],
      books: [
        {
          title: 'How to Reassess Your Chess',
          author: 'Jeremy Silman',
          reason: 'Develops imbalance-driven planning and concrete strategic decision making.',
        },
        {
          title: '100 Endgames You Must Know',
          author: 'Jesús de la Villa',
          reason: 'Covers essential theoretical rook, pawn, and minor-piece endings accurately.',
        },
        {
          title: 'Mastering Chess Strategy',
          author: 'Johan Hellsten',
          reason: 'Practical exercises on prophylaxis, piece improvement, and attacking weaknesses.',
        },
      ],
    };
  }

  return {
    band: '2000_plus',
    label: '2000+ (Mastery & Prophylaxis)',
    priorities: ['Advanced positional decisions', 'Prophylaxis', 'Complex endings', 'Deep calculation', 'Specialized opening preparation'],
    books: [
      {
        title: 'The Woodpecker Method',
        author: 'Axel Smith and Hans Tikkanen',
        reason: 'Builds high-speed tactical intuition through structured spaced repetition.',
      },
      {
        title: "Dvoretsky's Endgame Manual",
        author: 'Mark Dvoretsky',
        reason: 'Rigorous reference for practical conversion and precision endgame defence.',
      },
    ],
  };
}
