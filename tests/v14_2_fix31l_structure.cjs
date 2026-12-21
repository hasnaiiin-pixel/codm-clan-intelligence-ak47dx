const fs=require('fs'); const assert=require('assert');
const read=p=>fs.readFileSync(p,'utf8');
const page=read('app/clan-esterni/page.tsx');const css=read('app/fix31l.css');const sql=read('supabase/UPDATE_V14_2_FIX31L_RUBRICA_ESTERNA_ACCESSI_LOGHI.sql');
for(const key of ['ak31l_my_access','ak31l_access_save','ak31l_access_list','ak31l_access_revoke','uploadLogo','availabilityFilter','availabilitySearch','ak31l-whatsapp','ak31l-head','difficultyLabels']) assert(page.includes(key),'Missing page '+key);
for(const key of ['ak_ext_access','ak31l_can','ak31j_ext_read','ak31j_ext_write','ak-external-clan-logos','ak31j_ext_phone_sel']) assert(sql.includes(key),'Missing SQL '+key);
assert(css.includes('.ak31l-layout'));
assert(read('app/layout.tsx').includes("import './fix31l.css';"));
const side=read('src/components/MobileSidebar.tsx');assert(side.includes('extVisible')&&side.includes("audience: 'external'"));
console.log('FIX31L: struttura, permessi, logo e filtri OK');
