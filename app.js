/* Wildwood 13 browser UI */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const HI = WW.HOUSE_INFO;
  const ME = 0;
  const AI_NAMES = ['Fern', 'Bramble', 'Hazel'];
  const SAVE_KEY = 'wildwood13-save-v4'; // v4: meld counted when the deck runs out (older saves use the old scoring)
  let s = null, nPlayers = 3, timer = null;
  const ui = { showTrick: null, newIds: new Set(), flash: '' };

  // ---------- persistence ----------
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(s, (k, v) => k === 'rng' ? undefined : (v instanceof Set ? { __set: [...v] } : v))); } catch (e) {}
  }
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const g = JSON.parse(raw, (k, v) => (v && v.__set) ? new Set(v.__set) : v);
      g.rng = Math.random; return g.phase && g.phase !== 'gameover' ? g : null;
    } catch (e) { return null; }
  }

  // ---------- helpers ----------
  const houseOrder = h => h === s.trump ? -1 : WW.HOUSES.indexOf(h);
  function sortCards(cs) {
    return cs.slice().sort((a, b) => {
      return houseOrder(a.house) - houseOrder(b.house) || b.rank - a.rank || a.kind.localeCompare(b.kind);
    });
  }
  function cardEl(c, cls) {
    const d = document.createElement('div'); d.className = 'card' + (cls ? ' ' + cls : '');
    const im = document.createElement('img'); im.src = WW.cardImg(c); im.alt = WW.cardName(c); im.title = WW.cardName(c); im.draggable = false;
    d.appendChild(im); d.dataset.id = c.id; return d;
  }
  const esc = t => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const pname = p => p === ME ? 'You' : s.players[p].name;
  const trickPts = P => P.won.filter(WW.isCounter).length * 10;
  // Meld this hand: before the count, what the table is worth now; after it, what was counted.
  function meldInfo(i) {
    const P = s.players[i];
    if (s.meldCounted) return { total: P.handMeld, items: P.counted || [], counted: true };
    const v = WW.meldValue(s, i); return { total: v.total, items: v.items, counted: false };
  }
  const NOTE = { broken: "a card was played: won't count", inrun: 'part of the run', norun: 'needs its run' };
  function chipHtml(x) {
    return x.status === 'counts' ? `<span class="mchip">${esc(x.claim.label)} <b>${x.points}</b></span>`
      : `<span class="mchip off" title="${NOTE[x.status]}">${esc(x.claim.label)} <s>${x.claim.points}</s> <i>${NOTE[x.status]}</i></span>`;
  }
  function meldListEl(i) {
    const d = document.createElement('div'); d.className = 'meld-list';
    const mi = meldInfo(i); if (!mi.items.length) return d;
    d.innerHTML = mi.items.map(chipHtml).join('') + `<span class="mchip total">= ${mi.total}${mi.counted ? ' counted' : ' at the count'}</span>`;
    return d;
  }
  const SET_SHORT = { fox: 'Foxes', doe: 'Does', stag: 'Stags', wolf: 'Wolves', bear: 'Bears' };
  function meldShort(m) {
    const k = m.key || '';
    if (m.type === 'run') return k.startsWith('run2') ? 'Dbl run' : 'Run';
    if (m.type === 'rabbit') return 'Run+';
    if (m.type === 'set') return (k.startsWith('set2') ? '2x ' : '') + SET_SHORT[k.split(':')[1]];
    if (m.type === 'pair') return 'Doe&Stag';
    return 'H&T';
  }
  // Which laid melds each table card belongs to (a card can be in several kinds of meld).
  function tagsFor(P, id) { return P.claimed.filter(m => m.ids.includes(id)).map(meldShort); }
  // Opponent view: each meld with its cards; cards since played into a trick are faded.
  function meldGroupsEl(i) {
    const P = s.players[i];
    const wrap = document.createElement('div'); wrap.className = 'mgroups';
    const mi = meldInfo(i);
    if (!mi.items.length) return wrap;
    if (mi.counted) { wrap.appendChild(meldListEl(i)); return wrap; } // cards are back in hand
    const onTable = new Set(P.table.map(c => c.id));
    for (const x of mi.items) {
      const m = x.claim;
      const g = document.createElement('div'); g.className = 'mgroup' + (x.status === 'counts' ? '' : ' off');
      g.innerHTML = x.status === 'counts' ? `<div class="mhead">${esc(m.label)} <b>${x.points}</b></div>` : `<div class="mhead">${esc(m.label)} <s>${m.points}</s> <i>${NOTE[x.status]}</i></div>`;
      const cs = document.createElement('div'); cs.className = 'cards';
      for (const c of (m.cards || [])) {
        const gone = !onTable.has(c.id);
        const el = cardEl(c, 'xs' + (gone ? ' gone' : ''));
        if (gone) el.title = WW.cardName(c) + " (played in a trick, so this meld won't count)";
        cs.appendChild(el);
      }
      g.appendChild(cs); wrap.appendChild(g);
    }
    const t = document.createElement('div'); t.className = 'mtotal'; t.textContent = `Meld on the table = ${mi.total}`; wrap.appendChild(t);
    return wrap;
  }

  // ---------- modal ----------
  function openModal(html, onReady) {
    $('sheet').innerHTML = html; $('modal').hidden = false;
    $('sheet').querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
    if (onReady) onReady($('sheet'));
  }
  function closeModal() { $('modal').hidden = true; $('sheet').innerHTML = ''; if (s) render(); }
  function openRules() { openModal($('rulesTpl').innerHTML); }
  document.addEventListener('click', e => { const o = e.target.closest('[data-open="rules"]'); if (o) openRules(); });

  // ---------- render ----------
  function render() {
    if (!s) return;
    const active = s.phase === 'play' ? s.turn : s.phase === 'meld' ? s.meldTurn : s.phase === 'choose' ? s.chooser : null;
    // scores
    $('scores').innerHTML = s.players.map((P, i) => `<div class="score ${i === active ? 'turn' : ''}">${esc(i === ME ? 'You' : P.name)}${(s.phase === 'play' || s.phase === 'meld') && i === s.leader ? ' <span title="Leads this trick" style="color:var(--gold)">&#9733;</span>' : ''} <b>${P.score.toLocaleString()}</b>${!s.meldCounted && (s.phase === 'play' || s.phase === 'meld' || s.phase === 'choose') && meldInfo(i).total ? ` <span class="ml" style="opacity:.7">(+${meldInfo(i).total} on table)</span>` : ''}</div>`).join('');
    // opponents
    const opp = $('opponents'); opp.innerHTML = '';
    for (let i = 1; i < s.n; i++) {
      const P = s.players[i];
      const d = document.createElement('div'); d.className = 'opp' + (i === active ? ' turn' : '');
      d.innerHTML = `<div class="opp-head"><b>${esc(P.name)}${i === s.dealer ? ' <span class="cnt">(dealer)</span>' : ''}</b><span class="cnt">${P.hand.length} in hand · ${s.meldCounted ? 'meld counted' : 'meld on table'} ${meldInfo(i).total} · trick pts ${trickPts(P)}</span></div>`;
      const backs = document.createElement('div'); backs.className = 'backs';
      for (let k = 0; k < P.hand.length; k++) { const im = document.createElement('img'); im.src = 'img/card_back.webp'; im.alt = ''; backs.appendChild(im); }
      d.appendChild(backs);
      d.appendChild(meldGroupsEl(i));
      opp.appendChild(d);
    }
    // deck + trump
    const left = s.stock.length;
    $('deckStack').querySelector('.deck-back').style.visibility = left ? 'visible' : 'hidden';
    $('deckCount').textContent = left ? left : '';
    const ti = $('trumpImg');
    if (s.trumpCard) { ti.src = WW.cardImg(s.trumpCard); ti.style.visibility = 'visible'; ti.title = WW.cardName(s.trumpCard); } else ti.style.visibility = 'hidden';
    $('trumpLabel').innerHTML = `Trump: ${HI[s.trump].icon} <b>${HI[s.trump].name}</b>`;
    // trick
    const tr = $('trick'); tr.innerHTML = '';
    const shown = ui.showTrick ? ui.showTrick.cards : s.trick;
    const win = ui.showTrick ? ui.showTrick.cards.findIndex(t => t.p === ui.showTrick.winner) : -1;
    shown.forEach((t, i) => {
      const w = document.createElement('div'); w.className = 'played' + (i === win ? ' win' : '') + (!ui.showTrick && i === shown.length - 1 && shown.length !== ui.lastLen ? ' fresh' : '');
      w.appendChild(cardEl(t.card)); const l = document.createElement('div'); l.textContent = pname(t.p); w.appendChild(l); tr.appendChild(w);
    });
    ui.lastLen = ui.showTrick ? -1 : shown.length;
    if (!shown.length) tr.innerHTML = `<div style="opacity:.45;font-style:italic;font-size:14px">${s.phase === 'play' ? pname(s.turn) + (s.turn === ME ? ' lead' : ' leads') : ''}</div>`;
    // me
    const P = s.players[ME];
    $('meName').innerHTML = `<b>${esc(P.name)}</b>${s.dealer === ME ? ' (dealer)' : ''}`;
    $('meMeld').textContent = s.meldCounted ? `Meld counted: ${P.handMeld} · Trick pts: ${trickPts(P)}` : `Meld on table: ${meldInfo(ME).total} (counts when the deck runs out) · Trick pts: ${trickPts(P)}`;
    const ml = $('myMelds'); ml.innerHTML = ''; ml.appendChild(meldListEl(ME));
    const myTurn = s.phase === 'play' && s.turn === ME && !ui.showTrick;
    const legal = myTurn ? new Set(WW.legalPlays(s, ME).map(c => c.id)) : new Set();
    const hand = $('myHand'), tab = $('myTable'); hand.innerHTML = ''; tab.innerHTML = '';
    hand.classList.toggle('myturn', myTurn); tab.classList.toggle('myturn', myTurn);
    for (const c of sortCards(P.hand)) hand.appendChild(cardEl(c, (legal.has(c.id) ? 'legal ' : '') + (ui.newIds.has(c.id) ? 'new' : '')));
    for (const c of sortCards(P.table)) { const el = cardEl(c, 'sm' + (legal.has(c.id) ? ' legal' : '')); const tg = document.createElement('div'); tg.className = 'tag'; tg.textContent = tagsFor(P, c.id).join(' · '); el.appendChild(tg); tab.appendChild(el); }
    tab.parentElement.querySelector('.row-label').style.display = P.table.length ? '' : 'none';
    const meldTurn = s.phase === 'meld' && s.meldTurn === ME;
    const nOpts = !ui.showTrick && WW.canMeld(s, ME) ? WW.meldOptions(s, ME).length : 0;
    const finalMine = s.phase === 'meld' && s.meldTurn === ME && s.finalMeld && !ui.showTrick;
    $('meldBtn').hidden = !nOpts && !finalMine; $('meldBtn').textContent = nOpts ? `Meld (${nOpts})` : 'Meld';
    // Whenever the game is waiting on you behind a closed pop-up, show a button that moves it forward.
    const act = pendingAction();
    $('actBtn').hidden = !act || !$('modal').hidden; $('actBtn').textContent = act ? act.label : '';
    // status
    let st = ui.flash;
    if (!st) {
      if (ui.showTrick) st = `<b>${pname(ui.showTrick.winner)}</b> ${ui.showTrick.winner === ME ? 'win the trick and lead' : 'wins the trick and leads'} next`;
      else if (myTurn) {
        const led = WW.ledHouse(s.trick);
        st = s.trick.length ? `Your turn${led ? ` · ${HI[led].icon} ${HI[led].name} was led` : ''}. Gold cards are legal.` : (s.lastTrick ? 'You won the last trick, so you lead. Play any card.' : 'Your lead. Play any card.');
        if (nOpts) st += ' Tap <b>Meld</b> first if you want to lay meld.';
      } else if (meldTurn) st = nOpts ? 'Last chance to meld: tap <b>Meld</b> to lay more, or <b>Done, count meld</b> to go on.' : 'Tap <b>Done, count meld</b> to go on.';
      else if (s.phase === 'count') st = 'The deck is gone. Tap <b>Meld count</b> to see the scores and play out the hand.';
      else if (s.phase === 'choose' && s.chooser === ME) st = 'Last deal: tap <b>Choose last card</b>.';
      else if (s.phase === 'handover' || s.phase === 'gameover') st = 'Hand over. Tap <b>Hand scores</b>.';
      else if (s.phase === 'play') st = s.trick.length ? `${pname(s.turn)} is thinking...` : `<b>${pname(s.turn)}</b> won the last trick and leads...`;
      else if (s.phase === 'meld') st = `${pname(s.meldTurn)} is checking for meld... (<b>${pname(s.leader)}</b> ${s.leader === ME ? 'lead' : 'leads'} next)`;
      else if (s.phase === 'choose') st = s.chooser === ME ? 'Last deal: pick the top card or the trump card.' : `${pname(s.chooser)} is choosing the last card...`;
    }
    $('status').innerHTML = st;
  }

  // ---------- flow ----------
  function pendingAction() {
    if (!s || ui.showTrick) return null;
    if (s.phase === 'meld' && s.meldTurn === ME && s.finalMeld) return { label: 'Done, count meld', run: () => { WW.finishMeld(s, ME); advance(); } };
    if (s.phase === 'count') return { label: 'Meld count', run: showCount };
    if (s.phase === 'choose' && s.chooser === ME) return { label: 'Choose last card', run: openChoose };
    if (s.phase === 'handover' || s.phase === 'gameover') return { label: 'Hand scores', run: showHandSummary };
    return null;
  }
  function later(fn, ms) { clearTimeout(timer); timer = setTimeout(fn, ms); } // callers pass 1.5× the old pauses
  function advance() {
    save(); render();
    if (!s || ui.showTrick) return;
    if (s.phase === 'meld') {
      if (s.meldTurn === ME) {
        // No pop-up: your window stays open (Meld button) until you play. Only the final window asks.
        if (!s.finalMeld || !WW.meldOptions(s, ME).length) { WW.finishMeld(s, ME); return advance(); }
        return openMeldPicker();
      }
      return later(() => {
        const p = s.meldTurn, laid = WWAI.chooseMelds(s, p);
        WW.finishMeld(s, p);
        if (laid.length) {
          ui.flash = `<b>${esc(s.players[p].name)}</b> melds ${laid.map(o => esc(o.label) + ' (' + o.points + ')').join(', ')}`;
          save(); render(); later(() => { ui.flash = ''; advance(); }, 2550);
        } else advance();
      }, 375);
    }
    if (s.phase === 'play') {
      if (s.turn === ME) return; // wait for click
      return later(() => doPlay(s.turn, WWAI.choosePlay(s, s.turn)), 975);
    }
    if (s.phase === 'choose') {
      if (s.chooser === ME) return openChoose();
      return later(() => doChoose(s.chooser, WWAI.chooseFinal(s, s.chooser)), 1350);
    }
    if (s.phase === 'count') return showCount();
    if (s.phase === 'handover' || s.phase === 'gameover') return showHandSummary();
  }
  function showCount() {
    const rows = s.players.map((P, i) => `<tr><td>${esc(i === ME ? 'You' : P.name)}</td><td>${(P.counted || []).map(chipHtml).join(' ') || '<span style="opacity:.6">no meld</span>'}</td><td><b>${P.handMeld}</b></td></tr>`).join('');
    openModal(`<h2>Meld count</h2><p style="font-size:14px;opacity:.85;margin:0 0 8px">The deck is gone. Meld still on the table counts and is added to the scores. Everyone picks up their table cards and plays out the hand.</p>
      <table class="pts count">${rows}</table><div class="btnrow"><button class="primary" id="cGo">Pick up and play</button></div>`, sh => {
      sh.querySelector('#cGo').onclick = () => { closeModal(); WW.continueAfterCount(s); advance(); };
    });
  }
  function doPlay(p, id) {
    const before = new Set(s.players[ME].hand.map(c => c.id));
    const trickCards = s.trick.slice();
    const card = WW.poolOf(s, p).find(c => c.id === id);
    const r = WW.playCard(s, p, id);
    if (p === ME) ui.newIds.clear();
    if (r.done) {
      ui.showTrick = { cards: trickCards.concat([{ p, card }]), winner: r.winner };
      ui.newIds = new Set(s.players[ME].hand.filter(c => !before.has(c.id) && c.id !== id).map(c => c.id));
      save(); render();
      later(() => { ui.showTrick = null; advance(); }, 2100);
    } else advance();
  }
  function doChoose(p, choice) {
    const before = new Set(s.players[ME].hand.map(c => c.id));
    WW.chooseFinal(s, p, choice);
    ui.newIds = new Set(s.players[ME].hand.filter(c => !before.has(c.id)).map(c => c.id));
    ui.flash = `${p === ME ? 'You take' : esc(s.players[p].name) + ' takes'} the ${choice === 'trump' ? 'trump card' : 'top card'}.`;
    render(); later(() => { ui.flash = ''; advance(); }, 1800);
  }

  // human input
  function onCardClick(e) {
    const el = e.target.closest('.card.legal'); if (!el) return;
    if (!(s.phase === 'play' && s.turn === ME) || ui.showTrick) return;
    doPlay(ME, +el.dataset.id);
  }
  $('myHand').addEventListener('click', onCardClick);
  $('myTable').addEventListener('click', onCardClick);
  $('meldBtn').onclick = openMeldPicker;
  $('actBtn').onclick = () => { const a = pendingAction(); if (a) a.run(); };

  function openMeldPicker() {
    if (!WW.canMeld(s, ME)) return;
    clearTimeout(timer); // pause the bots while you choose
    const opts = WW.meldOptions(s, ME);
    const P = s.players[ME];
    const final = s.phase === 'meld' && s.finalMeld;
    const html = `<h2>${final ? 'Last chance to meld' : 'Lay down meld'}</h2>
      <p style="margin:0 0 10px;font-size:14px;opacity:.85">Meld on your table: <b>${meldInfo(ME).total}</b>. ${final ? 'The deck is gone: after this, all meld on the table is counted.' : "Laid cards stay on the table, locked: you can't pick them up or play them into tricks until everyone picks up after the last deal."}${P.claimed.length ? '<br><span class="claimed">Already laid: ' + P.claimed.map(m => esc(m.label)).join(' · ') + '</span>' : ''}</p>
      <div id="meldList">${opts.length ? '' : '<p>No more melds available.</p>'}</div>
      <div class="btnrow"><button class="ghost" id="mClose">${final ? 'Look at my cards first' : 'Look at my cards'}</button>${opts.length ? '<button class="ghost" id="mAll">Lay all best</button>' : ''}<button class="primary" id="mDone">${final ? 'Done, count meld' : 'Done'}</button></div>`;
    openModal(html, sh => {
      const list = sh.querySelector('#meldList');
      opts.forEach(o => {
        const row = document.createElement('div'); row.className = 'meld-opt';
        row.innerHTML = `<div class="info"><div>${esc(o.label)}</div><div class="pts">${o.points}</div></div>`;
        const cs = document.createElement('div'); cs.className = 'cards'; o.cards.forEach(c => cs.appendChild(cardEl(c, P.table.some(t => t.id === c.id) ? '' : 'new'))); row.appendChild(cs);
        const b = document.createElement('button'); b.className = 'primary'; b.textContent = 'Lay'; b.onclick = () => { WW.layMeld(s, ME, o.key); save(); render(); openMeldPicker(); };
        row.appendChild(b); list.appendChild(row);
      });
      sh.querySelector('#mClose').onclick = () => { closeModal(); if (!(s.phase === 'meld' && s.meldTurn === ME)) advance(); };
      const all = sh.querySelector('#mAll');
      if (all) all.onclick = () => { for (let g = 0; g < 30; g++) { const o = WW.meldOptions(s, ME)[0]; if (!o) break; WW.layMeld(s, ME, o.key); } save(); render(); openMeldPicker(); };
      sh.querySelector('#mDone').onclick = () => { closeModal(); if (s.phase === 'meld' && s.meldTurn === ME) WW.finishMeld(s, ME); advance(); };
    });
  }
  function openChoose() {
    const html = `<h2>Last deal</h2><p style="font-size:14px">You won the trick, so you choose: the top card of the deck (unknown) or the face-up trump card.</p>
      <div class="choice"><button id="cTop"><div class="card"><img src="img/card_back.webp" alt=""></div>Top card</button>
      <button id="cTrump"></button></div>`;
    openModal(html, sh => {
      const b = sh.querySelector('#cTrump'); b.appendChild(cardEl(s.trumpCard)); b.appendChild(document.createTextNode('Trump card'));
      sh.querySelector('#cTop').onclick = () => { closeModal(); doChoose(ME, 'top'); };
      b.onclick = () => { closeModal(); doChoose(ME, 'trump'); };
    });
  }
  function showHandSummary() {
    const last = s.history[s.history.length - 1];
    const over = s.phase === 'gameover';
    const rows = last.rows.map((r, i) => `<tr><td>${esc(i === ME ? 'You' : r.name)}</td><td>${r.meld}</td><td>${r.tricks}${r.last ? ' <span style="opacity:.7;font-size:12px">(incl. last trick +' + r.last + ')</span>' : ''}</td><td><b>${r.total.toLocaleString()}</b></td></tr>`).join('');
    const html = `<h2>${over ? (s.winner === ME ? 'You win!' : esc(s.players[s.winner].name) + ' wins!') : 'Hand ' + last.hand + ' scores'}</h2>
      <table class="pts"><tr style="opacity:.7"><td>Player</td><td>Meld</td><td>Tricks</td><td>Total</td></tr>${rows}</table>
      <p style="font-size:13px;opacity:.75">First to ${WW.WIN_SCORE.toLocaleString()} wins.</p>
      <div class="btnrow">${over ? '<button class="primary" id="hNew">New game</button>' : '<button class="primary" id="hNext">Deal next hand</button>'}</div>`;
    openModal(html, sh => {
      const n = sh.querySelector('#hNext'); if (n) n.onclick = () => { closeModal(); ui.newIds.clear(); WW.nextHand(s); advance(); };
      const g = sh.querySelector('#hNew'); if (g) g.onclick = () => { closeModal(); localStorage.removeItem(SAVE_KEY); showSetup(); };
    });
  }
  $('logBtn').onclick = () => openModal(`<h2>Game log</h2><div class="loglist">${s.log.slice().reverse().map(l => '<div>' + esc(l) + '</div>').join('')}</div><div class="btnrow"><button class="primary" data-close>Close</button></div>`);
  $('menuBtn').onclick = () => {
    const hist = s.history.map(h => `<tr><td>Hand ${h.hand}</td>${h.rows.map(r => `<td>${r.total.toLocaleString()}</td>`).join('')}</tr>`).join('');
    openModal(`<h2>Menu</h2>
      ${hist ? `<h3>Score history</h3><table class="pts"><tr style="opacity:.7"><td></td>${s.players.map((P, i) => `<td>${esc(i === ME ? 'You' : P.name)}</td>`).join('')}</tr>${hist}</table>` : ''}
      <div class="btnrow"><button class="ghost" id="mnNew">Quit to new game</button><button class="primary" data-close>Back to game</button></div>`, sh => {
      sh.querySelector('#mnNew').onclick = () => { if (confirm('Quit this game and start over?')) { clearTimeout(timer); localStorage.removeItem(SAVE_KEY); closeModal(); showSetup(); } };
    });
  };

  // ---------- setup ----------
  function showSetup() {
    s = null; $('game').hidden = true; $('setup').hidden = false;
    $('resumeBtn').hidden = !load();
  }
  $('countSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    nPlayers = +b.dataset.n; $('countSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  });
  function startGame(g) {
    s = g; ui.showTrick = null; ui.flash = ''; ui.newIds = new Set();
    $('setup').hidden = true; $('game').hidden = false; advance();
  }
  $('startBtn').onclick = () => {
    const name = ($('nameInput').value || 'You').trim().slice(0, 14) || 'You';
    const players = [{ name, human: true }].concat(AI_NAMES.slice(0, nPlayers - 1).map(n => ({ name: n })));
    const seed = new URLSearchParams(location.search).get('seed');
    startGame(WW.newGame({ players, seed: seed != null ? +seed : null }));
  };
  $('resumeBtn').onclick = () => { const g = load(); if (g) startGame(g); };
  $('modal').addEventListener('click', e => { if (e.target === $('modal') && !$('sheet').querySelector('#mDone,#cTop,#hNext,#hNew,#cGo')) closeModal(); });
  showSetup();
  window.__ww = () => s; // for testing
})();
