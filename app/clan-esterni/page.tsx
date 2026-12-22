'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import * as XLSX from 'xlsx';
import { useCodmAuth } from '@/lib/authRoles';
import { Search, Plus, RefreshCw, ShieldCheck, X, UploadCloud, CalendarDays, SlidersHorizontal, Camera } from 'lucide-react';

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
const emptyRoster = ():RosterDraft => ({name:'',difficulty:1,notes:''});
const emptyPlayer = ():PlayerDraft => ({nickname:'',uid_codm:'',role_name:'',notes:''});
const difficultyLabels = ['Da valutare','Normale','Intermedio','Difficile'];
const safeDifficulty=(raw:number)=>Math.max(0,Math.min(3,Number(raw)||0));
const messageForScrim = (clan:string) => `Ciao, siamo AK47DX. Vorremmo organizzare una SCRIM amichevole contro ${clan}. Siete disponibili? Possiamo concordare data, ora, mappe e modalità.`;
// FIX31J Import: un formato CSV/XLSX per clan, difficoltà e primo numero WhatsApp.
type ClanImportRow = { name:string; difficulty:number; phone:string; referent:string; note:string; signal:string };
function parseDifficulty(raw:string):number {
  const val=String(raw||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if (['','?','da valutare','mai giocato','non valutato','sconosciuto','ignoto'].includes(val)) return 0;
  if (['facile','verde','green','1','🟩','basso'].includes(val)) return 1;
  if (['normale','medio','media','intermedio','giallo','yellow','2','🟨'].includes(val)) return 2;
  if (['difficile','rosso','red','3','🟥'].includes(val)) return 3;
  if (['molto difficile','4','elite','5'].includes(val)) return 3;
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
    {[0,1,2,3].filter(n=>n>=min).map(n=><option key={n} value={n}>{difficultyLabels[n]}</option>)}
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
  const [rights,setRights]=useState({view_contacts:false,edit_contacts:false,view_phone:false,manage_access:false});
  const [accessRows,setAccessRows]=useState<Array<{user_id:string;email:string;view_contacts:boolean;edit_contacts:boolean;view_phone:boolean}>>([]);
  const [accessEmail,setAccessEmail]=useState('');
  const [accessView,setAccessView]=useState(true);
  const [accessEdit,setAccessEdit]=useState(false);
  const [accessPhone,setAccessPhone]=useState(false);
  const [accessOpen,setAccessOpen]=useState(false);
  const [availabilityFilter,setAvailabilityFilter]=useState('ALL');
  const [availabilitySearch,setAvailabilitySearch]=useState('');
  const [logoUploading,setLogoUploading]=useState(false);
  const [detailTab,setDetailTab]=useState<'overview'|'contacts'|'rosters'|'players'>('overview');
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
  const [newClanModal,setNewClanModal]=useState(false);
  const [newLogoFile,setNewLogoFile]=useState<File|null>(null);
  const [newLogoPreview,setNewLogoPreview]=useState('');
  const [quickPhoneByClan,setQuickPhoneByClan]=useState<Record<string,string>>({});
  const [importOpen,setImportOpen]=useState(false);
  const [importUpdateExisting,setImportUpdateExisting]=useState(false);

  const canView=!!auth.user && !!rights.view_contacts;
  const canEdit=canView && rights.edit_contacts;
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
    setSelectedId(current => records.find(c=>c.id===current)?.id || '');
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
    if(!auth.user?.id||!auth.clanId){setRights({view_contacts:false,edit_contacts:false,view_phone:false,manage_access:false});return;}
    let alive=true;
    void supabase.rpc('ak31l_my_access',{p_clan:auth.clanId}).then(({data,error})=>{
      if(!alive)return;
      if(error){setMessage('Permessi rubrica esterna non disponibili: esegui SQL FIX31L. '+error.message);return;}
      const flags=(data||{}) as Record<string,boolean>;
      setRights({view_contacts:!!flags.view_contacts,edit_contacts:!!flags.edit_contacts,view_phone:!!flags.view_phone,manage_access:!!flags.manage_access});
    });
    return ()=>{alive=false};
  },[auth.user?.id,auth.clanId]);
  const loadAccess=useCallback(async()=>{
    if(!rights.manage_access||!auth.clanId)return;
    const {data,error}=await supabase.rpc('ak31l_access_list',{p_clan:auth.clanId});
    if(error){setMessage(error.message);return;}
    setAccessRows((data||[]) as typeof accessRows);
  },[rights.manage_access,auth.clanId]);
  useEffect(()=>{if(accessOpen&&rights.manage_access)void loadAccess();},[accessOpen,rights.manage_access,loadAccess]);
  async function saveAccess(){
    if(!rights.manage_access||!auth.clanId||!accessEmail.trim()||busy)return;
    setBusy(true);
    const {error}=await supabase.rpc('ak31l_access_save',{p_clan:auth.clanId,p_email:accessEmail.trim(),p_view:accessView,p_edit:accessEdit,p_phone:accessPhone});
    setBusy(false);
    if(error)return setMessage(error.message);
    setAccessEmail('');setMessage('Autorizzazioni Rubrica Clan Esterni aggiornate.');await loadAccess();
  }
  async function revokeAccess(userId:string){
    if(!rights.manage_access||!auth.clanId||!window.confirm('Revocare l’accesso alla Rubrica Clan Esterni?'))return;
    const {error}=await supabase.rpc('ak31l_access_revoke',{p_clan:auth.clanId,p_user:userId});
    if(error)return setMessage(error.message);
    await loadAccess();setMessage('Accesso revocato.');
  }
  async function uploadLogo(file:File|undefined){
    if(!file||!selected||!auth.clanId||!canEdit)return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))return setMessage('Logo: usa PNG, JPG o WEBP.');
    if(file.size>2_000_000)return setMessage('Logo troppo grande: massimo 2 MB.');
    setLogoUploading(true);setMessage('Caricamento logo…');
    try{
      const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
      const path=`${auth.clanId}/${selected.id}/${crypto.randomUUID()}.${ext}`;
      const {error}=await supabase.storage.from('ak-external-clan-logos').upload(path,file,{contentType:file.type,upsert:false});
      if(error)throw new Error(error.message);
      const url=supabase.storage.from('ak-external-clan-logos').getPublicUrl(path).data.publicUrl;
      const saved=await supabase.from('ak_ext_clans').update({logo_url:url}).eq('id',selected.id);
      if(saved.error)throw new Error(saved.error.message);
      setClanDraft(d=>({...d,logo_url:url}));await loadClans();setMessage('Logo aggiornato.');
    }catch(error){setMessage(error instanceof Error?error.message:'Caricamento logo non riuscito.');}
    finally{setLogoUploading(false);}
  }
  useEffect(()=>{if(canView)void loadClans();},[canView,loadClans]);
  // FIX31M: numeri letti soltanto con permesso Supabase; WhatsApp rapido da ogni card.
  useEffect(()=>{
    if(!canPhone||!clans.length){setQuickPhoneByClan({});return;}
    let alive=true;
    void (async()=>{
      const {data:referents,error:refError}=await supabase.from('ak_ext_contacts').select('id,external_clan_id,priority').in('external_clan_id',clans.map(c=>c.id)).eq('archived',false);
      if(refError||!referents?.length){if(alive)setQuickPhoneByClan({});return;}
      const {data:phoneRows,error:phoneError}=await supabase.from('ak_ext_contact_phones').select('contact_id,phone').in('contact_id',referents.map(c=>c.id));
      if(phoneError||!alive)return;
      const byId=new Map((phoneRows||[]).map(p=>[p.contact_id,p.phone]));
      const quick:Record<string,string>={};
      [...referents].sort((a,b)=>a.priority-b.priority).forEach(c=>{const phone=byId.get(c.id);if(phone&&!quick[c.external_clan_id])quick[c.external_clan_id]=phone;});
      setQuickPhoneByClan(quick);
    })();
    return ()=>{alive=false};
  },[canPhone,clans]);
  useEffect(()=>{if(canView)void loadDetails();},[canView,loadDetails]);
  useEffect(()=>{setEditingClan(false);setContactDraft(null);setRosterDraft(null);setPlayerDraft(null);setDetailTab('overview');},[selectedId]);
  useEffect(()=>{if(!selectedId)return;const close=(ev:KeyboardEvent)=>{if(ev.key==='Escape')setSelectedId('');};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[selectedId]);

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
  const visibleClans=useMemo(()=>clans.filter(c=>(showArchived||!c.archived)&&`${c.name} ${c.tag} ${c.notes} ${c.availability}`.toLowerCase().includes(filter.toLowerCase())&&(difficultyFilter==='ALL'||String(safeDifficulty(c.difficulty))===difficultyFilter)&&(availabilityFilter==='ALL'||(availabilityFilter==='YES'?!!c.availability.trim():!c.availability.trim()))&&c.availability.toLowerCase().includes(availabilitySearch.toLowerCase())).sort((a,b)=>order==='difficulty'?b.difficulty-a.difficulty||a.name.localeCompare(b.name):order==='priority'?a.scrim_priority-b.scrim_priority||a.name.localeCompare(b.name):a.name.localeCompare(b.name)),[clans,showArchived,filter,difficultyFilter,availabilityFilter,availabilitySearch,order]);
  const overview=useMemo(()=>({active:clans.filter(c=>!c.archived).length,easy:clans.filter(c=>!c.archived&&c.difficulty===1).length,medium:clans.filter(c=>!c.archived&&c.difficulty===2).length,hard:clans.filter(c=>!c.archived&&c.difficulty>=3).length,unknown:clans.filter(c=>!c.archived&&c.difficulty===0).length}),[clans]);
  const levelName=(n:number)=>difficultyLabels[safeDifficulty(n)]||difficultyLabels[0];
  const levelClass=(n:number)=>n===1?'easy':n===2?'medium':n>=3?'hard':'unknown';
  if(auth.loading)return <main className="container top-gap"><section className="card">Caricamento autorizzazioni…</section></main>;
  if(!auth.user)return <main className="container top-gap"><section className="card"><h1>Rubrica Clan Esterni</h1><p>Accedi per visualizzare i clan avversari e i contatti.</p><a className="btn" href="/login">Accedi</a></section></main>;
  if(!canView)return <main className="container top-gap"><section className="card"><h1>Rubrica Clan Esterni riservata</h1><p>Il tuo account non è autorizzato alla visualizzazione della Rubrica. Richiedi l'accesso allo staff.</p></section></main>;

  return <main className="container top-gap ak31j-page ak31m-page">
    <header className="card ak31m-hero">
      <div className="ak31m-hero-copy"><span className="ak-rubrica-overline">AK47DX · AREA RISERVATA</span><h1>🌐 Rubrica Clan Esterni</h1><p>Un archivio ordinato per organizzare le SCRIM. Contatti, disponibilità e roster sempre a portata di mano.</p>
        <div className="ak31m-summary"><span><b>{overview.active}</b> Clan</span><span><b>{overview.easy}</b> Normali</span><span><b>{overview.medium}</b> Intermedi</span><span><b>{overview.hard}</b> Difficili</span><span><b>{overview.unknown}</b> Da valutare</span></div>
      </div>
      <div className="ak31m-hero-emblem" aria-hidden="true"><span>AK47DX</span><b>CLAN<br/>DIRECTORY</b><small>SCRIM INTELLIGENCE</small></div>
    </header>
    <nav className="ak31m-nav" aria-label="Collegamenti rubrica"><a className="active" href="/clan-esterni">🌐 Clan Esterni</a><a href="/rubrica">📇 Rubrica interna</a><a href="/events">📅 Eventi e SCRIM</a></nav>
    {accessOpen&&rights.manage_access&&<section className="card ak31l-access">
      <div className="ak31j-section-title"><div><h2>🔐 Permessi Rubrica Clan Esterni</h2><p className="muted">Indipendenti dalla Rubrica AK47DX. Solo l'owner gestisce gli accessi.</p></div></div>
      <div className="ak31l-access-grid">
        <label className="ak31j-field"><span>Email account registrato</span><input className="input" type="email" value={accessEmail} placeholder="email@esempio.it" onChange={e=>setAccessEmail(e.target.value)}/></label>
        <label><input type="checkbox" checked={accessView} onChange={e=>{setAccessView(e.target.checked);if(!e.target.checked){setAccessEdit(false);setAccessPhone(false);}}}/> Vedere clan e roster</label>
        <label><input type="checkbox" checked={accessEdit} disabled={!accessView} onChange={e=>setAccessEdit(e.target.checked)}/> Modificare clan, referenti e roster (staff)</label>
        <label><input type="checkbox" checked={accessPhone} disabled={!accessView} onChange={e=>setAccessPhone(e.target.checked)}/> Vedere numeri WhatsApp</label>
        <button className="btn small" disabled={busy||!accessEmail.trim()} onClick={()=>void saveAccess()}>Salva autorizzazioni</button>
      </div>
      <div className="ak31l-access-list">{accessRows.map(a=><div className="ak31l-access-entry" key={a.user_id}><span><b>{a.email}</b><small>{[a.view_contacts?'Vede rubrica':'Non vede rubrica',a.edit_contacts?'Modifica':'Solo lettura',a.view_phone?'Numeri visibili':'Numeri nascosti'].join(' · ')}</small></span><button className="btn small secondary" onClick={()=>{setAccessEmail(a.email);setAccessView(a.view_contacts);setAccessEdit(a.edit_contacts);setAccessPhone(a.view_phone);}}>Modifica</button><button className="btn small danger" onClick={()=>void revokeAccess(a.user_id)}>Revoca</button></div>)}</div>
    </section>}
    {message&&<div className="ak31j-status" role="status">{message}</div>}
    <div className="ak31m-directory">
      <section className="card ak31m-controls" aria-label="Ricerca e filtri clan">
        <div className="ak31m-controls-top">
          <label className="ak31m-search"><Search size={20} aria-hidden="true"/><input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Cerca clan, tag, note o disponibilità…" aria-label="Cerca clan esterni"/></label>
          <div className="ak31m-toolbar-actions">
            {canEdit&&<button type="button" className="btn ak31m-main-action" onClick={()=>setNewClanModal(true)}><Plus size={17}/> Nuovo clan</button>}
            <button type="button" className="btn secondary" title="Aggiorna elenco" onClick={()=>void loadClans()}><RefreshCw size={17}/> <span>Aggiorna</span></button>
            {rights.manage_access&&<button type="button" className="btn secondary" onClick={()=>setAccessOpen(v=>!v)}><ShieldCheck size={17}/> Permessi</button>}
          </div>
        </div>
        <div className="ak31m-filters"><span className="ak31m-filter-caption"><SlidersHorizontal size={17}/> Filtri</span>
          <label><span>Difficoltà</span><select className="select" value={difficultyFilter} onChange={e=>setDifficultyFilter(e.target.value)}><option value="ALL">Tutti i livelli</option>{[0,1,2,3].map(n=><option key={n} value={String(n)}>{levelName(n)}</option>)}</select></label>
          <label><span>Disponibilità</span><select className="select" value={availabilityFilter} onChange={e=>setAvailabilityFilter(e.target.value)}><option value="ALL">Tutte</option><option value="YES">Indicata</option><option value="NO">Da concordare</option></select></label>
          <label><span>Giorno / orario</span><input className="input" value={availabilitySearch} onChange={e=>setAvailabilitySearch(e.target.value)} placeholder="Es. lunedì, 22:00…"/></label>
          <label><span>Ordinamento</span><select className="select" value={order} onChange={e=>setOrder(e.target.value as 'name'|'difficulty'|'priority')}><option value="name">Nome A–Z</option><option value="difficulty">Più difficili</option><option value="priority">Priorità SCRIM</option></select></label>
          {(filter||difficultyFilter!=='ALL'||availabilityFilter!=='ALL'||availabilitySearch||order!=='name')&&<button type="button" className="ak31m-reset" onClick={()=>{setFilter('');setDifficultyFilter('ALL');setAvailabilityFilter('ALL');setAvailabilitySearch('');setOrder('name')}}>Azzera filtri</button>}
        </div>
      </section>
      <div className="ak31m-directory-heading"><div><span className="ak-rubrica-overline">ARCHIVIO AVVERSARI</span><h2>Clan registrati <small>{visibleClans.length} risultati</small></h2></div><div className="ak31m-heading-actions"><label><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Mostra archiviati</label>{canEdit&&<button className="btn secondary" type="button" onClick={()=>setImportOpen(v=>!v)}>{importOpen?'Chiudi import':'📥 Importa rubrica'}</button>}</div></div>
        {newClanModal&&canEdit&&<div className="ak31m-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setNewClanModal(false)}}><section className="ak31m-dialog ak31m-create" role="dialog" aria-modal="true" aria-label="Nuovo clan esterno"><header className="ak31m-dialog-head"><div><span className="ak-rubrica-overline">NUOVO CONTATTO</span><h2>Crea un clan esterno</h2><p>Il logo, i referenti e il roster si aggiungono nella sua scheda.</p></div><button className="btn secondary" type="button" onClick={()=>setNewClanModal(false)} aria-label="Chiudi"><X size={18}/></button></header><form className="ak31m-create-form" onSubmit={e=>{e.preventDefault();if(!newClan.trim())return;void run(async()=>{
            const added=await supabase.from('ak_ext_clans').insert({clan_id:auth.clanId,name:newClan.trim(),difficulty:1}).select('id').single();errorOf(added);
            const createdId=added.data?.id;if(!createdId)throw new Error('Creazione clan non confermata dal database.');
            // Il logo e' opzionale: se l'upload fallisce, il clan resta creato senza foto.
            if(newLogoFile){
              const extension=newLogoFile.type==='image/png'?'png':newLogoFile.type==='image/webp'?'webp':'jpg';
              const logoPath=`${auth.clanId}/${createdId}/${crypto.randomUUID()}.${extension}`;
              const upload=await supabase.storage.from('ak-external-clan-logos').upload(logoPath,newLogoFile,{contentType:newLogoFile.type,upsert:false});
              if(!upload.error){const logoUrl=supabase.storage.from('ak-external-clan-logos').getPublicUrl(logoPath).data.publicUrl;
                const saved=await supabase.from('ak_ext_clans').update({logo_url:logoUrl}).eq('id',createdId);
                if(saved.error)setMessage(`Clan creato, ma logo non associato: ${saved.error.message}`);
              }else setMessage(`Clan creato, ma logo non caricato: ${upload.error.message}`);
            }
            setSelectedId(createdId);setNewClan('');setNewLogoFile(null);setNewLogoPreview('');setNewClanModal(false);
          });}}><label>Nome clan *<input autoFocus className="input" placeholder="Nome completo clan CODM" value={newClan} onChange={e=>setNewClan(e.target.value)} minLength={2} required/></label>
          <div className="ak31m-logo-editor"><div className="ak31m-logo-preview">{newLogoPreview?<img src={newLogoPreview} alt="Anteprima logo"/>:<Camera size={30}/>}</div><div><strong>Logo clan (facoltativo)</strong><p>Puoi caricarlo subito, senza inserire URL. PNG, JPG o WEBP, massimo 2 MB.</p><label className="btn secondary ak31m-upload-button"><UploadCloud size={17}/> {newLogoFile?'Cambia immagine':'Scegli immagine'}<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>2_000_000){setMessage('Logo: PNG/JPG/WEBP fino a 2 MB.');return;}setNewLogoFile(f);const reader=new FileReader();reader.onload=()=>setNewLogoPreview(String(reader.result||''));reader.readAsDataURL(f);}}/></label></div></div>
          <div className="ak31m-dialog-footer"><button type="button" className="btn secondary" onClick={()=>setNewClanModal(false)}>Annulla</button><button className="btn" disabled={busy}>Crea clan</button></div></form></section></div>}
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
        <div className="ak31m-tiles">{visibleClans.map(c=><article className={`card ak31m-tile ${c.archived?'archived':''}`} key={c.id}>
          <button type="button" className="ak31m-tile-main" onClick={()=>setSelectedId(c.id)} aria-label={`Apri scheda di ${c.name}`}>
            <span className="ak31m-tile-avatar">{c.logo_url?<img src={c.logo_url} alt="" loading="lazy"/>:<span>{c.name.slice(0,2).toUpperCase()}</span>}</span>
            <span className="ak31m-tile-info"><strong>{c.name}</strong><small>{c.tag?`${c.tag} · `:''}{c.archived?'Archiviato':c.availability||'Disponibilità da concordare'}</small><span className={`ak31m-level ${levelClass(c.difficulty)}`}>{levelName(c.difficulty)}</span>{c.notes&&<small className="ak31m-tile-notes">{c.notes}</small>}</span>
            <span className="ak31m-chevron">›</span>
          </button>
          <div className="ak31m-tile-footer"><button className="ak31m-details-link" type="button" onClick={()=>setSelectedId(c.id)}>Apri scheda</button><span className="ak31m-tile-links">{canPhone&&quickPhoneByClan[c.id]&&<a className="ak31m-quick-wa" href={whatsappUrl(quickPhoneByClan[c.id],messageForScrim(c.name))} target="_blank" rel="noopener noreferrer" title={`WhatsApp ${c.name}`}>💬 WhatsApp</a>}<a href={`/events?ak31j_opponent=${encodeURIComponent(c.name)}`} title={`Organizza SCRIM con ${c.name}`}><CalendarDays size={16}/> SCRIM</a></span></div>
        </article>)}{!visibleClans.length&&<div className="card ak31m-empty"><Search size={28}/><strong>Nessun clan trovato</strong><p>Modifica i filtri o aggiungi un nuovo clan.</p></div>}</div>
      </div>
      <div className={selected?'ak31j-content ak31m-modal-backdrop':'ak31j-content ak31m-hidden'} onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedId('')}}>{selected&&<><div className="ak31m-dialog" role="dialog" aria-modal="true" aria-label={`Scheda clan ${selected.name}`}>
        <header className="ak31m-dialog-head"><div><span className="ak-rubrica-overline">SCHEDA CLAN · AK47DX</span><h2>{selected.name}</h2><p>Referenti, disponibilità, roster e profilo avversario.</p></div><button type="button" className="btn secondary" onClick={()=>setSelectedId('')} aria-label="Chiudi scheda clan"><X size={18}/></button></header>
        <nav className="ak31l-tabs" aria-label="Sezioni rubrica clan esterno">{[
          {id:'overview',text:'Scheda e contatti'},{id:'contacts',text:`Referenti (${activeContacts.length})`},
          {id:'rosters',text:`Roster (${rosters.filter(r=>!r.archived).length})`},{id:'players',text:`Giocatori (${players.filter(p=>!p.archived).length})`}
        ].map(t=><button type="button" className={detailTab===t.id?'active':''} aria-current={detailTab===t.id?'page':undefined} key={t.id} onClick={()=>setDetailTab(t.id as typeof detailTab)}>{t.text}</button>)}</nav>
        {detailTab==='overview'&&<section className="card ak31k-clan-profile">
          <div className="ak31k-profile-heading"><div className="ak31k-profile-avatar">{selected.logo_url?<img src={selected.logo_url} alt={`Logo ${selected.name}`} />:<span>{selected.name.slice(0,2).toUpperCase()}</span>}</div><div className="ak31j-section-title"><div><span className="ak31j-kicker">SCHEDA AVVERSARIO · AK47DX</span><h2>{selected.name}</h2><span className={`ak31k-diff ${levelClass(selected.difficulty)}`}>{levelName(selected.difficulty)}</span></div><div className="ak31j-actions">
            {canEdit&&<button type="button" className="btn small secondary" onClick={()=>{setClanDraft({...selected});setEditingClan(true);}}>Modifica</button>}
            {canEdit&&<button type="button" className="btn small secondary" disabled={busy} onClick={()=>{if(!ok(`${selected.archived?'Ripristinare':'Archiviare'} ${selected.name}?`))return;void run(async()=>errorOf(await supabase.from('ak_ext_clans').update({archived:!selected.archived}).eq('id',selected.id)));}}>{selected.archived?'Ripristina':'Archivia'}</button>}
          </div></div></div>
          <div className="ak31j-pills ak31k-profile-pills"><span>Difficoltà <b>{levelName(selected.difficulty)}</b></span><span>Priorità SCRIM <b>{selected.scrim_priority}/5</b></span><span>Roster <b>{rosters.filter(x=>!x.archived).length}</b></span></div>
          <div className="ak31l-profile-actions">
            {canPhone&&activeContacts.some(c=>phones[c.id])?<a className="btn ak31l-whatsapp" target="_blank" rel="noopener noreferrer" href={whatsappUrl(phones[activeContacts.find(c=>phones[c.id])!.id],messageForScrim(selected.name))}>💬 WhatsApp · Contatta subito</a>:<span className="ak31l-phone-hint">{canPhone?'Inserisci un referente con numero WhatsApp per contattarlo':'Numeri riservati allo staff autorizzato'}</span>}
            <a className="btn small secondary" href={`/events?ak31j_opponent=${encodeURIComponent(selected.name)}`}>📅 Crea SCRIM</a>
          </div>
          <div className="ak31l-info"><div><b>🕘 Disponibilità</b><p>{selected.availability||'Da concordare'}</p></div><div><b>📝 Note sul clan</b><p>{selected.notes||'Nessuna nota inserita'}</p></div></div>
          {canEdit&&<div className="ak31m-logo-editor"><div className="ak31m-logo-preview">{selected.logo_url?<img src={selected.logo_url} alt={`Logo attuale ${selected.name}`}/>:<Camera size={30}/>}</div><div><strong>Logo del clan</strong><p>Personalizza il profilo con il logo ufficiale. PNG, JPG o WEBP, massimo 2 MB.</p><label className="btn secondary ak31m-upload-button"><UploadCloud size={17}/>{logoUploading?'Caricamento in corso…':selected.logo_url?'Sostituisci logo':'Carica logo dal computer'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={logoUploading||busy} onChange={e=>{void uploadLogo(e.target.files?.[0]);e.target.value='';}}/></label></div></div>}
          {editingClan&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();void run(async()=>{
            errorOf(await supabase.from('ak_ext_clans').update({name:clanDraft.name?.trim(),tag:clanDraft.tag||'',difficulty:clanDraft.difficulty,scrim_priority:clanDraft.scrim_priority,availability:clanDraft.availability||'',notes:clanDraft.notes||'',logo_url:clanDraft.logo_url||''}).eq('id',selected.id));setEditingClan(false);
          });}}>
            <Input label="Nome" value={clanDraft.name||''} onChange={v=>setClanDraft(d=>({...d,name:v}))}/><Input label="Tag" value={clanDraft.tag||''} onChange={v=>setClanDraft(d=>({...d,tag:v}))}/>
            <Difficulty label="Difficoltà" value={clanDraft.difficulty??0} onChange={v=>setClanDraft(d=>({...d,difficulty:v}))}/><ScrimPriority value={clanDraft.scrim_priority??3} onChange={v=>setClanDraft(d=>({...d,scrim_priority:v}))}/>
            <Input label="Giorni e orari disponibili" value={clanDraft.availability||''} onChange={v=>setClanDraft(d=>({...d,availability:v}))}/>
            <Input label="Note" value={clanDraft.notes||''} onChange={v=>setClanDraft(d=>({...d,notes:v}))}/>
            <div className="ak31j-actions"><button className="btn small" disabled={busy}>Salva clan</button><button type="button" className="btn small secondary" onClick={()=>setEditingClan(false)}>Annulla</button></div>
          </form>}
        </section>}
        {detailTab==='contacts'&&<section className="card">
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
        </section>}
        {detailTab==='rosters'&&<section className="card"><div className="ak31j-section-title"><div><h2>🛡️ Roster avversari</h2><p className="muted">Numero libero di roster; ogni giocatore può essere assegnato a più squadre.</p></div>
          {canEdit&&<button type="button" className="btn small" onClick={()=>setRosterDraft(emptyRoster())}>+ Roster</button>}</div>
          {rosterDraft&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();const d=rosterDraft;void run(async()=>{
            const payload={name:d.name.trim(),difficulty:d.difficulty,notes:d.notes};if(d.id)errorOf(await supabase.from('ak_ext_rosters').update(payload).eq('id',d.id));else errorOf(await supabase.from('ak_ext_rosters').insert({...payload,external_clan_id:selected.id}));setRosterDraft(null);
          });}}><h3>{rosterDraft.id?'Modifica roster':'Nuovo roster'}</h3><div className="ak31j-fields"><Input label="Nome roster *" value={rosterDraft.name} onChange={v=>setRosterDraft(d=>d&&({...d,name:v}))}/><Difficulty label="Difficoltà" value={rosterDraft.difficulty} onChange={v=>setRosterDraft(d=>d&&({...d,difficulty:v}))}/><Input label="Note" value={rosterDraft.notes} onChange={v=>setRosterDraft(d=>d&&({...d,notes:v}))}/></div><div className="ak31j-actions"><button className="btn small" disabled={busy||!rosterDraft.name.trim()}>Salva roster</button><button type="button" className="btn small secondary" onClick={()=>setRosterDraft(null)}>Annulla</button></div></form>}
          {rosters.filter(r=>!r.archived).map(r=><details className="ak31j-roster" key={r.id} open={undefined}>
            <summary><b>{r.name}</b> · {levelName(r.difficulty)} · {members.filter(m=>m.roster_id===r.id).length} giocatori</summary>
            {r.notes&&<p className="muted">{r.notes}</p>}
            <div className="ak31j-actions">{canEdit&&<><button type="button" className="btn small secondary" onClick={()=>setRosterDraft({id:r.id,name:r.name,difficulty:r.difficulty,notes:r.notes})}>Modifica roster</button><button type="button" className="btn small danger" onClick={()=>{if(!ok(`Archiviare il roster ${r.name}?`))return;void run(async()=>errorOf(await supabase.from('ak_ext_rosters').update({archived:true}).eq('id',r.id)));}}>Archivia</button></>}</div>
            {members.filter(m=>m.roster_id===r.id).map(m=>{const p=players.find(x=>x.id===m.player_id);return p&&!p.archived?<div className="ak31j-entry" key={m.player_id}><div><strong>{p.nickname}</strong><p>{p.role_name||'Giocatore'} · {m.is_reserve?'Riserva':'Titolare'}</p></div>{canEdit&&<div className="ak31j-actions"><button type="button" className="btn small secondary" onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_roster_players').update({is_reserve:!m.is_reserve}).eq('roster_id',r.id).eq('player_id',p.id)))}>{m.is_reserve?'Metti titolare':'Metti riserva'}</button><button type="button" className="btn small danger" onClick={()=>{if(!ok(`Togliere ${p.nickname} da ${r.name}? Il giocatore rimane nel clan.`))return;void run(async()=>errorOf(await supabase.from('ak_ext_roster_players').delete().eq('roster_id',r.id).eq('player_id',p.id)));}}>Togli</button></div>}</div>:null})}
            {canEdit&&<div className="ak31j-inline"><select aria-label={`Aggiungi giocatore a ${r.name}`} className="select" value={memberChoice[r.id]||''} onChange={e=>setMemberChoice(x=>({...x,[r.id]:e.target.value}))}><option value="">Seleziona giocatore…</option>{players.filter(p=>!p.archived&&!members.some(m=>m.roster_id===r.id&&m.player_id===p.id)).map(p=><option key={p.id} value={p.id}>{p.nickname}</option>)}</select><button type="button" disabled={busy||!memberChoice[r.id]} className="btn small" onClick={()=>void run(async()=>{errorOf(await supabase.from('ak_ext_roster_players').insert({roster_id:r.id,player_id:memberChoice[r.id]}));setMemberChoice(x=>({...x,[r.id]:''}));})}>Aggiungi</button></div>}
          </details>)}
          {!rosters.some(r=>!r.archived)&&<p className="muted">Nessun roster creato.</p>}
          {canEdit&&rosters.some(r=>r.archived)&&<details className="ak31j-roster"><summary>Roster archiviati ({rosters.filter(r=>r.archived).length})</summary>{rosters.filter(r=>r.archived).map(r=><div className="ak31j-entry" key={r.id}><b>{r.name}</b><button type="button" className="btn small secondary" disabled={busy} onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_rosters').update({archived:false}).eq('id',r.id)))}>Ripristina</button></div>)}</details>}
        </section>}
        {detailTab==='players'&&<section className="card"><div className="ak31j-section-title"><div><h2>👥 Giocatori del clan esterno</h2><p className="muted">Archivio giocatori indipendente dai roster.</p></div>{canEdit&&<button type="button" className="btn small" onClick={()=>setPlayerDraft(emptyPlayer())}>+ Giocatore</button>}</div>
          {playerDraft&&canEdit&&<form className="ak31j-form" onSubmit={e=>{e.preventDefault();const d=playerDraft;void run(async()=>{
            const payload={nickname:d.nickname.trim(),uid_codm:d.uid_codm,role_name:d.role_name,notes:d.notes};if(d.id)errorOf(await supabase.from('ak_ext_players').update(payload).eq('id',d.id));else errorOf(await supabase.from('ak_ext_players').insert({...payload,external_clan_id:selected.id}));setPlayerDraft(null);
          });}}><div className="ak31j-fields"><Input label="Nickname CODM *" value={playerDraft.nickname} onChange={v=>setPlayerDraft(d=>d&&({...d,nickname:v}))}/><Input label="UID CODM" value={playerDraft.uid_codm} onChange={v=>setPlayerDraft(d=>d&&({...d,uid_codm:v}))}/><Input label="Ruolo" value={playerDraft.role_name} onChange={v=>setPlayerDraft(d=>d&&({...d,role_name:v}))}/><Input label="Note" value={playerDraft.notes} onChange={v=>setPlayerDraft(d=>d&&({...d,notes:v}))}/></div><div className="ak31j-actions"><button className="btn small" disabled={busy||!playerDraft.nickname.trim()}>Salva giocatore</button><button type="button" className="btn small secondary" onClick={()=>setPlayerDraft(null)}>Annulla</button></div></form>}
          {players.filter(p=>!p.archived).map(p=><div key={p.id} className="ak31j-entry"><div><b>{p.nickname}</b><p>{p.role_name||'Giocatore'}{p.uid_codm?` · UID ${p.uid_codm}`:''}</p><small>{members.filter(m=>m.player_id===p.id).map(m=>rosters.find(r=>r.id===m.roster_id)?.name).filter(Boolean).join(', ')||'Senza roster'}</small></div>{canEdit&&<div className="ak31j-actions"><button type="button" className="btn small secondary" onClick={()=>setPlayerDraft({...p})}>Modifica</button><button type="button" className="btn small danger" onClick={()=>{if(!ok(`Archiviare ${p.nickname}? Non cancella la cronologia.`))return;void run(async()=>errorOf(await supabase.from('ak_ext_players').update({archived:true}).eq('id',p.id)));}}>Archivia</button></div>}</div>)}
          {!players.some(p=>!p.archived)&&<p className="muted">Non ci sono giocatori.</p>}
          {canEdit&&players.some(p=>p.archived)&&<details className="ak31j-roster"><summary>Giocatori archiviati ({players.filter(p=>p.archived).length})</summary>{players.filter(p=>p.archived).map(p=><div className="ak31j-entry" key={p.id}><b>{p.nickname}</b><button type="button" className="btn small secondary" disabled={busy} onClick={()=>void run(async()=>errorOf(await supabase.from('ak_ext_players').update({archived:false}).eq('id',p.id)))}>Ripristina</button></div>)}</details>}
        </section>}
      </div></>}</div>
  </main>;
}
