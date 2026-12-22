import type { Facts } from './position';
import { extendedPrinciples } from './extendedPrinciples';
export interface Principle {
  topic: string;
  title: string;
  en: string;
  hi: string;
  matches: (c: Facts) => boolean;
}
function rule(
  topic: string,
  title: string,
  matches: (c: Facts) => unknown,
  en: string,
  hi: string,
): Principle {
  return { topic, title, en, hi, matches: (c) => Boolean(matches(c)) };
}

// Priority within each chapter puts concrete geometry before broad positional advice.
export const principles: Principle[] = [
  rule(
    'Tactics',
    'Smothered mate',
    (c) => c.mate && c.knight && c.checking.length === 1 && c.checking[0] === c.to && surrounds(c),
    'The knight delivers mate. The king’s own pieces occupy every escape square.',
    'घोड़े ने मात दी। राजा के चारों तरफ उसी के मोहरे हैं।',
  ),
  rule(
    'Tactics',
    'Back-rank mate',
    (c) => c.mate && c.heavy && c.relative(c.rival) === 8 && c.r === 8 && c.checking.includes(c.to),
    'The heavy piece checks along the last rank. Look for a flight square one move earlier.',
    'आखिरी पंक्ति में मात हुई। एक चाल पहले राजा के निकलने का खाना तलाशो।',
  ),
  rule(
    'Tactics',
    'Double-check mate',
    (c) => c.mate && c.checking.length > 1,
    'Two pieces check at once. Even moving the king cannot save it here.',
    'दोहरा शह है और राजा के पास कोई कानूनी बचाव नहीं है।',
  ),
  rule(
    'Tactics',
    'Checkmate',
    (c) => c.mate,
    'The king is in check and every legal escape, capture and block is covered.',
    'राजा शह में है। न वह हट सकता है, न शह रोकी जा सकती है।',
  ),
  rule(
    'Tactics',
    'Stalemate',
    (c) => c.after.isStalemate(),
    'The opponent has no legal move and is not in check. The game is drawn.',
    'बिना शह के कोई कानूनी चाल नहीं बची। यह ड्रॉ है।',
  ),
  rule(
    'Tactics',
    'Double check',
    (c) => c.checking.length > 1,
    'Two attackers give check. Only a king move can answer a double check.',
    'दो मोहरे एक साथ शह दे रहे हैं। राजा को ही चलना होगा।',
  ),
  rule(
    'Tactics',
    'Discovered check',
    (c) => c.check && !c.checking.includes(c.to) && !c.castle,
    'Moving one piece opened a checking line for another. Check what the moving piece attacks too.',
    'एक मोहरा हटने से दूसरे ने शह दी। हटे मोहरे का निशाना भी देखो।',
  ),
  rule(
    'Tactics',
    'Royal fork',
    (c) => c.hits('k') && c.hits('q'),
    'The same piece attacks king and queen. Check whether the forking piece can be taken.',
    'एक ही मोहरे से राजा और वज़ीर पर हमला है। देखो क्या हमलावर को मारा जा सकता है।',
  ),
  rule(
    'Tactics',
    'Knight fork',
    (c) => c.knight && c.majors.length >= 2,
    'The knight hits two pieces. Calculate the strongest countercheck before collecting material.',
    'घोड़े से दोहरा हमला हुआ। मोहरा लेने से पहले सामने वाले की शह जाँचो।',
  ),
  rule(
    'Tactics',
    'Pawn fork',
    (c) => c.pawn && !c.promotion && c.majors.length === 2,
    'One pawn attacks two pieces. Check both captures and any forcing reply.',
    'एक प्यादे ने दो मोहरों को घेरा। दोनों मार और जवाबी शह देखो।',
  ),
  rule(
    'Tactics',
    'Absolute pin',
    (c) => c.lines.some((l) => c.type(l[1]) === 'k'),
    'A piece shields the king. It cannot legally leave that line while the pin holds.',
    'पीछे राजा है। पिन रहने तक बीच का मोहरा इस लाइन को छोड़ नहीं सकता।',
  ),
  rule(
    'Tactics',
    'Skewer check',
    (c) => c.lines.some((l) => c.type(l[0]) === 'k' && c.type(l[1]) !== 'p'),
    'A check lines up another piece behind the king. Calculate blocks before claiming a win.',
    'शह की लाइन में राजा के पीछे दूसरा मोहरा है। पहले बचाव जाँचो।',
  ),
  rule(
    'Tactics',
    'Relative pin',
    (c) => c.lines.some((l) => c.type(l[1]) === 'q' && !['q', 'k'].includes(c.type(l[0])!)),
    'The queen stands behind a cheaper piece. It can move legally, so watch for counterplay.',
    'कम कीमत के मोहरे के पीछे वज़ीर है। मोहरा हट सकता है, इसलिए जवाबी हमला देखो।',
  ),
  rule(
    'Tactics',
    'Queen skewer',
    (c) => c.lines.some((l) => c.type(l[0]) === 'q' && ['r', 'b', 'n'].includes(c.type(l[1])!)),
    'The attack on the queen also lines up a second target behind it.',
    'वज़ीर पर हमले की लाइन में पीछे एक और निशाना है।',
  ),
  rule(
    'Tactics',
    'Discovered attack',
    (c) =>
      c
        .enemy('q')
        .some((q) =>
          c.after.attackers(q, c.us).some((s) => s !== c.to && !c.before.attackers(q, c.us).includes(s)),
        ) && !c.castle,
    'A different piece now attacks the queen through the line you cleared.',
    'तुम्हारे मोहरे के हटने पर दूसरे मोहरे ने वज़ीर पर हमला खोला।',
  ),
  rule(
    'Tactics',
    'Double attack',
    (c) => c.majors.length > 1 && !c.knight && !c.pawn,
    'One piece has multiple targets. Look for a reply that protects both.',
    'एक मोहरे के कई निशाने हैं। ऐसा जवाब खोजो जो दोनों को बचाए।',
  ),
  rule(
    'Tactics',
    'Intermediate check',
    (c) =>
      c.check &&
      c.prev?.san.includes('x') &&
      c.prev.uci.slice(2, 4) !== c.to &&
      c.before.moves().some((s) => s.includes('x' + c.prev!.uci.slice(2, 4))),
    'You give check before the available recapture. Verify that the recapture still works after the strongest reply.',
    'वापस मारने की जगह पहले शह दी। सबसे अच्छा जवाब आने पर भी क्या तुम वापस मार सकते हो?',
  ),
  rule(
    'Tactics',
    'Bishop takes the h-pawn with check',
    (c) =>
      c.bishop &&
      c.captured === 'p' &&
      c.f === 7 &&
      c.r === 7 &&
      c.check &&
      c.relative(c.rival) === 8 &&
      c.file(c.rival) === 6,
    'The bishop checks from the h-file near the king. Test both accepting and declining the offer before committing the knight and queen.',
    'हाथी के प्यादे को ऊँट ने शह के साथ लिया। घोड़ा और वज़ीर आगे लाने से पहले ऊँट को लेने और छोड़ने, दोनों का हिसाब लगाओ।',
  ),
  rule(
    'Tactics',
    'Cross-check',
    (c) => c.escapesCheck && c.check,
    'You answered a check with a check of your own. Recalculate the forced replies.',
    'शह का जवाब शह से मिला। अब मजबूर चालें गिनो।',
  ),
  rule(
    'Tactics',
    'Block a check',
    (c) => c.escapesCheck && !c.royal && !c.captures,
    'A piece steps into the checking line. Check whether the blocker is protected.',
    'बीच में मोहरा लाकर शह रोकी। अब उसकी सुरक्षा देखो।',
  ),
  rule(
    'Tactics',
    'Remove the checker',
    (c) => c.escapesCheck && c.captures,
    'Capturing the checking piece ends the immediate threat. Recount the defenders.',
    'शह देने वाला मोहरा हट गया। अब बचाव करने वाले मोहरे गिनो।',
  ),
  rule(
    'Tactics',
    'King escape',
    (c) => c.escapesCheck && c.royal && !c.captures,
    'The king steps out of check. Look for the opponent’s next forcing move.',
    'राजा शह से हट गया। अगली ज़बरदस्त चाल तलाशो।',
  ),
  rule(
    'Tactics',
    'Only reply',
    (c) => c.mateThreat,
    'This check leaves exactly one legal reply. Calculate one move beyond it.',
    'इस शह का सिर्फ एक कानूनी जवाब है। उसके बाद की चाल भी गिनो।',
  ),
  rule(
    'Tactics',
    'Forcing promotion',
    (c) => c.promotion && c.check,
    'The new piece gives check, limiting the opponent’s reply immediately.',
    'नया मोहरा बनते ही शह लगी और सामने वाले के जवाब सीमित हुए।',
  ),
  rule(
    'Tactics',
    'Remove a defender',
    (c) =>
      c.captures &&
      c
        .enemy('q')
        .some((q) => c.before.attackers(q, c.them).includes(c.to) && !c.after.isAttacked(q, c.them)),
    'The capture removed the queen’s last direct defender. Look for a follow-up attack.',
    'वज़ीर का आखिरी सीधा रक्षक हट गया। अगला हमला खोजो।',
  ),
  rule(
    'Tactics',
    'Loose target',
    (c) => c.slider && !c.check,
    'An undefended sliding piece is under attack. Check tactical protection before taking it.',
    'बिना सीधे बचाव वाला मोहरा निशाने पर है। मारने से पहले छिपी चाल देखो।',
  ),
  rule(
    'Tactics',
    'Counterattack',
    (c) => c.before.isAttacked(c.from, c.them) && c.threatens('q') && !c.develops,
    'The attacked piece creates a threat against the queen as it moves.',
    'हमले से हटते हुए मोहरे ने वज़ीर को निशाना बनाया।',
  ),
  rule(
    'Tactics',
    'Attack a rook',
    (c) => c.minor && c.threatens('r') && !c.check,
    'A minor piece attacks a rook. Can the rook move with a threat of its own?',
    'हल्के मोहरे ने हाथी पर हमला किया। क्या हाथी हटकर कोई धमकी दे सकता है?',
  ),
  rule(
    'Tactics',
    'Defend under fire',
    (c) => c.defending.length > 0 && !c.check,
    'The move adds protection to a piece already under attack. Count attackers again.',
    'हमले में फँसे मोहरे को और बचाव मिला। दोनों तरफ के हमलावर फिर गिनो।',
  ),
  rule(
    'Tactics',
    'Recapture',
    (c) => c.takesBack,
    'You recaptured on the same square. Compare the resulting pawn structure and open lines.',
    'उसी खाने पर वापस मारा। अब प्यादों की बनावट और खुली लाइनें देखो।',
  ),
  rule(
    'Tactics',
    'Capture with check',
    (c) => c.check && c.captures,
    'This capture also gives check. Look for a king move that attacks the capturing piece.',
    'मार के साथ शह लगी। क्या राजा हटकर इसी मोहरे पर हमला कर सकता है?',
  ),
  rule(
    'Tactics',
    'Non-capturing check',
    (c) => c.check && !c.captures,
    'This check forces a response. Find what improves after the king replies.',
    'इस शह का जवाब देना ज़रूरी है। उसके बाद तुम्हारी स्थिति में क्या सुधरेगा?',
  ),

  rule(
    'Heavy pieces',
    'Alekhine’s Gun',
    (c) => c.gun,
    'The queen stands behind both rooks on one file. The front rook can trade first while the queen keeps supporting the file.',
    'वज़ीर दोनों हाथियों के पीछे है। आगे वाला हाथी अदला-बदली कर सकता है और पीछे से वज़ीर दबाव रखता है।',
  ),
  rule(
    'Heavy pieces',
    'Double rooks on an open file',
    (c) => c.doubled && c.open,
    'Both rooks share a pawn-free file. Look for an entry square protected by the rear rook.',
    'खुली फ़ाइल पर दोनों हाथी जुड़े हैं। ऐसा प्रवेश ढूँढो जहाँ पिछला हाथी साथ दे।',
  ),
  rule(
    'Heavy pieces',
    'Doubling on a semi-open file',
    (c) => c.doubled && c.semi,
    'Both rooks face a file with only enemy pawns. Find the first blocker and count defenders.',
    'इस फ़ाइल पर सिर्फ विरोधी के प्यादे हैं। आगे की रुकावट और उसके रक्षक गिनो।',
  ),
  rule(
    'Heavy pieces',
    'Seventh-rank pair',
    (c) => c.tower && c.r === 7 && c.own('r').some((s) => s !== c.to && c.relative(s) === 7 && c.attacks(s)),
    'Two linked rooks on the seventh rank can attack pawns sideways and restrict the king.',
    'सातवीं पंक्ति में जुड़े दोनों हाथी प्यादों को बगल से निशाना बना सकते हैं।',
  ),
  rule(
    'Heavy pieces',
    'Queen in front',
    (c) => c.piece === 'q' && c.rook(c.rear[0]) && c.rook(c.rear[1]),
    'Your queen leads both rooks. If heavy pieces may trade, compare putting a rook in front to keep the queen safe.',
    'वज़ीर दोनों हाथियों से आगे है। अदला-बदली की आशंका हो तो हाथी को आगे रखने की योजना भी जाँचो।',
  ),
  rule(
    'Heavy pieces',
    'Rook behind a passer',
    (c) =>
      c.tower &&
      c.forward[0] &&
      c.friendly(c.forward[0]) &&
      c.type(c.forward[0]) === 'p' &&
      c.passed(c.forward[0], c.us),
    'The rook supports a passed pawn from behind. As it advances, the rook gains space.',
    'हाथी पीछे से पास्ड प्यादे को सहारा देता है। प्यादा बढ़ेगा तो हाथी का दायरा बढ़ेगा।',
  ),
  rule(
    'Heavy pieces',
    'Stop a passed pawn',
    (c) =>
      c.tower &&
      c.rear[0] &&
      !c.friendly(c.rear[0]) &&
      c.type(c.rear[0]) === 'p' &&
      c.passed(c.rear[0], c.them),
    'The rook attacks an enemy passer from behind. Watch for a promotion with check.',
    'हाथी पीछे से विरोधी के पास्ड प्यादे को रोक रहा है। शह के साथ प्रमोशन देखो।',
  ),
  rule(
    'Heavy pieces',
    'Doubling rooks',
    (c) => c.doubled,
    'The rooks support each other vertically. Identify which pawn must move to open the file.',
    'दोनों हाथी एक फ़ाइल में जुड़े। अब उसे खोलने वाला प्यादा खोजो।',
  ),
  rule(
    'Heavy pieces',
    'Queen behind a rook',
    (c) => c.open && !c.gun && ((c.piece === 'q' && c.rook(c.forward[0])) || (c.tower && c.queen(c.rear[0]))),
    'The queen supports the rook on an open file. If the rook invades, check whether the queen can recapture safely.',
    'खुली फ़ाइल पर हाथी के पीछे वज़ीर है। हाथी अंदर जाए तो देखो कि अदला-बदली के बाद वज़ीर सुरक्षित मार सकेगा या नहीं।',
  ),
  rule(
    'Heavy pieces',
    'Queen and rook battery',
    (c) => c.battery,
    'Your queen and rook line up. Check the first point of contact before trading either piece.',
    'वज़ीर और हाथी एक लाइन में हैं। अदला-बदली से पहले पहला निशाना देखो।',
  ),
  rule(
    'Heavy pieces',
    'Diagonal battery',
    (c) =>
      (c.bishop && c.own('q').some(c.attacks)) ||
      (c.piece === 'q' &&
        c.own('b').some((s) => c.attacks(s) && c.file(s) !== c.f && c.rank(s) !== c.rank(c.to))),
    'The queen and bishop share a diagonal. Look for a target beyond the front piece.',
    'वज़ीर और ऊँट एक तिरछी लाइन में हैं। आगे वाले मोहरे के पार निशाना खोजो।',
  ),
  rule(
    'Heavy pieces',
    'Connected rooks',
    (c) => c.joins,
    'The rooks can now protect each other directly. Decide which file needs reinforcement.',
    'अब दोनों हाथी एक-दूसरे को बचाते हैं। तय करो किस फ़ाइल पर ताकत बढ़ानी है।',
  ),
  rule(
    'Heavy pieces',
    'Seventh-rank invasion',
    (c) => c.tower && c.r === 7 && !c.home,
    'The rook reaches the opponent’s second rank. Check lateral pawn targets and its retreat route.',
    'हाथी विरोधी की दूसरी पंक्ति पर पहुँचा। प्यादों और वापसी के रास्ते पर नज़र रखो।',
  ),
  rule(
    'Heavy pieces',
    'Back-rank invasion',
    (c) => c.tower && c.r === 8,
    'Your rook reached the back rank. Check the enemy king’s flight squares.',
    'हाथी आखिरी पंक्ति तक पहुँचा। विरोधी राजा के निकलने के खाने देखो।',
  ),
  rule(
    'Heavy pieces',
    'Rook lift',
    (c) => c.tower && c.home && [3, 4].includes(c.r) && c.file(c.from) === c.f,
    'The rook lifts off the back rank. Look for a clear sideways route toward the king.',
    'हाथी ऊपर उठा है। अब राजा की ओर आड़ी चाल के लिए खाली रास्ता देखो।',
  ),
  rule(
    'Heavy pieces',
    'Rook on an open file',
    (c) => c.tower && c.open && c.file(c.from) !== c.f,
    'There are no pawns on this file. Check which entry squares you control.',
    'इस फ़ाइल में कोई प्यादा नहीं है। हाथी के घुसने के सुरक्षित खाने गिनो।',
  ),
  rule(
    'Heavy pieces',
    'Semi-open file',
    (c) => c.tower && c.semi && c.file(c.from) !== c.f,
    'There is no friendly pawn on this file. Target the opponent’s pawn if the line is clear.',
    'इस फ़ाइल पर अपना प्यादा नहीं है। रास्ता साफ हो तो विरोधी प्यादे पर दबाव बनाओ।',
  ),
  rule(
    'Heavy pieces',
    'Rook behind a pawn break',
    (c) => c.tower && c.forward[0] && c.friendly(c.forward[0]) && c.type(c.forward[0]) === 'p',
    'The rook backs a pawn. Calculate whether advancing it would open a useful line.',
    'हाथी प्यादे के पीछे है। क्या प्यादा बढ़ाकर उपयोगी फ़ाइल खुल सकती है?',
  ),
  rule(
    'Heavy pieces',
    'Rook confrontation',
    (c) => c.tower && c.hits('r'),
    'The rooks face one another. Compare taking, waiting and moving off the line.',
    'हाथी आमने-सामने हैं। मारना, रुकना या हटना तीनों जाँचो।',
  ),
  rule(
    'Heavy pieces',
    'Queen trade',
    (c) => c.piece === 'q' && c.captured === 'q',
    'With a queen off the board, reassess king safety and the pawn ending before recaptures.',
    'वज़ीर हटने से राजा की सुरक्षा और प्यादों के अंत का हिसाब बदलता है।',
  ),
  rule(
    'Heavy pieces',
    'Queen confrontation',
    (c) => c.piece === 'q' && c.hits('q'),
    'The queens face each other. Who benefits from the position after the exchange?',
    'दोनों वज़ीर आमने-सामने हैं। अदला-बदली के बाद किसे फायदा होगा?',
  ),
  rule(
    'Heavy pieces',
    'Exchange gain',
    (c) => c.minor && c.captured === 'r',
    'A minor piece took a rook. Calculate the full recapture sequence before counting the gain.',
    'हल्के मोहरे ने हाथी मारा। फायदा गिनने से पहले पूरी मार की लाइन देखो।',
  ),
  rule(
    'Heavy pieces',
    'Exchange decision',
    (c) => c.tower && (c.captured === 'n' || c.captured === 'b') && c.attackers.length,
    'The rook took a minor piece and is attacked. Check what compensates for the exchange if it is taken.',
    'हाथी ने हल्का मोहरा लिया और अब खुद निशाने पर है। हाथी जाने पर बदले में क्या मिलता है?',
  ),
  rule(
    'Heavy pieces',
    'Heavy-piece penetration',
    (c) => c.piece === 'q' && c.nearKing && c.supported.length,
    'The queen has support close to the king. Check whether the defender can cut that support.',
    'वज़ीर राजा के पास सहारे के साथ पहुँचा। क्या विरोधी उसका सहारा काट सकता है?',
  ),
  rule(
    'Heavy pieces',
    'Lateral defence',
    (c) => c.tower && c.rank(c.from) === c.rank(c.to) && c.defending.length,
    'The rook shifted sideways to add a defender. Check whether its previous file is still safe.',
    'हाथी ने बगल से बचाव बढ़ाया। क्या उसकी पुरानी फ़ाइल अब भी सुरक्षित है?',
  ),

  rule(
    'Opening',
    'Develop with tempo',
    (c) => c.develops && c.threatens('q'),
    'A new piece enters play and attacks the queen in one move. That can earn a tempo.',
    'एक चाल में मोहरा विकसित हुआ और वज़ीर पर हमला हुआ। इससे एक टेम्पो मिल सकता है।',
  ),
  rule(
    'Opening',
    'Develop with check',
    (c) => c.develops && c.check,
    'You bring out a piece with check. See whether the reply develops the opponent’s pieces too.',
    'तुमने शह से मोहरा निकाला। देखो जवाब में विरोधी का मोहरा भी तो नहीं निकलता।',
  ),
  rule(
    'Opening',
    'Develop by capturing',
    (c) => c.develops && c.captures,
    'This capture brings a new piece into play. Check whether it has a safe square after the reply.',
    'मारते हुए नया मोहरा निकला। जवाब के बाद उसका सुरक्षित खाना जाँचो।',
  ),
  rule(
    'Opening',
    'Kingside castling',
    (c) => c.move.isKingsideCastle(),
    'Short castling moves the king toward the corner and brings the rook toward the centre. Check the pawn shield.',
    'छोटी किलेबंदी से राजा किनारे और हाथी केंद्र की ओर आया। प्यादों की ढाल देखो।',
  ),
  rule(
    'Opening',
    'Queenside castling',
    (c) => c.move.isQueensideCastle(),
    'Long castling brings the rook toward the d-file. Check the exposed flank pawn and the king’s escape route.',
    'लंबी किलेबंदी में हाथी डी फ़ाइल की ओर आया। किनारे का प्यादा और राजा का रास्ता जाँचो।',
  ),
  rule(
    'Opening',
    'Repeated development',
    (c) => c.repeat && c.minor && c.sleeping && !c.captures && !c.check,
    'The same minor piece moves twice while others wait. Compare developing a fresh piece unless a threat demands this move.',
    'दूसरे मोहरे घर पर हैं और वही मोहरा फिर चला। मजबूरी न हो तो नया मोहरा निकालने की लाइन देखो।',
  ),
  rule(
    'Opening',
    'Queen tempo',
    (c) => c.repeat && c.piece === 'q' && c.sleeping,
    'A second queen move costs development time. Check if the opponent can chase it again.',
    'वज़ीर फिर चला और दूसरे मोहरे घर पर हैं। क्या विरोधी फिर हमला करके समय पाएगा?',
  ),
  rule(
    'Opening',
    'Early queen sortie',
    (c) => c.opening && c.piece === 'q' && c.home && c.sleeping >= 2 && !c.takesBack,
    'The queen comes out before two minor pieces. Count the developing moves that might attack it.',
    'दो हल्के मोहरों से पहले वज़ीर निकला। विरोधी उसे निशाना बनाकर कितने मोहरे निकाल सकता है?',
  ),
  rule(
    'Opening',
    'Fianchetto',
    (c) => c.bishop && c.home && c.r === 2 && [1, 6].includes(c.f),
    'The bishop develops on the long diagonal. Make sure a central pawn does not shut it out.',
    'ऊँट लंबी तिरछी लाइन पर आया। ध्यान दो कि अपना केंद्रीय प्यादा उसे बंद न कर दे।',
  ),
  rule(
    'Opening',
    'Prepare a fianchetto',
    (c) =>
      c.opening &&
      c.pawn &&
      c.r === 3 &&
      [1, 6].includes(c.f) &&
      c.own('b').some((s) => c.relative(s) === 1 && Math.abs(c.file(s) - c.f) === 1),
    'The pawn makes room for a bishop on the long diagonal. Check the centre before completing the setup.',
    'प्यादे ने ऊँट के लिए जगह बनाई। उसे निकालने से पहले केंद्र देखो।',
  ),
  rule(
    'Opening',
    'Knight development',
    (c) => c.develops && c.knight && c.r === 3 && [2, 5].includes(c.f),
    'The knight develops toward the centre and attacks central squares. Identify which pawn it supports.',
    'घोड़ा केंद्र की ओर निकला। देखो वह किस प्यादे को सहारा दे रहा है।',
  ),
  rule(
    'Opening',
    'Bishop development',
    (c) => c.develops && c.bishop,
    'A bishop leaves the back rank. Trace its diagonal to the first obstruction.',
    'ऊँट घर से निकला। पहली रुकावट तक उसकी तिरछी लाइन देखो।',
  ),
  rule(
    'Opening',
    'Two-pawn centre',
    (c) =>
      c.opening &&
      c.pawn &&
      c.r === 4 &&
      [3, 4].includes(c.f) &&
      c.pawns.some((s) => c.relative(s) === 4 && c.file(s) === 7 - c.f),
    'Both centre pawns stand side by side. Anticipate a pawn break against them.',
    'केंद्र में दोनों प्यादे साथ हैं। विरोधी उन्हें किस प्यादे से चुनौती देगा?',
  ),
  rule(
    'Opening',
    'Occupy the centre',
    (c) => c.opening && c.pawn && c.central && !c.captures,
    'A pawn claims the centre. Check which bishop or queen line it opened.',
    'प्यादे ने केंद्र में जगह ली। देखो इससे ऊँट या वज़ीर का कौन सा रास्ता खुला।',
  ),
  rule(
    'Opening',
    'Challenge the centre',
    (c) => c.opening && c.pawn && c.targets.some((t) => t.type === 'p' && /^[de][45]$/.test(t.square)),
    'A pawn challenges the centre. Compare an exchange with keeping the tension.',
    'प्यादे से केंद्र को चुनौती मिली। अदला-बदली और तनाव बनाए रखने की तुलना करो।',
  ),
  rule(
    'Opening',
    'Opening flank thrust',
    (c) => c.opening && c.pawn && c.flank && c.advanced && c.sleeping >= 2,
    'A wing pawn pushes deep while pieces wait at home. Watch for a counterstrike in the centre.',
    'मोहरे घर पर हैं और किनारे का प्यादा आगे है। केंद्र में पलटवार से सावधान रहो।',
  ),
  rule(
    'Opening',
    'Early king move',
    (c) =>
      c.opening &&
      c.royal &&
      !c.castle &&
      c.home &&
      c.before
        .fen()
        .split(' ')[2]
        .match(c.us === 'w' ? /[KQ]/ : /[kq]/),
    'This king move gives up castling rights. Plan a safe home for the king manually.',
    'राजा चलने से किलेबंदी का अधिकार गया। अब राजा की सुरक्षा का अलग रास्ता सोचो।',
  ),
  rule(
    'Opening',
    'Central recapture',
    (c) => c.opening && c.takesBack && c.central,
    'The recapture contests a centre square. Compare whether a pawn or a piece belonged here.',
    'केंद्र में वापस मारा। सोचो इस खाने पर प्यादा बेहतर है या मोहरा।',
  ),
  rule(
    'Opening',
    'Clear the back rank',
    (c) => c.develops && !c.sleeping,
    'Both knights and bishops are off their home rank or traded. Check if the rooks can connect.',
    'हल्के मोहरे निकल चुके हैं या बदल गए। अब देखो दोनों हाथी जुड़ सकते हैं या नहीं।',
  ),
  rule(
    'Opening',
    'Book continuation',
    (c) => c.isBook,
    'This move follows a recorded line. Name the plan you would use if the opponent deviates next.',
    'यह दर्ज ओपनिंग लाइन की चाल है। विरोधी अगली चाल बदल दे तो अपना प्लान सोचो।',
  ),

  rule(
    'Pawns',
    'En passant',
    (c) => c.move.isEnPassant(),
    'Two squares were vacated by this capture. Check both lines for a newly exposed king or rook.',
    'एन पासाँ से दो खाने खाली हुए। दोनों लाइनों में राजा या हाथी पर हमला देखो।',
  ),
  rule(
    'Pawns',
    'Knight promotion',
    (c) => c.promotion === 'n',
    'The new knight attacks squares a queen could not. Look for a fork or check.',
    'नया घोड़ा उन खानों पर हमला करता है जहाँ वज़ीर नहीं कर सकता। फोर्क या शह देखो।',
  ),
  rule(
    'Pawns',
    'Rook promotion',
    (c) => c.promotion === 'r',
    'A rook leaves diagonals uncovered. Compare the queen promotion for stalemate.',
    'हाथी तिरछे खाने खाली छोड़ता है। वज़ीर बनाने पर स्टेलमेट की जाँच करो।',
  ),
  rule(
    'Pawns',
    'Bishop promotion',
    (c) => c.promotion === 'b',
    'The bishop controls diagonals only. Compare the opponent’s legal replies after promoting to a queen.',
    'ऊँट सिर्फ तिरछा चलता है। वज़ीर बनाने पर विरोधी की कानूनी चालों से तुलना करो।',
  ),
  rule(
    'Pawns',
    'Queen promotion',
    (c) => c.promotion === 'q',
    'A new queen changes the material balance. Check for an immediate capture or stalemate.',
    'नए वज़ीर से ताकत बदली। तुरंत मार या स्टेलमेट तो नहीं है?',
  ),
  rule(
    'Pawns',
    'Protected passer',
    (c) => c.pawn && !c.promotion && c.passed(c.to, c.us) && c.pawnGuard,
    'A neighbouring pawn protects this passer. Keep that supporting pawn safe.',
    'पास्ड प्यादे को दूसरे प्यादे का सहारा है। उस रक्षक को बचाकर रखो।',
  ),
  rule(
    'Pawns',
    'Connected passers',
    (c) =>
      c.pawn &&
      !c.promotion &&
      c.passed(c.to, c.us) &&
      c.adjacent.some((s) => c.passed(s, c.us) && Math.abs(c.relative(s) - c.r) <= 1),
    'Two passed pawns can advance together. Try pushing the one that keeps both safe.',
    'पास-पास के दो पास्ड प्यादे साथ बढ़ सकते हैं। दोनों को सुरक्षित रखने वाली चाल चुनो।',
  ),
  rule(
    'Pawns',
    'Seventh-rank passer',
    (c) => c.pawn && c.r === 7 && c.passed(c.to, c.us),
    'The pawn is one step from promotion. Check the promotion square and any enemy checks.',
    'प्रमोशन एक कदम दूर है। आखिरी खाना और विरोधी की शह जाँचो।',
  ),
  rule(
    'Pawns',
    'Outside passer',
    (c) =>
      c.pawn &&
      !c.promotion &&
      c.passed(c.to, c.us) &&
      c.foes.length &&
      c.foes.every((s) => c.file(s) > c.f + 1 || c.file(s) < c.f - 1) &&
      c.flank,
    'A distant passer can draw the king away. Identify a target on the other wing.',
    'दूर का पास्ड प्यादा राजा को खींच सकता है। दूसरे किनारे पर निशाना खोजो।',
  ),
  rule(
    'Pawns',
    'Passed pawn',
    (c) => c.pawn && !c.promotion && c.passed(c.to, c.us),
    'No opposing pawn can stop this pawn directly. Locate the piece that can blockade it.',
    'सामने या बगल में विरोधी प्यादा इसे नहीं रोक सकता। इसे रोकने वाला मोहरा खोजो।',
  ),
  rule(
    'Pawns',
    'Doubled pawns',
    (c) => c.pawn && c.captures && !c.promotion && c.pawns.filter(c.onFile).length >= 2,
    'Two friendly pawns share a file. Weigh their limited mobility against the file you opened.',
    'दो प्यादे एक फ़ाइल पर हैं। उनकी कम गतिशीलता के बदले खुली फ़ाइल का फायदा देखो।',
  ),
  rule(
    'Pawns',
    'Isolated queen’s pawn',
    (c) => c.pawn && c.f === 3 && !c.adjacent.length && !c.promotion,
    'The isolated d-pawn has no neighbouring pawn support. Check a central advance before it is blockaded.',
    'डी प्यादे को पड़ोसी प्यादे का सहारा नहीं है। नाकेबंदी से पहले उसे बढ़ाने की संभावना देखो।',
  ),
  rule(
    'Pawns',
    'Isolated pawn',
    (c) => c.pawn && !c.adjacent.length && !c.promotion,
    'No friendly pawn on the adjacent files can defend this pawn. Decide which piece protects it.',
    'बगल की फ़ाइल पर अपना प्यादा नहीं है। इसका बचाव कौन सा मोहरा करेगा?',
  ),
  rule(
    'Pawns',
    'Create an escape square',
    (c) =>
      c.pawn &&
      !c.captures &&
      c.relative(c.from) === 2 &&
      c.relative(c.king) === 1 &&
      c.distance(c.from, c.king) === 1 &&
      !c.after.isAttacked(c.from, c.them) &&
      !c.opening,
    'The pawn vacates a safe square next to the king. Check whether that escape also works against a back-rank threat.',
    'प्यादा हटने से राजा के पास एक सुरक्षित खाना खुला। आखिरी पंक्ति में शह आए तो राजा की राह फिर जाँचो।',
  ),
  rule(
    'Pawns',
    'Pawn chain',
    (c) => c.pawn && c.pawnGuard && !c.promotion,
    'A pawn supports the advanced pawn diagonally. Identify the base of that chain.',
    'आगे बढ़े प्यादे को तिरछा सहारा मिला। इस शृंखला की जड़ पहचानो।',
  ),
  rule(
    'Pawns',
    'Pawn duo',
    (c) => c.pawn && c.adjacent.some((s) => c.relative(s) === c.r) && !c.promotion,
    'Side-by-side pawns cover squares ahead. Which advance would leave a hole?',
    'साथ खड़े प्यादे आगे के खाने संभालते हैं। किसके बढ़ने पर कमजोरी बनेगी?',
  ),
  rule(
    'Pawns',
    'Pawn lever',
    (c) => c.pawn && c.hits('p') && !c.promotion,
    'Pawns are in contact. Calculate the open file that would result from taking.',
    'प्यादे आमने-सामने की लड़ाई में हैं। मारने से कौन सी फ़ाइल खुलेगी?',
  ),
  rule(
    'Pawns',
    'Locked pawns',
    (c) => c.pawn && c.blocker && c.type(c.blocker) === 'p' && !c.friendly(c.blocker),
    'The two pawns block one another. Look at a neighbouring file for a break.',
    'दोनों प्यादे एक-दूसरे का रास्ता रोकते हैं। बगल की फ़ाइल में ब्रेक तलाशो।',
  ),
  rule(
    'Pawns',
    'Chase a knight',
    (c) => c.pawn && c.hits('n') && !c.promotion,
    'The pawn attacks a knight. Check whether its retreat gives it a stronger outpost.',
    'प्यादे ने घोड़े को घेरा। क्या हटने के बाद घोड़े को बेहतर जगह मिल जाएगी?',
  ),
  rule(
    'Pawns',
    'Chase a bishop',
    (c) => c.pawn && c.hits('b') && !c.promotion,
    'A pawn hits the bishop. Check whether it can take a pawn or retreat with a pin.',
    'प्यादा ऊँट पर चढ़ा। क्या ऊँट मार सकता है या हटकर पिन लगा सकता है?',
  ),
  rule(
    'Pawns',
    'Capture toward the centre',
    (c) => c.pawn && c.captures && !c.promotion && Math.abs(c.f - 3.5) < Math.abs(c.file(c.from) - 3.5),
    'The capture brought a pawn inward. Check the new centre and the file it left.',
    'मारकर प्यादा केंद्र की ओर आया। केंद्र और पीछे छूटी फ़ाइल देखो।',
  ),
  rule(
    'Pawns',
    'Capture away from centre',
    (c) => c.pawn && c.captures && !c.promotion && Math.abs(c.f - 3.5) > Math.abs(c.file(c.from) - 3.5),
    'The pawn captured outward. Which central file or diagonal can your pieces now use?',
    'प्यादा मारकर बाहर गया। अब केंद्र की कौन सी लाइन मोहरों को मिल सकती है?',
  ),
  rule(
    'Pawns',
    'King shelter',
    (c) => c.pawn && c.flank && c.relative(c.from) === 2 && c.distance(c.from, c.king) === 1,
    'A pawn near your king moved. Check the newly vacated square for escape or entry.',
    'राजा के पास का प्यादा हटा। खाली खाना बचने का रास्ता है या हमला आने का?',
  ),
  rule(
    'Pawns',
    'Wing pawn storm',
    (c) => c.pawn && c.flank && c.advanced && c.nearKing && !c.promotion,
    'A pawn approaches the king. Look for a capture that would open a file for the rooks.',
    'प्यादा राजा के पास पहुँचा। हाथियों के लिए फ़ाइल खोलने वाली मार खोजो।',
  ),
  rule(
    'Pawns',
    'Pawn restraint',
    (c) => c.pawn && c.advanced && !c.promotion && c.targets.length === 0 && !c.end,
    'The advanced pawn controls squares ahead. Can another pawn attack its base?',
    'आगे बढ़ा प्यादा जगह रोकता है। क्या दूसरा प्यादा उसकी जड़ पर हमला कर सकता है?',
  ),

  rule(
    'Endgame',
    'Direct opposition',
    (c) =>
      c.end &&
      c.royal &&
      c.kingDistance === 2 &&
      (c.file(c.king) === c.file(c.rival) || c.rank(c.king) === c.rank(c.rival)) &&
      !c.after.get(midpoint(c)),
    'The kings face each other with one empty square between. Check for spare pawn moves before counting on opposition.',
    'दोनों राजाओं के बीच एक खाली खाना है। विपक्ष का लाभ मानने से पहले बची प्यादों की चालें देखो।',
  ),
  rule(
    'Endgame',
    'Diagonal opposition',
    (c) =>
      c.end &&
      c.royal &&
      c.kingDistance === 2 &&
      Math.abs(c.file(c.king) - c.file(c.rival)) === 2 &&
      Math.abs(c.rank(c.king) - c.rank(c.rival)) === 2 &&
      !c.after.get(midpoint(c)),
    'The kings face each other diagonally. Look for a switch to direct opposition.',
    'राजा तिरछे आमने-सामने हैं। सीधा विपक्ष बनाने का मौका खोजो।',
  ),
  rule(
    'Endgame',
    'King in front of passer',
    (c) =>
      c.end &&
      c.royal &&
      c.rear[0] &&
      c.friendly(c.rear[0]) &&
      c.type(c.rear[0]) === 'p' &&
      c.passed(c.rear[0], c.us),
    'Your king leads a passed pawn. Secure the entry squares before pushing it.',
    'राजा पास्ड प्यादे के आगे है। उसे बढ़ाने से पहले घुसने के खाने संभालो।',
  ),
  rule(
    'Endgame',
    'King blockade',
    (c) => c.end && c.royal && c.blocker && !c.friendly(c.blocker) && c.type(c.blocker) === 'p',
    'The king stands directly in the pawn’s path. Check for a diversion on the other wing.',
    'राजा प्यादे के ठीक सामने है। दूसरे किनारे पर भटकाने वाली चाल देखो।',
  ),
  rule(
    'Endgame',
    'King escort',
    (c) =>
      c.end &&
      c.royal &&
      c.pawns.some((s) => c.distance(s, c.king) === 1 && c.passed(s, c.us) && c.distance(s, c.from) > 1),
    'The king has come alongside a passer. Compare moving the king again with pushing the pawn.',
    'राजा पास्ड प्यादे के पास आया। अब राजा बढ़ाना और प्यादा चलना दोनों जाँचो।',
  ),
  rule(
    'Endgame',
    'King takes a pawn',
    (c) => c.end && c.royal && c.captured === 'p',
    'Count the tempi the king needs to return before chasing another pawn.',
    'दूसरा प्यादा खाने से पहले राजा के लौटने की चालें गिनो।',
  ),
  rule(
    'Endgame',
    'King penetration',
    (c) => c.end && c.royal && c.advanced && c.relative(c.from) < 5,
    'The king crossed into enemy territory. Check which pawn you can attack without abandoning your own.',
    'राजा विरोधी के क्षेत्र में घुसा। अपने प्यादे बचाते हुए कौन सा प्यादा मार सकते हो?',
  ),
  rule(
    'Endgame',
    'Centralise the king',
    (c) => c.end && c.royal && c.centreGain,
    'The king moves closer to the centre, shortening the route to either flank.',
    'राजा केंद्र के पास आया। अब दोनों किनारों तक पहुँचने का रास्ता छोटा है।',
  ),
  rule(
    'Endgame',
    'King attacks a pawn',
    (c) => c.end && c.royal && c.hits('p'),
    'The king threatens a pawn directly. Count the enemy king’s route to defend it.',
    'राजा प्यादे पर चढ़ा। विरोधी राजा की बचाव तक की चालें गिनो।',
  ),
  rule(
    'Endgame',
    'Rook side check',
    (c) => c.end && c.tower && c.check && c.rank(c.to) === c.rank(c.rival) && c.distance(c.to, c.rival) >= 3,
    'The rook checks from the side with room to retreat. Keep enough distance from the king.',
    'हाथी दूर से बगल की शह दे रहा है। राजा से दूरी बनाए रखो।',
  ),
  rule(
    'Endgame',
    'Rook rear check',
    (c) => c.end && c.tower && c.check && c.file(c.rival) === c.f && c.r > c.relative(c.rival),
    'The rook checks from behind the enemy king. Check where the king can shelter.',
    'हाथी ने विरोधी राजा को पीछे से शह दी। उसके छिपने का खाना देखो।',
  ),
  rule(
    'Endgame',
    'Passer blockade',
    (c) =>
      c.end &&
      !c.pawn &&
      !c.royal &&
      c.blocker &&
      c.type(c.blocker) === 'p' &&
      !c.friendly(c.blocker) &&
      c.passed(c.blocker, c.them),
    'The piece blocks an enemy passed pawn. Can it be driven off the square?',
    'मोहरा पास्ड प्यादे की राह रोकता है। क्या उसे वहाँ से हटाया जा सकता है?',
  ),
  rule(
    'Endgame',
    'Rook cuts off the king',
    (c) =>
      c.end &&
      c.tower &&
      !c.check &&
      Math.abs(c.file(c.rival) - c.f) === 1 &&
      c.pawns.some((p) => c.passed(p, c.us) && (c.file(p) - c.f) * (c.file(c.rival) - c.f) < 0) &&
      c.after
        .board()
        .flat()
        .filter((p) => p && c.onFile(p.square)).length === 1,
    'The rook controls the file between the enemy king and your passer. Count how long that barrier can hold before you push.',
    'हाथी विरोधी राजा और तुम्हारे पास्ड प्यादे के बीच की फ़ाइल संभालता है। प्यादा बढ़ाने से पहले इस रोक की मजबूती जाँचो।',
  ),
  rule(
    'Endgame',
    'Rook pawn ending',
    (c) => c.end && c.pawn && [0, 7].includes(c.f) && !c.promotion,
    'A rook pawn has only one neighbouring file. Check whether the defender reaches the corner.',
    'किनारे के प्यादे की एक ही पड़ोसी फ़ाइल है। क्या विरोधी राजा कोना पकड़ सकता है?',
  ),
  rule(
    'Endgame',
    'Opposite bishops',
    (c) => c.end && c.bishop && c.opposite,
    'The bishops run on opposite colours. Check whether your king can attack a second weakness.',
    'ऊँट अलग रंगों पर चलते हैं। क्या राजा दूसरी कमजोरी पर हमला कर सकता है?',
  ),
  rule(
    'Endgame',
    'Pawn race',
    (c) => c.end && c.pawn && !c.promotion && c.passed(c.to, c.us) && c.foes.some((p) => c.passed(p, c.them)),
    'Both sides have a passer. Count to promotion, including any check on the last move.',
    'दोनों पक्षों के पास पास्ड प्यादा है। प्रमोशन और आखिरी शह तक की चालें गिनो।',
  ),
  rule(
    'Endgame',
    'Reserve tempo',
    (c) => c.end && c.pawn && c.relative(c.from) === 2 && c.r === 3 && !c.captures,
    'The pawn took a single step from home. Compare the move order after a double step.',
    'प्यादा घर से एक कदम बढ़ा। दो कदम चलने पर किसकी बारी कब आती, तुलना करो।',
  ),
  rule(
    'Endgame',
    'Trade into a pawn ending',
    (c) =>
      c.end &&
      c.captures &&
      c.captured !== 'p' &&
      c.after
        .board()
        .flat()
        .every((p) => !p || 'kp'.includes(p.type)),
    'Only kings and pawns remain. Calculate the opposition before choosing this trade.',
    'अब सिर्फ राजा और प्यादे बचे। बदलने से पहले राजाओं का विपक्ष गिनो।',
  ),
  rule(
    'Endgame',
    'Insufficient material',
    (c) => c.after.isInsufficientMaterial(),
    'The remaining material cannot produce a checkmate. This position is drawn.',
    'बचे मोहरों से मात संभव नहीं। स्थिति ड्रॉ है।',
  ),

  rule(
    'Piece play',
    'Knight outpost',
    (c) => c.knight && c.advanced && c.r <= 6 && c.pawnGuard && !c.pawnChase,
    'A pawn supports this advanced knight and no adjacent enemy pawn can chase it directly. Check possible piece trades.',
    'आगे के घोड़े को प्यादे का सहारा है और बगल के विरोधी प्यादे उसे नहीं खदेड़ सकते। मोहरों की अदला-बदली जाँचो।',
  ),
  rule(
    'Piece play',
    'Bishop outside the pawn chain',
    (c) =>
      c.bishop &&
      c.relative(c.from) === 1 &&
      c.r >= 4 &&
      c.pawns.some(
        (p) =>
          c.relative(p) === 3 &&
          c.after.squareColor(p) === c.after.squareColor(c.to) &&
          c.after.attackers(p, c.us).some((q) => c.type(q) === 'p'),
      ) &&
      c.opening,
    'The bishop is active beyond a chain on its colour. Check the route back before advancing more pawns.',
    'ऊँट अपने रंग की प्यादा शृंखला के आगे है। और प्यादे बढ़ाने से पहले उसकी वापसी का रास्ता देखो।',
  ),
  rule(
    'Piece play',
    'Knight on the rim',
    (c) => c.knight && [0, 7].includes(c.f),
    'A knight on the edge has fewer destinations. Identify its next useful jump.',
    'किनारे पर घोड़े के खाने कम हैं। उसकी अगली उपयोगी छलाँग खोजो।',
  ),
  rule(
    'Piece play',
    'Knight retreat',
    (c) => c.knight && c.r < c.relative(c.from) && !c.captures,
    'A backward knight move can start a reroute. Pick the square you want two jumps from now.',
    'पीछे गया घोड़ा नया रास्ता ले सकता है। दो चाल बाद का खाना खोजो।',
  ),
  rule(
    'Piece play',
    'Central knight',
    (c) => c.knight && c.central,
    'The knight occupies the centre. Identify the squares it controls on both wings.',
    'घोड़ा केंद्र में है। दोनों किनारों पर उसका असर देखो।',
  ),
  rule(
    'Piece play',
    'Knight blockade',
    (c) => c.knight && c.blocker && !c.friendly(c.blocker) && c.type(c.blocker) === 'p',
    'The knight stops a pawn while retaining its ability to jump over it.',
    'घोड़ा प्यादा रोकते हुए भी उसके ऊपर से कूद सकता है।',
  ),
  rule(
    'Piece play',
    'Bishop pair',
    (c) => c.bishopPair && c.captured === 'b',
    'You have both bishops while the opponent has fewer. Look for a way to open the centre.',
    'तुम्हारे पास दोनों ऊँट हैं और विरोधी के पास कम। केंद्र खोलने का मौका खोजो।',
  ),
  rule(
    'Piece play',
    'Long diagonal',
    (c) => c.bishop && (c.f + 1 === c.rank(c.to) || c.f + c.rank(c.to) === 8),
    'The bishop sits on a long diagonal. Trace which pawns limit its reach.',
    'ऊँट लंबी तिरछी लाइन में है। उसका रास्ता रोकने वाले प्यादे देखो।',
  ),
  rule(
    'Piece play',
    'Bishop for knight',
    (c) => c.bishop && c.captured === 'n',
    'You took a knight with a bishop. Compare the recapture structure against keeping the bishop.',
    'ऊँट से घोड़ा मारा। वापसी की मार के बाद प्यादों की बनावट और ऊँट बचाने की तुलना करो।',
  ),
  rule(
    'Piece play',
    'Knight for bishop',
    (c) => c.knight && c.captured === 'b',
    'The knight removed a bishop. Find which colour complex the opponent now defends less easily.',
    'घोड़े ने ऊँट हटाया। अब विरोधी को किस रंग के खाने बचाने में दिक्कत होगी?',
  ),
  rule(
    'Piece play',
    'Bishop retreat',
    (c) => c.bishop && c.r < c.relative(c.from) && !c.captures,
    'The bishop drops back. Trace whether it keeps pressure on the same diagonal.',
    'ऊँट पीछे गया। क्या पुरानी तिरछी लाइन पर दबाव बचा?',
  ),
  rule(
    'Piece play',
    'Escape a pawn attack',
    (c) =>
      !c.pawn &&
      c.before.attackers(c.from, c.them).some((s) => c.before.get(s)?.type === 'p') &&
      !c.attackers.length,
    'The piece leaves a pawn attack and reaches a square without a direct attacker.',
    'मोहरा प्यादे के हमले से निकलकर बिना सीधे हमले के खाने पर पहुँचा।',
  ),
  rule(
    'Piece play',
    'Enter pawn control',
    (c) => !c.pawn && c.attackers.some((s) => c.type(s) === 'p'),
    'An opposing pawn attacks the destination. Check whether it can capture safely.',
    'इस खाने को विरोधी प्यादा मारता है। देखो क्या वह सुरक्षित मार सकता है।',
  ),
  rule(
    'Piece play',
    'Undefended destination',
    (c) => !c.royal && c.attackers.length && !c.supported.length,
    'The moved piece is attacked without direct defence. Look for pins or compensation before deciding it is lost.',
    'चला हुआ मोहरा सीधे बचाव के बिना हमले में है। पिन और मुआवज़ा जाँचो।',
  ),
  rule(
    'Piece play',
    'Central control',
    (c) => c.minor && c.centreGain && !c.central && !c.check,
    'A minor piece moves inward. Count the new central squares it influences.',
    'हल्का मोहरा केंद्र की ओर आया। अब उसके नए केंद्रीय खाने गिनो।',
  ),
  rule(
    'Piece play',
    'Attack with support',
    (c) => c.minor && c.nearKing && c.pawnGuard,
    'A pawn supports a piece near the enemy king. Look for a second attacker.',
    'विरोधी राजा के पास मोहरे को प्यादे का सहारा है। दूसरा हमलावर खोजो।',
  ),
  rule(
    'Piece play',
    'Win the queen',
    (c) => c.captured === 'q' && c.piece !== 'q',
    'A cheaper piece took the queen. Finish the calculation before relaxing.',
    'कम कीमत के मोहरे ने वज़ीर मारा। निश्चिंत होने से पहले पूरी लाइन गिनो।',
  ),
  rule(
    'Piece play',
    'Pawn takes a piece',
    (c) => c.pawn && c.captured && c.captured !== 'p',
    'A pawn took a piece. Check for a zwischenzug before the expected recapture.',
    'प्यादे ने मोहरा लिया। वापसी की मार से पहले बीच की चाल देखो।',
  ),
  rule(
    'Piece play',
    'Forced response',
    (c) => c.forced,
    'There was only one legal move. Focus on the decision that led to this position.',
    'यही एक कानूनी चाल थी। उस फैसले पर ध्यान दो जिससे यह स्थिति बनी।',
  ),
  ...extendedPrinciples,
];

function midpoint(c: Facts) {
  return ('abcdefgh'[(c.file(c.king) + c.file(c.rival)) / 2] +
    (c.rank(c.king) + c.rank(c.rival)) / 2) as Facts['to'];
}

function surrounds(c: Facts) {
  return (
    c.after
      .board()
      .flat()
      .filter((p) => p?.color === c.them && c.distance(p.square, c.rival) === 1).length ===
    (['a', 'h'].includes(c.rival[0]) ? 2 : 3) * ([1, 8].includes(c.rank(c.rival)) ? 2 : 3) - 1
  );
}
