import type { CampaignRecord } from '../types/campaign';

export type CampaignTimelineKind = 'clock' | 'session' | 'downtime' | 'entry';

export interface CampaignTimelineItem {
  id: string;
  kind: CampaignTimelineKind;
  title: string;
  detail: string;
  /** Epoch ms used for chronological sorting (newest first). */
  sortAt: number;
  /** Optional ISO or human-readable date/day label. */
  dateLabel: string;
  /** Optional link back to a Binder entry ID. */
  entryId?: string;
}

export interface BuildCampaignTimelineOptions {
  /** Include DM-only secret Binder entries (defaults to false). */
  includeSecrets?: boolean;
}

function parseIsoMs(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Builds a unified chronological timeline (newest first) from a campaign's
 * recorded sessions, completed downtime/bastion projects, Binder milestones,
 * and current World Clock state.
 */
export function buildCampaignTimeline(
  campaign: CampaignRecord,
  options: BuildCampaignTimelineOptions = {}
): CampaignTimelineItem[] {
  const { includeSecrets = false } = options;
  const items: CampaignTimelineItem[] = [];
  const baseMs = parseIsoMs(campaign.createdAt, 0);

  if (campaign.clock) {
    const rawH = Number(campaign.clock.hour);
    const rawM = Number(campaign.clock.minute);
    const safeH = Number.isFinite(rawH) ? Math.max(0, Math.min(23, Math.floor(rawH))) : 0;
    const safeM = Number.isFinite(rawM) ? Math.max(0, Math.min(59, Math.floor(rawM))) : 0;
    const safeDay = Number.isFinite(Number(campaign.clock.day)) ? Math.max(1, Math.floor(Number(campaign.clock.day))) : 1;
    const hh = String(safeH).padStart(2, '0');
    const mm = String(safeM).padStart(2, '0');
    const weather = campaign.clock.weather ? ` • ${campaign.clock.weather}` : '';
    items.push({
      id: 'timeline-clock-now',
      kind: 'clock',
      title: `Current Day ${safeDay} (${hh}:${mm})`,
      detail: `${campaign.clock.calendarName}${weather}`,
      sortAt: Number.MAX_SAFE_INTEGER,
      dateLabel: `Day ${safeDay}`,
    });
  }

  for (const session of campaign.sessions ?? []) {
    const rawTs = session.endedAt ?? session.startedAt ?? baseMs;
    const ts = Number.isFinite(rawTs) ? rawTs : baseMs;
    const dateObj = new Date(ts);
    const dateLabel = Number.isFinite(dateObj.getTime()) ? dateObj.toISOString().slice(0, 10) : '';
    const endedLabel = session.endedAt ? 'Completed session' : 'In progress';
    items.push({
      id: `timeline-session-${session.id}`,
      kind: 'session',
      title: session.title || 'Recorded Session',
      detail: endedLabel,
      sortAt: ts,
      dateLabel,
    });
  }

  for (const project of campaign.downtimeProjects ?? []) {
    if (project.daysDone < project.daysTotal) continue;
    const completedAt = (project as { completedAt?: string }).completedAt;
    const sortAt = parseIsoMs(completedAt, 0);
    items.push({
      id: `timeline-downtime-${project.id}`,
      kind: 'downtime',
      title: `${project.title} (${project.ownerName})`,
      detail: `Completed ${project.kind} project (${project.daysDone}/${project.daysTotal} days)`,
      sortAt,
      dateLabel: completedAt ? completedAt.slice(0, 10) : `${project.daysDone}/${project.daysTotal}d`,
    });
  }

  for (const entry of campaign.entries ?? []) {
    if (!includeSecrets && entry.status === 'secret') continue;
    if (entry.category !== 'session' && entry.category !== 'quest') continue;
    const rawUpdated = entry.updatedAt ? Date.parse(entry.updatedAt) : Number.NaN;
    const hasValidDate = Number.isFinite(rawUpdated);
    items.push({
      id: `timeline-entry-${entry.id}`,
      kind: 'entry',
      title: entry.title,
      detail: entry.summary || `${entry.category} (${entry.status})`,
      sortAt: hasValidDate ? rawUpdated : 0,
      dateLabel: hasValidDate && entry.updatedAt ? entry.updatedAt.slice(0, 10) : '',
      entryId: entry.id,
    });
  }

  return items.sort((a, b) => b.sortAt - a.sortAt || a.id.localeCompare(b.id));
}
