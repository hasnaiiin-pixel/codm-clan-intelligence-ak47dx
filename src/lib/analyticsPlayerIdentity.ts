/**
 * FIX31I — A ranking label and its profile link must identify the same player.
 * The immutable player_id is authoritative for an already-linked scoreboard row.
 * OCR nicknames are evidence to audit, NOT an instruction to redirect a profile
 * or modify database relationships automatically.
 */
export type AnalyticsIdentityPlayer = {
  id: string;
  nickname: string;
  clan_name?: string | null;
};
export type AnalyticsIdentityRow = {
  id?: string | null;
  player_id?: string | null;
  nickname_raw?: string | null;
  nickname_resolved?: string | null;
  players?: { nickname: string; clan_name?: string | null } | null;
};
export type AnalyticsIdentity = {
  key: string;
  id: string;
  name: string;
  clan: string;
  observedName: string;
  needsReview: boolean;
};

export function normalizeAnalyticsNickname(raw: string): string {
  return raw.normalize('NFKC').trim().toLocaleLowerCase('it-IT')
    // CODM clan prefix is occasionally absent from OCR rows.
    .replace(/^(?:ѧҞঐ|ѦҞঐ|ak47dx|ak47)/iu, '')
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

export function analyticsPlayerIdentity(
  row: AnalyticsIdentityRow,
  rosterById: ReadonlyMap<string, AnalyticsIdentityPlayer>,
): AnalyticsIdentity {
  const rawId = String(row.player_id || '').trim();
  const linked = rawId ? rosterById.get(rawId) : undefined;
  const observedName = String(row.nickname_resolved || row.nickname_raw || '').trim();
  if (linked) {
    const linkedName = linked.nickname.trim() || 'Giocatore senza nickname';
    const needsReview = Boolean(observedName && normalizeAnalyticsNickname(observedName) !== normalizeAnalyticsNickname(linkedName));
    return {
      key: `id:${linked.id}`, id: linked.id, name: linkedName,
      clan: linked.clan_name || row.players?.clan_name || 'Senza clan',
      observedName, needsReview,
    };
  }
  // A deleted/non-visible ID must NOT be converted into a link to another player.
  const name = String(row.players?.nickname || observedName || 'Player non letto').trim();
  return {
    key: rawId ? `missing-id:${rawId}` : `unlinked:${normalizeAnalyticsNickname(name) || row.id || 'anonimo'}`,
    id: '', name,
    clan: row.players?.clan_name || 'Senza clan',
    observedName, needsReview: Boolean(rawId),
  };
}
