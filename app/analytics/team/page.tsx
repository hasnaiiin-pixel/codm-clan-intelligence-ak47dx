'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useCodmAuth } from '@/lib/authRoles';
import type { Match, Player } from '@/lib/types';

type Team = {id:string;clan_id:string;code:'DOOMSDEY'|'NIGHTMARE'|'PHOBIA'};
type Member = {team_id:string;player_id:string;is_reserve:boolean;joined_at:string;left_at:string|null};
type Assignment = {match_id:string;team_id:string;encounter_type:'scrim'|'amichevole';team_side:'ALLY'|'ENEMY';result:'WIN'|'LOSE'|'DRAW';external_clan_id:string|null;external_roster_id:string|null};
type Opponent = {id:string;name:string};
type Season = {id:string;name:string};
type OppRoster = {id:string;external_clan_id:string;name:string};
type Board = {match_id:string;team_side:'ALLY'|'ENEMY';player_id:string|null;nickname_resolved:string|null;nickname_raw:string|null;kills:number|null;deaths:number|null;assists:number|null;objective_time_seconds:number|null;mvp_type:string|null};
type Filtered = {a:Assignment;m:Match;team:Team};
const TEAM_LABELS:Record<string,string>={DOOMSDEY:'Doomsdey',NIGHTMARE:'Nightmare',PHOBIA:'Phobia'};
const RESULT_LABELS:Record<string,string>={WIN:'Vinta',LOSE:'Persa',DRAW:'Pareggiata'};
function dateOnly(v:string){return String(v||'').slice(0,10)}
function humanDate(v:string){const s=dateOnly(v);if(!s)return '-';const [y,m,d]=s.split('-');return `${d}/${m}/${y}`;}
function countDistinct(items:string[]){return new Set(items).size;}
function csvCell(value:string|number){return '"'+String(value).replace(/"/g,'""')+'"';}
function downloadCsv(rows:string[][]){const body='\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n');const blob=new Blob([body],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download='AK47DX_FIX31J_STATISTICHE_TEAM.csv';anchor.click();URL.revokeObjectURL(url);}

export default function TeamStatisticsPage(){
 const auth=useCodmAuth();
 const [teams,setTeams]=useState<Team[]>([]);
 const [members,setMembers]=useState<Member[]>([]);
 const [players,setPlayers]=useState<Player[]>([]);
 const [matches,setMatches]=useState<Match[]>([]);
 const [assignments,setAssignments]=useState<Assignment[]>([]);
 const [board,setBoard]=useState<Board[]>([]);
 const [opponents,setOpponents]=useState<Opponent[]>([]);
 const [seasons,setSeasons]=useState<Season[]>([]);
 const [opRosters,setOpRosters]=useState<OppRoster[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [teamFilter,setTeamFilter]=useState('ALL');
 const [typeFilter,setTypeFilter]=useState('ALL');
 const [modeFilter,setModeFilter]=useState('ALL');
 const [mapFilter,setMapFilter]=useState('ALL');
 const [resultFilter,setResultFilter]=useState('ALL');
 const [opponentFilter,setOpponentFilter]=useState('ALL');
 const [rosterFilter,setRosterFilter]=useState('ALL');
 const [playerFilter,setPlayerFilter]=useState('ALL');
 const [seasonFilter,setSeasonFilter]=useState('ALL');
 const [from,setFrom]=useState('');
 const [to,setTo]=useState('');
 const [sortDesc,setSortDesc]=useState(true);
 const [memberChoices,setMemberChoices]=useState<Record<string,string>>({});
 const [linkMatch,setLinkMatch]=useState('');
 const [linkTeam,setLinkTeam]=useState('');
 const [linkType,setLinkType]=useState<'scrim'|'amichevole'>('scrim');
 const [linkSide,setLinkSide]=useState<'ALLY'|'ENEMY'>('ALLY');
 const [linkResult,setLinkResult]=useState<'WIN'|'LOSE'|'DRAW'>('WIN');
 const [linkOpponent,setLinkOpponent]=useState('');
 const [linkRoster,setLinkRoster]=useState('');
 const [matchQuery,setMatchQuery]=useState('');

 const fetchPages=useCallback(async(table:'matches'|'ak_internal_match_teams',clanId:string)=>{
   const rows:any[]=[];
   for(let p=0;p<20;p++){
     let q=supabase.from(table).select('*').range(p*1000,p*1000+999);
     if(table==='matches')q=q.eq('clan_id',clanId).order('match_date',{ascending:false}).order('id');
     else q=q.order('match_id').order('team_id');
     const {data,error}=await q;
     if(error)throw new Error(error.message);
     rows.push(...(data||[]));
     if((data||[]).length<1000)break;
   }
   return rows;
 },[]);
 const load=useCallback(async()=>{
   if(!auth.clanId)return;
   setLoading(true);
   try{
     const [t,p,ms,a,o,or,sn]=await Promise.all([
       supabase.from('ak_internal_teams').select('*').eq('clan_id',auth.clanId).order('code'),
       supabase.from('players').select('*').eq('clan_id',auth.clanId).order('nickname'),
       fetchPages('matches',auth.clanId),
       fetchPages('ak_internal_match_teams',auth.clanId),
       supabase.from('ak_ext_clans').select('id,name').eq('clan_id',auth.clanId).eq('archived',false),
       supabase.from('ak_ext_rosters').select('id,name,external_clan_id').eq('archived',false),
       supabase.from('codm_seasons').select('id,name').order('name'),
     ]);
     if(t.error||p.error)throw new Error(t.error?.message||p.error?.message||'Caricamento non riuscito');
     const teamRows=(t.data||[]) as Team[];
     const matchIdsForClan=new Set((ms as Match[]).map(x=>x.id));
     const safeAssignments=(a as Assignment[]).filter(x=>matchIdsForClan.has(x.match_id) && teamRows.some(t=>t.id===x.team_id));
     setTeams(teamRows);setPlayers((p.data||[]) as Player[]);setMatches(ms as Match[]);setAssignments(safeAssignments);
     setOpponents((o.data||[]) as Opponent[]);setOpRosters((or.data||[]) as OppRoster[]);setSeasons((sn.data||[]) as Season[]);
     setLinkTeam(v=>v||teamRows[0]?.id||'');
     const ids=teamRows.map(x=>x.id);
     if(ids.length){const mm=await supabase.from('ak_internal_team_players').select('*').in('team_id',ids);if(mm.error)throw new Error(mm.error.message);setMembers((mm.data||[]) as Member[]);}else setMembers([]);
     // Carica i dati scoreboard soltanto per partite classificate, senza modificare le identità OCR.
     const matchIds=Array.from(new Set(safeAssignments.map(x=>x.match_id)));
     const boardRows:Board[]=[];
     for(let i=0;i<matchIds.length;i+=100){const res=await supabase.from('match_scoreboard_rows').select('match_id,team_side,player_id,nickname_resolved,nickname_raw,kills,deaths,assists,objective_time_seconds,mvp_type').in('match_id',matchIds.slice(i,i+100));if(res.error)throw new Error(res.error.message);boardRows.push(...(res.data||[]) as Board[]);}
     setBoard(boardRows);
   }catch(e){setMessage(`${e instanceof Error?e.message:'Errore caricamento'}. Controlla la migrazione SQL FIX31J.`);}
   finally{setLoading(false);}
 },[auth.clanId,fetchPages]);
 useEffect(()=>{if(auth.clanId)void load();},[auth.clanId,load]);
 const canWrite=auth.canWrite;
 const byMatch=useMemo(()=>new Map(matches.map(m=>[m.id,m])),[matches]);
 const byTeam=useMemo(()=>new Map(teams.map(t=>[t.id,t])),[teams]);
 const associated=useMemo(()=>assignments.map(a=>({a,m:byMatch.get(a.match_id),team:byTeam.get(a.team_id)})).filter((v):v is Filtered=>Boolean(v.m&&v.team)),[assignments,byMatch,byTeam]);
 const boardBySide=useMemo(()=>{
   const index=new Map<string,Board[]>();
   for(const row of board){const key=`${row.match_id}:${row.team_side}`;const rows=index.get(key)||[];rows.push(row);index.set(key,rows);}
   return index;
 },[board]);
 const playerSides=useMemo(()=>new Set(board.filter(row=>row.player_id===playerFilter).map(row=>`${row.match_id}:${row.team_side}`)),[board,playerFilter]);
 const modes=useMemo(()=>Array.from(new Set(associated.map(x=>x.m.mode))).sort(),[associated]);
 const maps=useMemo(()=>Array.from(new Set(associated.map(x=>x.m.map_name||'Senza mappa'))).sort(),[associated]);
 const filtered=useMemo(()=>associated.filter(({a,m})=>
   (teamFilter==='ALL'||a.team_id===teamFilter)&&(typeFilter==='ALL'||a.encounter_type===typeFilter)&&
   (modeFilter==='ALL'||m.mode===modeFilter)&&(mapFilter==='ALL'||(m.map_name||'Senza mappa')===mapFilter)&&
   (resultFilter==='ALL'||a.result===resultFilter)&&(opponentFilter==='ALL'||a.external_clan_id===opponentFilter)&&
   (rosterFilter==='ALL'||a.external_roster_id===rosterFilter)&&(seasonFilter==='ALL'||(m.season_id||'')===seasonFilter)&&
   (playerFilter==='ALL'||playerSides.has(`${m.id}:${a.team_side}`))&&
   (!from||dateOnly(m.match_date)>=from)&&(!to||dateOnly(m.match_date)<=to)
 ).sort((x,y)=>sortDesc?y.m.match_date.localeCompare(x.m.match_date):x.m.match_date.localeCompare(y.m.match_date)),[associated,teamFilter,typeFilter,modeFilter,mapFilter,resultFilter,opponentFilter,rosterFilter,playerFilter,seasonFilter,playerSides,from,to,sortDesc]);
 const summary=useMemo(()=>{
   const uniqueMatches=countDistinct(filtered.map(x=>x.m.id));
   const wins=filtered.filter(x=>x.a.result==='WIN').length;
   const losses=filtered.filter(x=>x.a.result==='LOSE').length;
   const draws=filtered.filter(x=>x.a.result==='DRAW').length;
   return {uniqueMatches,participations:filtered.length,wins,losses,draws,wr:filtered.length?Math.round(wins/filtered.length*100):0};
 },[filtered]);
 const teamStats=useMemo(()=>teams.map(team=>{
   const subset=filtered.filter(x=>x.team.id===team.id);
   const filteredBoard=subset.flatMap(x=>boardBySide.get(`${x.m.id}:${x.a.team_side}`)||[]);
   const stat=(key:'kills'|'deaths'|'assists'|'objective_time_seconds')=>filteredBoard.reduce((sum,r)=>sum+Math.max(0,Number(r[key])||0),0);
   const wins=subset.filter(x=>x.a.result==='WIN').length;
   return {team,played:subset.length,wins,losses:subset.filter(x=>x.a.result==='LOSE').length,draws:subset.filter(x=>x.a.result==='DRAW').length,wr:subset.length?Math.round(wins/subset.length*100):0,kills:stat('kills'),deaths:stat('deaths'),assists:stat('assists'),objective:stat('objective_time_seconds'),mvp:filteredBoard.filter(x=>Boolean(x.mvp_type)&&x.mvp_type?.toUpperCase().includes('MVP')).length};
 }),[teams,filtered,boardBySide]);
 const playerRank=useMemo(()=>{
   const record=new Map<string,{key:string;name:string;kills:number;deaths:number;assists:number;mvp:number;matches:Set<string>}>();
   const seenSides=new Set<string>();
   for(const x of filtered){
     const sideKey=`${x.m.id}:${x.a.team_side}`;if(seenSides.has(sideKey))continue;seenSides.add(sideKey);
     for(const row of boardBySide.get(`${x.m.id}:${x.a.team_side}`)||[]){
       const identity=players.find(p=>p.id===row.player_id);
       const name=identity?.nickname||row.nickname_resolved||row.nickname_raw||'Sconosciuto';
       const key=row.player_id?`id:${row.player_id}`:`ocr:${name.trim().toLowerCase()}`;
       const entry=record.get(key)||{key,name,kills:0,deaths:0,assists:0,mvp:0,matches:new Set<string>()};
       entry.kills+=Number(row.kills)||0;entry.deaths+=Number(row.deaths)||0;entry.assists+=Number(row.assists)||0;
       if(row.mvp_type?.toUpperCase().includes('MVP'))entry.mvp++;
       entry.matches.add(x.m.id);record.set(key,entry);
     }
   }
   return Array.from(record.values()).sort((a,b)=>b.kills-a.kills).slice(0,25);
 },[filtered,boardBySide,players]);
 const potentialMatches=useMemo(()=>matches.filter(m=>{
   const needle=matchQuery.toLowerCase();return !needle||`${m.mode} ${m.map_name} ${m.opponent} ${m.match_date}`.toLowerCase().includes(needle);
 }).slice(0,200),[matches,matchQuery]);
 const unassignedCount=matches.filter(m=>!assignments.some(a=>a.match_id===m.id)).length;

 async function run(action:()=>Promise<void>){if(busy||!canWrite)return;setBusy(true);setMessage('');try{await action();await load();setMessage('Salvato correttamente.');}catch(e){setMessage(e instanceof Error?e.message:'Operazione non riuscita');}finally{setBusy(false);}}
 function check(r:{error?:{message:string}|null}){if(r.error)throw new Error(r.error.message);}
 function switchMatch(id:string){setLinkMatch(id);const m=byMatch.get(id);if(m){setLinkResult(linkSide==='ALLY'?m.result:m.result==='WIN'?'LOSE':m.result==='LOSE'?'WIN':'DRAW');}}
 async function saveAssignment(){
   if(!linkMatch||!linkTeam)return;
   await run(async()=>{
     const sameMatch=assignments.filter(x=>x.match_id===linkMatch&&x.team_id!==linkTeam);
     if(sameMatch.length>=2)throw new Error('Massimo due team interni per partita.');
     check(await supabase.from('ak_internal_match_teams').upsert({match_id:linkMatch,team_id:linkTeam,encounter_type:linkType,team_side:linkSide,result:linkResult,external_clan_id:linkOpponent||null,external_roster_id:linkRoster||null},{onConflict:'match_id,team_id'}));
   });
 }
 function resultDefault(side:'ALLY'|'ENEMY'){
   const match=byMatch.get(linkMatch);if(!match)return;
   setLinkResult(side==='ALLY'?match.result:match.result==='WIN'?'LOSE':match.result==='LOSE'?'WIN':'DRAW');
 }
 function deleteAssignment(a:Assignment){if(!window.confirm('Rimuovere l\'associazione del team a questa partita? La partita e le statistiche originali resteranno inalterate.'))return;void run(async()=>check(await supabase.from('ak_internal_match_teams').delete().eq('match_id',a.match_id).eq('team_id',a.team_id)));}
 function removeMember(m:Member){if(!window.confirm('Rimuovere il giocatore dal roster attuale? Le partite attribuite al team non cambiano.'))return;void run(async()=>check(await supabase.from('ak_internal_team_players').update({left_at:new Date().toISOString()}).eq('team_id',m.team_id).eq('player_id',m.player_id)));}
 function exportData(){downloadCsv([['team','tipo','data','modalita','mappa','avversario','esito','squadra'],...filtered.map(({a,m,team})=>[TEAM_LABELS[team.code],a.encounter_type,dateOnly(m.match_date),m.mode,m.map_name||'',m.opponent||'',a.result,a.team_side])]);}

 if(auth.loading)return <main className="container top-gap"><section className="card">Caricamento…</section></main>;
 if(!auth.user)return <main className="container top-gap"><section className="card"><h1>Statistiche Team AK47DX</h1><p>Accedi per visualizzare le statistiche dei team interni.</p><a className="btn" href="/login">Accedi</a></section></main>;
 return <main className="container top-gap ak31j-page">
   <header className="ak31j-hero"><span>AK47DX · FIX31J TEST</span><h1>📊 Statistiche Team Interni</h1><p>Doomsdey · Nightmare · Phobia — SCRIM e amichevoli, senza duplicare le partite già registrate.</p></header>
   {message&&<div role="status" className="ak31j-status">{message}</div>}
   <div className="ak31j-actions"><a className="btn small secondary" href="/analytics">← Statistiche generali</a><a className="btn small secondary" href="/matches">Archivio partite</a><button type="button" className="btn small secondary" onClick={exportData}>Esporta CSV filtrato</button></div>
   {loading?<section className="card">Caricamento dati…</section>:<>
   {teams.length===0&&<section className="card"><h2>Nessun team ancora configurato</h2><p>Esegui una volta la migrazione Supabase SQL FIX31J. Verranno creati i tre team senza cambiare i record precedenti.</p></section>}
   <section className="card"><h2>Filtri combinabili</h2><div className="ak31j-fields">
     <label className="ak31j-field"><span>Team</span><select className="select" value={teamFilter} onChange={e=>setTeamFilter(e.target.value)}><option value="ALL">Tutti i team</option>{teams.map(t=><option key={t.id} value={t.id}>{TEAM_LABELS[t.code]}</option>)}</select></label>
     <label className="ak31j-field"><span>Tipo incontro</span><select className="select" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="ALL">SCRIM + Amichevoli</option><option value="scrim">Solo SCRIM</option><option value="amichevole">Solo amichevoli</option></select></label>
     <label className="ak31j-field"><span>Modalità</span><select className="select" value={modeFilter} onChange={e=>setModeFilter(e.target.value)}><option value="ALL">Tutte</option>{modes.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
     <label className="ak31j-field"><span>Mappa</span><select className="select" value={mapFilter} onChange={e=>setMapFilter(e.target.value)}><option value="ALL">Tutte</option>{maps.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
     <label className="ak31j-field"><span>Risultato</span><select className="select" value={resultFilter} onChange={e=>setResultFilter(e.target.value)}><option value="ALL">Tutti</option>{['WIN','LOSE','DRAW'].map(x=><option key={x} value={x}>{RESULT_LABELS[x]}</option>)}</select></label>
     <label className="ak31j-field"><span>Clan avversario (rubrica)</span><select className="select" value={opponentFilter} onChange={e=>setOpponentFilter(e.target.value)}><option value="ALL">Tutti</option>{opponents.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     <label className="ak31j-field"><span>Roster avversario</span><select className="select" value={rosterFilter} onChange={e=>setRosterFilter(e.target.value)}><option value="ALL">Tutti</option>{opRosters.filter(r=>opponentFilter==='ALL'||r.external_clan_id===opponentFilter).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     <label className="ak31j-field"><span>Giocatore AK47DX (partite in cui ha giocato)</span><select className="select" value={playerFilter} onChange={e=>setPlayerFilter(e.target.value)}><option value="ALL">Tutti</option>{players.map(p=><option key={p.id} value={p.id}>{p.nickname}</option>)}</select></label>
     <label className="ak31j-field"><span>Stagione</span><select className="select" value={seasonFilter} onChange={e=>setSeasonFilter(e.target.value)}><option value="ALL">Tutte</option>{seasons.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     <label className="ak31j-field"><span>Dal</span><input className="input" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
     <label className="ak31j-field"><span>Al</span><input className="input" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
   </div><button className="btn small secondary" onClick={()=>{setTeamFilter('ALL');setTypeFilter('ALL');setModeFilter('ALL');setMapFilter('ALL');setResultFilter('ALL');setOpponentFilter('ALL');setRosterFilter('ALL');setPlayerFilter('ALL');setSeasonFilter('ALL');setFrom('');setTo('');}}>Azzera filtri</button></section>
   <div className="ak31j-kpis"><div className="card"><small>Partite uniche</small><strong>{summary.uniqueMatches}</strong></div><div className="card"><small>Presenze team</small><strong>{summary.participations}</strong></div><div className="card"><small>Vittorie team</small><strong>{summary.wins}</strong></div><div className="card"><small>Sconfitte / pareggi</small><strong>{summary.losses} / {summary.draws}</strong></div><div className="card"><small>Win rate</small><strong>{summary.wr}%</strong></div></div>
   <section className="card"><h2>Confronto Doomsdey · Nightmare · Phobia</h2><div className="ak31j-team-grid">{teamStats.map(x=><div className="ak31j-team-card" key={x.team.id}>
     <h3>{TEAM_LABELS[x.team.code]}</h3><div className="ak31j-progress"><div style={{width:`${x.wr}%`}}/></div><p><strong>{x.wr}% WR</strong> · {x.played} presenze · {x.wins} V · {x.losses} P · {x.draws} N</p>
     <p>Kill {x.kills} · Death {x.deaths} · Assist {x.assists} · MVP {x.mvp}</p><p>Tempo obiettivo {Math.floor(x.objective/60)}m {x.objective%60}s</p>
   </div>)}</div><p className="muted">Nei derby, una singola partita produce due prospettive di team ma conta una sola volta tra le partite uniche. Le partite non ancora assegnate non vengono attribuite automaticamente.</p></section>
   <section className="card"><h2>Classifica giocatori nei match filtrati</h2><div className="ak31j-table-wrap"><table className="table"><thead><tr><th>Giocatore</th><th>Partite</th><th>Kill</th><th>Death</th><th>Assist</th><th>K/D</th><th>MVP</th></tr></thead><tbody>{playerRank.map(p=><tr key={p.key}><td>{p.name}</td><td>{p.matches.size}</td><td>{p.kills}</td><td>{p.deaths}</td><td>{p.assists}</td><td>{p.deaths?(p.kills/p.deaths).toFixed(2):p.kills.toFixed(2)}</td><td>{p.mvp}</td></tr>)}</tbody></table></div>{!playerRank.length&&<p className="muted">Nessun dato scoreboard nelle partite filtrate. Le statistiche per team si popolano dopo l'associazione dei match.</p>}</section>
   <section className="card"><div className="ak31j-section-title"><h2>Partite attribuite ai team</h2><button className="btn small secondary" onClick={()=>setSortDesc(x=>!x)}>Data {sortDesc?'↓':'↑'}</button></div>
     <div className="ak31j-table-wrap"><table className="table"><thead><tr><th>Data</th><th>Team</th><th>Tipo</th><th>Modalità</th><th>Mappa</th><th>Avversario</th><th>Esito</th>{canWrite&&<th>Azioni</th>}</tr></thead><tbody>{filtered.map(({a,m,team})=><tr key={`${a.match_id}:${a.team_id}`}><td>{humanDate(m.match_date)}</td><td>{TEAM_LABELS[team.code]}</td><td>{a.encounter_type}</td><td>{m.mode}</td><td>{m.map_name||'-'}</td><td>{m.opponent||'-'}</td><td>{RESULT_LABELS[a.result]}</td>{canWrite&&<td><button className="btn small secondary" onClick={()=>{setLinkMatch(a.match_id);setLinkTeam(a.team_id);setLinkType(a.encounter_type);setLinkSide(a.team_side);setLinkResult(a.result);setLinkOpponent(a.external_clan_id||'');setLinkRoster(a.external_roster_id||'');document.getElementById('ak31j-assign')?.scrollIntoView({behavior:'smooth'});}}>Modifica</button> <button className="btn small danger" onClick={()=>deleteAssignment(a)}>Rimuovi</button></td>}</tr>)}</tbody></table></div>
   </section>
   {canWrite&&<section className="card" id="ak31j-assign"><h2>📌 Associa partita a un team</h2><p className="muted">Partite esistenti non classificate: <b>{unassignedCount}</b>. Scegli il team che ha giocato e il tipo di incontro. Per un derby interno collega due team allo stesso match selezionando lati diversi.</p>
     <div className="ak31j-fields">
       <label className="ak31j-field"><span>Ricerca partite</span><input className="input" value={matchQuery} onChange={e=>setMatchQuery(e.target.value)} placeholder="mappa, modalità, avversario, data"/></label>
       <label className="ak31j-field"><span>Partita</span><select className="select" value={linkMatch} onChange={e=>switchMatch(e.target.value)}><option value="">Seleziona partita…</option>{potentialMatches.map(m=><option key={m.id} value={m.id}>{humanDate(m.match_date)} · {m.mode} · {m.map_name||'-'} · {m.opponent||'-'}</option>)}</select></label>
       <label className="ak31j-field"><span>Team AK47DX</span><select className="select" value={linkTeam} onChange={e=>setLinkTeam(e.target.value)}>{teams.map(t=><option key={t.id} value={t.id}>{TEAM_LABELS[t.code]}</option>)}</select></label>
       <label className="ak31j-field"><span>Tipo incontro</span><select className="select" value={linkType} onChange={e=>setLinkType(e.target.value as 'scrim'|'amichevole')}><option value="scrim">SCRIM</option><option value="amichevole">Amichevole</option></select></label>
       <label className="ak31j-field"><span>Lato team</span><select className="select" value={linkSide} onChange={e=>{const side=e.target.value as 'ALLY'|'ENEMY';setLinkSide(side);resultDefault(side);}}><option value="ALLY">Nostro lato</option><option value="ENEMY">Lato avversario (derby)</option></select></label>
       <label className="ak31j-field"><span>Risultato per il team</span><select className="select" value={linkResult} onChange={e=>setLinkResult(e.target.value as 'WIN'|'LOSE'|'DRAW')}><option value="WIN">Vittoria</option><option value="LOSE">Sconfitta</option><option value="DRAW">Pareggio</option></select></label>
       <label className="ak31j-field"><span>Clan avversario</span><select className="select" value={linkOpponent} onChange={e=>{setLinkOpponent(e.target.value);setLinkRoster('');}}><option value="">Non specificato / derby</option>{opponents.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
       <label className="ak31j-field"><span>Roster avversario</span><select className="select" value={linkRoster} onChange={e=>setLinkRoster(e.target.value)}><option value="">Non specificato</option>{opRosters.filter(r=>r.external_clan_id===linkOpponent).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     </div><button className="btn" disabled={busy||!linkMatch||!linkTeam} onClick={()=>void saveAssignment()}>Salva associazione</button>
   </section>}
   <section className="card"><h2>🪖 Giocatori dei team interni</h2><p className="muted">Assegnazione attuale dei giocatori ai team. Rimuoverli non modifica le partite storiche né le classifiche basate sui match.</p>
     <div className="ak31j-team-grid">{teams.map(t=><div className="ak31j-team-card" key={t.id}><h3>{TEAM_LABELS[t.code]}</h3>
       {members.filter(m=>m.team_id===t.id&&!m.left_at).map(m=>{const p=players.find(p=>p.id===m.player_id);return p?<div className="ak31j-entry" key={m.player_id}><div><b>{p.nickname}</b><p>{m.is_reserve?'Riserva':'Titolare'}</p></div>{canWrite&&<div className="ak31j-actions"><button className="btn small secondary" onClick={()=>void run(async()=>check(await supabase.from('ak_internal_team_players').update({is_reserve:!m.is_reserve}).eq('team_id',t.id).eq('player_id',m.player_id)))}>{m.is_reserve?'Titolare':'Riserva'}</button><button className="btn small danger" onClick={()=>removeMember(m)}>Togli</button></div>}</div>:null})}
       {canWrite&&<div className="ak31j-inline"><select aria-label={`Giocatore da assegnare a ${t.code}`} className="select" value={memberChoices[t.id]||''} onChange={e=>setMemberChoices(v=>({...v,[t.id]:e.target.value}))}><option value="">Scegli giocatore…</option>{players.filter(p=>!members.some(m=>m.team_id===t.id&&m.player_id===p.id&&!m.left_at)).map(p=><option key={p.id} value={p.id}>{p.nickname}</option>)}</select><button className="btn small" disabled={busy||!memberChoices[t.id]} onClick={()=>void run(async()=>{check(await supabase.from('ak_internal_team_players').upsert({team_id:t.id,player_id:memberChoices[t.id],left_at:null,is_reserve:false},{onConflict:'team_id,player_id'}));setMemberChoices(v=>({...v,[t.id]:''}));})}>Aggiungi</button></div>}
     </div>)}</div>
   </section>
   </>}
 </main>;
}
