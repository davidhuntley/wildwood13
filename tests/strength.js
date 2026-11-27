// New bot (ai.js) vs the previous bot (tests/ai_baseline.js). Seats rotate so neither side gets the deal edge.
// Usage: node tests/strength.js [games]
const WW = require('../engine.js'), NEW = require('../ai.js'), OLD = require('./ai_baseline.js');
const GAMES = +process.argv[2] || 600;
function play(n, bots, seed) {
  const s = WW.newGame({ players: bots.map((_, i) => ({ name: 'P' + i })), seed });
  let steps = 0;
  while (s.phase !== 'gameover') {
    if (++steps > 300000) throw new Error('stuck');
    if (s.phase === 'meld') { bots[s.meldTurn].chooseMelds(s, s.meldTurn); WW.finishMeld(s, s.meldTurn); }
    else if (s.phase === 'play') WW.playCard(s, s.turn, bots[s.turn].choosePlay(s, s.turn));
    else if (s.phase === 'choose') WW.chooseFinal(s, s.chooser, bots[s.chooser].chooseFinal(s, s.chooser));
    else if (s.phase === 'count') WW.continueAfterCount(s);
    else if (s.phase === 'handover') WW.nextHand(s);
  }
  return s;
}
const res = {};
for (const n of [2, 3, 4]) {
  const r = res[n] = { games: 0, newWins: 0, newScore: 0, oldScore: 0, newSeats: 0, oldSeats: 0, newLast: 0, oldLast: 0 };
  for (let g = 0; g < GAMES / 3; g++) {
    const newSeat = g % n; // one new bot vs (n-1) old bots, rotating seats
    const bots = Array.from({ length: n }, (_, i) => i === newSeat ? NEW : OLD);
    const s = play(n, bots, 50000 + g * 7 + n);
    r.games++; if (s.winner === newSeat) r.newWins++;
    s.players.forEach((P, i) => { if (i === newSeat) { r.newScore += P.score; r.newSeats++; } else { r.oldScore += P.score; r.oldSeats++; } });
    for (const h of s.history) h.rows.forEach((row, i) => { if (row.last) { if (i === newSeat) r.newLast++; else r.oldLast++; } });
  }
  const fair = 100 / n;
  console.log(`${n} players: new bot won ${(100 * r.newWins / r.games).toFixed(1)}% of ${r.games} games (fair share ${fair.toFixed(1)}%), avg final score new ${(r.newScore / r.newSeats).toFixed(0)} vs old ${(r.oldScore / r.oldSeats).toFixed(0)}, last-trick share new ${(100 * r.newLast / (r.newLast + r.oldLast)).toFixed(1)}%`);
}
