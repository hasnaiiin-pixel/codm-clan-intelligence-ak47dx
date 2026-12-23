'use client';

import {useCallback,useEffect,useMemo,useState} from 'react';
import {supabase} from '@/lib/supabaseClient';
import {ShieldCheck,RefreshCw,Save,Users,LockKeyhole} from 'lucide-react';

type User={id:string;email?:string|null;display_name?:string|null;player_nickname?:string|null;role?:string|null};
type InternalGrant={user_id:string;email:string;flags:Record<string,boolean>};
type ExternalGrant={user_id:string;email:string;view_contacts:boolean;edit_contacts:boolean;view_phone:boolean};
type ExtFlags={view_contacts:boolean;edit_contacts:boolean;view_phone:boolean};
const INTERNAL_FLAGS:[string,string,string][]=[
 ['view_contacts','Visualizza rubrica','Nickname e UID CODM'],
 ['view_private_details','Schede complete','Dati riservati, anagrafica e informazioni private'],
 ['view_phone','Numeri e WhatsApp','Visualizza i numeri telefonici'],
 ['view_social','Social e foto','Visualizza social e immagini private'],
 ['view_notes','Note riservate','Leggi le annotazioni interne'],
 ['edit_contacts','Modifica contatti','Crea e aggiorna le schede'],
 ['change_nickname','Cambia nickname','Modifica i nickname CODM'],
 ['archive_contacts','Archivia contatti','Sposta contatti in archivio'],
 ['export_shared','Esporta contatti condivisibili','Esportazione autorizzata dei dati'],
 ['export_staff','Esportazione staff','Esportazione completa riservata']
];
const OFF:ExtFlags={view_contacts:false,edit_contacts:false,view_phone:false};

export default function RubricaPermissions({users,clanId,fixedUser}:{users:User[];clanId:string;fixedUser?:User}){
 const [selectedId,setSelectedId]=useState(fixedUser?.id || '');
 const [internal,setInternal]=useState<InternalGrant[]>([]);
 const [external,setExternal]=useState<ExternalGrant[]>([]);
 const [loaded,setLoaded]=useState(false);
 const [busy,setBusy]=useState<'internal'|'external'|''>('');
 const [notice,setNotice]=useState('');
 const [internalDraft,setInternalDraft]=useState<Record<string,boolean>>({});
 const [externalDraft,setExternalDraft]=useState<ExtFlags>(OFF);
 const [open,setOpen]=useState(!!fixedUser);
 const user=useMemo(()=>fixedUser || users.find(x=>x.id===selectedId),[users,selectedId,fixedUser]);
 const reload=useCallback(async()=>{
  if(!clanId)return;
  setLoaded(false);setNotice('');
  const [a,b]=await Promise.all([
   supabase.rpc('ak_rubrica_list_access'),
   supabase.rpc('ak31l_access_list',{p_clan:clanId})
  ]);
  if(a.error||b.error) setNotice('Controllo permessi: '+[a.error?.message&&('Rubrica interna: '+a.error.message),b.error?.message&&('Clan Esterni: '+b.error.message)].filter(Boolean).join(' | '));
  if(!a.error) setInternal((Array.isArray(a.data)?a.data:[]) as InternalGrant[]);
  if(!b.error) setExternal((Array.isArray(b.data)?b.data:[]) as ExternalGrant[]);
  setLoaded(true);
 },[clanId]);
 useEffect(()=>{if(open)void reload();},[open,reload]);
 useEffect(()=>{if(selectedId&&!users.some(x=>x.id===selectedId))setSelectedId('');},[users,selectedId]);
 useEffect(()=>{
  const i=internal.find(x=>x.user_id===selectedId);
  const e=external.find(x=>x.user_id===selectedId);
  setInternalDraft({...i?.flags});
  setExternalDraft(e?{view_contacts:!!e.view_contacts,edit_contacts:!!e.edit_contacts,view_phone:!!e.view_phone}:{...OFF});
 },[selectedId,internal,external]);
 const editable=!!user?.email&&user.role!=='owner';
 function toggleInternal(key:string,value:boolean){setInternalDraft(prev=>{
  const next={...prev,[key]:value};
  if(key==='view_contacts'&&!value){for(const [k] of INTERNAL_FLAGS)next[k]=false;}
  if(key==='export_shared'&&value)next.view_phone=true;
  if(key==='view_phone'&&!value)next.export_shared=false;
  if(key!=='view_contacts'&&value)next.view_contacts=true;
  return next;
 });}
 function toggleExternal(key:keyof ExtFlags,value:boolean){setExternalDraft(prev=>{
  const next={...prev,[key]:value};
  if(key==='view_contacts'&&!value){next.edit_contacts=false;next.view_phone=false;}
  if(key!=='view_contacts'&&value)next.view_contacts=true;
  return next;
 });}
 async function saveInternal(){if(!user?.email||!editable)return;setBusy('internal');setNotice('Salvataggio permessi Rubrica interna...');
  const {error}=await supabase.rpc('ak_rubrica_set_access',{p_email:user.email,p_flags:internalDraft});
  setBusy('');if(error)setNotice('Rubrica interna: '+error.message);else{setNotice('Permessi Rubrica interna aggiornati per '+user.email);await reload();}
 }
 async function saveExternal(){if(!user?.email||!editable||!clanId)return;setBusy('external');setNotice('Salvataggio permessi Clan Esterni...');
  const {error}=await supabase.rpc('ak31l_access_save',{p_clan:clanId,p_email:user.email,p_view:externalDraft.view_contacts,p_edit:externalDraft.edit_contacts,p_phone:externalDraft.view_phone});
   // ak31o-permissions-changed: aggiorna subito il menu dell'Owner.
   if(!error)window.dispatchEvent(new Event('ak47dx-rubriche-permissions-changed'));
  setBusy('');if(error)setNotice('Clan Esterni: '+error.message);else{setNotice('Permessi Clan Esterni aggiornati per '+user.email);await reload();}
 }
 return <section className="card top-gap ak31n-manager" id="gestione-permessi-rubriche">
  <div className="ak31n-title"><div><p className="eyebrow">🔐 OWNER CENTER · GESTIONE UTENTI</p><h2><ShieldCheck size={21} aria-hidden/> Permessi rubriche</h2><p className="muted">Autorizzazioni individuali indipendenti dal ruolo CODM. Un unico pannello per Rubrica interna e Clan Esterni.</p></div><button type="button" className="btn secondary" onClick={()=>setOpen(x=>!x)}>{open?'Chiudi permessi':'Gestisci permessi'}</button></div>
  {open&&<>{!fixedUser&&<div className="ak31n-toolbar"><label><span>Utente registrato</span><select className="select" value={selectedId} onChange={e=>{setSelectedId(e.target.value);setNotice('');}}><option value="">Seleziona un account</option>{users.filter(x=>x.email).sort((a,b)=>String(a.email).localeCompare(String(b.email))).map(x=><option key={x.id} value={x.id}>{x.player_nickname||x.display_name||x.email} · {x.email} · {x.role||'registrato'}</option>)}</select></label><button type="button" className="btn small secondary" disabled={!clanId} onClick={()=>void reload()}><RefreshCw size={16}/> Aggiorna</button></div>}
  {notice&&<p className="notice" role="status">{notice}</p>}
  {!clanId&&<p className="notice">Nessun clan associato: verifica la configurazione dell'account Owner.</p>}
  {!loaded&&clanId&&<p className="muted">Verifica autorizzazioni...</p>}
  {loaded&&!selectedId&&<div className="ak31n-empty"><Users size={24}/><p>Seleziona un utente dalla lista per vedere e modificare i suoi accessi.</p></div>}
  {loaded&&user&&<><div className="ak31n-user"><strong>{user.player_nickname||user.display_name||user.email}</strong><span>{user.email}</span><small>Ruolo sito: {user.role||'registrato'}</small></div>
  {user.role==='owner'&&<p className="notice"><LockKeyhole size={16}/> L'Owner conserva l'accesso amministrativo. Per sicurezza i permessi Owner non si modificano qui.</p>}
  <div className="ak31n-cols">
   <section className="ak31n-panel"><header><h3>🎮 Rubrica interna AK47DX</h3><span>{INTERNAL_FLAGS.filter(([k])=>internalDraft[k]).length} permessi attivi</span></header><div className="ak31n-checks">{INTERNAL_FLAGS.map(([key,label,description])=><label key={key} className="ak31n-check"><input type="checkbox" disabled={!editable||!!busy} checked={!!internalDraft[key]} onChange={e=>toggleInternal(key,e.target.checked)}/><span><b>{label}</b><small>{description}</small></span></label>)}</div><button type="button" className="btn" disabled={!editable||!!busy} onClick={()=>void saveInternal()}><Save size={16}/> Salva permessi interni</button></section>
   <section className="ak31n-panel"><header><h3>🌐 Rubrica Clan Esterni</h3><span>{Object.values(externalDraft).filter(Boolean).length} permessi attivi</span></header><div className="ak31n-checks">{([['view_contacts','Visualizza Clan Esterni','Accede a elenco, schede, note e roster'],['view_phone','Numeri e WhatsApp','Vede e può utilizzare i numeri autorizzati'],['edit_contacts','Modifica Clan Esterni','Crea, modifica e archivia (solo ruoli Staff/Coach/Owner)']] as [keyof ExtFlags,string,string][]).map(([key,label,description])=><label key={key} className="ak31n-check"><input type="checkbox" disabled={!editable||!!busy} checked={!!externalDraft[key]} onChange={e=>toggleExternal(key,e.target.checked)}/><span><b>{label}</b><small>{description}</small></span></label>)}</div><p className="muted">La modifica richiede anche il ruolo Staff, Coach oppure Owner attivo: lo impone Supabase.</p><button type="button" className="btn" disabled={!editable||!!busy} onClick={()=>void saveExternal()}><Save size={16}/> Salva permessi esterni</button></section>
  </div></>}
  </>}
 </section>;
}
