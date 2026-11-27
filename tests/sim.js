// Plays many AI-vs-AI games and checks invariants.
const WW = require('../engine.js'), AI = require('../ai.js');
const GAMES = +process.argv[2] || 300;
let hands = 0, totalScore = 0, maxHands = 0, meldStats = {};
function check(s) {
  const all = [];
  for (const P of s.players) all.push(...P.hand, ...P.table, ...P.won);
  all.push(...s.stock, ...s.trick.map(t => t.card)); if (s.trumpCard) all.push(s.trumpCard);
  const ids = new Set(all.map(c => c.id));
  if (all.length !== 96 || ids.size !== 96) throw new Error('card conservation broken: ' + all.length);
}
for (let g = 0; g < GAMES; g++) {
  const n = 2 + (g % 3);
  const s = WW.newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'AI' + i })), seed: 1000 + g });
  let steps = 0, gh = 0;
  while (s.phase !== 'gameover') {
    if (++steps > 200000) throw new Error('stuck');
    check(s);
    if (s.phase === 'meld') { for (const o of AI.chooseMelds(s, s.meldTurn)) meldStats[o.type] = (meldStats[o.type] || 0) + 1; WW.finishMeld(s, s.meldTurn); }
    else if (s.phase === 'play') {
      const P = s.players[s.turn];
      if (P.hand.length + P.table.length === 0) throw new Error('turn with no cards');
      const legal = WW.legalPlays(s, s.turn); if (!legal.length) throw new Error('no legal play');
      WW.playCard(s, s.turn, AI.choosePlay(s, s.turn));
    } else if (s.phase === 'choose') WW.chooseFinal(s, s.chooser, AI.chooseFinal(s, s.chooser));
    else if (s.phase === 'handover') {
      hands++; gh++;
      const counters = s.players.reduce((a, P) => a + P.handTricks, 0);
      if (counters !== 480) throw new Error('trick points should total 480, got ' + counters);
      WW.nextHand(s);
    }
  }
  hands++; gh++; maxHands = Math.max(maxHands, gh);
  totalScore += Math.max(...s.players.map(P => P.score));
}
console.log(`OK: ${GAMES} games, ${hands} hands, avg ${(hands / GAMES).toFixed(1)} hands/game (max ${maxHands}), avg winning score ${(totalScore / GAMES).toFixed(0)}`);
console.log('melds laid:', meldStats);
