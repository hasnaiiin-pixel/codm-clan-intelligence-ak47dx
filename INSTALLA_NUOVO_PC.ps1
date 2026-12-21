# AK47DX FIX31J TEST — installer per PC nuovo. Non modifica main su GitHub.
param([string]$ProjectDir = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'AK47DX_Clan_Manager'))
$ErrorActionPreference = 'Stop'
$RepoUrl='https://github.com/hasnaiiin-pixel/codm-clan-intelligence-ak47dx.git'
$BaseCommit='365ba929d8cbef15c732f9a5ee5ba90e54447bea' # FIX31I verificata
$Installer=Join-Path $PSScriptRoot 'INSTALLA_FIX31J.py'
function Require-Command($name){
 if (-not (Get-Command $name -ErrorAction SilentlyContinue)) { throw "Manca $name. Installa il programma e riapri PowerShell." }
}
try {
 Require-Command 'git'; Require-Command 'npm'; Require-Command 'node'
 $python=(Get-Command python -ErrorAction SilentlyContinue)
 $py=(Get-Command py -ErrorAction SilentlyContinue)
 if(-not $python -and -not $py){ throw 'Manca Python: installa Python 3 e riprova.' }
 $nodeVersion = (& node -p "process.versions.node").Trim()
 $nodeMajor = [int]($nodeVersion.Split('.')[0])
 if($nodeMajor -notin @(22,24,26)){throw "Node $nodeVersion non supportato dall'installer FIX31J. Usare Node 22, 24 o 26."}
 if($nodeMajor -eq 26){
   Write-Host "Node $nodeVersion rilevato: installer FIX31J compatibile, adeguo anche package.json e package-lock.json." -ForegroundColor Cyan
   Write-Warning 'La base Next.js 14 e fuori dal supporto ufficiale. La compatibilita di esecuzione con Node 26 sara verificata dai test e dalla compilazione.'
 }
 if(-not (Test-Path $Installer)){throw "Installer FIX31J mancante nello ZIP: $Installer"}
 $parent=Split-Path -Parent $ProjectDir
 if(-not (Test-Path $parent)){New-Item -ItemType Directory -Force -Path $parent | Out-Null}
 if(-not (Test-Path $ProjectDir)) {
   Write-Host 'Scarico il progetto COMPLETO originale FIX31I dal repository GitHub...' -ForegroundColor Cyan
   & git clone --branch main $RepoUrl $ProjectDir
   if ($LASTEXITCODE -ne 0){throw 'git clone fallito: controlla Internet, credenziali GitHub e indirizzo.'}
   & git -C $ProjectDir switch -c fix31j-test $BaseCommit
   if ($LASTEXITCODE -ne 0){throw 'Impossibile creare ramo di test da FIX31I.'}
 } else {
   if (-not (Test-Path (Join-Path $ProjectDir 'README_FIX31I_PROFILI_STATISTICHE.md'))) {
     throw 'Cartella gia presente ma non riconosciuta come FIX31I/FIX31J. Specifica una cartella diversa.'
   }
   Write-Host 'Uso il progetto esistente; nessun clone e nessuna operazione di reset.' -ForegroundColor Yellow
 }
 Write-Host 'Applico le modifiche FIX31J e attivo la funzione di importazione...' -ForegroundColor Cyan
 if($python){ & python $Installer $ProjectDir }else{ & py -3 $Installer $ProjectDir }
 if ($LASTEXITCODE -ne 0){throw 'Installazione patch interrotta. Verifica gli errori sopra.'}
 Push-Location $ProjectDir
 try{
   Write-Host 'Installo dipendenze NPM...' -ForegroundColor Cyan
   & npm ci --legacy-peer-deps
   if($LASTEXITCODE -ne 0){throw 'npm ci non riuscito.'}
   & node tests/v14_2_fix31j_structure.cjs
   if($LASTEXITCODE -ne 0){throw 'Test FIX31J non superato.'}
   & node tests/v14_2_fix31j_import.cjs
   if($LASTEXITCODE -ne 0){throw 'Test importazione non superato.'}
   & node tests/v14_2_fix31j_node26.cjs
   if($LASTEXITCODE -ne 0){throw 'Test compatibilita Node non superato.'}
   Write-Host 'Compilazione Next.js...' -ForegroundColor Cyan
   & npm run build
   if($LASTEXITCODE -ne 0){throw 'Build fallita. Controlla log e configurazione .env.local.'}
 } finally { Pop-Location }
 Write-Host 'Esporto anche lo ZIP dei SORGENTI COMPLETI sul tuo PC...' -ForegroundColor Cyan
 if($python){ & python (Join-Path $PSScriptRoot 'ESPORTA_SORGENTI_COMPLETI.py') $ProjectDir }else{ & py -3 (Join-Path $PSScriptRoot 'ESPORTA_SORGENTI_COMPLETI.py') $ProjectDir }
 if($LASTEXITCODE -ne 0){throw 'Esportazione ZIP sorgenti non riuscita.'}
 Write-Host ''
 Write-Host 'PRONTO PER I PASSI SQL E LA PROVA LOCALE.' -ForegroundColor Green
 Write-Host "Progetto installato: $ProjectDir"
 Write-Host 'SUPABASE SQL EDITOR (in ordine):'
 Write-Host "  1. $(Join-Path $ProjectDir 'supabase/UPDATE_V14_2_FIX31J_CLAN_ESTERNI_TEAM_INTERNI.sql')"
 Write-Host "  2. $(Join-Path $ProjectDir 'supabase/UPDATE_V14_2_FIX31J_IMPORT_CLAN_ESTERNI.sql')"
 Write-Host 'IMPORTA: Rubrica Clan Esterni -> Importa rubrica CSV / Excel -> seleziona il file in /import/'
 Write-Host "TEST LOCALE: cd `"$ProjectDir`"; npm run dev; apri http://localhost:3000/clan-esterni"
 if(-not (Test-Path (Join-Path $ProjectDir '.env.local'))){
   Write-Warning 'Manca .env.local: ricrea le 2 variabili NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY prima di usare i dati reali.'
 }
 Write-Host 'ZIP SORGENTI COMPLETI creato nella cartella Documenti, accanto al progetto. Nessun push su GitHub eseguito.'
} catch {
 Write-Host "ERRORE: $($_.Exception.Message)" -ForegroundColor Red
 exit 1
}
