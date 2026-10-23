'use client';

import {useMemo,useRef,useState} from 'react';
import type {BracketMatch,BracketPlan,BracketResolution,BracketResult} from '@/lib/advancedBracket';
import {tournamentMatchCodes} from '@/lib/tournamentMatchCodes';

type Assignment={mode?:string;map?:string;weapon?:string;at?:string;scoreLimit?:number;bo3Maps?:string[];bo3Weapons?:Array<{category:string;weapon:string}>};
type Props={
 plan:BracketPlan;state:Map<string,BracketResolution>;results:Record<string,BracketResult>;
 assignments:Record<string,Assignment>;selectedKey:string;onSelect:(match:BracketMatch)=>void;
 nameFor:(id:string|null|undefined)=>string;playersFor:(id:string|null|undefined)=>string;
 sourceName:(match:BracketMatch,side:'a'|'b')=>string;readOnly?:boolean;
 visibility?:'winners'|'both';
};
const rounds=(matches:BracketMatch[])=>Array.from(new Set(matches.map(m=>m.round))).sort((a,b)=>a-b);
function dateLabel(at?:string){if(!at)return 'Da programmare';const date=new Date(at);return Number.isNaN(date.getTime())?'Da programmare':date.toLocaleString('it-IT',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});}

/** FIX31H: schematico per turni; niente linee incrociate o schede microscopiche. */
export default function SimpleBracketBoard({plan,state,results,assignments,selectedKey,onSelect,nameFor,playersFor,sourceName,readOnly=false,visibility='both'}:Props){
 const codes=useMemo(()=>tournamentMatchCodes(plan),[plan]);
 const [focused,setFocused]=useState('');
 const matchRefs=useRef<Record<string,HTMLElement|null>>({});
 const winners=plan.matches.filter(m=>m.lane==='W');
 const losers=plan.matches.filter(m=>m.lane==='L');
 const gf=plan.matches.filter(m=>m.lane==='GF');
 const targetLabel=(key:string|null,fallback:string)=>key?(codes[key]||key):fallback;
 const source=(m:BracketMatch,side:'a'|'b',id:string|null)=>id?nameFor(id):m[side].type==='team'?nameFor(m[side].ref):`${m[side].type==='winner'?'Vincente':'Perdente'} ${codes[m[side].ref]||m[side].ref}`;
 const follow=(key:string)=>{const el=matchRefs.current[key];if(!el)return;setFocused(key);el.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'});};
 const card=(m:BracketMatch)=>{
   const match=state.get(m.key);const result=results[m.key];const a=assignments[m.key];
   const aName=source(m,'a',match?.teamA||null),bName=source(m,'b',match?.teamB||null);
   return <article key={m.key} ref={node=>{matchRefs.current[m.key]=node;}} id={`ak31h-match-${m.key}`} className={`ak31h-match ak31h-${m.lane.toLowerCase()} ${selectedKey===m.key||focused===m.key?'ak31h-selected':''}`}>
    <div className="ak31h-match-title"><strong className="ak31h-code">{codes[m.key]||m.key}</strong><span>{m.name}{m.bestOf===3?' · BO3':''}</span><small className={match?.completed?'ak31h-done':'ak31h-pending'}>{match?.completed?'✓ Finita':'Da giocare'}</small></div>
    <div className={`ak31h-team ${match?.winner&&match.winner===match.teamA?'ak31h-win':''} ${match?.completed&&match.winner!==match.teamA?'ak31h-out':''}`}><div><strong title={aName}>{aName}</strong>{match?.teamA&&playersFor(match.teamA)&&<small>{playersFor(match.teamA)}</small>}</div><b>{result?.scoreA??'–'}</b></div>
    <div className={`ak31h-team ${match?.winner&&match.winner===match.teamB?'ak31h-win':''} ${match?.completed&&match.winner!==match.teamB?'ak31h-out':''}`}><div><strong title={bName}>{bName}</strong>{match?.teamB&&playersFor(match.teamB)&&<small>{playersFor(match.teamB)}</small>}</div><b>{result?.scoreB??'–'}</b></div>
    <div className="ak31h-match-details"><span>🕒 {dateLabel(a?.at)}</span><span>🎮 {a?.mode||'Da scegliere'}</span><span>🗺️ {m.bestOf===3&&a?.bo3Maps?.length?a.bo3Maps.join(' / '):a?.map||'Da scegliere'}</span><span>🔫 {m.bestOf===3&&a?.bo3Weapons?.length?a.bo3Weapons.map(w=>w.weapon).join(' / '):a?.weapon||'Da scegliere'}</span><span>🎯 {m.bestOf===3?'Vince chi arriva a 2':a?.scoreLimit||'–'}</span></div>
    <div className="ak31h-routes">
      {m.winnerTo?<button type="button" title={`Vai all'incontro ${targetLabel(m.winnerTo,'')}`} onClick={()=>follow(m.winnerTo!)} className="ak31h-route-win">✓ Vince → {targetLabel(m.winnerTo,'Campione')}</button>:<span className="ak31h-route-win">✓ {m.lane==='GF'?'Campione':'Passa alla finale'}</span>}
      {m.loserTo&&visibility==='both'?<button type="button" onClick={()=>follow(m.loserTo!)} className="ak31h-route-loss">✕ Perde → {targetLabel(m.loserTo,'Eliminata')}</button>:<span className="ak31h-route-loss">✕ {m.loserTo?'Verso Losers':'Eliminata'}</span>}
    </div>
    {!readOnly&&<button type="button" className="ak31h-edit" onClick={()=>onSelect(m)}>✏️ Modifica incontro</button>}
   </article>;
 };
 const section=(matches:BracketMatch[],lane:'W'|'L'|'GF',name:string,explain:string)=>{
   if(!matches.length)return null;
   return <section className={`ak31h-lane ak31h-lane-${lane.toLowerCase()}`} key={lane} aria-label={name}>
     <div className="ak31h-lane-title"><div><h3>{name}</h3><p>{explain}</p></div><span>{matches.length} incontri</span></div>
     <div className="ak31h-columns" tabIndex={0} role="region" aria-label={`${name}: scorri orizzontalmente per i turni`}>
       {rounds(matches).map((round,index)=><section key={round} className="ak31h-round" aria-label={`${name} turno ${index+1}`}>
         <div className="ak31h-round-title"><span>Turno {index+1}</span><span className="ak31h-round-count">{matches.filter(m=>m.round===round).length} incontri</span></div>
         <div className="ak31h-round-matches">{matches.filter(m=>m.round===round).map(card)}</div>
       </section>)}
     </div>
   </section>;
 };
 return <section className="ak31h-board" aria-label="Tabellone eliminazione facile da leggere">
    <div className="ak31h-legend"><span><i className="ak31h-dot-w"/> WINNERS</span>{visibility==='both'&&<span><i className="ak31h-dot-l"/> LOSERS</span>}<span><i className="ak31h-dot-gf"/> GRAND FINAL</span></div>
    <p className="ak31h-help">Leggi da sinistra a destra. Ogni incontro indica dove va la squadra vincente e dove va la perdente. Scorri le colonne per vedere i turni successivi.</p>
    {section(winners,'W','🔵 Girone vincitori (Winners)','Chi vince avanza; chi perde passa ai Losers secondo il regolamento del torneo.')}
    {visibility==='both'&&section(losers,'L','🟠 Girone perdenti (Losers)','Gli incontri di ripescaggio sono separati dai Winners, senza frecce incrociate.')}
    {section(gf,'GF','🏆 Grand Final','Finale al meglio delle 3 partite: vince la prima squadra che arriva a 2 vittorie.')}
 </section>;
}
