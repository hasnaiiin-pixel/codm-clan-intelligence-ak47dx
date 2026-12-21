'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import * as XLSX from 'xlsx';
import { useCodmAuth } from '@/lib/authRoles';

type ExternalClan = {
  id:string; clan_id:string; name:string; tag:string; difficulty:number;
  scrim_priority:number; availability:string; logo_url:string; notes:string; archived:boolean;
};
type Contact = { id:string; external_clan_id:string; priority:number; name:string; nickname:string; role_name:string; availability:string; notes:string; archived:boolean };
type Roster = { id:string; external_clan_id:string; name:string; difficulty:number; notes:string; archived:boolean };
type ExtPlayer = { id:string; external_clan_id:string; nickname:string; uid_codm:string; role_name:string; notes:string; archived:boolean };
type Member = { roster_id:string; player_id:string; is_reserve:boolean };
type ContactDraft = { id?:string; name:string; nickname:string; role_name:string; priority:number; availability:string; notes:string; phone:string };
type RosterDraft = { id?:string; name:string; difficulty:number; notes:string };
type PlayerDraft = { id?:string; nickname:string; uid_codm:string; role_name:string; notes:string };
const emptyContact = (priority:number):ContactDraft => ({name:'',nickname:'',role_name:'',priority,availability:'',notes:'',phone:''});
const emptyRoster = ():RosterDraft => ({name:'',difficulty:3,notes:''});
const emptyPlayer = ():PlayerDraft => ({nickname:'',uid_codm:'',role_name:'',notes:''});
const difficultyLabels = ['Da valutare','Facile','Normale','Difficile','Molto difficile','Élite'];
const messageForScrim = (clan:string) => `Ciao, siamo AK47DX. Vorremmo organizzare una SCRIM amichevole contro ${clan}. Siete disponibili? Possiamo concordare data, ora, mappe e modalità.`;
// FIX31J Import: un formato CSV/XLSX per clan, difficoltà e primo numero WhatsApp.
type ClanImportRow = { name:string; difficulty:number; phone:string; referent:string; note:string; signal:string };
function parseDifficulty(raw:string):number {
  const val=String(raw||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if (['','?','da valutare','mai giocato','non valutato','sconosciuto','ignoto'].includes(val)) return 0;
  if (['facile','verde','green','1','🟩'].includes(val)) return 1;
  if (['normale','medio','media','giallo','yellow','2','🟨'].includes(val)) return 2;
  if (['difficile','rosso','red','3','🟥'].includes(val)) return 3;
  if (['molto difficile','4'].includes(val)) return 4;
  if (['elite','5'].includes(val)) return 5;
  throw new Error(`Difficoltà non riconosciuta: "${raw}"`);
}
function importKey(raw:string):string {
  return String(raw||'').replace(/^\uFEFF/,'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
}
function parseDelimited(text:string):Array<Record<string,string>> {
  const firstLine=text.split(/\r?\n/,1)[0]||'';
  const sep=(firstLine.match(/;/g)||[]).length >= (firstLine.match(/,/g)||[]).length?';':',';
  const records:string[][]=[];let record:string[]=[];let cell='';let quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"'){
      if(quoted && text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;
    }else if(ch===sep && !quoted){record.push(cell);cell='';}
    else if((ch==='\n'||ch==='\r')&&!quoted){
      if(ch==='\r'&&text[i+1]==='\n')i++;
      record.push(cell);if(record.some(x=>x.trim())) records.push(record);
      record=[];cell='';
    }else cell+=ch;
  }
  if(quoted)throw new Error('CSV non valido: virgolette non chiuse.');
  record.push(cell);if(record.some(x=>x.trim()))records.push(record);
  if(records.length<2)throw new Error('Nessuna riga dati trovata nel CSV.');
  const keys=records[0].map(importKey);
  return records.slice(1).map(row=>Object.fromEntries(keys.map((k,i)=>[k,(row[i]||'').trim()])));
}
function normalizeImported(raw:Record<string,unknown>,n:number):ClanImportRow {
  const data=Object.fromEntries(Object.entries(raw).map(([k,v])=>[importKey(k),String(v??'').trim()]));
  const name=String(data.clan||data.nomeclan||data.nome||'').trim();
  if(name.length<2||name.length>100)throw new Error(`Riga ${n}: il nome del clan deve contenere 2–100 caratteri.`);
  const phone=String(data.telefono||data.whatsapp||data.numero||data.cellulare||'').trim();
  if(phone && !/^\+?[0-9 \-.()]{10,30}$/.test(phone)) throw new Error(`Riga ${n}: telefono WhatsApp non valido per ${name}.`);
  const digits=phone.replace(/\D/g,'');
  if(phone && (digits.length<10||digits.length>15)) throw new Error(`Riga ${n}: numero di cifre non valido per ${name}.`);
  return {
    name, difficulty:parseDifficulty(String(data.difficolta||data.livello||'')), phone,
    referent:String(data.referente||data.nomecontatto||''),
    note:String(data.nota||data.note||''),
    signal:String(data.segnalazione||data.avviso||''),
  };
}
async function readImportFile(file:File):Promise<ClanImportRow[]> {
  if(file.size>2_000_000)throw new Error('File troppo grande (massimo 2 MB).');
  const isExcel=/\.xlsx$/i.test(file.name);
  const records:Record<string,unknown>[]=[];
  if(isExcel){
    const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
    const tab=wb.Sheets.DA_IMPORTARE||wb.Sheets[wb.SheetNames[0]];
    records.push(...XLSX.utils.sheet_to_json<Record<string,unknown>>(tab,{defval:'',raw:false}));
  }else if(/\.csv$/i.test(file.name)){
    records.push(...parseDelimited(await file.text()));
  }else throw new Error('Formato non supportato: scegli .csv o .xlsx.');
  if(!records.length||records.length>200)throw new Error('Il file deve contenere da 1 a 200 clan.');
  const normalized=records.map((r,i)=>normalizeImported(r,i+2));
  const names=new Set<string>();
  for(const item of normalized){const k=item.name.toLocaleLowerCase('it-IT');if(names.has(k))throw new Error(`Clan duplicato nel file: ${item.name}`);names.add(k);}
  return normalized;
}
function whatsappUrl(phone:string, message:string) {
  const number=phone.replace(/[^\d]/g,'');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : '';
}
function Input({label,value,onChange,placeholder='',type='text'}:{label:string;value:string;onChange:(v:string)=>void;placeholder?:string;type?:string}) {
  return <label className="ak31j-field"><span>{label}</span><input className="input" type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></label>;
}
function Difficulty({label,value,onChange,min=0}:{label:string;value:number;onChange:(v:number)=>void;min?:number}) {
  return <label className="ak31j-field"><span>{label}</span><select className="select" value={value} onChange={e=>onChange(Number(e.target.value))}>
    {[0,1,2,3,4,5].filter(n=>n>=min).map(n=><option key={n} value={n}>{n} · {difficultyLabels[n]}</option>)}
  </select></label>;
}
function ScrimPriority({value,onChange}:{value:number;onChange:(v:number)=>void}) {
  const labels=['','Massima','Alta','Normale','Bassa','Minima'];
  return <label className="ak31j-field"><span>Priorità SCRIM</span><select className="select" value={value} onChange={e=>onChange(Number(e.target.value))}>
    {[1,2,3,4,5].map(n=><option key={n} value={n}>{n} · {labels[n]}</option>)}
  </select></label>;
}

export default function ExternalClanDirectory() {
  const auth=useCodmAuth();
  const [rights,setRights]=useState({view_contacts:false,edit_contacts:false,view_phone:false});
  const [clans,setClans]=useState<ExternalClan[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [contacts,setContacts]=useState<Contact[]>([]);
  const [phones,setPhones]=useState<Record<string,string>>({});
  const [rosters,setRosters]=useState<Roster[]>([]);
  const [players,setPlayers]=useState<ExtPlayer[]>([]);
  const [members,setMembers]=useState<Member[]>([]);
  const [filter,setFilter]=useState('');
  const [difficultyFilter,setDifficultyFilter]=useState('ALL');
  const [order,setOrder]=useState<'name'|'difficulty'|'priority'>('name');
  const [showArchived,setShowArchived]=useState(false);
  const [newClan,setNewClan]=useState('');
  const [editingClan,setEditingClan]=useState(false);
  const [clanDraft,setClanDraft]=useState<Partial<ExternalClan>>({});
  const [contactDraft,setContactDraft]=useState<ContactDraft|null>(null);
  const [rosterDraft,setRosterDraft]=useState<RosterDraft|null>(null);
  const [playerDraft,setPlayerDraft]=useState<PlayerDraft|null>(null);
  const [memberChoice,setMemberChoice]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [importRows,setImportRows]=useState<ClanImportRow[]>([]);
  const [importName,setImportName]=useState('');
  const [importOpen,setImportOpen]=useState(false);
  const [importUpdateExisting,setImportUpdateExisting]=useState(false);

  const canView=!!auth.user && !!rights.view_contacts;
  const canEdit=canView && auth.canWrite && rights.edit_contacts;
  const canPhone=canView && rights.view_phone;
  const selected=clans.find(c=>c.id===selectedId);
  const activeContacts=contacts.filter(c=>!c.archived).sort((a,b)=>a.priority-b.priority || a.name.localeCompare(b.name));
  const nextPriority=[1,2,3,4,5].find(n=>!activeContacts.some(c=>c.priority===n)) || Math.min(5,activeContacts.length+1);

  const loadClans=useCallback(async()=>{
    if(!auth.clanId)return;
    const {data,error}=await supabase.from('ak_ext_clans').select('*').eq('clan_id',auth.clanId).order('name');
    if(error){setMessage(`Rubrica Clan Esterni: ${error.message}. Esegui la migrazione SQL FIX31J se non presente.`);return;}
    const records=(data||[]) as ExternalClan[];
    setClans(records);
    setSelectedId(current => records.find(c=>c.id===current)?.id || records.find(c=>!c.archived)?.id || '');
  },[auth.clanId]);

  const loadDetails=useCallback(async()=>{
    if(!selectedId){setContacts([]);setRosters([]);setPlayers([]);setMembers([]);setPhones({});return;}
    const [c,r,p]=await Promise.all([
      supabase.from('ak_ext_contacts').select('*').eq('external_clan_id',selectedId).order('priority'),
      supabase.from('ak_ext_rosters').select('*').eq('external_clan_id',selectedId).order('name'),
      supabase.from('ak_ext_players').select('*').eq('external_clan_id',selectedId).order('nickname'),
    ]);
    const rRows=(r.data||[]) as Roster[];
    const rIds=rRows.map(x=>x.id);
    const m=rIds.length ? await supabase.from('ak_ext_roster_players').select('roster_id,player_id,is_reserve').in('roster_id',rIds) : {data:[],error:null};
    if(c.error||r.error||p.error||m.error)setMessage(c.error?.message||r.error?.message||p.error?.message||m.error?.message||'Errore caricamento');
    setContacts((c.data||[]) as Contact[]);setRosters(rRows);setPlayers((p.data||[]) as ExtPlayer[]);setMembers((m.data||[]) as Member[]);
    if(canPhone && (c.data||[]).length){
      const contactIds=(c.data||[]).map((x:any)=>x.id);
      const phoneResult=await supabase.from('ak_ext_contact_phones').select('contact_id,phone').in('contact_id',contactIds);
      setPhones(Object.fromEntries((phoneResult.data||[]).map((x:any)=>[x.contact_id,x.phone])));
    }else setPhones({});
  },[selectedId,canPhone]);

  useEffect(()=>{
    if(!auth.user?.id){setRights({view_contacts:false,edit_contacts:false,view_phone:false});return;}
    let alive=true;
    void supabase.rpc('ak_rubrica_my_permissions').then(({data,error})=>{
      if(!alive)return;
      if(error){setMessage(error.message);return;}
      setRights({view_contacts:Boolean((data as any)?.view_contacts),edit_contacts:Boolean((data as any)?.edit_contacts),view_phone:Boolean((data as any)?.view_phone)});
    });
    return ()=>{alive=false};
  },[auth.user?.id]);
  useEffect(()=>{if(canView)void loadClans();},[canView,loadClans]);
  useEffect(()=>{if(canView)void loadDetails();},[canView,loadDetails]);
  useEffect(()=>{setEditingClan(false);setContactDraft(null);setRosterDraft(null);setPlayerDraft(null);},[selectedId]);

  async function run(action:()=>Promise<void>){
    if(!canEdit||busy)return;
    setBusy(true);setMessage('');
    try{await action();await loadClans();await loadDetails();setMessage('Modifiche salvate.');}
    catch(e){setMessage(e instanceof Error?e.message:'Operazione non riuscita');}
    finally{setBusy(false);}
  }
  function errorOf(result:{error?:{message:string}|null}){if(result.error)throw new Error(result.error.message);}
  function ok(messageText:string){return window.confirm(messageText);}

  async function onImportSelect(file:File | undefined) {
    setImportRows([]);setImportName('');setMessage('');
    if(!file)return;
    try{
      const data=await readImportFile(file);
      setImportRows(data);setImportName(file.name);
    }catch(error){setMessage(error instanceof Error?error.message:'Errore nella lettura del file');}
  }
  async function commitImport(){
    if(!canEdit||!auth.clanId||!importRows.length||busy)return;
    if(importRows.some(r=>r.phone) && !canPhone){setMessage('Per importare i numeri devi avere anche il permesso di visualizzare i telefoni.');return;}
    if(!window.confirm(`Importare ${importRows.length} clan? I duplicati verranno riconosciuti per nome e numero, senza cancellare i dati esistenti.`))return;
    setBusy(true);setMessage('');
    try{
      const {data,error}=await supabase.rpc('ak31j_bulk_import_clans',{p_clan:auth.clanId,p_rows:importRows,p_update_existing:importUpdateExisting});
      if(error)throw new Error(error.message);
      const result=data as Record<string,number>;
      await loadClans();
      setImportRows([]);setImportName('');setImportOpen(false);
      setMessage(`Importazione completata: ${result.created||0} nuovi clan, ${result.updated||0} aggiornati, ${result.existing||0} già presenti; ${result.contacts_created||0} nuovi referenti, ${result.contacts_existing||0} numeri già presenti. ${result.contacts_skipped_limit?`${result.contacts_skipped_limit} numeri saltati (limite 5).`:''}`);
    }catch(error){setMessage(error instanceof Error?error.message:'Importazione non riuscita. Controlla la migrazione SQL dedicata.');}
    finally{setBusy(false);}
  }
  const visibleClans=useMemo(()=>clans.filter(c=>(showArchived||!c.archived)&&`${c.name} ${c.tag} ${c.notes}`.toLowerCase().includes(filter.toLowerCase())&&(difficultyFilter==='ALL'||String(c.difficulty)===difficultyFilter)).sort((a,b)=>order==='difficulty'?b.difficulty-a.difficulty||a.name.localeCompare(b.name):order==='priority'?a.scrim_priority-b.scrim_priority||a.name.localeCompare(b.name):a.name.localeCompare(b.name)),[clans,showArchived,filter,difficultyFilter,order]);
  const overview=useMemo(()=>({active:clans.filter(c=>!c.archived).length,easy:clans.filter(c=>!c.archived&&c.difficulty===1).length,medium:clans.filter(c=>!c.archived&&c.difficulty===2).length,hard:clans.filter(c=>!c.archived&&c.difficulty>=3).length,unknown:clans.filter(c=>!c.archived&&c.difficulty===0).length}),[clans]);
  const levelName=(n:number)=>difficultyLabels[n]||difficultyLabels[0];
  const levelClass=(n:number)=>n===1?'easy':n===2?'medium':n>=3?'hard':'unknown';
  if(auth.loading)return <main className="container top-gap"><section className="card">Caricamento autorizzazioni…</section></main>;
  if(!auth.user)return <main className="container top-gap"><section className="card"><h1>Rubrica Clan Esterni</h1><p>Accedi per visualizzare i clan avversari e i contatti.</p><a className="btn" href="/login">Accedi</a></section></main>;
  if(!canView)return <main className="container top-gap"><section className="card"><h1>Rubrica Clan Esterni riservata</h1><p>Il tuo account non è autorizzato alla visualizzazione della Rubrica. Richiedi l'accesso allo staff.</p></section></main>;

  return <main className="container top-gap ak31j-page">
    <header className="ak31j-hero ak31k-hero">
      <div className="ak31k-hero-body"><span className="ak31j-kicker">AK47DX · OPPONENT INTELLIGENCE · FIX31K</span><h1>Clan Esterni <em>HQ</em></h1><p>La tua centrale operativa per scegliere avversari, organizzare SCRIM e gestire referenti, roster e giocatori.</p>
        <div className="ak31k-hero-actions"><a className="btn" href="/events">＋ Organizza SCRIM</a><a className="btn secondary" href="/analytics/team">↗ Statistiche team</a></div>
      </div>
      <div className="ak31k-hero-mark" aria-hidden="true"><span>AK</span><strong>47DX</strong><small>CLAN INTELLIGENCE</small></div>
    </header>
    <div className="ak31k-overview" aria-label="Panoramica clan esterni">
      <div className="ak31k-metric"><span>CLAN ATTIVI</span><b>{overview.active}</b><small>Avversari in rubrica</small></div>
      <div className="ak31k-metric easy"><span>FACILE</span><b>{overview.easy}</b><small>Livello 1</small></div>
      <div className="ak31k-metric medium"><span>NORMALE</span><b>{overview.medium}</b><small>Livello 2</small></div>
      <div className="ak31k-metric hard"><span>DIFFICILE+</span><b>{overview.hard}</b><small>Livelli 3–5</small></div>
      <div className="ak31k-metric unknown"><span>DA VALUTARE</span><b>{overview.unknown}</b><small>Non classificati</small></div>
    </div>
    {message&&<div className="ak31j-status" role="status">{message}</div>}
    <div className="ak31j-layout">
      <section className="card ak31j-clan-list">
        <div className="ak31k-list-heading"><div><span className="ak31j-kicker">ARCHIVIO AVVERSARI</span><h2>Clan <small>{visibleClans.length}</small></h2></div><span className="ak31k-record-count">{overview.active} attivi</span></div>
        <label className="ak31j-field"><span>Cerca clan</span><input className="input" aria-label="Cerca clan" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="🔎 Cerca per nome, tag o note…" /></label>
        <div className="ak31k-list-filters">
          <label><span>Livello</span><select className="select" value={difficultyFilter} onChange={e=>setDifficultyFilter(e.target.value)}><option value="ALL">Tutti</option>{[0,1,2,3,4,5].map(n=><option key={n} value={String(n)}>{levelName(n)}</option>)}</select></label>
          <label><span>Ordina</span><select className="select" value={order} onChange={e=>setOrder(e.target.value as 'name'|'difficulty'|'priority')}><option value="name">Nome A–Z</option><option value="difficulty">Più difficili</option><option value="priority">Priorità SCRIM</option></select></label>
        </div>
        {canEdit&&<section className="ak31j-import">
          <button type="button" className="btn small secondary" onClick={()=>setImportOpen(v=>!v)}>{importOpen?'Chiudi importazione':'📥 Importa rubrica CSV / Excel'}</button>
          {importOpen&&<div className="ak31j-import-panel">
            <h3>Importa più clan insieme</h3>
            <p className="muted">Carica un CSV o Excel con colonne clan, difficolta, telefono, referente, nota, segnalazione. Anteprima prima del salvataggio; nessuna eliminazione automatica.</p>
            <input aria-label="Seleziona file rubrica clan esterni" type="file" accept=".csv,.xlsx" onChange={e=>void onImportSelect(e.target.files?.[0])}/>
            <label className="ak31j-check"><input type="checkbox" checked={importUpdateExisting} onChange={e=>setImportUpdateExisting(e.target.checked)}/> Aggiorna difficoltà dei clan esistenti (mantiene le note già compilate)</label>
            {importRows.length>0&&<>
              <p><b>{importRows.length} clan in anteprima</b> · {importName}</p>
              <div className="ak31j-import-scroll"><table className="table"><thead><tr><th>Clan</th><th>Difficoltà</th><th>Referente</th></tr></thead><tbody>
                {importRows.map((r,i)=><tr key={`${r.name}-${i}`}><td>{r.name}</td><td>{difficultyLabels[r.difficulty]}</td><td>{r.phone?'WhatsApp presente':'—'}</td></tr>)}
              </tbody></table></div>
              <button type="button" className="btn small" disabled={busy||(!canPhone&&importRows.some(r=>r.phone))} onClick={()=>void commitImport()}>{busy?'Importazione…':`Conferma importazione (${importRows.length})`}</button>
            </>}
          </div>}
        </section>}
        <label className="ak31j-check"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Mostra archiviati</label>
        {canEdit&&<form className="ak31j-inline" onSubmit={e=>{e.preventDefault();if(!newClan.trim())return;void run(async()=>{
          errorOf(await supabase.from('ak_ext_clans').insert({clan_id:auth.clanId,name:newClan.trim()}).select('id').single().then(r=>{if(r.data)setSelectedId(r.data.id);return r;}));setNewClan('');
        });}}><input className="input" placeholder="Nome nuovo clan" value={newClan} onChange={e=>setNewClan(e.target.value)} required minLength={2}/><button className="btn small" disabled={busy}>+ Aggiungi</button></form>}
        <div className="ak31j-scroll ak31k-clan-scroll">{visibleClans.map(c=><button type="button" aria-pressed={selectedId===c.id} className={`ak31j-clan-button ak31k-clan-button ${selectedId===c.id?'active':''}`} key={c.id} onClick={()=>setSelectedId(c.id)}>
          <span className="ak31k-avatar" aria-hidden="true">{c.name.slice(0,2).toUpperCase()}</span><span className="ak31k-clan-text"><b>{c.name}</b><small>{c.tag||'CLAN AVVERSARIO'}{c.archived?' · Archiviato':''}</small></span><span className={`ak31k-diff ${levelClass(c.difficulty)}`}>{levelName(c.difficulty)}</span>
        </button>)}{!visibleClans.length&&<p className="muted">Nessun clan corrisponde ai filtri.</p>}</div>
      </section>
      <div className="ak31j-content">{selected&&<>
        <section className="card ak31k-clan-profile">
          <div className="ak31k-profile-heading"><div className="ak31k-profile-avatar">{selected.logo_url?<img src={selected.logo_url} alt={`Logo ${selected.name}`} />:<span>{selected.name.slice(0,2).toUpperCase()}</span>}</div><div className="ak31j-section-title"><div><span className="ak31j-kicker">SCHEDA AVVERSARIO · AK47DX</span><h2>{selected.name}</h2><span className={`ak31k-diff ${levelClass(selected.difficulty)}`}>{levelName(selected.difficulty)}</span></div><div className="ak31j-actions">
            {canEdit&&<button type="button" className="btn small secondary" onClick={()=>{setClanDraft({...selected});setEditingClan(true);}}>Modifica</button>}
            {canEdit&&<button type="button" className="btn small secondary" disabled={busy} onClick={()=>{if(!ok(`${selected.archived?'Ripristinare':'Archiviare'} ${selected.name}?`))return;void run(async()=>errorOf(await supabase.from('ak_ext_clans').update({archived:!selected.archived}).eq('id',selected.id)));}}>{selected.archived?'Ripristina':'Archivia'}</button>}
          </div></div></div>
          <div className="ak31j-pills ak31k-profile-pills"><span>Difficoltà <b>{selected.difficulty===0?'Da valutare':`${selected.difficulty}/5`}</b></span><span>Priorità SCRIM <b>{selected.scrim_priority}/5</b></span><span>Roster <b>{rosters.filter(x=>!x.archived).length}</b></span></div>
          {selected.availability&&<p><b>Disponibilità:</b> {selected.availability}</p>}{selected.notes&&<p className="muted">{selected.notes}</p>}
          <a className="btn small secondary" href={`/events?ak31j_opponent=${encodeURIComponent(selected.name)}`}>📅 Crea SCRIM con questo clan</a>
          {editingClan&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();void run(async()=>{
            errorOf(await supabase.from('ak_ext_clans').update({name:clanDraft.name?.trim(),tag:clanDraft.tag||'',difficulty:clanDraft.difficulty,scrim_priority:clanDraft.scrim_priority,availability:clanDraft.availability||'',notes:clanDraft.notes||'',logo_url:clanDraft.logo_url||''}).eq('id',selected.id));setEditingClan(false);
          });}}>
            <Input label="Nome" value={clanDraft.name||''} onChange={v=>setClanDraft(d=>({...d,name:v}))}/><Input label="Tag" value={clanDraft.tag||''} onChange={v=>setClanDraft(d=>({...d,tag:v}))}/>
            <Difficulty label="Difficoltà" value={clanDraft.difficulty??0} onChange={v=>setClanDraft(d=>({...d,difficulty:v}))}/><ScrimPriority value={clanDraft.scrim_priority??3} onChange={v=>setClanDraft(d=>({...d,scrim_priority:v}))}/>
            <Input label="Giorni e orari disponibili" value={clanDraft.availability||''} onChange={v=>setClanDraft(d=>({...d,availability:v}))}/>
            <Input label="Note" value={clanDraft.notes||''} onChange={v=>setClanDraft(d=>({...d,notes:v}))}/><Input label="URL logo (opzionale)" value={clanDraft.logo_url||''} onChange={v=>setClanDraft(d=>({...d,logo_url:v}))}/>
            <div className="ak31j-actions"><button className="btn small" disabled={busy}>Salva clan</button><button type="button" className="btn small secondary" onClick={()=>setEditingClan(false)}>Annulla</button></div>
          </form>}
        </section>
        <section className="card">
          <div className="ak31j-section-title"><div><h2>📞 Referenti <small>{activeContacts.length}/5</small></h2><p className="muted">In ordine di priorità. Numeri visibili solo agli autorizzati.</p></div>
            {canEdit&&activeContacts.length<5&&<button type="button" className="btn small" onClick={()=>setContactDraft(emptyContact(nextPriority))}>+ Referente</button>}</div>
          {activeContacts.map((c,index)=><div className="ak31j-entry" key={c.id}>
            <div className="ak31j-entry-main"><span className="ak31j-index">{index+1}</span><div><strong>{c.name}</strong><p>{c.nickname||'Nickname da inserire'} · {c.role_name||'Ruolo da definire'}</p>{c.availability&&<small>Disponibilità: {c.availability}</small>}{canPhone&&phones[c.id]&&<p>📱 {phones[c.id]}</p>}</div></div>
            <div className="ak31j-actions">
              {canPhone&&phones[c.id]&&<a className="btn small secondary" target="_blank" rel="noopener noreferrer" href={whatsappUrl(phones[c.id],messageForScrim(selected.name))}>WhatsApp</a>}
              {canEdit&&<><button type="button" className="btn small secondary" disabled={busy||index===0} title="Aumenta priorità" onClick={()=>void run(async()=>{errorOf(await supabase.rpc('ak31j_swap_referents',{p_first:c.id,p_second:activeContacts[index-1].id}));})}>↑</button>
              <button type="button" className="btn small secondary" disabled={busy||index===activeContacts.length-1} title="Riduci priorità" onClick={()=>void run(async()=>{errorOf(await supabase.rpc('ak31j_swap_referents',{p_first:c.id,p_second:activeContacts[index+1].id}));})}>↓</button>
              <button type="button" className="btn small secondary" onClick={()=>setContactDraft({...c,phone:phones[c.id]||''})}>Modifica</button>
              <button type="button" className="btn small danger" onClick={()=>{if(!ok(`Rimuovere il referente ${c.name}? Verrà archiviato.`))return;void run(async()=>errorOf(await supabase.from('ak_ext_contacts').update({archived:true}).eq('id',c.id)));}}>Rimuovi</button></>}
            </div></div>)}
          {activeContacts.length===0&&<p className="muted">Non ci sono ancora referenti. Aggiungi un contatto principale.</p>}
          {canEdit&&contacts.some(c=>c.archived)&&<details className="ak31j-roster"><summary>Referenti archiviati ({contacts.filter(c=>c.archived).length})</summary>{contacts.filter(c=>c.archived).map(c=><div key={c.id} className="ak31j-entry"><b>{c.name}</b><button type="button" className="btn small secondary" disabled={busy||activeContacts.length>=5} onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_contacts').update({archived:false,priority:nextPriority}).eq('id',c.id)))}>Ripristina</button></div>)}</details>}
          {contactDraft&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();const d=contactDraft;if(!d.name.trim())return;void run(async()=>{
            const payload={name:d.name.trim(),nickname:d.nickname,role_name:d.role_name,priority:d.priority,availability:d.availability,notes:d.notes};
            let id=d.id;
            if(id)errorOf(await supabase.from('ak_ext_contacts').update(payload).eq('id',id));
            else {const added=await supabase.from('ak_ext_contacts').insert({...payload,external_clan_id:selected.id}).select('id').single();errorOf(added);id=added.data?.id;}
            if(id&&canPhone){const phone=d.phone.trim();if(phone){errorOf(await supabase.from('ak_ext_contact_phones').upsert({contact_id:id,phone}));}else{errorOf(await supabase.from('ak_ext_contact_phones').delete().eq('contact_id',id));}}
            setContactDraft(null);
          });}}>
            <h3>{contactDraft.id?'Modifica referente':'Nuovo referente'}</h3>
            <div className="ak31j-fields"><Input label="Nome *" value={contactDraft.name} onChange={v=>setContactDraft(d=>d&&({...d,name:v}))}/><Input label="Nickname CODM" value={contactDraft.nickname} onChange={v=>setContactDraft(d=>d&&({...d,nickname:v}))}/>
              <Input label="Ruolo" value={contactDraft.role_name} onChange={v=>setContactDraft(d=>d&&({...d,role_name:v}))}/>
              <label className="ak31j-field"><span>Priorità</span><select className="select" value={contactDraft.priority} onChange={e=>setContactDraft(d=>d&&({...d,priority:Number(e.target.value)}))}>{[1,2,3,4,5].filter(n=>n===contactDraft.priority||!activeContacts.some(c=>c.priority===n)).map(n=><option value={n} key={n}>{n}</option>)}</select></label>
              {canPhone&&<Input label="Telefono WhatsApp (+ prefisso)" value={contactDraft.phone} onChange={v=>setContactDraft(d=>d&&({...d,phone:v}))} placeholder="+39…"/>}
              <Input label="Disponibilità" value={contactDraft.availability} onChange={v=>setContactDraft(d=>d&&({...d,availability:v}))}/><Input label="Note" value={contactDraft.notes} onChange={v=>setContactDraft(d=>d&&({...d,notes:v}))}/></div>
            <div className="ak31j-actions"><button className="btn small" disabled={busy}>Salva referente</button><button type="button" className="btn small secondary" onClick={()=>setContactDraft(null)}>Annulla</button></div>
          </form>}
        </section>
        <section className="card"><div className="ak31j-section-title"><div><h2>🛡️ Roster avversari</h2><p className="muted">Numero libero di roster; ogni giocatore può essere assegnato a più squadre.</p></div>
          {canEdit&&<button type="button" className="btn small" onClick={()=>setRosterDraft(emptyRoster())}>+ Roster</button>}</div>
          {rosterDraft&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();const d=rosterDraft;void run(async()=>{
            const payload={name:d.name.trim(),difficulty:d.difficulty,notes:d.notes};if(d.id)errorOf(await supabase.from('ak_ext_rosters').update(payload).eq('id',d.id));else errorOf(await supabase.from('ak_ext_rosters').insert({...payload,external_clan_id:selected.id}));setRosterDraft(null);
          });}}><h3>{rosterDraft.id?'Modifica roster':'Nuovo roster'}</h3><div className="ak31j-fields"><Input label="Nome roster *" value={rosterDraft.name} onChange={v=>setRosterDraft(d=>d&&({...d,name:v}))}/><Difficulty label="Difficoltà" value={rosterDraft.difficulty} onChange={v=>setRosterDraft(d=>d&&({...d,difficulty:v}))}/><Input label="Note" value={rosterDraft.notes} onChange={v=>setRosterDraft(d=>d&&({...d,notes:v}))}/></div><div className="ak31j-actions"><button className="btn small" disabled={busy||!rosterDraft.name.trim()}>Salva roster</button><button type="button" className="btn small secondary" onClick={()=>setRosterDraft(null)}>Annulla</button></div></form>}
          {rosters.filter(r=>!r.archived).map(r=><details className="ak31j-roster" key={r.id} open={undefined}>
            <summary><b>{r.name}</b> · difficoltà {r.difficulty}/5 · {members.filter(m=>m.roster_id===r.id).length} giocatori</summary>
            {r.notes&&<p className="muted">{r.notes}</p>}
            <div className="ak31j-actions">{canEdit&&<><button type="button" className="btn small secondary" onClick={()=>setRosterDraft({id:r.id,name:r.name,difficulty:r.difficulty,notes:r.notes})}>Modifica roster</button><button type="button" className="btn small danger" onClick={()=>{if(!ok(`Archiviare il roster ${r.name}?`))return;void run(async()=>errorOf(await supabase.from('ak_ext_rosters').update({archived:true}).eq('id',r.id)));}}>Archivia</button></>}</div>
            {members.filter(m=>m.roster_id===r.id).map(m=>{const p=players.find(x=>x.id===m.player_id);return p&&!p.archived?<div className="ak31j-entry" key={m.player_id}><div><strong>{p.nickname}</strong><p>{p.role_name||'Giocatore'} · {m.is_reserve?'Riserva':'Titolare'}</p></div>{canEdit&&<div className="ak31j-actions"><button type="button" className="btn small secondary" onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_roster_players').update({is_reserve:!m.is_reserve}).eq('roster_id',r.id).eq('player_id',p.id)))}>{m.is_reserve?'Metti titolare':'Metti riserva'}</button><button type="button" className="btn small danger" onClick={()=>{if(!ok(`Togliere ${p.nickname} da ${r.name}? Il giocatore rimane nel clan.`))return;void run(async()=>errorOf(await supabase.from('ak_ext_roster_players').delete().eq('roster_id',r.id).eq('player_id',p.id)));}}>Togli</button></div>}</div>:null})}
            {canEdit&&<div className="ak31j-inline"><select aria-label={`Aggiungi giocatore a ${r.name}`} className="select" value={memberChoice[r.id]||''} onChange={e=>setMemberChoice(x=>({...x,[r.id]:e.target.value}))}><option value="">Seleziona giocatore…</option>{players.filter(p=>!p.archived&&!members.some(m=>m.roster_id===r.id&&m.player_id===p.id)).map(p=><option key={p.id} value={p.id}>{p.nickname}</option>)}</select><button type="button" disabled={busy||!memberChoice[r.id]} className="btn small" onClick={()=>void run(async()=>{errorOf(await supabase.from('ak_ext_roster_players').insert({roster_id:r.id,player_id:memberChoice[r.id]}));setMemberChoice(x=>({...x,[r.id]:''}));})}>Aggiungi</button></div>}
          </details>)}
          {!rosters.some(r=>!r.archived)&&<p className="muted">Nessun roster creato.</p>}
          {canEdit&&rosters.some(r=>r.archived)&&<details className="ak31j-roster"><summary>Roster archiviati ({rosters.filter(r=>r.archived).length})</summary>{rosters.filter(r=>r.archived).map(r=><div className="ak31j-entry" key={r.id}><b>{r.name}</b><button type="button" className="btn small secondary" disabled={busy} onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_rosters').update({archived:false}).eq('id',r.id)))}>Ripristina</button></div>)}</details>}
        </section>
        <section className="card"><div className="ak31j-section-title"><div><h2>👥 Giocatori del clan esterno</h2><p className="muted">Archivio giocatori indipendente dai roster.</p></div>{canEdit&&<button type="button" className="btn small" onClick={()=>setPlayerDraft(emptyPlayer())}>+ Giocatore</button>}</div>
          {playerDraft&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();const d=playerDraft;void run(async()=>{
            const payload={nickname:d.nickname.trim(),uid_codm:d.uid_codm,role_name:d.role_name,notes:d.notes};if(d.id)errorOf(await supabase.from('ak_ext_players').update(payload).eq('id',d.id));else errorOf(await supabase.from('ak_ext_players').insert({...payload,external_clan_id:selected.id}));setPlayerDraft(null);
          });}}><div className="ak31j-fields"><Input label="Nickname CODM *" value={playerDraft.nickname} onChange={v=>setPlayerDraft(d=>d&&({...d,nickname:v}))}/><Input label="UID CODM" value={playerDraft.uid_codm} onChange={v=>setPlayerDraft(d=>d&&({...d,uid_codm:v}))}/><Input label="Ruolo" value={playerDraft.role_name} onChange={v=>setPlayerDraft(d=>d&&({...d,role_name:v}))}/><Input label="Note" value={playerDraft.notes} onChange={v=>setPlayerDraft(d=>d&&({...d,notes:v}))}/></div><div className="ak31j-actions"><button className="btn small" disabled={busy||!playerDraft.nickname.trim()}>Salva giocatore</button><button type="button" className="btn small secondary" onClick={()=>setPlayerDraft(null)}>Annulla</button></div></form>}
          {players.filter(p=>!p.archived).map(p=><div key={p.id} className="ak31j-entry"><div><b>{p.nickname}</b><p>{p.role_name||'Giocatore'}{p.uid_codm?` · UID ${p.uid_codm}`:''}</p><small>{members.filter(m=>m.player_id===p.id).map(m=>rosters.find(r=>r.id===m.roster_id)?.name).filter(Boolean).join(', ')||'Senza roster'}</small></div>{canEdit&&<div className="ak31j-actions"><button type="button" className="btn small secondary" onClick={()=>setPlayerDraft({...p})}>Modifica</button><button type="button" className="btn small danger" onClick={()=>{if(!ok(`Archiviare ${p.nickname}? Non cancella la cronologia.`))return;void run(async()=>errorOf(await supabase.from('ak_ext_players').update({archived:true}).eq('id',p.id)));}}>Archivia</button></div>}</div>)}
          {!players.some(p=>!p.archived)&&<p className="muted">Non ci sono giocatori.</p>}
          {canEdit&&players.some(p=>p.archived)&&<details className="ak31j-roster"><summary>Giocatori archiviati ({players.filter(p=>p.archived).length})</summary>{players.filter(p=>p.archived).map(p=><div className="ak31j-entry" key={p.id}><b>{p.nickname}</b><button type="button" className="btn small secondary" disabled={busy} onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_players').update({archived:false}).eq('id',p.id)))}>Ripristina</button></div>)}</details>}
        </section>
      </>}</div>
    </div>
  </main>;
}
