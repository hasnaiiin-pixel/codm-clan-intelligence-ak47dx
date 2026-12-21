#!/usr/bin/env python3
"""Crea sul PC un archivio COMPLETO dei sorgenti FIX31J, senza dipendenze/credenziali."""
from pathlib import Path
import sys, zipfile, os

root=Path(sys.argv[1] if len(sys.argv)>1 else '.').expanduser().resolve()
if not (root/'app/clan-esterni/page.tsx').exists() or not (root/'package.json').exists():
    raise SystemExit('ERRORE: specifica la cartella del progetto FIX31J installato.')
output=root.parent/'AK47DX_V14_2_FIX31J_TEST_SORGENTI_COMPLETI.zip'
skip_dirs={'.git','.next','node_modules','.vercel','__pycache__','.cache','dist','build','.turbo'}
skip_files={'.env','.env.local','.env.production','.env.development','.env.test','Thumbs.db'}
count=0
with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=7) as z:
    for folder,dirs,files in os.walk(root):
        dirs[:]=[d for d in dirs if d not in skip_dirs and not d.startswith('_BACKUP_')]
        for name in files:
            if name in skip_files or name.startswith('.env.') or name.endswith(('.log','.pyc')):
                continue
            path=Path(folder)/name
            if path.is_symlink() or path.stat().st_size>30_000_000: continue
            rel=path.relative_to(root)
            z.write(path,rel.as_posix())
            count+=1
print(f'Sorgenti completi esportati: {output} ({count} file).')
print('Esclusi .env.local, .git, node_modules, .next e cache: inserire i dati Supabase separatamente.')
