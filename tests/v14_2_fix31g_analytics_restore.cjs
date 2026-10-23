const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript');
const read = file => fs.readFileSync(file,'utf8');
const analytics = read('app/analytics/page.tsx');
const css = read('app/globals.css');
const sw = read('public/sw.js');
const version = read('app/version/page.tsx');
const check = [
  ['The original hidden analytics section was removed', !analytics.includes('<details className="v1426-advanced')],
  ['MVP and player leaderboards remain visible', analytics.includes('className="ak31g-highlight top-gap"') && analytics.includes('Top 5 MVP') && analytics.includes('Miglior K/D')],
  ['Kill leaderboard is independent of MVP rank', analytics.includes('topKillPlayers') && analytics.includes('topMvpPlayers')],
  ['All players considered before independent top 5 rankings', !analytics.includes('.slice(0, 12);') && analytics.includes('topPlayers.slice(0, 12).map')],
  ['Only allied players in player leaderboards', analytics.includes('filteredRows.filter(item => item.team_side !== "ENEMY")')],
  ['MVP distribution counts allied players only', analytics.includes('r.team_side !== "ENEMY" && r.mvp_type')],
  ['Three interactive pies and MVP chart appear in main overview', analytics.indexOf('title="MVP per giocatore"') < analytics.indexOf('aria-label="Riepilogo per stagione"')],
  ['Map mode and result pie chart present', analytics.includes('title="Mappe giocate"') && analytics.includes('title="Esito Scrim (storiche + nuove)"') && analytics.includes('title="Modalità giocate"') && analytics.includes('title="Vittorie / sconfitte"')],
  ['Opponent list is collapsible by default', analytics.includes('<details className="card top-gap v1426-table-card ak31g-opponent-accordion"') && !analytics.includes('<details open className="card top-gap v1426-table-card ak31g-opponent-accordion"')],
  ['Scrim 24h details remain available', analytics.includes('className="v1426-match-list"') && analytics.includes('groupScrims(scrimSourceMatches')],
  ['Objective-time measurements remain visible', analytics.includes('Tempo obiettivo per giocatore')],
  ['Full map and player tables remain visible', analytics.includes('Migliori giocatori per mappa') && analytics.includes('Top player filtrati')],
  ['Correct pie/donut distinction and mobile cards', css.includes('.ak31g-graphs .big-pie.chart-click-v139:not(.donut-v139)::after{display:none}') && css.includes('@media(max-width:650px){.ak31g-leaderboards')],
  ['PWA cache updated', sw.includes('fix31g-statistiche-mvp-grafici-clan')],
  ['Version marker updated', version.includes('FIX31G')],
];
for(const [label,ok] of check) assert.ok(ok,`FIX31G: ${label}`);
for(const file of ['app/analytics/page.tsx','app/version/page.tsx']){
 const node=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 assert.equal(node.parseDiagnostics.length,0,`Parse errors in ${file}: ${node.parseDiagnostics.map(d=>d.messageText).join('; ')}`);
}
console.log(`FIX31G: ${check.length} feature checks passed and TSX syntax verified.`);
