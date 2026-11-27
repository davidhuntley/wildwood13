// verify bots never spend trump voluntarily
const WW=require('../engine.js'),AI=require('../ai.js');
let bad=0,checks=0;
for(let g=0;g<150;g++){const n=2+g%3;const s=WW.newGame({players:Array.from({length:n},(_,i)=>({name:'a'+i})),seed:500+g});
 while(s.phase!=='gameover'){
  if(s.phase==='meld'){AI.chooseMelds(s,s.meldTurn);WW.finishMeld(s,s.meldTurn);}
  else if(s.phase==='play'){const L=WW.legalPlays(s,s.turn);const id=AI.choosePlay(s,s.turn);const c=L.find(x=>x.id===id);
   // a real trump (not a Hunter/Trap of the trump house) counts as spending trump
   const RT=x=>!WW.isWild(x)&&x.house===s.trump;const hasAlt=L.some(x=>!RT(x));checks++;
   if(RT(c)&&hasAlt)bad++;
   if(RT(c)){const low=Math.min(...L.filter(RT).map(x=>x.rank));if(c.rank!==low)bad++;}
   WW.playCard(s,s.turn,id);}
  else if(s.phase==='count')WW.continueAfterCount(s);
  else if(s.phase==='choose')WW.chooseFinal(s,s.chooser,AI.chooseFinal(s,s.chooser));
  else WW.nextHand(s);}}
if(bad) throw new Error('bots spent trump voluntarily: '+bad);
console.log('plays',checks,'voluntary/non-lowest trump plays',bad);
