const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript');
const read = p => fs.readFileSync(p,'utf8');
const file = 'src/lib/analyticsPlayerIdentity.ts';
const source = read(file);
const js = ts.transpileModule(source, {fileName:file, compilerOptions:{target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS}}).outputText;
const sandbox = {exports:{}}; vm.runInNewContext(js,sandbox,{filename:file});
const {analyticsPlayerIdentity, normalizeAnalyticsNickname} = sandbox.exports;
const roster = new Map([
 ['id-mirza',{id:'id-mirza',nickname:'ѦҞঐMIRZA',clan_name:'AK47DX'}],
 ['id-afrodite',{id:'id-afrodite',nickname:'ѦҞঐAFRODITE',clan_name:'AK47DX'}],
]);
const mismatched = analyticsPlayerIdentity({id:'score-1',player_id:'id-mirza',nickname_resolved:'AFRODITE'},roster);
assert.equal(mismatched.id,'id-mirza');
assert.equal(mismatched.name,'ѦҞঐMIRZA');
assert.equal(mismatched.needsReview,true,'flag suspect OCR instead of impersonating another profile');
const separate = analyticsPlayerIdentity({id:'score-2',player_id:'id-afrodite',nickname_resolved:'AFRODITE'},roster);
assert.equal(separate.id,'id-afrodite');assert.equal(separate.name,'ѦҞঐAFRODITE');assert.equal(separate.needsReview,false);
assert.notEqual(mismatched.key,separate.key,'do not merge AFRODITE and MIRZA');
const unknown = analyticsPlayerIdentity({id:'score-3',player_id:null,nickname_raw:'AFRODITE'},roster);
assert.equal(unknown.id,'','OCR alone never authorizes a linked profile');
const stale = analyticsPlayerIdentity({id:'score-4',player_id:'deleted-id',nickname_raw:'AFRODITE'},roster);
assert.equal(stale.id,'');assert.equal(stale.needsReview,true);
assert.equal(normalizeAnalyticsNickname('ѦҞঐMirza'),normalizeAnalyticsNickname('MIRZA'));
const current = analyticsPlayerIdentity({id:'score-5',player_id:'id-mirza',nickname_resolved:'ѦҞঐMirza'},roster);
assert.equal(current.needsReview,false);
const analytics = read('app/analytics/page.tsx');
const checks = [
 ['roster map is keyed by real player ID',analytics.includes('const rosterById = useMemo')],
 ['leaderboards use verified identity helper', analytics.includes('const identity = analyticsPlayerIdentity(row, rosterById);')],
 ['chart MVP names based on canonical player',analytics.includes('key: analyticsPlayerIdentity(r, rosterById).name')],
 ['ranking links use verified profile ID',analytics.includes('href={`/players/${player.id}`}')],
 ['suspicious relations visible to staff',analytics.includes('inconsistentRows.length > 0')],
 ['match export includes audit columns',analytics.includes('ASSOCIAZIONE_DA_VERIFICARE')],
 ['FIX31H public tournament preserved',fs.existsSync('tests/v14_2_fix31h_public_bracket.cjs')],
 ['FIX31G statistics preserved',analytics.includes('topMvpPlayers') && analytics.includes('Esito Scrim (storiche + nuove)')],
];
checks.forEach(([label, condition])=>assert.ok(condition,label));
for (const f of ['app/analytics/page.tsx',file,'app/version/page.tsx']){
 const ast = ts.createSourceFile(f,read(f),ts.ScriptTarget.Latest,true,f.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 assert.equal(ast.parseDiagnostics.length,0,`${f}: ${ast.parseDiagnostics.map(x=>x.messageText)}`);
}
console.log(`FIX31I: 6 real-world identity cases, ${checks.length} integration guards and 3 TS/TSX parsers passed.`);
