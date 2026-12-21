/* FIX31J structural smoke test. Database and Next.js compilation are separate checks. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root,p),'utf8');
const routes = ['app/clan-esterni/page.tsx','app/analytics/team/page.tsx'];
for(const p of routes)assert.ok(fs.existsSync(path.join(root,p)), `${p} missing`);
assert.match(read('src/components/MobileSidebar.tsx'), /\/clan-esterni/);
assert.match(read('src/components/MobileSidebar.tsx'), /\/analytics\/team/);
assert.match(read('app/events/page.tsx'), /ak31j_opponent/);
assert.match(read('app/layout.tsx'), /fix31j\.css/);
assert.match(read('app/version/page.tsx'), /FIX31J/);
const sql=read('supabase/UPDATE_V14_2_FIX31J_CLAN_ESTERNI_TEAM_INTERNI.sql');
for(const table of ['ak_ext_clans','ak_ext_contacts','ak_ext_contact_phones','ak_ext_rosters','ak_ext_players','ak_ext_roster_players','ak_internal_teams','ak_internal_team_players','ak_internal_match_teams'])assert.match(sql,new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}`));
assert.match(sql,/view_phone/);
assert.match(read('supabase/UPDATE_V14_2_FIX31J_IMPORT_CLAN_ESTERNI.sql'),/ak31j_bulk_import_clans/);
assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
assert.match(sql,/DOOMSDEY/);
assert.match(sql,/NIGHTMARE/);
assert.match(sql,/PHOBIA/);
const ts=require('typescript');
for(const p of [...routes,'app/events/page.tsx','app/analytics/page.tsx','src/components/MobileSidebar.tsx','app/layout.tsx','app/version/page.tsx']){
 const o=ts.transpileModule(read(p),{fileName:p,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ES2022}});
 const errors=(o.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
 assert.equal(errors.length,0,`${p}: ${errors.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')).join('; ')}`);
}
console.log('FIX31J: verifica file, pagine, RLS SQL e sintassi TS/TSX superata.');
console.log('Restano da verificare npm run build e SQL/database di TEST.');
