"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/lib/supabaseClient";
import { kdRatio, winRate, normalizeGameMode, modeLabel } from "@/lib/statistics";
import type { Match, MatchPlayerStat, Player } from "@/lib/types";
import { countResults, normalizeOpponent } from "@/lib/seasonOpponentStats";
import { groupScrims, summarizeScrims } from "@/lib/scrimAggregation";
import { analyticsPlayerIdentity } from "@/lib/analyticsPlayerIdentity";

type StatRow = MatchPlayerStat & {
  players?: { nickname: string; clan_name?: string | null } | null;
  matches?: {
    mode: string;
    result: string;
    map_name: string | null;
    match_date: string;
    season_id?: string | null;
  } | null;
};

type ScoreboardRow = {
  id: string;
  match_id: string;
  player_id: string | null;
  nickname_raw: string | null;
  nickname_resolved: string | null;
  team_color: "blue" | "red";
  team_side: "ALLY" | "ENEMY";
  team_rank: number | null;
  kills: number;
  deaths: number;
  assists: number;
  mvp_type: string | null;
  objective_time_seconds?: number | null;
  objective_time_text?: string | null;
  players?: { nickname: string; clan_name?: string | null } | null;
};

// Unisce lo scoreboard OCR con i record K/D/A della vecchia struttura senza duplicare
// lo stesso giocatore nella stessa partita: la riga scoreboard prevale.
function combinePlayerRows(board: ScoreboardRow[], legacy: StatRow[]): ScoreboardRow[] {
  const seen = new Set<string>();
  const addKeys = (matchId: string, id?: string | null, name?: string | null) => {
    if (id) seen.add(`${matchId}:id:${id}`);
    if (name?.trim()) seen.add(`${matchId}:name:${name.trim().toLocaleLowerCase('it-IT')}`);
  };
  for (const row of board) addKeys(row.match_id, row.player_id, row.nickname_resolved || row.nickname_raw || row.players?.nickname);
  const result = [...board];
  for (const row of legacy) {
    const idKey = row.player_id && `${row.match_id}:id:${row.player_id}`;
    const name = row.players?.nickname || '';
    const nameKey = name && `${row.match_id}:name:${name.trim().toLocaleLowerCase('it-IT')}`;
    if ((idKey && seen.has(idKey)) || (nameKey && seen.has(nameKey))) continue;
    result.push({
      id: `legacy:${row.id}`, match_id: row.match_id, player_id: row.player_id || null,
      nickname_raw: name || null, nickname_resolved: name || null,
      team_color: row.team_side === 'ENEMY' ? 'red' : 'blue',
      team_side: row.team_side === 'ENEMY' ? 'ENEMY' : 'ALLY',
      team_rank: row.rank_position || null, kills: row.kills || 0, deaths: row.deaths || 0,
      assists: row.assists || 0, mvp_type: row.is_mvp ? 'MVP' : null,
      objective_time_seconds: row.objective_time_seconds,
      objective_time_text: row.objective_time_text,
      players: row.players,
    });
    addKeys(row.match_id, row.player_id, name);
  }
  return result;
}

type PieSlice = { label: string; value: number; percent: number };

const OBJECTIVE_MODES = ['POSTAZIONE', 'DOMINIO', 'CONTROLLO'] as const;
function supportsObjectiveTime(mode?: string | null): boolean {
  return OBJECTIVE_MODES.some(m => m === normalizeGameMode(mode));
}
function formatObjectiveDuration(value: number): string {
  const n = Math.max(0, Math.floor(value));
  const hours = Math.floor(n / 3600);
  const minutes = Math.floor((n % 3600) / 60);
  const seconds = n % 60;
  return hours ? `${hours}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}` : `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
}
function objectiveSeconds(row: {objective_time_seconds?: number | null; objective_time_text?: string | null}): number | null {
  const raw = row.objective_time_seconds;
  const text = String(row.objective_time_text || '').trim();
  // Nei vecchi record il default 0 non indica necessariamente una misura acquisita.
  if (raw != null && Number.isFinite(Number(raw)) && Number(raw) >= 0 && (Number(raw) !== 0 || text)) return Math.floor(Number(raw));
  if (/^\d{1,4}:[0-5]\d$/.test(text)) { const [mm,ss] = text.split(':').map(Number); return mm*60+ss; }
  return null;
}

type ObjectivePlayerRow = { name:string; clan:string; mode:string; playerId:string|null; total:number; maximum:number; count:number; matchIds:Set<string> };


function pct(value: number, total: number) {
  return total ? Math.round((value / total) * 100) : 0;
}

function pieGradient(slices: PieSlice[]) {
  const colors = [
    "var(--ok)",
    "var(--accent)",
    "var(--accent2)",
    "var(--warning)",
    "#a78bfa",
    "#22d3ee",
    "#f97316",
  ];
  let start = 0;
  const parts = slices.map((slice, index) => {
    const end = start + slice.percent;
    const part = `${colors[index % colors.length]} ${start}% ${end}%`;
    start = end;
    return part;
  });
  if (!parts.length || start === 0)
    return "linear-gradient(135deg, rgba(255,255,255,.10), rgba(255,255,255,.03))";
  if (start < 100) parts.push(`rgba(255,255,255,.08) ${start}% 100%`);
  return `conic-gradient(${parts.join(", ")})`;
}

function groupPie(
  rows: Array<{ key: string }>,
  fallback = "Sconosciuto",
): PieSlice[] {
  const grouped = new Map<string, number>();
  for (const row of rows)
    grouped.set(
      row.key || fallback,
      (grouped.get(row.key || fallback) || 0) + 1,
    );
  const total = Array.from(grouped.values()).reduce(
    (sum, value) => sum + value,
    0,
  );
  return Array.from(grouped.entries())
    .map(([label, value]) => ({ label, value, percent: pct(value, total) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 7);
}

export default function AnalyticsPage() {
  const [matches, setMatches] = useState<Match[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [stats, setStats] = useState<StatRow[]>([]);
  const [scoreboardRows, setScoreboardRows] = useState<ScoreboardRow[]>([]);
  const [filterClan, setFilterClan] = useState("ALL");
  const [filterSeason, setFilterSeason] = useState("ALL");
  const [filterOpponent, setFilterOpponent] = useState("ALL");
  const [loadingData, setLoadingData] = useState(true);
  const [seasons, setSeasons] = useState<Array<{ id: string; name: string; is_active: boolean; is_historical?: boolean }>>([]);
  const [filterMode, setFilterMode] = useState("ALL");
  const [filterMap, setFilterMap] = useState("ALL");
  const [message, setMessage] = useState("");
  const [shareBusy, setShareBusy] = useState(false);

  useEffect(() => {
    load();
  }, []);

  // Supabase/PostgREST può limitare a 1.000 righe ogni richiesta.
  // Paginiamo tutte le tabelle per non perdere vecchie stagioni e partite nel riepilogo.
  async function fetchEveryRow(table: "matches" | "match_player_stats" | "match_scoreboard_rows", fields: string): Promise<unknown[]> {
    const collected: unknown[] = [];
    const pageSize = 1000;
    for (let offset = 0; offset < 50000; offset += pageSize) {
      const { data, error } = await supabase.from(table)
        .select(fields).order("id", { ascending: true }).range(offset, offset + pageSize - 1);
      if (error) throw new Error(`Errore ${table}: ${error.message}`);
      const page = data || [];
      collected.push(...page);
      if (page.length < pageSize) return collected;
    }
    throw new Error(`Troppi record in ${table} (oltre 50.000). Il riepilogo non può essere considerato completo.`);
  }

  async function load() {
    setLoadingData(true);
    setMessage("");
    try {
      const [seasonResult, matchData, playerResult, statData, boardData] = await Promise.all([
        supabase.from("codm_seasons").select("id,name,is_active,is_historical").order("name"),
        fetchEveryRow("matches", "*"),
        supabase.from("players").select("*").order("nickname"),
        fetchEveryRow("match_player_stats", "*, players(nickname,clan_name), matches(mode,result,map_name,match_date,season_id)"),
        fetchEveryRow("match_scoreboard_rows", "*, players(nickname,clan_name)"),
      ]);
      if (seasonResult.error) throw new Error(`Errore stagioni: ${seasonResult.error.message}`);
      if (playerResult.error) throw new Error(`Errore giocatori: ${playerResult.error.message}`);
      setSeasons(seasonResult.data || []);
      setMatches(matchData as Match[]);
      setPlayers((playerResult.data || []) as Player[]);
      setStats(statData as StatRow[]);
      setScoreboardRows(boardData as ScoreboardRow[]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossibile caricare tutti i dati.");
    } finally {
      setLoadingData(false);
    }
  }

  const clanOptions = useMemo(() => {
    const set = new Set<string>();
    players.forEach((p) => set.add(p.clan_name || "Senza clan"));
    stats.forEach((s) => set.add(s.players?.clan_name || "Senza clan"));
    scoreboardRows.forEach((r) =>
      set.add(r.players?.clan_name || "Senza clan"),
    );
    return ["ALL", ...Array.from(set).sort()];
  }, [players, stats, scoreboardRows]);

  const modeOptions = useMemo(
    () => [
      "ALL",
      ...Array.from(new Set(matches.map((m) => normalizeGameMode(m.mode)).filter(Boolean))).sort(),
    ],
    [matches],
  );
  const mapOptions = useMemo(
    () => [
      "ALL",
      ...Array.from(
        new Set(matches.map((m) => m.map_name || "Mappa non letta")),
      ).sort(),
    ],
    [matches],
  );

  const selectedSeasonId = filterSeason === "ACTIVE" ? (seasons.find(s => s.is_active)?.id || "__NO_ACTIVE_SEASON__") : filterSeason;
  const knownSeasonIds = useMemo(() => new Set(seasons.map(s => s.id)), [seasons]);
  const mergedPlayerRows = useMemo(() => combinePlayerRows(scoreboardRows, stats), [scoreboardRows, stats]);
  const rosterById = useMemo(() => new Map(players.map(player => [player.id, player])), [players]);
  const inconsistentRows = useMemo(() => mergedPlayerRows.filter(row => analyticsPlayerIdentity(row, rosterById).needsReview), [mergedPlayerRows, rosterById]);
  const opponentOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const match of matches) {
      const key = normalizeOpponent(match.opponent);
      if (key && !names.has(key)) names.set(key, String(match.opponent).trim().replace(/\s+/g, " "));
    }
    return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1], "it"));
  }, [matches]);
  const isInSeason = (match?: Match | null) => selectedSeasonId === "ALL" ||
    (selectedSeasonId === "__UNASSIGNED__" ? !match?.season_id || !knownSeasonIds.has(match.season_id) : match?.season_id === selectedSeasonId);
  const scopedMatches = useMemo(
    () =>
      matches.filter(
        (m) =>
          isInSeason(m) && (filterOpponent === "ALL" || normalizeOpponent(m.opponent) === filterOpponent) &&
          (filterMode === "ALL" || normalizeGameMode(m.mode) === normalizeGameMode(filterMode)) &&
          (filterMap === "ALL" ||
            (m.map_name || "Mappa non letta") === filterMap),
      ),
    [matches, filterMode, filterMap, filterOpponent, selectedSeasonId, knownSeasonIds],
  );
  // Le Scrim sono calcolate sul filtro stagione+avversario PRIMA di filtrare mappe/modalita':
  // una Scrim multi-mappa non deve diventare piu' Scrim se cambia il filtro mappa.
  const scrimSourceMatches = useMemo(() => matches.filter(m => isInSeason(m) &&
    (filterOpponent === "ALL" || normalizeOpponent(m.opponent) === filterOpponent)
  ), [matches, selectedSeasonId, knownSeasonIds, filterOpponent]);
  const historicalSeasonIds = useMemo(() => new Set(seasons.filter(s=>s.is_historical || (!s.is_active && /^stagione\s*1$/i.test(s.name.trim()))).map(s=>s.id)), [seasons]);
  const scrims = useMemo(() => groupScrims(scrimSourceMatches, historicalSeasonIds), [scrimSourceMatches, historicalSeasonIds]);
  const scrimSummary = useMemo(() => summarizeScrims(scrims), [scrims]);
  const filteredMatches = useMemo(() => scopedMatches.filter(m=>m.match_scope!=='series' && m.record_quality!=='result_only'),[scopedMatches]);
  const seasonResults = useMemo(() => {
    const names = new Map(seasons.map(s=>[s.id,s]));
    const ids = selectedSeasonId === 'ALL' ? [...seasons.map(s=>s.id)] : selectedSeasonId === '__UNASSIGNED__' ? [] : [selectedSeasonId];
    if (scrims.some(s=>!s.seasonId || !names.has(s.seasonId))) ids.push('__UNASSIGNED__');
    return ids.filter((id,i)=>ids.indexOf(id)===i).map(id=>{
      const isUnassigned=id==='__UNASSIGNED__';
      const group = scrims.filter(s=>isUnassigned?(!s.seasonId||!names.has(s.seasonId)):s.seasonId===id);
      const seasonMatches = scrimSourceMatches.filter(m=>isUnassigned?(!m.season_id||!names.has(m.season_id)):m.season_id===id);
      return {id,name:isUnassigned?'Senza stagione':names.get(id)?.name||'Senza stagione',isActive:Boolean(names.get(id)?.is_active),isHistorical:Boolean(names.get(id)?.is_historical),scrim:summarizeScrims(group),matches:seasonMatches.filter(m=>m.match_scope!=='series' && m.record_quality!=='result_only').length};
    });
  }, [scrims, seasons, selectedSeasonId, scrimSourceMatches]);
  const opponentResults = useMemo(() => {
    const map=new Map<string, typeof scrims>();
    for(const sc of scrims){const k=sc.opponentKey||`__UNKNOWN_${sc.id}`;map.set(k,[...(map.get(k)||[]),sc]);}
    return [...map.entries()].map(([key,items])=>({key,name:items[0].opponent,scrims:items,summary:summarizeScrims(items)}))
      .sort((a,b)=>b.summary.played-a.summary.played||a.name.localeCompare(b.name,'it'));
  },[scrims]);
  const scrimResultSlices = useMemo(()=>[
    {label:'Vinte',value:scrimSummary.wins,percent:scrimSummary.played?pct(scrimSummary.wins,scrimSummary.played):0},
    {label:'Perse',value:scrimSummary.losses,percent:scrimSummary.played?pct(scrimSummary.losses,scrimSummary.played):0},
    {label:'Pareggiate',value:scrimSummary.draws,percent:scrimSummary.played?pct(scrimSummary.draws,scrimSummary.played):0},
  ],[scrimSummary]);
  const scopedMatchIds = useMemo(() => new Set(scopedMatches.map(m => m.id)), [scopedMatches]);


  const filteredRows = useMemo(
    () => mergedPlayerRows.filter(r =>
      scopedMatchIds.has(r.match_id) &&
      (filterClan === "ALL" || (r.players?.clan_name || "Senza clan") === filterClan)
    ),
    [mergedPlayerRows, scopedMatchIds, filterClan],
  );

  const filteredStats = useMemo(
    () => stats.filter(s =>
      scopedMatchIds.has(s.match_id) &&
      (filterClan === "ALL" || (s.players?.clan_name || "Senza clan") === filterClan)
    ),
    [stats, scopedMatchIds, filterClan],
  );

  // Una misura per giocatore e partita; evita doppi conteggi tra scoreboard e statistiche.
  const objectivePlayers = useMemo(() => {
    const lookup = new Map(matches.map(m => [m.id, m]));
    const grouped = new Map<string, ObjectivePlayerRow>();
    const already = new Set<string>();
    function add(row: {match_id:string; player_id?:string|null; objective_time_seconds?:number|null; objective_time_text?:string|null; players?:{nickname:string;clan_name?:string|null}|null}, nickname:string) {
      const match = lookup.get(row.match_id);
      if (!match || !supportsObjectiveTime(match.mode)) return;
      const seconds = objectiveSeconds(row);
      if (seconds == null) return;
      const identity = analyticsPlayerIdentity({...row, nickname_resolved: nickname}, rosterById);
      const name = identity.name;
      const mode = normalizeGameMode(match.mode);
      const normalizedName = name.toLocaleLowerCase('it-IT');
      const key = `${row.match_id}::${identity.key}`;
      const alias = `${row.match_id}::${normalizedName}`;
      if (already.has(key) || already.has(alias)) return;
      already.add(key); already.add(alias);
      const bucket = `${mode}::${identity.key}`;
      const item = grouped.get(bucket) || {name, clan:identity.clan, mode, playerId:identity.id||null, total:0, maximum:0, count:0, matchIds:new Set<string>()};
      item.total += seconds;
      item.maximum = Math.max(item.maximum,seconds);
      item.count++;
      item.matchIds.add(row.match_id);
      grouped.set(bucket,item);
    }
    for (const r of filteredRows) add(r, r.nickname_resolved || r.nickname_raw || r.players?.nickname || '');
    for (const r of filteredStats) add(r, r.players?.nickname || '');
    return [...grouped.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'it'));
  }, [matches,filteredRows,filteredStats,rosterById]);
  const showObjective = filterMode === 'ALL' || supportsObjectiveTime(filterMode);
  const objectiveTotals = useMemo(() => {
    const map = new Map<string,number>();
    for (const p of objectivePlayers) {
      const key = (p.playerId || p.name).toLocaleLowerCase('it-IT');
      map.set(key,(map.get(key)||0)+p.total);
    }
    return map;
  },[objectivePlayers]);
  const objectiveTotalSeconds = objectivePlayers.reduce((sum,p)=>sum+p.total,0);
  const objectiveSamples = objectivePlayers.reduce((sum,p)=>sum+p.count,0);
  const objectivePlayerCount = new Set(objectivePlayers.map(p=>p.playerId||p.name.toLocaleLowerCase('it-IT'))).size;

  const summary = useMemo(() => {
    const wins = filteredMatches.filter((m) => m.result === "WIN").length;
    const losses = filteredMatches.filter((m) => m.result === "LOSE").length;
    const draw = filteredMatches.filter((m) => m.result === "DRAW").length;
    // Il merge unisce scoreboards e statistiche storiche senza duplicare i giocatori.
    const kills = filteredRows.reduce((sum, r) => sum + (r.kills || 0), 0);
    const deaths = filteredRows.reduce((sum, r) => sum + (r.deaths || 0), 0);
    const assists = filteredRows.reduce((sum, r) => sum + (r.assists || 0), 0);
    return {
      wins,
      losses,
      draw,
      total: filteredMatches.length,
      kills,
      deaths,
      assists,
      kd: kdRatio(kills, deaths),
      wr: winRate(wins, filteredMatches.length),
    };
  }, [filteredMatches, filteredRows, filteredStats]);

  const resultPie = useMemo(() => {
    const total = summary.total;
    return [
      {
        label: "Vittorie",
        value: summary.wins,
        percent: pct(summary.wins, total),
      },
      {
        label: "Sconfitte",
        value: summary.losses,
        percent: pct(summary.losses, total),
      },
      {
        label: "Pareggi",
        value: summary.draw,
        percent: pct(summary.draw, total),
      },
    ].filter((x) => x.value > 0);
  }, [summary]);

  const modePie = useMemo(
    () => groupPie(filteredMatches.map((m) => ({ key: modeLabel(m.mode) }))),
    [filteredMatches],
  );
  const mapPie = useMemo(
    () =>
      groupPie(
        filteredMatches.map((m) => ({ key: m.map_name || "Mappa non letta" })),
      ),
    [filteredMatches],
  );
  const mvpPie = useMemo(
    () =>
      groupPie(
        filteredRows
          .filter((r) => r.team_side !== "ENEMY" && r.mvp_type)
          .map((r) => ({
            key: analyticsPlayerIdentity(r, rosterById).name,
          })),
      ),
    [filteredRows, rosterById],
  );

  const clanSummary = useMemo(() => {
    const grouped = new Map<
      string,
      {
        clan: string;
        players: Set<string>;
        matches: Set<string>;
        kills: number;
        deaths: number;
        assists: number;
        mvp: number;
        gold: number;
        silver: number;
        bronze: number;
        wood: number;
        olympic: number;
        rankSum: number;
        rankCount: number;
      }
    >();
    for (const row of filteredRows) {
      const clan = row.players?.clan_name || "Senza clan";
      const item = grouped.get(clan) || {
        clan,
        players: new Set<string>(),
        matches: new Set<string>(),
        kills: 0,
        deaths: 0,
        assists: 0,
        mvp: 0,
        gold: 0,
        silver: 0,
        bronze: 0,
        wood: 0,
        olympic: 0,
        rankSum: 0,
        rankCount: 0,
      };
      item.players.add(
        row.player_id || row.nickname_resolved || row.nickname_raw || row.id,
      );
      item.kills += row.kills || 0;
      item.deaths += row.deaths || 0;
      item.assists += row.assists || 0;
      item.matches.add(row.match_id);
      if (row.team_rank === 1) item.gold += 1;
      if (row.team_rank === 2) item.silver += 1;
      if (row.team_rank === 3) item.bronze += 1;
      if (row.team_rank === 4) item.wood += 1;
      if (row.team_rank === 5) item.olympic += 1;
      if (row.team_rank) {
        item.rankSum += row.team_rank;
        item.rankCount += 1;
      }
      if (row.mvp_type) item.mvp += 1;
      grouped.set(clan, item);
    }
    return Array.from(grouped.values())
      .map((x) => ({
        ...x,
        playerCount: x.players.size,
        matchCount: x.matches.size,
        kd: kdRatio(x.kills, x.deaths),
        avgRank: x.rankCount ? (x.rankSum / x.rankCount).toFixed(1) : "-",
      }))
      .sort(
        (a, b) =>
          b.gold - a.gold ||
          b.silver - a.silver ||
          b.bronze - a.bronze ||
          b.wood - a.wood ||
          b.olympic - a.olympic ||
          b.mvp - a.mvp ||
          b.assists - a.assists ||
          b.kills - a.kills,
      );
  }, [filteredRows]);

  const topPlayers = useMemo(() => {
    const grouped = new Map<
      string,
      {
        id: string;
        name: string;
        clan: string;
        kills: number;
        deaths: number;
        assists: number;
        mvp: number;
        matches: Set<string>;
        rankSum: number;
        rankCount: number;
        gold: number;
        silver: number;
        bronze: number;
        wood: number;
        olympic: number;
        suspectNames: Set<string>;
      }
    >();
    for (const row of filteredRows.filter(item => item.team_side !== "ENEMY")) {
      const identity = analyticsPlayerIdentity(row, rosterById);
      const key = identity.key;
      const item = grouped.get(key) || {
        id: identity.id,
        name: identity.name,
        clan: identity.clan,
        kills: 0,
        deaths: 0,
        assists: 0,
        mvp: 0,
        matches: new Set<string>(),
        rankSum: 0,
        rankCount: 0,
        gold: 0,
        silver: 0,
        bronze: 0,
        wood: 0,
        olympic: 0,
        suspectNames: new Set<string>(),
      };
      if (identity.needsReview) item.suspectNames.add(identity.observedName || 'Collegamento non disponibile');
      item.kills += row.kills || 0;
      item.deaths += row.deaths || 0;
      item.assists += row.assists || 0;
      item.matches.add(row.match_id);
      if (row.team_rank) {
        item.rankSum += row.team_rank;
        item.rankCount += 1;
      }
      if (row.team_rank === 1) item.gold += 1;
      if (row.team_rank === 2) item.silver += 1;
      if (row.team_rank === 3) item.bronze += 1;
      if (row.team_rank === 4) item.wood += 1;
      if (row.team_rank === 5) item.olympic += 1;
      if (row.mvp_type) item.mvp += 1;
      grouped.set(key, item);
    }
    return Array.from(grouped.values())
      .map((x) => ({
        ...x,
        matchCount: x.matches.size,
        kd: kdRatio(x.kills, x.deaths),
        needsReview: x.suspectNames.size > 0,
        observedNames: [...x.suspectNames],
        avgRank: x.rankCount ? (x.rankSum / x.rankCount).toFixed(1) : "-",
      }))
      .sort(
        (a, b) =>
          b.gold - a.gold ||
          b.silver - a.silver ||
          b.bronze - a.bronze ||
          b.wood - a.wood ||
          b.olympic - a.olympic ||
          b.mvp - a.mvp ||
          b.assists - a.assists ||
          b.kills - a.kills,
      );
  }, [filteredRows, rosterById]);

  // FIX31G: ripristina le classifiche visibili senza costringere ad aprire "Analisi avanzate".
  // Le tre graduatorie sono indipendenti: un MVP non deve sparire solo perche' ha poche medaglie.
  const topMvpPlayers = useMemo(() => [...topPlayers]
    .filter(player => player.mvp > 0)
    .sort((a, b) => b.mvp - a.mvp || b.gold - a.gold || b.matchCount - a.matchCount || b.kills - a.kills)
    .slice(0, 5), [topPlayers]);
  const topKillPlayers = useMemo(() => [...topPlayers]
    .filter(player => player.kills > 0)
    .sort((a, b) => b.kills - a.kills || b.mvp - a.mvp || b.matchCount - a.matchCount)
    .slice(0, 5), [topPlayers]);
  const topKdPlayers = useMemo(() => [...topPlayers]
    // Campione minimo per non presentare come migliore chi ha giocato una sola partita.
    .filter(player => player.matchCount >= 3 && player.deaths > 0)
    .sort((a, b) => Number(b.kd) - Number(a.kd) || b.matchCount - a.matchCount || b.kills - a.kills)
    .slice(0, 5), [topPlayers]);
  const totalMvpCount = topPlayers.reduce((total, player) => total + player.mvp, 0);

  const bestPlayersByMap = useMemo(() => {
    const matchById = new Map(matches.map((match) => [match.id, match]));
    const grouped = new Map<
      string,
      Map<
        string,
        {
          id: string;
          name: string;
          clan: string;
          matches: Set<string>;
          wins: Set<string>;
          kills: number;
          deaths: number;
          assists: number;
          mvp: number;
          rankSum: number;
          rankCount: number;
          suspectNames: Set<string>;
        }
      >
    >();

    for (const row of filteredRows) {
      const match = matchById.get(row.match_id);
      const mapName =
        filterMap === "ALL"
          ? "Tutte le mappe"
          : (match?.map_name || "Mappa non letta").trim();
      const identity = analyticsPlayerIdentity(row, rosterById);
      const playerKey = identity.key;
      if (!grouped.has(mapName)) grouped.set(mapName, new Map());
      const mapPlayers = grouped.get(mapName)!;
      const item = mapPlayers.get(playerKey) || {
        id: identity.id,
        name: identity.name,
        clan: identity.clan,
        matches: new Set<string>(),
        wins: new Set<string>(),
        kills: 0,
        deaths: 0,
        assists: 0,
        mvp: 0,
        rankSum: 0,
        rankCount: 0,
        suspectNames: new Set<string>(),
      };
      if (identity.needsReview) item.suspectNames.add(identity.observedName || 'Collegamento non disponibile');
      item.matches.add(row.match_id);
      if (match?.result === "WIN") item.wins.add(row.match_id);
      item.kills += row.kills || 0;
      item.deaths += row.deaths || 0;
      item.assists += row.assists || 0;
      if (row.mvp_type) item.mvp += 1;
      if (row.team_rank) {
        item.rankSum += row.team_rank;
        item.rankCount += 1;
      }
      mapPlayers.set(playerKey, item);
    }

    return Array.from(grouped.entries())
      .map(([mapName, mapPlayers]) => {
        const ranking = Array.from(mapPlayers.values())
          .map((item) => {
            const matchCount = item.matches.size;
            const wins = item.wins.size;
            const wr = matchCount ? Math.round((wins / matchCount) * 100) : 0;
            const kd = kdRatio(item.kills, item.deaths);
            const avgRank = item.rankCount ? item.rankSum / item.rankCount : 99;
            const reliability = Math.min(matchCount, 5) / 5;
            const score =
              reliability *
              (wr * 0.35 +
                Number(kd) * 18 +
                item.mvp * 6 +
                Math.max(0, 6 - avgRank) * 4 +
                (item.kills / Math.max(matchCount, 1)) * 0.35);
            return {
              ...item,
              needsReview: item.suspectNames.size > 0,
              matchCount,
              winCount: wins,
              wr,
              kd,
              avgRank,
              score,
            };
          })
          .sort(
            (a, b) =>
              b.score - a.score ||
              b.matchCount - a.matchCount ||
              b.kills - a.kills,
          );
        const eligible = ranking.filter((player) => player.matchCount >= 2);
        return {
          mapName,
          best: eligible[0] || ranking[0],
          ranking,
        };
      })
      .filter((entry) => entry.best)
      .sort((a, b) => a.mapName.localeCompare(b.mapName));
  }, [filteredRows, matches, filterMap, rosterById]);

  function PieCard({ title, slices }: { title: string; slices: PieSlice[] }) {
    const [selected, setSelected] = useState<string>("");
    const [chartType, setChartType] = useState<"pie" | "donut" | "bar">("pie");
    const active = slices.find((slice) => slice.label === selected) || null;
    const colors = ["var(--ok)", "var(--accent)", "var(--accent2)", "var(--warning)", "#a78bfa", "#22d3ee", "#f97316"];
    return (
      <div className="card stat-pie-card interactive-chart-card-v139">
        <div className="chart-card-head-v139">
          <h2>{title}</h2>
          <select className="select chart-type-select-v139" value={chartType} onChange={(e) => setChartType(e.target.value as "pie" | "donut" | "bar")}>
            <option value="pie">Torta</option>
            <option value="donut">Ciambella</option>
            <option value="bar">Barre</option>
          </select>
        </div>
        {chartType === "bar" ? (
          <div className="bar-chart-v139">
            {slices.map((slice, index) => (
              <button key={slice.label} type="button" className={`bar-row-v139 ${selected === slice.label ? "active" : ""}`} onClick={() => setSelected(selected === slice.label ? "" : slice.label)}>
                <span>{slice.label}</span>
                <i style={{ width: `${Math.max(slice.percent, 2)}%`, background: colors[index % colors.length] }} />
                <b>{slice.percent}%</b>
              </button>
            ))}
          </div>
        ) : (
          <button type="button" aria-label={`Apri dettagli ${title}`} className={`big-pie chart-click-v139 ${chartType === "donut" ? "donut-v139" : ""}`} style={{ background: pieGradient(slices) }} onClick={() => slices[0] && setSelected(selected ? "" : slices[0].label)} />
        )}
        {active && <div className="chart-selection-v139"><span><b>{active.label}</b>: {active.value} · {active.percent}%</span><button type="button" className="chart-clear-selection-v1312" onClick={() => setSelected("")} aria-label="Togli selezione">✕ Togli</button></div>}
        <div className="pie-legend interactive-legend-v139">
          {slices.map((slice, index) => (
            <button type="button" key={slice.label} className={selected === slice.label ? "active" : ""} onClick={() => setSelected(selected === slice.label ? "" : slice.label)}>
              <i style={{ background: colors[index % colors.length] }} />
              <b>{slice.percent}%</b> {slice.label} <small>({slice.value})</small>
            </button>
          ))}
          {!slices.length && <span className="muted">Nessun dato.</span>}
        </div>
      </div>
    );
  }

  function exportExcel(useAll = false) {
    const selectedMatches = useAll ? matches : scopedMatches;
    const selectedRows = useAll ? mergedPlayerRows : filteredRows;
    const matchById = new Map(matches.map((match) => [match.id, match]));
    const grouped = new Map<string, { player: string; clan: string; matches: Set<string>; kills: number; deaths: number; assists: number; mvp: number; rankSum: number; rankCount: number }>();
    for (const row of selectedRows) {
      const identity = analyticsPlayerIdentity(row, rosterById);
      const key = identity.key;
      const item = grouped.get(key) || {
        player: identity.name,
        clan: identity.clan,
        matches: new Set<string>(), kills: 0, deaths: 0, assists: 0, mvp: 0, rankSum: 0, rankCount: 0,
      };
      item.matches.add(row.match_id);
      item.kills += row.kills || 0;
      item.deaths += row.deaths || 0;
      item.assists += row.assists || 0;
      if (row.mvp_type) item.mvp += 1;
      if (row.team_rank) { item.rankSum += row.team_rank; item.rankCount += 1; }
      grouped.set(key, item);
    }
    const playerRows = Array.from(grouped.values()).map((item) => ({
      PLAYER: item.player,
      CLAN: item.clan,
      PARTITE: item.matches.size,
      KILL: item.kills,
      DEATH: item.deaths,
      ASSIST: item.assists,
      "K/D": kdRatio(item.kills, item.deaths),
      MVP: item.mvp,
      "POSIZIONE MEDIA": item.rankCount ? Number((item.rankSum / item.rankCount).toFixed(1)) : "-",
    }));
    const matchRows = selectedMatches.map((match) => ({
      DATA: new Date(match.match_date).toLocaleString("it-IT"),
      STAGIONE: seasons.find(s => s.id === match.season_id)?.name || "",
      LIVELLO: match.match_scope==='series'||match.record_quality==='result_only'?'Scrim storica':'Partita singola',
      COMPLETEZZA: match.record_quality==='result_only'?'Solo risultato':'Statistiche complete',
      TIPO: match.match_type,
      MODALITA: match.mode,
      MAPPA: match.map_name || "",
      AVVERSARIO: match.opponent || "",
      RISULTATO: match.result,
      "PUNTEGGIO NOSTRO": match.team_score ?? "",
      "PUNTEGGIO AVVERSARIO": match.enemy_score ?? "",
    }));
    const rawRows = selectedRows.map((row) => {
      const match = matchById.get(row.match_id);
      return {
        PARTITA: row.match_id,
        DATA: match ? new Date(match.match_date).toLocaleString("it-IT") : "",
        MODALITA: match?.mode || "",
        MAPPA: match?.map_name || "",
        PLAYER: analyticsPlayerIdentity(row, rosterById).name,
        NICKNAME_LETTO: row.nickname_resolved || row.nickname_raw || "",
        PROFILO_ID: analyticsPlayerIdentity(row, rosterById).id,
        ASSOCIAZIONE_DA_VERIFICARE: analyticsPlayerIdentity(row, rosterById).needsReview ? "SI" : "NO",
        CLAN: analyticsPlayerIdentity(row, rosterById).clan,
        TEMPO_OBIETTIVO: supportsObjectiveTime(match?.mode) && objectiveSeconds(row) !== null ? formatObjectiveDuration(objectiveSeconds(row)!) : "",
        KILL: row.kills,
        DEATH: row.deaths,
        ASSIST: row.assists,
        "K/D": kdRatio(row.kills, row.deaths),
        POSIZIONE: row.team_rank || "",
        MVP: row.mvp_type || "",
      };
    });
    const workbook = XLSX.utils.book_new();
    const results = countResults(selectedMatches);
    const selectedScrims = groupScrims(useAll ? matches : scrimSourceMatches, historicalSeasonIds);
    const selectedScrimStats = summarizeScrims(selectedScrims);
    const seasonKeys = (useAll ? seasons.map(s=>({id:s.id,name:s.name})) : seasonResults.map(s=>({id:s.id,name:s.name})));
    if (selectedScrims.some(sc=>!sc.seasonId || !seasons.some(s=>s.id===sc.seasonId)) && !seasonKeys.some(s=>s.id==='__UNASSIGNED__'))
      seasonKeys.push({id:'__UNASSIGNED__',name:'Senza stagione'});
    const seasonBreakdown = seasonKeys.map(row => {
      const id=row.id;
      const group=selectedScrims.filter(sc=>id==='__UNASSIGNED__'?(!sc.seasonId||!seasons.some(s=>s.id===sc.seasonId)):sc.seasonId===id);
      const summary=summarizeScrims(group);
      return { STAGIONE:row.name, SCRIM:summary.played, V_SCRIM:summary.wins,P_SCRIM:summary.losses,N_SCRIM:summary.draws,WR_SCRIM:summary.wr,SCRIM_STORICHE:summary.historical,SCRIM_NUOVE:summary.newScrims };
    });
    const opponentMap=new Map<string, typeof selectedScrims>();
    for(const sc of selectedScrims){const k=sc.opponentKey||`__UNKNOWN_${sc.id}`;opponentMap.set(k,[...(opponentMap.get(k)||[]),sc]);}
    const opponentBreakdown=[...opponentMap.values()].map(rows=>{const st=summarizeScrims(rows);return {
      CLAN_AVVERSARIO:rows[0].opponent,SCRIM:st.played,V_SCRIM:st.wins,P_SCRIM:st.losses,N_SCRIM:st.draws,WR_SCRIM:st.wr,SCRIM_STORICHE:st.historical,SCRIM_NUOVE:st.newScrims
    };});
    const scrimDetails=selectedScrims.map(sc=>({
      DATA: new Date(sc.start).toLocaleString('it-IT'), STAGIONE: seasons.find(s=>s.id===sc.seasonId)?.name||'Senza stagione',
      CLAN_AVVERSARIO:sc.opponent, TIPO:sc.source==='historical'?'Storica':'Raggruppata 24h',
      PARTITE_NOTE:sc.matchCount, V_PARTITE:sc.wins, P_PARTITE:sc.losses, N_PARTITE:sc.draws,
      RISULTATO:sc.score, ESITO:sc.result, ID_PARTITE:sc.matchIds.join(', '),
    }));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{
      FILTRO_CLAN: useAll ? "Tutti" : filterClan,
      STAGIONE: useAll ? "Carriera" : (seasons.find(s => s.id === selectedSeasonId)?.name || "Carriera"),
      FILTRO_CLAN_AVVERSARIO: useAll ? "Tutti" : filterOpponent,
      FILTRO_MODALITA: useAll ? "Tutte" : filterMode,
      FILTRO_MAPPA: useAll ? "Tutte" : filterMap,
      PARTITE: results.singles.played,
      V_PARTITE: results.singles.wins, P_PARTITE: results.singles.losses, N_PARTITE: results.singles.draws,
      WR_PARTITE: results.singles.wr,
      SERIE_SCRIM: selectedScrimStats.played,
      V_SCRIM: selectedScrimStats.wins, P_SCRIM: selectedScrimStats.losses, N_SCRIM: selectedScrimStats.draws,
      WR_SCRIM: selectedScrimStats.wr, SCRIM_STORICHE:selectedScrimStats.historical, SCRIM_NUOVE:selectedScrimStats.newScrims, RISULTATI_STORICI: results.resultOnly,
    }]), "RIEPILOGO");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(seasonBreakdown), "STAGIONI");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(opponentBreakdown), "CLAN_AVVERSARI");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(scrimDetails), "RISULTATI_SCRIM");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(playerRows), "STATISTICHE_GIOCATORI");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(matchRows), "PARTITE");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rawRows), "DETTAGLIO_KDA");
    XLSX.writeFile(workbook, `CODM_AK47DX_STATISTICHE_${useAll ? "COMPLETE" : "FILTRATE"}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function whatsappText() {
    const ranking = (bestPlayersByMap[0]?.ranking || topPlayers || []).slice(0, 3);
    const lines = [
      "🏆 *STATISTICHE CLAN AK47DX*",
      "━━━━━━━━━━━━━━━━",
      "",
      "🎛️ *FILTRI APPLICATI*",
      `📆 Stagione: ${filterSeason === "ALL" ? "Tutte incluse storiche" : seasons.find(s=>s.id===selectedSeasonId)?.name || "Attuale"}`,
      `🆚 Avversario: ${filterOpponent === "ALL" ? "Tutti" : opponentOptions.find(([key])=>key===filterOpponent)?.[1] || "Selezionato"}`,
      `🎮 Modalità: ${filterMode === "ALL" ? "Tutte" : filterMode}`,
      `🗺️ Mappa: ${filterMap === "ALL" ? "Tutte" : filterMap}`,
      "",
      "📊 *RISULTATI*",
      `🎯 Partite: ${summary.total}`,
      `✅ Vittorie: ${summary.wins}`,
      `❌ Sconfitte: ${summary.losses}`,
      `➖ Pareggi: ${summary.draw}`,
      `📈 Win rate partite: ${summary.wr}%`,
      `🏟️ Scrim: ${scrimSummary.played} (V${scrimSummary.wins} P${scrimSummary.losses} N${scrimSummary.draws})`,
      `📈 WR scrim: ${scrimSummary.wr}%`,
      "",
      "⚔️ *PRESTAZIONI*",
      `💥 Kill: ${summary.kills}`,
      `💀 Death: ${summary.deaths}`,
      `🤝 Assist: ${summary.assists}`,
      `🎯 K/D: ${summary.kd}`,
    ];
    if (ranking.length) {
      lines.push("", "🥇 *TOP PLAYER*");
      const medals = ["🥇", "🥈", "🥉"];
      ranking.forEach((player: any, index: number) => {
        lines.push(`${medals[index] || `${index + 1}.`} ${player.name || player.player || "Player"}`);
      });
    }
    lines.push("", "🔥 AK47DX · CLAN MANAGER");
    return lines.join("\n");
  }

  async function shareWhatsApp() {
    const text = whatsappText();
    if (navigator.share) {
      try {
        await navigator.share({ title: "Statistiche AK47DX", text });
        return;
      } catch {}
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  async function shareSummaryImage() {
    const element = document.getElementById("analytics-share-summary-v1311");
    if (!element) return;
    setShareBusy(true);
    try {
      const { default: html2canvas } = await import("html2canvas");
      const canvas = await html2canvas(element, { backgroundColor: "#07101d", scale: Math.min(window.devicePixelRatio || 1, 2) });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Immagine non generata");
      const file = new File([blob], `STATISTICHE_AK47DX_${new Date().toISOString().slice(0, 10)}.png`, { type: "image/png" });
      const shareNavigator = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      if (navigator.share && (!shareNavigator.canShare || shareNavigator.canShare({ files: [file] }))) {
        await navigator.share({ title: "Statistiche AK47DX", text: whatsappText(), files: [file] });
      } else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = file.name;
        anchor.click();
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossibile condividere l’immagine.");
    } finally {
      setShareBusy(false);
    }
  }

  return (
    <main className="container wide analytics-page">
      <section className="card hero-compact gaming-panel">
        <p className="eyebrow">AK47DX · RISULTATI E PRESTAZIONI</p>
        <h1>Panoramica statistiche</h1>
        <a className="ak31j-analytics-link" href="/analytics/team">⚔️ Statistiche Team Interni · Doomsdey / Nightmare / Phobia</a>
        <p className="muted">
          FIX18 · Totale carriera di tutte le stagioni (anche storiche), Scrim per clan e confronto stagionale senza doppio conteggio.
        </p>
        {message && <div className="notice">{message}</div>}
        <div className="ak18-analytics-toolbar"><strong>V14.2 FIX18 · Statistiche aggregate</strong><span>{matches.length} risultati caricati · {seasons.length} stagioni · {scrimSummary.played} Scrim nel filtro</span><button className="btn small secondary" type="button" disabled={loadingData} onClick={()=>void load()}>↻ Ricarica dati Supabase</button><button className="btn small secondary" type="button" onClick={()=>{setFilterSeason('ALL');setFilterOpponent('ALL');setFilterMode('ALL');setFilterMap('ALL');setFilterClan('ALL');}}>📚 Mostra totale tutte le stagioni</button></div>
        {loadingData && <div className="notice" role="status">Caricamento di tutte le stagioni e dei risultati storici...</div>}
        <div className="grid grid-2 top-gap">
          <div className="field"><label>Stagione statistiche</label><select className="select" value={filterSeason} onChange={e => setFilterSeason(e.target.value)}>
            <option value="ALL">📚 Tutte le stagioni (anche storiche) — Totale carriera</option>
            <option value="ACTIVE">Stagione attuale</option>
            {seasons.map(season => <option key={season.id} value={season.id}>{season.name}{season.is_historical ? " · Storica" : season.is_active ? " · Attuale" : ""}</option>)}
            {matches.some(m => !m.season_id || !knownSeasonIds.has(m.season_id)) && <option value="__UNASSIGNED__">Senza stagione / non riconosciuta</option>}
          </select></div>
          <div className="field"><label>Clan avversario (risultati e scrim)</label><select className="select" value={filterOpponent} onChange={e=>setFilterOpponent(e.target.value)}>
            <option value="ALL">Tutti i clan avversari</option>
            {opponentOptions.map(([key,name])=><option key={key} value={key}>{name}</option>)}
          </select></div>
        </div>
        <p className="muted v1426-filter-hint">Tutte le stagioni include anche lo storico. Le Scrim si raggruppano per clan e per 24 ore; i filtri modalità e mappa riguardano solo le statistiche delle singole partite.</p>
        <details className="v1426-filter-more top-gap"><summary>Filtri aggiuntivi · modalità, mappa e giocatori</summary><div className="grid grid-3 top-gap analytics-filter-grid-v138">
          <div className="field">
            <label>Clan appartenenza</label>
            <select
              className="select"
              value={filterClan}
              onChange={(e) => setFilterClan(e.target.value)}
            >
              {clanOptions.map((c) => (
                <option key={c} value={c}>
                  {c === "ALL" ? "Tutti i clan" : c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Modalità</label>
            <select
              className="select"
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value)}
            >
              {modeOptions.map((m) => (
                <option key={m} value={m}>
                  {m === "ALL" ? "Tutte le modalità" : m}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Mappa</label>
            <select
              className="select"
              value={filterMap}
              onChange={(e) => setFilterMap(e.target.value)}
            >
              {mapOptions.map((mapName) => (
                <option key={mapName} value={mapName}>
                  {mapName === "ALL" ? "Tutte le mappe" : mapName}
                </option>
              ))}
            </select>
          </div>
        </div>
        </details>
        <div className="analytics-share-actions-v1311 top-gap">
          <button className="btn" type="button" onClick={() => exportExcel(false)}>📊 Excel filtrato</button>
          <button className="btn secondary" type="button" onClick={() => exportExcel(true)}>📚 Excel completo</button>
          <button className="btn whatsapp-btn-v1311" type="button" onClick={() => void shareWhatsApp()}>🟢 Condividi WhatsApp</button>
          <button className="btn secondary" type="button" disabled={shareBusy} onClick={() => void shareSummaryImage()}>{shareBusy ? "Genero immagine..." : "🖼️ Condividi immagine"}</button>
        </div>
      </section>

      <section className="v1426-overview top-gap" aria-label="Panoramica Scrim">
        <div className="v1426-kpis">
          <div className="v1426-kpi v1426-kpi-primary"><span>Scrim totali</span><strong>{scrimSummary.played}</strong><small>{scrimSummary.historical} storiche + {scrimSummary.newScrims} nuove</small></div>
          <div className="v1426-kpi"><span>Scrim vinte</span><strong>{scrimSummary.wins}</strong><small>{scrimSummary.losses} perse · {scrimSummary.draws} pareggiate</small></div>
          <div className="v1426-kpi"><span>Win rate Scrim</span><strong>{scrimSummary.wr}%</strong><small>Vittorie / Scrim disputate</small></div>
          <div className="v1426-kpi"><span>Partite con dati</span><strong>{summary.total}</strong><small>{summary.wins} V · {summary.losses} P · {summary.draw} N</small></div>
        </div>
        <div className="v1426-graphs">
          <div className="card v1426-chart"><h2>Esito Scrim</h2><p className="muted">Storiche e nuove, conteggiate una sola volta</p>
            <div className="v1426-results-bar" role="img" aria-label={`Scrim: ${scrimSummary.wins} vinte, ${scrimSummary.losses} perse, ${scrimSummary.draws} pareggiate`}>
              {scrimResultSlices.filter(v=>v.value>0).map((v,i)=><div key={v.label} className={`v1426-segment ${v.label==='Vinte'?'win':v.label==='Perse'?'loss':'draw'}`} style={{width:`${v.percent}%`}} title={`${v.label}: ${v.value}`}/>) }
            </div>
            <div className="v1426-result-legend">{scrimResultSlices.map(s=><span key={s.label}><i className={s.label==='Vinte'?'win':s.label==='Perse'?'loss':'draw'}/>{s.label} <b>{s.value}</b></span>)}</div>
            <div className="v1426-source-count"><span>Archivio storico <b>{scrimSummary.historical}</b></span><span>Scrim raggruppate 24h <b>{scrimSummary.newScrims}</b></span></div>
          </div>
          <div className="card v1426-chart"><h2>Scrim per stagione</h2><p className="muted">Seleziona una riga per aprire la stagione</p>
            <div className="v1426-season-bars">{seasonResults.filter(s=>s.scrim.played>0).map(row=><button className="v1426-season-bar" type="button" key={row.id} onClick={()=>setFilterSeason(row.id)}>
              <span title={row.name}>{row.name}</span><div className="v1426-track"><i style={{width:`${100*row.scrim.played/Math.max(1,...seasonResults.map(x=>x.scrim.played))}%`}}/></div><b>{row.scrim.played}</b>
            </button>)}{!seasonResults.some(s=>s.scrim.played>0)&&<span className="muted">Nessuna Scrim disponibile.</span>}</div>
          </div>
        </div>
      </section>

      <section id="analytics-share-summary-v1311" className="card top-gap analytics-share-summary-v1311 v1426-share-card">
        <div><p className="eyebrow">AK47DX · SINTESI</p><h2>{selectedSeasonId==='ALL'?'Tutte le stagioni':seasonResults.find(s=>s.id===selectedSeasonId)?.name||'Stagione selezionata'}</h2></div>
        <div className="analytics-share-kpis-v1311"><span><b>{scrimSummary.played}</b> Scrim</span><span><b>{scrimSummary.wr}%</b> WR Scrim</span><span><b>{summary.total}</b> Partite</span><span><b>{summary.kd}</b> K/D</span></div>
      </section>


      {/* FIX31G: classifiche e grafici visibili subito sotto la panoramica. */}
      <section className="ak31g-highlight top-gap" aria-label="Migliori giocatori e MVP">
        {inconsistentRows.length > 0 && <div className="notice ak31i-identity-notice" role="status">⚠ <b>{inconsistentRows.length} righe</b> con nickname acquisito diverso dal profilo collegato. Le classifiche mostrano il nome del profilo associato al <code>player_id</code>; verifica i collegamenti dalle partite originali. Nessuna associazione è stata modificata automaticamente.</div>}
        <div className="ak31g-highlight-title">
          <div><p className="eyebrow">PRESTAZIONI · CLASSIFICHE</p><h2>🏆 Migliori giocatori AK47DX</h2>
            <p className="muted">MVP, Kill e K/D calcolati dalle partite con statistiche, secondo i filtri selezionati. Gli incontri storici senza scoreboard non generano MVP inventati.</p>
          </div>
          <span className="badge">{totalMvpCount} MVP registrati</span>
        </div>
        <div className="ak31g-leaderboards">
          {[
            { title: '🏅 Top 5 MVP', rows: topMvpPlayers, field: 'mvp' as const, note: 'MVP assegnati', suffix: '' },
            { title: '💥 Top 5 Kill', rows: topKillPlayers, field: 'kills' as const, note: 'Uccisioni totali', suffix: '' },
            { title: '🎯 Miglior K/D', rows: topKdPlayers, field: 'kd' as const, note: 'Minimo 3 partite', suffix: '' },
          ].map(group => {
            const maxValue = Math.max(1, ...group.rows.map(row => Number(row[group.field]) || 0));
            return <div className="card ak31g-leaderboard" key={group.field}>
              <div className="ak31g-leaderboard-head"><h3>{group.title}</h3><small>{group.note}</small></div>
              <div className="ak31g-leaderboard-list">
                {group.rows.map((player, index) => <div className="ak31g-leaderboard-entry" key={`${group.field}-${player.id || player.name}-${index}`}>
                  <span className="ak31g-medal">{['🥇', '🥈', '🥉'][index] || `${index + 1}°`}</span>
                  <div className="ak31g-player-info">
                    {player.id ? <a href={`/players/${player.id}`} title={`Apri profilo ${player.name}`}>{player.name}</a> : <strong>{player.name}</strong>}
                    <div className="ak31g-bar-track"><i style={{ width: `${Math.max(4, Number(player[group.field]) / maxValue * 100)}%` }} /></div>
                    <small>{player.matchCount} partite · {player.clan}</small>
                    {player.needsReview && <small className="ak31i-identity-warning" title={`Nickname acquisiti: ${player.observedNames.join(', ')}`}>⚠ Nickname acquisito diverso dal profilo collegato · da verificare</small>}
                  </div>
                  <b>{player[group.field]}</b>
                </div>)}
                {!group.rows.length && <p className="muted ak31g-no-stats">Dati non disponibili con questi filtri.</p>}
              </div>
            </div>;
          })}
        </div>
      </section>

      <section className="ak31g-graphs top-gap" aria-label="Grafici statistici interattivi">
        <div className="ak31g-highlight-title"><div><h2>📊 Grafici delle statistiche</h2><p className="muted">Grafici sempre visibili. Scegli torta, ciambella o barre e tocca una voce della legenda per vedere i dati.</p></div></div>
        <div className="grid grid-3 analytics-main-pies-v131">
          <PieCard title="Vittorie / sconfitte" slices={resultPie} />
          <PieCard title="Modalità giocate" slices={modePie} />
          <PieCard title="Mappe giocate" slices={mapPie} />
        </div>
        <div className="grid grid-3 top-gap">
          <PieCard title="MVP per giocatore" slices={mvpPie} />
          <PieCard title="Esito Scrim (storiche + nuove)" slices={scrimResultSlices} />
          <div className="card ak31g-summary-kda">
            <h2>⚔️ Prestazioni squadra</h2>
            <div className="ak31g-stats-grid"><span><small>Partite con dati</small><b>{summary.total}</b></span><span><small>Win rate partite</small><b>{summary.wr}%</b></span><span><small>Scrim totali</small><b>{scrimSummary.played}</b></span><span><small>Win rate Scrim</small><b>{scrimSummary.wr}%</b></span><span><small>K/D</small><b>{summary.kd}</b></span><span><small>MVP registrati</small><b>{totalMvpCount}</b></span><span><small>Kill</small><b>{summary.kills}</b></span><span><small>Death</small><b>{summary.deaths}</b></span><span><small>Assist</small><b>{summary.assists}</b></span></div>
          </div>
        </div>
      </section>

      <section className="card top-gap v1426-table-card" aria-label="Riepilogo per stagione">
        <div className="section-title"><div><h2>Riepilogo stagioni</h2><p className="muted">Ogni risultato storico vale una Scrim. Le partite recenti dello stesso clan entro 24 ore formano una Scrim.</p></div></div>
        <div className="table-scroll"><table className="table compact v1426-table"><thead><tr><th>Stagione</th><th>Scrim</th><th>V</th><th>P</th><th>N</th><th>WR%</th><th>Storiche</th><th>Nuove</th><th>Partite</th></tr></thead><tbody>
          {selectedSeasonId==='ALL'&&<tr className="ak18-grand-total"><td><b>Σ TOTALE TUTTE LE STAGIONI</b></td><td><b>{scrimSummary.played}</b></td><td><b>{scrimSummary.wins}</b></td><td><b>{scrimSummary.losses}</b></td><td><b>{scrimSummary.draws}</b></td><td><b>{scrimSummary.wr}%</b></td><td><b>{scrimSummary.historical}</b></td><td><b>{scrimSummary.newScrims}</b></td><td><b>{seasonResults.reduce((n,x)=>n+x.matches,0)}</b></td></tr>}
          {seasonResults.map(row=><tr key={row.id}><td><button type="button" className="v1425-link-button" onClick={()=>setFilterSeason(row.id)}><b>{row.name}</b></button> {row.isActive&&<span className="badge ok">Attiva</span>}</td>
            <td><b>{row.scrim.played}</b></td><td>{row.scrim.wins}</td><td>{row.scrim.losses}</td><td>{row.scrim.draws}</td><td>{row.scrim.wr}%</td><td>{row.scrim.historical}</td><td>{row.scrim.newScrims}</td><td>{row.matches}</td>
          </tr>)}{!seasonResults.length&&<tr><td colSpan={9}>Nessuna stagione.</td></tr>}
        </tbody></table></div>
        {selectedSeasonId!=='ALL'&&<button className="btn small secondary top-gap" type="button" onClick={()=>setFilterSeason('ALL')}>Mostra tutte le stagioni</button>}
      </section>

      <details className="card top-gap v1426-table-card ak31g-opponent-accordion" aria-label="Risultati per clan avversario">
        <summary className="ak31g-opponent-summary"><span><b>🏟️ Elenco clan avversari</b><small>Apri per visualizzare risultati, Scrim e dettaglio partite</small></span><span className="ak31g-toggle-meta"><span className="badge">{opponentResults.length} clan</span><span aria-hidden="true" className="ak31g-chevron">⌄</span></span></summary>
        <div className="ak31g-opponent-content">
        <div className="table-scroll"><table className="table compact v1426-table"><thead><tr><th>Clan</th><th>Scrim</th><th>V</th><th>P</th><th>N</th><th>WR%</th><th>Storico</th></tr></thead><tbody>
          {opponentResults.map(op=><tr key={op.key}><td><b>{op.name}</b></td><td><b>{op.summary.played}</b></td><td>{op.summary.wins}</td><td>{op.summary.losses}</td><td>{op.summary.draws}</td><td>{op.summary.wr}%</td><td>{op.summary.historical}</td></tr>)}
          {!opponentResults.length&&<tr><td colSpan={7}>Nessun risultato con questi filtri.</td></tr>}
        </tbody></table></div>
        <details className="v1426-clan-details"><summary>Apri risultati Scrim e partite per ogni clan</summary>
          {opponentResults.map(op=><details key={op.key} className="v1425-opponent-detail"><summary><b>{op.name}</b> · {op.summary.played} Scrim · {op.summary.wins}V / {op.summary.losses}P / {op.summary.draws}N</summary>
            <div className="table-scroll"><table className="table compact v1426-table"><thead><tr><th>Data</th><th>Stagione</th><th>Origine</th><th>Partite</th><th>Risultato</th><th>Esito</th></tr></thead><tbody>
              {op.scrims.map(sc=><tr key={sc.id}><td>{new Date(sc.start).toLocaleString('it-IT')}</td><td>{seasons.find(s=>s.id===sc.seasonId)?.name||'Senza stagione'}</td>
                <td>{sc.source==='historical'?'Storica':'Nuova (24h)'}</td><td>{sc.matchCount>0?<details className="v1426-match-list"><summary>{sc.matchCount} · Apri</summary><div className="v1426-match-list-content">{sc.matchIds.map(id=>matches.find(m=>m.id===id)).filter((m):m is Match=>Boolean(m)&&m?.match_scope!=='series').map(m=><div key={m.id}><b>{modeLabel(m.mode)}</b> · {m.map_name||'Mappa non indicata'} · {m.team_score??'—'}–{m.enemy_score??'—'} · {m.result==='WIN'?'V':m.result==='LOSE'?'P':'N'}</div>)}</div></details>:'—'}</td><td>{sc.score||'—'}</td><td><span className={`badge ${sc.result==='WIN'?'ok':sc.result==='LOSE'?'danger':''}`}>{sc.result==='WIN'?'Vinta':sc.result==='LOSE'?'Persa':'Pari'}</span></td></tr>)}
            </tbody></table></div>
          </details>)}
        </details>
        </div>
      </details>

      {showObjective && <section className="card top-gap v14-objective-stats">
        <div className="section-title"><div>
          <h2>⏱ Tempo obiettivo per giocatore</h2>
          <p className="muted">Solo Postazione, Dominio e Controllo. Rispetta i filtri di stagione, modalità, mappa e clan. Le altre modalità non usano il tempo.</p>
        </div></div>
        <div className="grid grid-3 top-gap">
          <div className="kpi"><span>Tempo totale</span><strong>{objectiveSamples?formatObjectiveDuration(objectiveTotalSeconds):'—'}</strong></div>
          <div className="kpi"><span>Giocatori con tempo</span><strong>{objectivePlayerCount}</strong></div>
          <div className="kpi"><span>Misure acquisite</span><strong>{objectiveSamples}</strong></div>
        </div>
        <div className="grid grid-2 top-gap">
          {OBJECTIVE_MODES.filter(mode=>filterMode==='ALL'||normalizeGameMode(filterMode)===mode).map(mode=>{
            const rows=objectivePlayers.filter(p=>p.mode===mode);
            return <div key={mode} className="card v14-objective-mode-card">
              <div className="section-title"><h3>{modeLabel(mode)}</h3><span className="badge">{rows.length} giocatori</span></div>
              <div className="table-scroll"><table className="table compact stats-lines-table-v132">
                <thead><tr><th>Giocatore</th><th>Clan</th><th>Partite</th><th>Totale</th><th>Media</th><th>Max</th></tr></thead>
                <tbody>{rows.map(p=><tr key={`${mode}-${p.playerId||p.name}`}>
                  <td>{p.playerId?<a href={`/players/${p.playerId}`}><b>{p.name}</b></a>:<b>{p.name}</b>}</td>
                  <td>{p.clan}</td><td>{p.matchIds.size}</td>
                  <td><b>{formatObjectiveDuration(p.total)}</b></td>
                  <td>{formatObjectiveDuration(Math.round(p.total/p.count))}</td>
                  <td>{formatObjectiveDuration(p.maximum)}</td>
                </tr>)}{!rows.length&&<tr><td colSpan={6} className="muted">Nessun tempo disponibile per i filtri scelti. Importa il valore TEMPO_OBIETTIVO mm:ss per i singoli giocatori.</td></tr>}</tbody>
              </table></div>
            </div>;
          })}
        </div>
        <p className="muted top-gap">I tempi mancanti non contribuiscono alle medie. Le partite storiche con il solo risultato non ricevono tempi fittizi.</p>
      </section>}

      <section className="ak31g-detailed-stats top-gap" aria-label="Statistiche dettagliate giocatori e mappe">
      <div className="ak31g-highlight-title"><div><h2>📈 Analisi dettagliate</h2><p className="muted">Classifiche complete per clan, giocatore e mappa, sempre accessibili sotto i grafici.</p></div></div>
      <section className="grid grid-4 top-gap">
        <div className="kpi kpi-glow">
          <span>Partite</span>
          <strong>{summary.total}</strong>
        </div>
        <div className="kpi kpi-glow">
          <span>Win rate</span>
          <strong>{summary.wr}%</strong>
        </div>
        <div className="kpi kpi-glow">
          <span>K/D</span>
          <strong>{summary.kd}</strong>
        </div>
        <div className="kpi kpi-glow">
          <span>Kill / Death / Assist</span>
          <strong>
            {summary.kills}/{summary.deaths}/{summary.assists}
          </strong>
        </div>
      </section>

      <section className="grid grid-2 top-gap">
        <div className="card">
          <h2>🏅 Statistiche per clan · medagliere MVP</h2>
          <div className="table-scroll">
            <table className="table compact stats-tight-table stats-lines-table-v132">
              <thead>
                <tr>
                  <th>Clan</th>
                  <th>Player</th>
                  <th>
                    <span>Partite</span>
                  </th>
                  <th>
                    <span>Kill</span>
                  </th>
                  <th>
                    <span>Death</span>
                  </th>
                  <th>
                    <span>Assist</span>
                  </th>
                  <th>
                    <span>K/D</span>
                  </th>
                  <th>
                    <span>
                      🥇
                      <br />
                      Oro
                    </span>
                  </th>
                  <th>
                    <span>
                      🥈
                      <br />
                      Arg.
                    </span>
                  </th>
                  <th>
                    <span>
                      🥉
                      <br />
                      Bro.
                    </span>
                  </th>
                  <th>
                    <span>4°</span>
                  </th>
                  <th>
                    <span>5°</span>
                  </th>
                  <th>
                    <span>
                      Pos.
                      <br />
                      media
                    </span>
                  </th>
                  <th>
                    <span>MVP</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {clanSummary.map((c) => (
                  <tr key={c.clan}>
                    <td>{c.clan}</td>
                    <td>{c.playerCount}</td>
                    <td>{c.matchCount}</td>
                    <td>{c.kills}</td>
                    <td>{c.deaths}</td>
                    <td>{c.assists}</td>
                    <td>{c.kd}</td>
                    <td>{c.gold}</td>
                    <td>{c.silver}</td>
                    <td>{c.bronze}</td>
                    <td>{c.wood}</td>
                    <td>{c.olympic}</td>
                    <td>{c.avgRank}</td>
                    <td>{c.mvp}</td>
                  </tr>
                ))}
                {!clanSummary.length && (
                  <tr>
                    <td colSpan={14} className="muted">
                      Nessun dato clan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="card top-gap map-ranking-section-v138">
        <div className="section-title">
          <div>
            <h2>🗺️ Migliori giocatori per mappa</h2>
            <p className="muted">
              Seleziona mappa e modalità dai filtri in alto. Viene mostrata una
              sola classifica ordinata usando partite, vittorie, K/D, Kill, MVP
              e posizione media.
            </p>
          </div>
          <span className="badge ok">
            {filterMap === "ALL" ? "Tutte le mappe" : filterMap} ·{" "}
            {filterMode === "ALL" ? "Tutte le modalità" : filterMode}
          </span>
        </div>
        <div className="map-filter-inline-v139 top-gap">
          <div className="field"><label>Filtra modalità</label><select className="select" value={filterMode} onChange={(e) => setFilterMode(e.target.value)}>{modeOptions.map((mode) => <option key={mode} value={mode}>{mode === "ALL" ? "Tutte le modalità" : modeLabel(mode)}</option>)}</select></div>
          <div className="field"><label>Filtra mappa</label><select className="select" value={filterMap} onChange={(e) => setFilterMap(e.target.value)}>{mapOptions.map((mapName) => <option key={mapName} value={mapName}>{mapName === "ALL" ? "Tutte le mappe" : mapName}</option>)}</select></div>
          <button type="button" className="btn secondary" onClick={() => { setFilterMode("ALL"); setFilterMap("ALL"); }}>Azzera filtri</button>
        </div>
        <div className="table-scroll top-gap">
          <table className="table compact stats-lines-table-v132 map-ranking-single-v138 map-ranking-v139">
            <thead>
              <tr>
                <th>#</th>
                <th>Player</th>
                <th>Clan</th>
                <th>Partite</th>
                <th>Vittorie</th>
                <th>WR%</th>
                <th>Kill</th>
                <th>Death</th>
                <th>Assist</th>
                <th>K/D</th>
                <th>MVP</th>
                <th>Pos. media</th>
              </tr>
            </thead>
            <tbody>
              {(bestPlayersByMap[0]?.ranking || []).map((player, index) => (
                <tr key={`${filterMap}-${player.name}`}>
                  <td>{index + 1}</td>
                  <td>
                    {player.id ? (
                      <a href={`/players/${player.id}`}>
                        <b>{player.name}</b>
                      </a>
                    ) : (
                      <b>{player.name}</b>
                    )}
                    {player.needsReview && <span className="ak31i-identity-warning" title="Controllare l'associazione nella partita originale"> ⚠ da verificare</span>}
                  </td>
                  <td>{player.clan}</td>
                  <td>{player.matchCount}</td>
                  <td>{player.winCount}</td>
                  <td>{player.wr}%</td>
                  <td>{player.kills}</td>
                  <td>{player.deaths}</td>
                  <td>{player.assists}</td>
                  <td>{player.kd}</td>
                  <td>{player.mvp}</td>
                  <td>
                    {player.avgRank === 99 ? "-" : player.avgRank.toFixed(1)}
                  </td>
                </tr>
              ))}
              {!bestPlayersByMap[0]?.ranking?.length && (
                <tr>
                  <td colSpan={12} className="muted">
                    Nessun dato disponibile con i filtri selezionati.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card top-gap">
        <h2>🏆 Top player filtrati</h2>
        <div className="table-scroll">
          <table className="table compact stats-tight-table stats-lines-table-v132">
            <thead>
              <tr>
                <th>Player</th>
                <th>Clan</th>
                <th>
                  <span>Partite</span>
                </th>
                <th>
                  <span>Kill</span>
                </th>
                <th>
                  <span>Death</span>
                </th>
                <th>
                  <span>Assist</span>
                </th>
                <th>
                  <span>K/D</span>
                </th>
                <th>
                  <span>
                    🥇
                    <br />
                    Oro
                  </span>
                </th>
                <th>
                  <span>
                    🥈
                    <br />
                    Arg.
                  </span>
                </th>
                <th>
                  <span>
                    🥉
                    <br />
                    Bro.
                  </span>
                </th>
                <th>
                  <span>4°</span>
                </th>
                <th>
                  <span>5°</span>
                </th>
                <th>
                  <span>MVP</span>
                </th>
                {showObjective && <th>⏱ Tempo obiettivo</th>}
                <th>
                  <span>
                    Pos.
                    <br />
                    media
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {topPlayers.slice(0, 12).map((p) => (
                <tr key={`${p.name}-${p.clan}`}>
                  <td>
                    {p.id ? (
                      <a href={`/players/${p.id}`}>
                        <b>{p.name}</b>
                      </a>
                    ) : (
                      <b>{p.name}</b>
                    )}
                    {p.needsReview && <span className="ak31i-identity-warning"> ⚠ da verificare</span>}
                  </td>
                  <td>{p.clan}</td>
                  <td>{p.matchCount}</td>
                  <td>{p.kills}</td>
                  <td>{p.deaths}</td>
                  <td>{p.assists}</td>
                  <td>{p.kd}</td>
                  <td>{p.gold}</td>
                  <td>{p.silver}</td>
                  <td>{p.bronze}</td>
                  <td>{p.wood}</td>
                  <td>{p.olympic}</td>
                  <td>{p.mvp}</td>
                  {showObjective && <td>{objectiveTotals.has((p.id || p.name).toLocaleLowerCase('it-IT')) ? formatObjectiveDuration(objectiveTotals.get((p.id || p.name).toLocaleLowerCase('it-IT'))!) : '—'}</td>}
                  <td>{p.avgRank}</td>
                </tr>
              ))}
              {!topPlayers.length && (
                <tr>
                  <td colSpan={showObjective ? 15 : 14} className="muted">
                    Nessun player trovato.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      </section>
    </main>
  );
}
