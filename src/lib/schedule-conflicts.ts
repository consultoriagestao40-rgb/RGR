import { RoutineBlock, DailyRitual, Frequency } from './types';
import {
  isBlockScheduledForDate,
  isRitualScheduledForDate,
  filterOverriddenBlocksForDate
} from './frequency';

export interface TimeRange {
  startMin: number;
  endMin: number;
}

export function parseClockToMinutes(clockStr: string): number | null {
  if (!clockStr) return null;
  const match = clockStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function minutesToClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function parseTimeWindow(timeWindow: string): TimeRange | null {
  if (!timeWindow) return null;
  const parts = timeWindow.split(/\s*[-–]\s*/);
  if (parts.length !== 2) return null;
  const startMin = parseClockToMinutes(parts[0]);
  const endMin = parseClockToMinutes(parts[1]);
  if (startMin === null || endMin === null || endMin <= startMin) return null;
  return { startMin, endMin };
}

export function parseRitualTimeRange(timeSlot: string, durationMinutes?: number): TimeRange | null {
  const startMin = parseClockToMinutes(timeSlot);
  if (startMin === null) return null;
  const dur = durationMinutes && durationMinutes > 0 ? durationMinutes : 30;
  return { startMin, endMin: startMin + dur };
}

export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.startMin < b.endMin && b.startMin < a.endMin;
}

export interface CandidateBlockSchedule {
  id?: string;
  roleId: string;
  timeWindow: string;
  frequency: Frequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  dayOfMonthEnd?: number | null;
  specificDate?: string | null;
  overrideBlockIds?: string[];
}

/**
 * Verifica se duas agendas coincidem em pelo menos um dia útil nos próximos 35 dias
 * (ou na data pontual específica, quando aplicável).
 */
export function doBlockSchedulesCoincide(
  candidate: CandidateBlockSchedule,
  existing: RoutineBlock
): boolean {
  const mockCandidate: RoutineBlock = {
    id: candidate.id || '__candidate__',
    roleId: candidate.roleId,
    timeWindow: candidate.timeWindow,
    title: '',
    deliverable: '',
    sopMarkdown: '',
    frequency: candidate.frequency,
    dayOfWeek: candidate.dayOfWeek,
    dayOfMonth: candidate.dayOfMonth,
    dayOfMonthEnd: candidate.dayOfMonthEnd,
    specificDate: candidate.specificDate,
    orderIndex: 0
  };

  if (candidate.specificDate) {
    return isBlockScheduledForDate(existing, candidate.specificDate);
  }
  if (existing.specificDate) {
    return isBlockScheduledForDate(mockCandidate, existing.specificDate);
  }

  // Varre janela representativa de 40 dias corridos para testar coincidência real de calendário
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  for (let i = 0; i < 40; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    if (
      isBlockScheduledForDate(mockCandidate, dateStr) &&
      isBlockScheduledForDate(existing, dateStr)
    ) {
      return true;
    }
  }
  return false;
}

export interface ConflictCheckResult {
  hasConflict: boolean;
  invalidFormat: boolean;
  conflictingBlocks: RoutineBlock[];
  conflictingRituals: DailyRitual[];
  /**
   * True quando a nova atividade é pontual (apenas 1 dia) ou de frequência menor (mensal/semanal)
   * que a atividade conflitante, permitindo cancelar/substituir apenas nos dias em que ocorre.
   */
  canOverrideOnDay: boolean;
  suggestedWindows: string[];
}

const FREQ_SPECIFICITY: Record<string, number> = {
  once: 4,
  monthly: 3,
  weekly: 2,
  daily: 1
};

function getCandidateSpecificity(c: CandidateBlockSchedule): number {
  if (c.specificDate) return FREQ_SPECIFICITY.once;
  return FREQ_SPECIFICITY[c.frequency || 'daily'] || 1;
}

function getBlockSpecificity(b: RoutineBlock): number {
  if (b.specificDate) return FREQ_SPECIFICITY.once;
  return FREQ_SPECIFICITY[b.frequency || 'daily'] || 1;
}

/**
 * Detecta sobreposições de horário dentro da mesma cadeira operacional.
 */
export function checkBlockScheduleConflicts(
  candidate: CandidateBlockSchedule,
  allRoleBlocks: RoutineBlock[],
  allRoleRituals: DailyRitual[] = []
): ConflictCheckResult {
  const range = parseTimeWindow(candidate.timeWindow);
  if (!range) {
    return {
      hasConflict: false,
      invalidFormat: true,
      conflictingBlocks: [],
      conflictingRituals: [],
      canOverrideOnDay: false,
      suggestedWindows: ['08:00 - 09:00', '10:30 - 11:30', '13:30 - 14:30']
    };
  }

  const overrideSet = new Set(candidate.overrideBlockIds || []);
  const sameRoleBlocks = allRoleBlocks.filter(
    (b) => b.roleId === candidate.roleId && b.id !== candidate.id
  );
  const sameRoleRituals = allRoleRituals.filter((r) => r.roleId === candidate.roleId);

  const conflictingBlocks: RoutineBlock[] = [];
  for (const existing of sameRoleBlocks) {
    if (overrideSet.has(existing.id)) continue;
    const exRange = parseTimeWindow(existing.timeWindow);
    if (!exRange) continue;
    if (!rangesOverlap(range, exRange)) continue;
    if (doBlockSchedulesCoincide(candidate, existing)) {
      conflictingBlocks.push(existing);
    }
  }

  const conflictingRituals: DailyRitual[] = [];
  if (!candidate.specificDate) {
    // Ritos executivos com o mesmo horário exato que são espelhos não bloqueiam se for o próprio rito,
    // mas atividades operacionais comuns não devem sobrepor ritos da cadeira.
    for (const rit of sameRoleRituals) {
      const ritRange = parseRitualTimeRange(rit.timeSlot, rit.durationMinutes);
      if (!ritRange || !rangesOverlap(range, ritRange)) continue;
      // Verifica coincidência de datas
      if (
        doRitualAndCandidateCoincide(candidate, rit) &&
        !isMirrorRitualBlock(candidate, rit)
      ) {
        conflictingRituals.push(rit);
      }
    }
  } else {
    for (const rit of sameRoleRituals) {
      if (!isRitualScheduledForDate(rit, candidate.specificDate)) continue;
      const ritRange = parseRitualTimeRange(rit.timeSlot, rit.durationMinutes);
      if (ritRange && rangesOverlap(range, ritRange)) {
        conflictingRituals.push(rit);
      }
    }
  }

  const candSpec = getCandidateSpecificity(candidate);
  const canOverrideOnDay =
    conflictingRituals.length === 0 &&
    conflictingBlocks.length > 0 &&
    (Boolean(candidate.specificDate) ||
      conflictingBlocks.every((b) => candSpec > getBlockSpecificity(b)));

  const duration = range.endMin - range.startMin;
  const refDate = candidate.specificDate || getSampleBusinessDate();
  const suggestedWindows = suggestFreeWindowsForRoleOnDate(
    refDate,
    duration,
    sameRoleBlocks,
    sameRoleRituals
  );

  return {
    hasConflict: conflictingBlocks.length > 0 || conflictingRituals.length > 0,
    invalidFormat: false,
    conflictingBlocks,
    conflictingRituals,
    canOverrideOnDay,
    suggestedWindows
  };
}

function isMirrorRitualBlock(candidate: CandidateBlockSchedule, rit: DailyRitual): boolean {
  const r = parseTimeWindow(candidate.timeWindow);
  const rr = parseRitualTimeRange(rit.timeSlot, rit.durationMinutes);
  return Boolean(r && rr && r.startMin === rr.startMin);
}

function doRitualAndCandidateCoincide(
  candidate: CandidateBlockSchedule,
  ritual: DailyRitual
): boolean {
  const mockCandidate: RoutineBlock = {
    id: candidate.id || '__candidate__',
    roleId: candidate.roleId,
    timeWindow: candidate.timeWindow,
    title: '',
    deliverable: '',
    sopMarkdown: '',
    frequency: candidate.frequency,
    dayOfWeek: candidate.dayOfWeek,
    dayOfMonth: candidate.dayOfMonth,
    dayOfMonthEnd: candidate.dayOfMonthEnd,
    specificDate: candidate.specificDate,
    orderIndex: 0
  };

  if (candidate.specificDate) {
    return isRitualScheduledForDate(ritual, candidate.specificDate);
  }

  const start = new Date();
  start.setHours(12, 0, 0, 0);
  for (let i = 0; i < 40; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    if (
      isBlockScheduledForDate(mockCandidate, dateStr) &&
      isRitualScheduledForDate(ritual, dateStr)
    ) {
      return true;
    }
  }
  return false;
}

function getSampleBusinessDate(): string {
  const d = new Date();
  while (d.getDay() === 0 || d.getDay() === 6) {
    d.setDate(d.getDate() + 1);
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

/**
 * Sugere até 4 janelas de horário livres no expediente (07:30 às 18:30) para uma cadeira na data.
 */
export function suggestFreeWindowsForRoleOnDate(
  dateStr: string,
  durationMin: number,
  roleBlocks: RoutineBlock[],
  roleRituals: DailyRitual[] = []
): string[] {
  const dur = Math.max(15, Math.min(240, durationMin || 60));
  const activeBlocks = filterOverriddenBlocksForDate(
    roleBlocks.filter((b) => isBlockScheduledForDate(b, dateStr))
  );
  const activeRituals = roleRituals.filter((r) => isRitualScheduledForDate(r, dateStr));

  const busy: TimeRange[] = [];
  for (const b of activeBlocks) {
    const r = parseTimeWindow(b.timeWindow);
    if (r) busy.push(r);
  }
  for (const rit of activeRituals) {
    const r = parseRitualTimeRange(rit.timeSlot, rit.durationMinutes);
    if (r) busy.push(r);
  }

  busy.sort((a, b) => a.startMin - b.startMin);

  const suggestions: string[] = [];
  const dayStart = 7 * 60 + 30; // 07:30
  const dayEnd = 18 * 60 + 30; // 18:30

  for (let cursor = dayStart; cursor + dur <= dayEnd; cursor += 15) {
    // Evita sugerir atravessando 12:00-13:00 se houver outras opções
    const candidateRange: TimeRange = { startMin: cursor, endMin: cursor + dur };
    const overlapsBusy = busy.some((b) => rangesOverlap(candidateRange, b));
    if (!overlapsBusy) {
      suggestions.push(`${minutesToClock(cursor)} - ${minutesToClock(cursor + dur)}`);
      cursor += dur - 15; // salta para próximo bloco distinto
      if (suggestions.length >= 4) break;
    }
  }

  return suggestions;
}
