/* Wildwood 13 computer players. */
(function (root) {
  'use strict';
  const WW = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.WW;
  const { HOUSES, ANIMALS, SET_POINTS, HT_POINTS, isWild, isCounter } = WW;

  // Rough value of the meld still achievable from a pool of cards (only matters while cards are still to be drawn).
  function potential(s, P, pool) {
    const used = f => P.used[f] || new Set();
    const cnt = (k, h, f) => pool.filter(c => c.kind === k && c.house === h && !used(f).has(c.id)).length;
    let v = 0;
    const frac5 = [0, 0.02, 0.06, 0.15, 0.4, 1], frac4 = [0, 0.03, 0.12, 0.4, 1];
    for (const h of HOUSES) {
      const counts = ANIMALS.map(k => cnt(k, h, 'run:' + h));
      const single = counts.filter(x => x >= 1).length, dbl = counts.filter(x => x >= 2).length;
      v += 150 * frac5[single] + 1500 * frac5[dbl] * 0.6;
      if (single >= 3) v += 10 * pool.filter(c => c.kind === 'rabbit' && c.house === h && !used('rr:' + h).has(c.id)).length;
      const d = cnt('doe', h, 'pair:' + h), st = cnt('stag', h, 'pair:' + h);
      const pv = h === s.trump ? 40 : 20;
      v += Math.min(d, st) * pv + (d !== st ? pv * 0.25 : 0);
    }
    for (const k of ANIMALS) {
      const counts = HOUSES.map(h => cnt(k, h, 'set:' + k));
      const single = counts.filter(x => x >= 1).length, dbl = counts.filter(x => x >= 2).length;
      v += SET_POINTS[k] * frac4[single] + SET_POINTS[k] * 10 * frac4[dbl] * 0.6;
    }
    const hu = pool.filter(c => c.kind === 'hunter' && !used('ht').has(c.id)).length;
    const tr = pool.filter(c => c.kind === 'trap' && !used('ht').has(c.id)).length;
    v += HT_POINTS[Math.min(hu, tr)] + (hu !== tr ? 15 : 0);
    return v;
  }
  function keepValue(s, p, card, meldLeft) {
    if (!meldLeft) return 0;
    const P = s.players[p], pool = WW.poolOf(s, p);
    return potential(s, P, pool) - potential(s, P, pool.filter(c => c.id !== card.id));
  }
  function meldStillComing(s) { return WW.cardsLeftToDraw(s) > 0; }

  function choosePlay(s, p) {
    const legal = WW.legalPlays(s, p);
    if (legal.length === 1) return legal[0].id;
    const meldLeft = meldStillComing(s);
    const kv = new Map(legal.map(c => [c.id, keepValue(s, p, c, meldLeft)]));
    const pool = WW.poolOf(s, p);
    let best = null, bestCost = Infinity;
    const consider = (c, cost) => { cost += s.rng() * 0.01; if (cost < bestCost) { bestCost = cost; best = c; } };

    if (!s.trick.length) { // leading
      const real = legal.filter(c => !isWild(c));
      if (!real.length) return legal[0].id;
      if (meldLeft) {
        for (const c of real) consider(c, kv.get(c.id) + (isCounter(c) ? 12 : 0) + (c.house === s.trump ? 20 : 0) + c.rank);
      } else {
        const trumps = real.filter(c => c.house === s.trump);
        for (const c of real) {
          let cost = -c.rank * 4;
          if (c.house === s.trump) cost += trumps.length >= 3 ? -10 : 8;
          if (c.rank < 3) cost += 5;
          consider(c, cost);
        }
      }
      return best.id;
    }
    const wIdx = WW.trickWinnerIndex(s.trick, s.trump);
    const w = s.trick[wIdx].card;
    const trickPts = s.trick.filter(t => isCounter(t.card)).length * 10;
    const last = s.trick.length === s.n - 1;
    for (const c of legal) {
      const k = kv.get(c.id);
      if (isWild(c)) { consider(c, k + 2 + trickPts * 0.6 + (meldLeft ? 0 : 6)); continue; }
      const wins = WW.ledHouse(s.trick) && WW.beats(c, w, s.trump);
      if (wins) {
        // winning is good: captures counters; a higher winner is safer if others still to play
        let cost = k - trickPts * 0.6 - (isCounter(c) ? 6 : 0) + c.rank * (last ? 1.5 : 0.4) + (c.house === s.trump && meldLeft ? 6 : 0);
        if (!last && c.house !== s.trump && s.trick.every(t => isWild(t.card) || t.card.house !== s.trump)) cost -= 2;
        consider(c, cost);
      } else {
        consider(c, k + (isCounter(c) ? 10 : 0) + c.rank * 0.5 + (c.house === s.trump ? 8 : 0));
      }
    }
    return best.id;
  }

  function chooseMelds(s, p) {
    // Lay melds greedily; hold a single when a double is close and plenty of draws remain.
    const laid = [];
    for (let guard = 0; guard < 30; guard++) {
      const opts = WW.meldOptions(s, p);
      if (!opts.length) break;
      const plenty = s.stock.length > s.n * 3;
      const pool = WW.poolOf(s, p);
      let pickOpt = null;
      for (const o of opts) {
        if (plenty && (o.type === 'run' || o.type === 'set') && !o.key.startsWith('run2') && !o.key.startsWith('set2')) {
          const specs = o.type === 'run' ? ANIMALS.map(k => [k, o.house]) : HOUSES.map(h => [o.key.split(':')[1], h]);
          const have = specs.filter(([k, h]) => pool.filter(c => c.kind === k && c.house === h).length >= 2).length;
          if (have >= specs.length - 1) continue; // wait for the double
        }
        if (plenty && o.type === 'ht' && o.key === 'ht1') continue; // pairs are worth far more together
        pickOpt = o; break;
      }
      if (!pickOpt) break;
      WW.layMeld(s, p, pickOpt.key); laid.push(pickOpt);
    }
    return laid;
  }
  function chooseFinal(s, p) {
    const t = s.trumpCard;
    if (!t) return 'top';
    const P = s.players[p], pool = WW.poolOf(s, p);
    const gain = potential(s, P, pool.concat([t])) - potential(s, P, pool);
    return (t.rank >= 2 || gain > 10) ? 'trump' : 'top';
  }
  const api = { choosePlay, chooseMelds, chooseFinal, potential, keepValue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WWAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
