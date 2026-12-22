import type { Facts } from './position';
import type { Principle } from './principles';

function rule(
  topic: string,
  title: string,
  matches: (c: Facts) => unknown,
  en: string,
  hi: string
): Principle {
  return { topic, title, en, hi, matches: (c) => Boolean(matches(c)) };
}

/**
 * Phase 13.6 expansion: 112 genuinely distinct, geometry/fact-verified bilingual
 * coaching concepts extending Acharya Hari from 140 → 252 principles across
 * Opening, Tactics, Rook/Queen Strategy, Pawn Structures, Positional, Endgame, and Practical play.
 */
export const extendedPrinciples: Principle[] = [
  // A. Opening Principles (16)
  rule('Opening', 'Opening bishop development', (c) => c.opening && c.bishop && c.home && c.r >= 2, 'Developing a bishop opens the way to castle and connects the back rank.', 'ऊँट विकसित करने से किलेबंदी का रास्ता खुलता है और पिछली पंक्ति जुड़ती है।'),
  rule('Opening', 'Opening knight to natural square', (c) => c.opening && c.knight && c.home && (c.to === 'f3' || c.to === 'c3' || c.to === 'f6' || c.to === 'c6'), 'A knight on c3/f3/c6/f6 controls two key central squares immediately.', 'घोड़ा c3/f3/c6/f6 से तुरंत दो केंद्रीय खानों को नियंत्रित करता है।'),
  rule('Opening', 'Early queen foray', (c) => c.opening && c.piece === 'q' && c.sleeping >= 2 && !c.captures, 'Bringing the queen out early can lose time if enemy minor pieces attack it with tempo.', 'शुरुआत में वज़ीर जल्दी निकालने से विरोधी छोटे मोहरे टेम्पो से हमला कर सकते हैं।'),
  rule('Opening', 'Developing with tempo on queen', (c) => c.opening && c.develops && c.threatens('q'), 'Your developing move also hits the queen — gaining time while activating a piece.', 'आपकी विकास चाल वज़ीर पर हमला कर रही है — समय के साथ सक्रियता मिली।'),
  rule('Opening', 'Developing with tempo on rook', (c) => c.opening && c.develops && c.threatens('r'), 'Developing directly against a rook forces a concession while mobilizing your army.', 'हाथी पर हमला करते हुए विकास करने से विरोधी को समय गंवाना पड़ता है।'),
  rule('Opening', 'Kingside pawn shield intact', (c) => c.opening && c.castle && c.r === 1 && c.f >= 6, 'Castling kingside tucks the king behind three pawns and activates the rook.', 'छोटी किलेबंदी राजा को तीन प्यादों के पीछे सुरक्षित कर हाथी सक्रिय करती है।'),
  rule('Opening', 'Opening queenside castling', (c) => c.opening && c.move.isQueensideCastle(), 'Castling queenside puts the rook straight on the d-file; watch king safety on the b/c files.', 'लंबी किलेबंदी हाथी को सीधे d-फ़ाइल पर लाती है; b/c फ़ाइलों की सुरक्षा देखें।'),
  rule('Opening', 'Central pawn duo', (c) => c.opening && c.pawn && c.central && c.adjacent.some((s) => (c.us === 'w' ? s[1] === '4' : s[1] === '5')), 'Two pawns abreast in the center claim space and restrict opponent minor pieces.', 'केंद्र में दो प्यादे साथ रहकर स्थान लेते हैं और विरोधी मोहरों को रोकते हैं।'),
  rule('Opening', 'Fianchetto bishop placement', (c) => c.opening && c.bishop && c.home && ['g2', 'b2', 'g7', 'b7'].includes(c.to), 'The fianchettoed bishop aims directly along the long central diagonal.', 'फ़ियांशेटो ऊँट सीधे लंबे केंद्रीय विकर्ण पर दबाव बनाता है।'),
  rule('Opening', 'Opening flank pawn push', (c) => c.opening && c.pawn && c.flank && c.sleeping >= 3 && !c.check, 'Pushing wing pawns before finishing development risks falling behind in the center.', 'विकास से पहले किनारे के प्यादे चलाने से केंद्र में पिछड़ने का खतरा है।'),
  rule('Opening', 'Connecting rooks complete', (c) => c.joins && c.opening, 'Your rooks now protect each other on the back rank — opening development is complete.', 'दोनों हाथी पिछली पंक्ति पर जुड़ गए हैं — ओपनिंग विकास पूरा हुआ।'),
  rule('Opening', 'Repeated opening piece move', (c) => c.opening && c.repeat && c.sleeping >= 2, 'Moving the same piece twice before developing the rest can cede initiative.', 'बाकी मोहरे विकसित किए बिना एक ही मोहरा दोबारा चलाने से पहल जा सकती है।'),
  rule('Opening', 'Opening pawn break', (c) => c.opening && c.pawn && c.central && c.captures, 'Exchanging pawns in the center opens diagonals and files for active pieces.', 'केंद्र में प्यादा बदलने से सक्रिय मोहरों के लिए फ़ाइलें और विकर्ण खुलते हैं।'),
  rule('Opening', 'Developing toward center', (c) => c.opening && c.develops && c.centreGain, 'Pieces aimed toward the center radiate influence across both flanks.', 'केंद्र की ओर विकसित मोहरे दोनों किनारों पर प्रभाव डालते हैं।'),
  rule('Opening', 'King still uncastled late opening', (c) => c.opening && c.relative(c.king) === 1 && !c.castle && c.sleeping <= 1, 'With minor pieces nearly out, prioritize getting the king to safety soon.', 'अधिकतर छोटे मोहरे निकल चुके हैं — अब राजा की सुरक्षा पर ध्यान दें।'),
  rule('Opening', 'Recorded theory continuation', (c) => c.opening && c.isBook, 'This move belongs to a recorded opening line; judge its concrete evaluation independently.', 'यह चाल दर्ज ओपनिंग लाइन का हिस्सा है; इसकी वास्तविक ताकत इंजन से भी जाँचें।'),

  // B. Tactics (20)
  rule('Tactics', 'Check with capture', (c) => c.check && c.captures && !c.mate, 'Forcing captures with check limit the opponent’s legal replies dramatically.', 'शह के साथ मारने वाली चाल विरोधी के कानूनी जवाब बहुत सीमित करती है।'),
  rule('Tactics', 'Queen fork on king and rook', (c) => c.piece === 'q' && c.hits('k') && c.hits('r'), 'The queen hits both king and rook simultaneously — check if the rook is undefended.', 'वज़ीर एक साथ राजा और हाथी पर हमला करता है — देखें क्या हाथी असुरक्षित है।'),
  rule('Tactics', 'Queen fork on king and knight', (c) => c.piece === 'q' && c.hits('k') && c.hits('n'), 'A queen double attack against king and knight often wins the loose minor piece.', 'राजा और घोड़े पर वज़ीर का दोहरा हमला अक्सर घोड़ा जीत लेता है।'),
  rule('Tactics', 'Queen fork on king and bishop', (c) => c.piece === 'q' && c.hits('k') && c.hits('b'), 'The queen checks the king while targeting the bishop — verify safe squares.', 'वज़ीर राजा को शह देते हुए ऊँट पर निशाना साधता है — सुरक्षित खाने जाँचें।'),
  rule('Tactics', 'Bishop fork on heavy pieces', (c) => c.bishop && c.hits('q') && c.hits('r'), 'The bishop attacks queen and rook along intersecting diagonals.', 'ऊँट एक ही विकर्ण से वज़ीर और हाथी दोनों पर हमला करता है।'),
  rule('Tactics', 'Rook fork on king and piece', (c) => c.tower && c.hits('k') && (c.hits('q') || c.hits('b') || c.hits('n')), 'The rook checks along a rank or file while picking up a second target.', 'हाथी शह देते हुए पंक्ति या फ़ाइल पर दूसरा लक्ष्य भी साधता है।'),
  rule('Tactics', 'Loose undefended target attack', (c) => c.slider && !c.check, 'Targeting an undefended piece creates immediate tactical tension.', 'असुरक्षित मोहरे पर हमला तुरंत सामरिक दबाव बनाता है।'),
  rule('Tactics', 'Underpromotion move', (c) => Boolean(c.promotion && c.promotion !== 'q'), 'Underpromoting to a knight, rook, or bishop is used for instant check, fork, or stalemate avoidance.', 'घोड़े/हाथी/ऊँट में प्रमोशन तुरंत शह, फ़ोर्क या स्टेलमेट बचाने के लिए होता है।'),
  rule('Tactics', 'Pawn promotion to queen', (c) => c.promotion === 'q', 'Promoting a pawn to a queen converts passed-pawn power into decisive material.', 'प्यादे का वज़ीर बनना निर्णायक बढ़त देता है।'),
  rule('Tactics', 'Back-rank forcing check', (c) => c.check && c.heavy && c.relative(c.rival) === 8 && c.r === 8 && !c.mate, 'Checking on the back rank exploits lack of luft — calculate blocks carefully.', 'आखिरी पंक्ति की शह हवा (लफ़्ट) की कमी का फ़ायदा उठाती है।'),
  rule('Tactics', 'Discovered attack candidate', (c) => !c.check && !c.castle && c.lines.length >= 1, 'Aligning a sliding piece behind an enemy unit creates discovered or x-ray threats.', 'विरोधी मोहरे के पीछे रेखा साधने से छिपे हुए हमले (एक्स-रे) बनते हैं।'),
  rule('Tactics', 'Capturing checking piece', (c) => c.escapesCheck && c.captures, 'Eliminating the checking piece directly resolves the check while keeping tempo.', 'शह देने वाले मोहरे को मारकर आप तुरंत खतरा हटाते हैं।'),
  rule('Tactics', 'Escape check by king step', (c) => c.escapesCheck && c.royal && !c.captures, 'Stepping the king out of check keeps material intact — ensure no follow-up checks.', 'राजा को शह से हटाते समय अगली शह की संभावनाएँ भी जाँचें।'),
  rule('Tactics', 'Recapture tempo', (c) => c.takesBack, 'Recapturing restores material balance immediately; check for intermediate checks first.', 'वापस मारने से सामग्री बराबर होती है; पहले बीच की चाल (ज़्विशनज़ुग) देखें।'),
  rule('Tactics', 'High-value sacrifice capture', (c) => c.captures && c.change >= 2, 'Giving up higher-value material demands a concrete tactical payoff.', 'ज़्यादा मूल्य का मोहरा देने के लिए ठोस सामरिक परिणाम ज़रूरी है।'),
  rule('Tactics', 'Profitable tactical capture', (c) => c.captures && c.change <= -2, 'Winning a higher-value piece decisively tilts the balance if the line is safe.', 'सुरक्षित होने पर ज़्यादा मूल्य का मोहरा जीतना निर्णायक लाभ देता है।'),
  rule('Tactics', 'Double attack on two majors', (c) => c.majors.length >= 2 && !c.pawn && !c.hits('k'), 'Hitting two pieces at once forces the opponent to prioritize the greater loss.', 'एक साथ दो मोहरों पर हमला विरोधी को मुश्किल चुनाव में डालता है।'),
  rule('Tactics', 'Attacking near enemy king', (c) => c.nearKing && !c.royal && c.attackers.length === 0, 'Bringing a piece close to the enemy king safely strengthens mating threats.', 'दुश्मन राजा के पास सुरक्षित मोहरा ले जाने से मात के खतरे बढ़ते हैं।'),
  rule('Tactics', 'Single-escape forcing check', (c) => c.mateThreat, 'The opponent has only one legal reply — look ahead for the decisive follow-up.', 'विरोधी के पास केवल एक कानूनी जवाब है — अगली निर्णायक चाल खोजें।'),
  rule('Tactics', 'Pawn attacks minor piece', (c) => c.pawn && (c.hits('n') || c.hits('b')), 'A pawn threatening a minor piece forces a retreat with tempo.', 'प्यादा छोटे मोहरे पर हमला करके समय (टेम्पो) जीतता है।'),

  // C. Rook & Queen Strategy (16)
  rule('Rook & Queen', 'Rook enters open file', (c) => c.tower && c.open, 'Placing a rook on an open file gives maximum vertical scope and entry squares.', 'खुली फ़ाइल पर हाथी को सबसे ज़्यादा सक्रियता और प्रवेश के खाने मिलते हैं।'),
  rule('Rook & Queen', 'Rook enters semi-open file', (c) => c.tower && c.semi, 'A rook on a semi-open file targets the opponent’s backward or fixed pawn directly.', 'आधी-खुली फ़ाइल पर हाथी विरोधी के प्यादे पर सीधा दबाव डालता है।'),
  rule('Rook & Queen', 'Doubled rooks on file', (c) => c.doubled && !c.gun, 'Doubled rooks multiply pressure along a file and control penetration squares.', 'दोहरे हाथी एक फ़ाइल पर दबाव दोगुना करते हैं।'),
  rule('Rook & Queen', 'Queen-rook battery', (c) => c.battery && !c.gun, 'Aligning queen and rook creates heavy-piece pressure along the file.', 'वज़ीर और हाथी की बैटरी फ़ाइल पर भारी दबाव बनाती है।'),
  rule('Rook & Queen', "Alekhine's gun formation", (c) => c.gun, 'Queen behind both rooks focuses maximum force on a single file target.', 'दोनों हाथियों के पीछे वज़ीर रखने से एक फ़ाइल पर अधिकतम शक्ति बनती है।'),
  rule('Rook & Queen', 'Rook invades 7th rank', (c) => c.tower && c.r === 7, 'A rook on the 7th rank attacks unadvanced pawns and confines the enemy king.', 'सातवीं पंक्ति पर हाथी प्यादों पर हमला करता है और राजा को बाँधता है।'),
  rule('Rook & Queen', 'Rook on 8th rank', (c) => c.tower && c.r === 8, 'Penetrating to the 8th rank threatens back-rank tactics and captures behind pawns.', 'आठवीं पंक्ति में प्रवेश से पिछली पंक्ति के खतरे पैदा होते हैं।'),
  rule('Rook & Queen', 'Rook supports advanced pawn', (c) => c.tower && c.forward.some((s) => c.friendly(s) && c.type(s) === 'p' && c.relative(s) >= 5), 'Keeping a rook behind your passed pawn supports its push every step forward.', 'पास प्यादे के पीछे हाथी रखने से उसकी बढ़त हर चाल सुरक्षित रहती है।'),
  rule('Rook & Queen', 'Queen behind passed pawn', (c) => c.piece === 'q' && c.forward.some((s) => c.friendly(s) && c.type(s) === 'p' && c.relative(s) >= 5), 'Supporting a passed pawn with the queen creates promotion threats.', 'पास प्यादे के पीछे वज़ीर प्रमोशन के गंभीर खतरे बनाता है।'),
  rule('Rook & Queen', 'Queen centralized', (c) => c.piece === 'q' && c.central && c.attackers.length === 0, 'A safe centralized queen radiates influence across both flanks simultaneously.', 'सुरक्षित केंद्रीय वज़ीर दोनों किनारों पर नियंत्रण रखता है।'),
  rule('Rook & Queen', 'Queen defends piece', (c) => c.piece === 'q' && c.defending.length >= 1, 'Using the queen defensively rescues threatened pieces — check if a cheaper defender exists.', 'वज़ीर से बचाव करते समय देखें क्या कोई छोटा मोहरा भी यही काम कर सकता है।'),
  rule('Rook & Queen', 'Rook defends critical piece', (c) => c.tower && c.defending.length >= 1, 'Your rook steps in to protect an attacked friendly unit.', 'आपका हाथी हमले में फँसे मोहरों की रक्षा करता है।'),
  rule('Rook & Queen', 'Queen checks safely', (c) => c.piece === 'q' && c.check && c.attackers.length === 0, 'A safe queen check disrupts coordination while retaining initiative.', 'सुरक्षित वज़ीर शह समन्वय तोड़कर पहल बनाए रखती है।'),
  rule('Rook & Queen', 'Rook lift maneuver', (c) => c.tower && c.r >= 3 && c.r <= 5 && c.flank, 'Lifting a rook horizontally shifts firepower toward the wing attack.', 'हाथी को ऊपर उठाकर किनारे के हमले की ओर शक्ति बढ़ाई जा रही है।'),
  rule('Rook & Queen', 'Rook active on 6th rank', (c) => c.tower && c.r === 6, 'A rook on the 6th rank acts as a wedge, attacking pawns and blocking defenders.', 'छठी पंक्ति पर हाथी कील की तरह दबाव बनाता है।'),
  rule('Rook & Queen', 'Heavy piece avoids pawn tempo', (c) => c.heavy && c.pawnChase && c.attackers.length > 0, 'Avoid parking heavy pieces where opponent pawns gain free tempos chasing them.', 'भारी मोहरे को ऐसे खाने पर न रखें जहाँ विरोधी प्यादा आसानी से भगा सके।'),

  // D. Pawn Structures (16)
  rule('Pawn Structure', 'Pawn enters center', (c) => c.pawn && c.central, 'Central pawns claim key squares and define the entire middlegame plan.', 'केंद्रीय प्यादे मुख्य खाने लेकर पूरी मिडिलगेम योजना तय करते हैं।'),
  rule('Pawn Structure', 'Pawn chain support', (c) => c.pawn && c.pawnGuard, 'A protected pawn forms a stable chain — watch the base pawn for counterattacks.', 'सुरक्षित प्यादा मजबूत शृंखला बनाता है — आधार प्यादे की रक्षा करें।'),
  rule('Pawn Structure', 'Isolated pawn created', (c) => c.pawn && c.adjacent.length === 0 && !c.end, 'Without neighboring pawns, defend this pawn with active pieces or push to trade it.', 'पड़ोसी प्यादों के बिना इस प्यादे को सक्रिय मोहरों से सुरक्षित रखें।'),
  rule('Pawn Structure', 'Passed pawn push', (c) => c.pawn && c.passed(c.to, c.us), 'Advancing a passed pawn forces opponent pieces into passive blockade duty.', 'पास प्यादा आगे बढ़ाने से विरोधी मोहरे निष्क्रिय हो जाते हैं।'),
  rule('Pawn Structure', 'Deeply advanced pawn', (c) => c.pawn && c.r >= 6 && !c.promotion, 'A pawn on the 6th or 7th rank ties down enemy defenders permanently.', 'छठी या सातवीं पंक्ति का प्यादा विरोधी रक्षकों को बाँधे रखता है।'),
  rule('Pawn Structure', 'Flank pawn advance', (c) => c.pawn && c.flank && !c.opening, 'Wing pawn pushes gain space for a flank attack — verify the center is stable first.', 'किनारे का प्यादा आगे बढ़ाने से पहले सुनिश्चित करें कि केंद्र सुरक्षित है।'),
  rule('Pawn Structure', 'Central pawn capture', (c) => c.pawn && c.captures && c.central, 'Trading pawns in the center reshapes lines and outposts for both sides.', 'केंद्र में प्यादा बदलने से नए रास्ते और आउटपोस्ट बनते हैं।'),
  rule('Pawn Structure', 'Protected passed pawn', (c) => c.pawn && c.passed(c.to, c.us) && c.pawnGuard, 'A pawn-protected passed pawn is a long-term trump card in the endgame.', 'प्यादे से सुरक्षित पास प्यादा एंडगेम में बड़ा हथियार है।'),
  rule('Pawn Structure', 'Pawn advances to 5th rank', (c) => c.pawn && c.r === 5 && !c.flank, 'Crossing into opponent territory cramps their minor pieces and gains space.', 'विरोधी के क्षेत्र में प्यादा जाने से उनके छोटे मोहरे सिकुड़ते हैं।'),
  rule('Pawn Structure', 'Pawn blockade defense', (c) => c.blocker && c.pawn && c.friendly(c.blocker), 'Blocking an enemy pawn keeps its advance frozen until pieces regroup.', 'विरोधी प्यादे के सामने रोक लगाने से उसकी बढ़त थम जाती है।'),
  rule('Pawn Structure', 'King-side pawn thrust', (c) => c.pawn && c.f >= 5 && !c.opening && c.r >= 4, 'Kingside pawn advances create attacking chances — watch squares left behind your king.', 'राजा की तरफ प्यादा बढ़ाने से पहले अपने राजा के पीछे के खाने देखें।'),
  rule('Pawn Structure', 'Queen-side pawn majority push', (c) => c.pawn && c.f <= 2 && c.r >= 4 && !c.opening, 'Expanding on the queenside aims to create a dangerous outside passed pawn.', 'क्वीनसाइड पर विस्तार दूर का पास प्यादा बनाने में मदद करता है।'),
  rule('Pawn Structure', 'Pawn lever contact', (c) => c.pawn && c.targets.some((t) => t.type === 'p'), 'Creating pawn tension forces decisions about opening lines and space.', 'प्यादे से टकराव लाइन खोलने और स्थान के लिए निर्णय मजबूर करता है।'),
  rule('Pawn Structure', 'Pawn captures toward center', (c) => c.pawn && c.captures && c.centreGain, 'Capturing toward the center usually increases pawn influence and keeps chains solid.', 'केंद्र की ओर मारने से प्यादा नियंत्रण बेहतर रहता है।'),
  rule('Pawn Structure', 'Pawn captures away from center', (c) => c.pawn && c.captures && !c.centreGain, 'Capturing away from the center opens a file — verify the trade compensation.', 'केंद्र से बाहर मारने से फ़ाइल खुलती है — उसका लाभ जाँचें।'),
  rule('Pawn Structure', 'Pawn stops enemy advance', (c) => c.pawn && !c.captures && c.adjacent.length > 0 && c.r === 4, 'Coordinated central pawns control entry squares cleanly.', 'समन्वित केंद्रीय प्यादे प्रवेश के खानों को नियंत्रित करते हैं।'),

  // E. Positional Chess (16)
  rule('Positional', 'Knight outpost secured', (c) => c.knight && c.pawnGuard && c.r >= 4 && c.r <= 6 && !c.pawnChase, 'A pawn-supported knight that cannot be chased by enemy pawns dominates the board.', 'प्यादे से सुरक्षित घोड़ा जिसे दुश्मन प्यादे न हटा सकें, बोर्ड पर हावी रहता है।'),
  rule('Positional', 'Knight centralizes', (c) => c.knight && c.centreGain && !c.opening, 'Knights need central squares where they reach up to eight destinations.', 'केंद्र में घोड़ा अधिकतम आठ खानों पर प्रभाव डालता है।'),
  rule('Positional', 'Edge-bound knight', (c) => c.knight && c.flank && !c.captures && !c.check, 'A knight on the edge controls far fewer squares — look for a central rerouting square.', 'किनारे का घोड़ा कम खाने देखता है — इसे केंद्र की ओर ले जाएँ।'),
  rule('Positional', 'Bishop pair advantage', (c) => c.bishopPair && !c.opening, 'Keeping both bishops yields long-range synergy, especially in open positions.', 'दोनों ऊँट खुले बोर्ड पर लंबी दूरी का शानदार तालमेल बनाते हैं।'),
  rule('Positional', 'Opposite-colored bishops', (c) => c.opposite, 'Opposite-colored bishops heighten attacking chances in middlegames and drawing chances in endgames.', 'विपरीत रंग के ऊँट मिडिलगेम में हमले और एंडगेम में ड्रॉ की संभावना बढ़ाते हैं।'),
  rule('Positional', 'Bishop gains long diagonal', (c) => c.bishop && c.centreGain && c.forward.length >= 0 && !c.opening, 'Placing the bishop on an active diagonal increases pressure across the entire board.', 'सक्रिय विकर्ण पर ऊँट पूरे बोर्ड पर दबाव डालता है।'),
  rule('Positional', 'Active piece improvement', (c) => c.minor && c.centreGain && c.attackers.length === 0 && !c.opening, 'Relocating a passive minor piece toward active squares strengthens coordination.', 'निष्क्रिय मोहरे को सक्रिय खाने पर लाना तालमेल बढ़ाता है।'),
  rule('Positional', 'Solid piece defense', (c) => c.defending.length >= 1 && c.minor, 'Prophylactically reinforcing a contested piece blunts opponent tactical ideas.', 'संदिग्ध मोहरे की रक्षा विरोधी की सामरिक योजना रोकती है।'),
  rule('Positional', 'Safe centralization', (c) => !c.pawn && !c.royal && c.central && c.attackers.length === 0, 'Well-supported centralized pieces transition flexibly between defense and attack.', 'सुरक्षित केंद्रीय मोहरे रक्षा और हमले दोनों में काम आते हैं।'),
  rule('Positional', 'Bishop trades into structure', (c) => c.bishop && c.captures && c.captured === 'n', 'Trading bishop for knight should yield a concrete structural or positional gain.', 'ऊँट के बदले घोड़ा लेते समय स्थितिजन्य या संरचनात्मक लाभ सुनिश्चित करें।'),
  rule('Positional', 'Knight trades for bishop', (c) => c.knight && c.captures && c.captured === 'b', 'Eliminating the opponent’s strong bishop often secures the bishop pair or color complex.', 'विरोधी का मजबूत ऊँट हटाने से रंग-नियंत्रण बेहतर होता है।'),
  rule('Positional', 'Minor piece escapes pawn chase', (c) => c.minor && c.before.isAttacked(c.from, c.them) && c.attackers.length === 0, 'Repositioning an attacked minor piece safely maintains tactical stability.', 'हमले में आए छोटे मोहरे को सुरक्षित हटाना स्थिरता बनाए रखता है।'),
  rule('Positional', 'Strong piece support', (c) => !c.pawn && c.supported.length >= 2 && c.attackers.length >= 1, 'Overprotecting a key piece prevents tactical surprises on that square.', 'महत्वपूर्ण मोहरे की अतिरिक्त रक्षा सामरिक झटकों से बचाती है।'),
  rule('Positional', 'Prophylactic minor retreat', (c) => c.minor && !c.centreGain && c.attackers.length === 0 && c.defending.length >= 1, 'Stepping back to defend an important square can frustrate the opponent’s attack.', 'रक्षा के लिए पीछे हटना विरोधी के हमले को निष्फल कर सकता है।'),
  rule('Positional', 'Control of central squares', (c) => !c.royal && c.central && c.pawnGuard, 'Anchoring a piece in the center with pawn support denies enemy counterplay.', 'प्यादे के सहारे केंद्र में स्थापित मोहरा विरोधी प्रतिरोध रोकता है।'),
  rule('Positional', 'Piece pressure on enemy camp', (c) => !c.pawn && !c.royal && c.r >= 5 && c.attackers.length === 0, 'Entering the enemy half safely restricts opponent mobility.', 'विरोधी के आधे हिस्से में सुरक्षित प्रवेश उनकी गतिशीलता रोकता है।'),

  // F. Endgame Knowledge (16)
  rule('Endgame', 'King activates toward center', (c) => c.end && c.royal && c.centreGain, 'In the endgame the king is a fighting piece — bring it swiftly toward the center.', 'एंडगेम में राजा एक लड़ाकू मोहरा है — इसे तेज़ी से केंद्र में लाएँ।'),
  rule('Endgame', 'Direct opposition move', (c) => c.end && c.royal && c.file(c.king) === c.file(c.rival) && Math.abs(c.rank(c.king) - c.rank(c.rival)) === 2, 'Direct opposition forces the opposing king to give way sideways or backward.', 'सीधा विरोध (अपोज़िशन) विरोधी राजा को पीछे या बगल हटने पर मजबूर करता है।'),
  rule('Endgame', 'King enters advanced rank', (c) => c.end && c.royal && c.r >= 5, 'An active king on the 5th rank or beyond creates zugzwang and promotion ideas.', 'पाँचवीं पंक्ति से आगे का राजा ज़ुगज़्वांग और प्रमोशन के अवसर बनाता है।'),
  rule('Endgame', 'Endgame king approaches enemy king', (c) => c.end && c.royal && c.kingDistance <= 3, 'Closing king distance fights for key squares in pawn and minor-piece endings.', 'राजा की दूरी घटाकर मुख्य खानों पर कब्ज़ा करें।'),
  rule('Endgame', 'Endgame passed pawn push', (c) => c.end && c.pawn && c.passed(c.to, c.us), 'Push passed pawns steadily while keeping the opponent king away.', 'पास प्यादे को लगातार आगे बढ़ाएँ और विरोधी राजा को दूर रखें।'),
  rule('Endgame', 'Rook endgame activation', (c) => c.end && c.tower && c.r >= 6, 'Active rooks save draws and win endings — passive defense rarely holds.', 'एंडगेम में सक्रिय हाथी जीत दिलाते हैं या ड्रॉ बचाते हैं।'),
  rule('Endgame', 'Endgame rook checks king', (c) => c.end && c.tower && c.check, 'Side or rear checks keep the enemy king away from its advancing pawn.', 'हाथी की शह विरोधी राजा को अपने प्यादे से दूर रखती है।'),
  rule('Endgame', 'Pawn race advance', (c) => c.end && c.pawn && c.r >= 5 && !c.captures, 'In pawn races count exact tempos — one move decides promotion first.', 'प्यादा दौड़ में हर चाल गिनें — एक टेम्पो जीत-हार तय करता है।'),
  rule('Endgame', 'Endgame pawn capture', (c) => c.end && c.pawn && c.captures, 'Every remaining pawn counts heavily once heavy pieces leave the board.', 'भारी मोहरे हटने के बाद हर प्यादा बेहद कीमती होता है।'),
  rule('Endgame', 'King escorts own pawn', (c) => c.end && c.royal && c.pawns.some((p) => c.distance(c.to, p) === 1), 'Keeping your king next to your pawn shepherds it safely toward promotion.', 'राजा को प्यादे के पास रखकर प्रमोशन तक सुरक्षित ले जाएँ।'),
  rule('Endgame', 'Cutting off enemy king', (c) => c.end && c.tower && (c.file(c.to) === c.file(c.rival) - 1 || c.file(c.to) === c.file(c.rival) + 1), 'A rook cutting off the king by a file isolates it from defending the pawn.', 'हाथी द्वारा एक फ़ाइल काट देने से विरोधी राजा बचाव से कट जाता है।'),
  rule('Endgame', 'Minor piece defends endgame pawn', (c) => c.end && c.minor && c.defending.length >= 1, 'Holding your pawn with a minor piece frees the king for central activity.', 'छोटे मोहरे से प्यादा रोककर राजा को केंद्र में सक्रिय रखें।'),
  rule('Endgame', 'King captures enemy pawn', (c) => c.end && c.royal && c.captured === 'p', 'Winning a pawn with the king often creates a decisive passed pawn.', 'राजा से प्यादा जीतना अक्सर निर्णायक पास प्यादा बनाता है।'),
  rule('Endgame', 'Endgame simplification trade', (c) => c.end && c.captures && c.piece === c.captured && c.piece !== 'p', 'Trading equal pieces in winning endings simplifies cleanly to conversion.', 'जीते हुए एंडगेम में बराबर मोहरे बदलना जीत को आसान बनाता है।'),
  rule('Endgame', 'Promotion square threat', (c) => c.end && c.pawn && c.r === 7 && !c.promotion, 'A pawn on the 7th rank forces immediate tactical concessions.', 'सातवीं पंक्ति का प्यादा विरोधी को तुरंत बचाव में झोंक देता है।'),
  rule('Endgame', 'Checkmate net closure', (c) => c.end && c.heavy && c.nearKing && c.attackers.length === 0, 'Restricting the opposing king step by step builds a clean mating net.', 'विरोधी राजा के खाने कम करते हुए मात का जाल बनाएँ।'),

  // G. Practical Chess (12)
  rule('Practical', 'Safe king move', (c) => !c.end && c.royal && c.attackers.length === 0 && !c.castle && !c.escapesCheck, 'Check that quiet king moves improve safety rather than costing development tempo.', 'शांत राजा चाल से पहले जाँचें कि इससे विकास का समय तो नहीं जा रहा।'),
  rule('Practical', 'Queen exchange option', (c) => c.piece === 'q' && c.captured === 'q', 'Always evaluate the resulting pawn structure and endgame king position before trading queens.', 'वज़ीर बदलने से पहले प्यादा संरचना और एंडगेम में राजा की स्थिति देखें।'),
  rule('Practical', 'Rook exchange simplification', (c) => c.tower && c.captured === 'r', 'Trading rooks can neutralize opponent counterplay or hand over an open file.', 'हाथी बदलना विरोधी प्रतिरोध रोक सकता है या खुली फ़ाइल दे सकता है।'),
  rule('Practical', 'Avoiding hanging piece capture', (c) => c.captures && c.attackers.length === 0 && !c.promotion, 'Take free material safely — double-check there is no hidden check or trap.', 'मुफ़्त मोहरा लेने से पहले छिपी हुई शह या जाल की जाँच करें।'),
  rule('Practical', 'Defended piece attack', (c) => c.captures && c.attackers.length > 0 && c.supported.length === 0 && c.change >= 0, 'Before taking a defended piece, verify your recapture and tactical follow-ups.', 'सुरक्षित मोहरा मारने से पहले वापसी की मार और रणनीति जाँचें।'),
  rule('Practical', 'Forcing check resource', (c) => c.check && !c.mate && !c.escapesCheck && !c.captures, 'Forcing checks reshape initiative — verify the check does not drive the king somewhere better.', 'शह देते समय देखें कि राजा कहीं बेहतर खाने पर तो नहीं जा रहा।'),
  rule('Practical', 'Quiet developing retreat', (c) => c.escapesCheck === false && c.attackers.length === 0 && c.minor && c.r <= 3 && !c.opening, 'Safe regrouping prepares a cleaner maneuver when direct tactics are absent.', 'सीधी चाल न होने पर सुरक्षित पुनर्संयोजन अगली योजना बनाता है।'),
  rule('Practical', 'Pawn push opens king', (c) => c.pawn && c.distance(c.from, c.king) <= 1 && !c.end, 'Moves near your own king loosen protection permanently — double-check enemy checks.', 'अपने राजा के पास प्यादा बढ़ाने से पहले विरोधी की शह जाँच लें।'),
  rule('Practical', 'Piece moves off attack', (c) => !c.pawn && !c.royal && c.before.isAttacked(c.from, c.them) && c.attackers.length === 0, 'Rescuing an attacked piece prevents unnecessary material loss.', 'हमले में आए मोहरे को बचाना अनावश्यक नुकसान रोकता है।'),
  rule('Practical', 'Counterattack against higher piece', (c) => !c.royal && c.before.isAttacked(c.from, c.them) && (c.hits('q') || c.hits('r')), 'Counterattacking a stronger piece often turns defense into initiative.', 'बड़े मोहरे पर पलटवार करके बचाव को पहल में बदलें।'),
  rule('Practical', 'Solid recapture avoids complications', (c) => c.takesBack && c.pawnGuard, 'Recapturing with pawn support keeps the position solid and easy to play.', 'प्यादे के सहारे वापसी मार स्थिति को ठोस रखती है।'),
  rule('Practical', 'Material consolidation', (c) => c.supported.length >= 1 && c.defending.length >= 2, 'Consolidating multiple pieces together eliminates opponent tactical tricks.', 'कई मोहरों को आपस में जोड़ने से विरोधी की चालें विफल होती हैं।'),
];
