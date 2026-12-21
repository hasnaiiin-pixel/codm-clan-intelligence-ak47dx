#!/usr/bin/env python3
"""Installa FIX31J sopra CODM V14.2 FIX31I mantenendo gli originali in backup."""
from pathlib import Path
import shutil, sys, datetime, json

root = Path(sys.argv[1] if len(sys.argv)>1 else '.').expanduser().resolve()
patch = Path(__file__).resolve().parent
if not (root/'app/analytics/page.tsx').is_file() or not (root/'src/components/MobileSidebar.tsx').is_file():
    raise SystemExit('ERRORE: specifica la cartella sorgente di AK47DX FIX31I, non la cartella ZIP.')
if not (root/'README_FIX31I_PROFILI_STATISTICHE.md').exists():
    raise SystemExit('ERRORE: la base non sembra FIX31I. Nessuna modifica applicata.')
backup = root.parent / (root.name + '_BACKUP_FIX31J') / datetime.datetime.now().strftime('%Y%m%d_%H%M%S')

def replace_file(rel, needle, replacement):
    path=root/rel
    content=path.read_text(encoding='utf-8')
    if replacement in content: print('Già aggiornato:',rel);return
    if needle not in content:raise SystemExit(f'STRUTTURA DIVERSA per {rel}. Nessuna sostituzione automatica: verifica la base.')
    destination=backup/rel;destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(path,destination)
    path.write_text(content.replace(needle,replacement,1),encoding='utf-8')
    print('Aggiornato:',rel)

# Verifiche preventive prima di modificare il progetto.
checks={
 'app/layout.tsx':("import './globals.css';", "import './fix31j.css';"),
 'src/components/MobileSidebar.tsx':("  { href: '/rubrica', label: 'Rubrica Clan', emoji: '📇', group: 'Area riservata', audience: 'rubrica' },", "{ href: '/clan-esterni'"),
 'app/analytics/page.tsx':('<h1>Panoramica statistiche</h1>', 'className="ak31j-analytics-link"'),
 'app/events/page.tsx':('  const canWrite = auth.canWrite;', 'ak31j_opponent'),
 'app/version/page.tsx':('CODM CLAN MANAGER V14.2 FIX31I', 'CODM CLAN MANAGER V14.2 FIX31J'),
}
for rel,(needle,already_added) in checks.items():
    txt=(root/rel).read_text(encoding='utf-8')
    if needle not in txt and already_added not in txt:
        raise SystemExit(f'ERRORE: {rel} non corrisponde alla FIX31I attesa. Nessuna modifica applicata.')

def enable_node26():
    """Allinea il solo vincolo Node della FIX31I, mantenendo intatte le dipendenze/lockfile."""
    for rel in ('package.json', 'package-lock.json'):
        target = root / rel
        if not target.is_file():
            raise SystemExit(f'ERRORE: manca {rel}; impossibile configurare Node 26 senza pacchetto completo.')
        data = json.loads(target.read_text(encoding='utf-8'))
        node_target = data['packages'][''].get('engines') if rel == 'package-lock.json' else data.get('engines')
        if not isinstance(node_target, dict) or 'node' not in node_target:
            raise SystemExit(f'ERRORE: engines.node non trovato in {rel}.')
        previous = node_target['node']
        expected = '^22.0.0 || ^24.0.0 || ^26.0.0'
        if previous == expected:
            print('Gia configurato per Node 26:', rel)
            continue
        if previous not in ('>=22.0.0 <25', '>=22.0.0 <27'):
            raise SystemExit(f'ERRORE: engines.node sconosciuto in {rel}: {previous!r}; nessuna modifica automatica.')
        content = target.read_text(encoding='utf-8')
        if content.count(f'"node": "{previous}"') != 1:
            raise SystemExit(f'ERRORE: vincolo node inatteso in {rel}; nessuna sostituzione automatica.')
        b = backup / rel
        b.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(target, b)
        target.write_text(content.replace(f'"node": "{previous}"', f'"node": "{expected}"', 1), encoding='utf-8')
        print(f'Compatibilita Node 22/24/26 attivata in {rel}: {previous} -> {expected}')

# Verifica dei metadati prima di applicare le nuove pagine.
for rel in ('package.json', 'package-lock.json'):
    f = root / rel
    if not f.is_file():
        raise SystemExit(f'ERRORE: {rel} non trovato, progetto incompleto.')
    raw=json.loads(f.read_text(encoding='utf-8'))
    engine = raw['packages'][''].get('engines',{}).get('node') if rel == 'package-lock.json' else raw.get('engines',{}).get('node')
    if engine not in ('>=22.0.0 <25','>=22.0.0 <27','^22.0.0 || ^24.0.0 || ^26.0.0'):
        raise SystemExit(f'ERRORE: {rel} non e FIX31I/FIX31J attesa: engines.node={engine!r}')

enable_node26()

for rel in ['app/clan-esterni/page.tsx','app/analytics/team/page.tsx','app/fix31j.css','supabase/UPDATE_V14_2_FIX31J_CLAN_ESTERNI_TEAM_INTERNI.sql','README_FIX31J_TEST.md','README_FIX31J_IMPORT_NUOVO_PC.md','tests/v14_2_fix31j_structure.cjs','tests/v14_2_fix31j_import.cjs','tests/v14_2_fix31j_node26.cjs','supabase/VERIFICA_FIX31J_SOLO_LETTURA.sql','supabase/UPDATE_V14_2_FIX31J_IMPORT_CLAN_ESTERNI.sql','import/AK47DX_CLAN_ESTERNI_26_IMPORT.csv','import/AK47DX_CLAN_ESTERNI_26_IMPORT.xlsx']:
    src=patch/rel;dst=root/rel;dst.parent.mkdir(parents=True,exist_ok=True)
    if dst.exists() and dst.read_bytes()!=src.read_bytes():
        saved=backup/rel;saved.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(dst,saved)
    shutil.copy2(src,dst)
    print('Installato:',rel)
replace_file('app/layout.tsx', "import './globals.css';", "import './globals.css';\nimport './fix31j.css';")
replace_file('src/components/MobileSidebar.tsx',
 "  { href: '/rubrica', label: 'Rubrica Clan', emoji: '📇', group: 'Area riservata', audience: 'rubrica' },",
 "  { href: '/rubrica', label: 'Rubrica Clan', emoji: '📇', group: 'Area riservata', audience: 'rubrica' },\n  { href: '/clan-esterni', label: 'Clan Esterni', emoji: '🌐', group: 'Area riservata', audience: 'rubrica' },\n  { href: '/analytics/team', label: 'Statistiche Team', emoji: '⚔️', group: 'Player', audience: 'player' },")
replace_file('app/analytics/page.tsx', '<h1>Panoramica statistiche</h1>',
 '<h1>Panoramica statistiche</h1>\n        <a className="ak31j-analytics-link" href="/analytics/team">⚔️ Statistiche Team Interni · Doomsdey / Nightmare / Phobia</a>')
replace_file('app/events/page.tsx', '  const canWrite = auth.canWrite;',
 "  const canWrite = auth.canWrite;\n\n  // FIX31J: precompila il clan avversario partendo dalla Rubrica Clan Esterni.\n  useEffect(() => {\n    const opponent = new URLSearchParams(window.location.search).get('ak31j_opponent');\n    if (!opponent || opponent.length > 100) return;\n    updateTeamName('B', opponent);\n    setEventType('scrim');\n    setMessage(`Clan avversario ${opponent} già selezionato: completa data e dettagli della SCRIM.`);\n  }, []);")
replace_file('app/version/page.tsx','CODM CLAN MANAGER V14.2 FIX31I' ,'CODM CLAN MANAGER V14.2 FIX31J TEST')
print('\nFIX31J applicata. File precedenti salvati in',backup)
print('PROSSIMI PASSI: esegui i 2 SQL FIX31J in Supabase Editor in ordine; importa 26 clan dalla pagina /clan-esterni, npm ci --legacy-peer-deps, npm run build con Node 22, 24 o 26; deploy in TEST.')
