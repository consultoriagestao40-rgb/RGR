'use client';

import React, { useState, useMemo, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Building2,
  Landmark,
  CheckCircle2,
  FileText,
  ArrowRight,
  ExternalLink,
  Sparkles,
  X,
  Coffee,
  Search,
  Check,
  RefreshCw,
  ListTodo,
  Plus,
  Ban,
  RotateCcw
} from 'lucide-react';
import {
  OperationalRole,
  RoutineBlock,
  DailyRitual,
  SystemUser
} from '@/lib/types';
import {
  SYSTEM_START_DATE,
  isRitualScheduledForDate,
  isBlockScheduledForDate,
  filterOverriddenBlocksForDate,
  formatDateBR,
  parseLocalDate,
  isWeekend,
  formatRitualFrequency,
  formatBlockFrequency,
  getNextBusinessDay
} from '@/lib/frequency';
import { parseTimeWindow, parseRitualTimeRange, rangesOverlap } from '@/lib/schedule-conflicts';
import { DayOverrideModal } from './DayOverrideModal';
import { useEscKey } from '@/lib/use-esc-key';

interface CalendarTabProps {
  roles: OperationalRole[];
  blocks: RoutineBlock[];
  rituals: DailyRitual[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onSelectRole: (roleId: string) => void;
  onGoToDispatch: () => void;
  onGoToTimeline: () => void;
  currentUser?: SystemUser;
  onUpdateUser?: (updated: SystemUser) => void;
  onRefreshData?: () => void;
}

interface ExternalGoogleActivity {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  startTime: string;
  endTime: string;
}

type AgendaItemEntry =
  | {
      kind: 'ritual';
      id: string;
      sortTime: string;
      timeLabel: string;
      title: string;
      subtitle: string;
      code: string;
      roleId: string;
      roleTitle: string;
      roleCode: string;
      isCouncil: boolean;
      ritual: DailyRitual;
    }
  | {
      kind: 'block';
      id: string;
      sortTime: string;
      timeLabel: string;
      title: string;
      subtitle: string;
      code: string;
      roleId: string;
      roleTitle: string;
      roleCode: string;
      block: RoutineBlock;
    }
  | {
      kind: 'google';
      id: string;
      sortTime: string;
      timeLabel: string;
      title: string;
      subtitle: string;
      code: string;
      googleEvent: ExternalGoogleActivity;
    };

function addMinutesToTime(timeStr: string, minutesToAdd: number): string {
  const [hStr, mStr] = (timeStr || '08:00').split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return timeStr;
  const total = h * 60 + m + (minutesToAdd || 30);
  const endH = String(Math.floor((total % 1440) / 60)).padStart(2, '0');
  const endM = String(total % 60).padStart(2, '0');
  return `${endH}:${endM}`;
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  roles,
  blocks,
  rituals,
  selectedDate,
  onSelectDate,
  onSelectRole,
  onGoToDispatch,
  onGoToTimeline,
  currentUser,
  onUpdateUser,
  onRefreshData
}) => {
  // Visões: 1ª 'day' (Agenda - padrão), 2ª 'week' (Semanal), 3ª 'month' (Mensal)
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('day');

  // Data ativa sincronizada com o navegador global do sistema
  const [inspectedDate, setInspectedDate] = useState<string>(selectedDate);

  const [currentYear, setCurrentYear] = useState<number>(() => {
    return Number(selectedDate.split('-')[0]) || 2026;
  });
  const [currentMonth, setCurrentMonth] = useState<number>(() => {
    return Number(selectedDate.split('-')[1]) || 11;
  });

  // Mantém sincronia bidirecional quando a data é alterada pelo navegador do topo (Header)
  useEffect(() => {
    if (selectedDate && selectedDate !== inspectedDate) {
      setInspectedDate(selectedDate);
      const [y, m] = selectedDate.split('-').map(Number);
      if (y && m) {
        setCurrentYear(y);
        setCurrentMonth(m);
      }
    }
  }, [selectedDate]);

  // Controle de permissões de cadeira por usuário
  const isGlobalUser =
    !currentUser ||
    currentUser.roleType === 'admin' ||
    Boolean(currentUser.allowedRoleIds && currentUser.allowedRoleIds.includes('*'));

  const userAllowedRoles = useMemo(() => {
    if (isGlobalUser) return roles;
    const allowed = currentUser?.allowedRoleIds || [];
    const filtered = roles.filter((r) => allowed.includes(r.id));
    return filtered.length > 0 ? filtered : roles;
  }, [roles, currentUser, isGlobalUser]);

  const allowedRoleIdsSet = useMemo(
    () => new Set(userAllowedRoles.map((r) => r.id)),
    [userAllowedRoles]
  );

  const hasSingleAllowedRole = userAllowedRoles.length === 1;
  const singleRoleId = hasSingleAllowedRole ? userAllowedRoles[0].id : null;

  const [roleFilter, setRoleFilter] = useState<string>(() => {
    if (singleRoleId) return singleRoleId;
    return 'all';
  });

  useEffect(() => {
    if (singleRoleId && roleFilter !== singleRoleId) {
      setRoleFilter(singleRoleId);
    } else if (roleFilter !== 'all' && !allowedRoleIdsSet.has(roleFilter)) {
      setRoleFilter(singleRoleId || 'all');
    }
  }, [singleRoleId, allowedRoleIdsSet, roleFilter]);

  // Visões Semanal e Mensal só ficam disponíveis quando há uma cadeira única selecionada
  const isSingleChairSelected = roleFilter !== 'all';

  useEffect(() => {
    if (!isSingleChairSelected && viewMode !== 'day') {
      setViewMode('day');
    }
  }, [isSingleChairSelected, viewMode]);

  // Filtros rápidos
  const [typeFilter, setTypeFilter] = useState<'all' | 'rituals' | 'blocks'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modais de detalhes ao clicar em qualquer atividade
  const [selectedRitualForModal, setSelectedRitualForModal] = useState<DailyRitual | null>(null);
  const [selectedBlockForModal, setSelectedBlockForModal] = useState<RoutineBlock | null>(null);
  const [selectedGoogleForModal, setSelectedGoogleForModal] = useState<ExternalGoogleActivity | null>(null);

  // Modal de cancelar atividade do dia / colocar outra no horário apenas naquele dia
  const [isDayOverrideOpen, setIsDayOverrideOpen] = useState<boolean>(false);
  const [overrideTargetBlock, setOverrideTargetBlock] = useState<RoutineBlock | null>(null);
  const [overrideTargetRitual, setOverrideTargetRitual] = useState<DailyRitual | null>(null);

  useEscKey(Boolean(selectedRitualForModal), () => setSelectedRitualForModal(null));
  useEscKey(Boolean(selectedBlockForModal), () => setSelectedBlockForModal(null));
  useEscKey(Boolean(selectedGoogleForModal), () => setSelectedGoogleForModal(null));

  const [checkedPautaItems, setCheckedPautaItems] = useState<{
    [ritualId: string]: { [index: number]: boolean };
  }>({});

  const togglePautaItem = (ritualId: string, itemIdx: number) => {
    setCheckedPautaItems((prev) => {
      const current = prev[ritualId] || {};
      return {
        ...prev,
        [ritualId]: {
          ...current,
          [itemIdx]: !current[itemIdx]
        }
      };
    });
  };

  // Integração Google Agenda
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [googleEvents, setGoogleEvents] = useState<ExternalGoogleActivity[]>([]);

  const handleConnectGoogle = () => {
    if (!currentUser) return;
    window.location.href = `/api/auth/google?userId=${currentUser.id}`;
  };

  const handleDisconnectGoogle = async () => {
    if (!currentUser) return;
    if (!confirm('Deseja desconectar sua conta do Google Agenda deste usuário?')) return;

    try {
      setIsSyncingGoogle(true);
      const res = await fetch('/api/auth/google/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUser.id })
      });
      const data = await res.json();
      if (data.success && data.user) {
        onUpdateUser?.(data.user);
        setSyncFeedback({ type: 'success', message: 'Google Agenda desconectada.' });
      } else {
        setSyncFeedback({ type: 'error', message: data.error || 'Erro ao desconectar.' });
      }
    } catch (err: any) {
      setSyncFeedback({ type: 'error', message: err?.message || 'Falha na requisição.' });
    } finally {
      setIsSyncingGoogle(false);
    }
  };

  const handleSyncGoogle = async () => {
    if (!currentUser || !currentUser.googleConnectedEmail) return;

    try {
      setIsSyncingGoogle(true);
      setSyncFeedback(null);

      const res = await fetch('/api/calendar/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.id,
          date: inspectedDate || selectedDate
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const stats = data.stats;
        setSyncFeedback({
          type: 'success',
          message: `Sincronizado com ${data.email} (${stats.totalEventsSynced} atividades atualizadas).`
        });
      } else {
        setSyncFeedback({
          type: 'error',
          message: data.error || 'Erro ao sincronizar com Google Agenda.'
        });
      }
    } catch (err: any) {
      setSyncFeedback({
        type: 'error',
        message: err?.message || 'Falha de comunicação com o servidor.'
      });
    } finally {
      setIsSyncingGoogle(false);
    }
  };

  // Busca eventos externos do Google Agenda
  useEffect(() => {
    let isMounted = true;
    const userIdParam = currentUser?.id ? `&userId=${currentUser.id}` : '';
    fetch(`/api/calendar/google-events?date=${inspectedDate || selectedDate}${userIdParam}`)
      .then((res) => res.json())
      .then((data) => {
        if (isMounted && data.success && Array.isArray(data.events)) {
          const externalOnly = data.events
            .filter((e: any) => !e.isRgrEvent)
            .map((e: any, idx: number) => ({
              id: e.id || String(idx),
              summary: e.summary || 'Compromisso Externo',
              description: e.description,
              location: e.location,
              htmlLink: e.htmlLink,
              startTime: e.startTime || '09:00',
              endTime: e.endTime || '10:00'
            }));
          setGoogleEvents(externalOnly);
        } else if (isMounted) {
          setGoogleEvents([]);
        }
      })
      .catch(() => {
        if (isMounted) setGoogleEvents([]);
      });

    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, currentUser?.googleConnectedEmail, inspectedDate, selectedDate]);

  // Auto-sync silencioso quando conectado ao Google Agenda
  useEffect(() => {
    if (!currentUser || !currentUser.googleConnectedEmail) return;
    const syncDate = inspectedDate || selectedDate;
    if (!syncDate) return;

    fetch('/api/calendar/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: currentUser.id,
        date: syncDate
      })
    }).catch(() => {});
  }, [currentUser?.id, currentUser?.googleConnectedEmail, inspectedDate, selectedDate]);

  // Navegação de datas (mesmo padrão enxuto do Header)
  const isAtMinDate = inspectedDate <= SYSTEM_START_DATE;

  const applyDate = (dateStr: string) => {
    const safeDate = dateStr < SYSTEM_START_DATE ? SYSTEM_START_DATE : dateStr;
    const [y, m] = safeDate.split('-').map(Number);
    if (y && m) {
      setCurrentYear(y);
      setCurrentMonth(m);
    }
    setInspectedDate(safeDate);
    onSelectDate(safeDate);
  };

  const handlePrev = () => {
    if (viewMode === 'month') {
      const prevM = currentMonth === 1 ? 12 : currentMonth - 1;
      const prevY = currentMonth === 1 ? currentYear - 1 : currentYear;
      const candidate = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
      if (candidate < SYSTEM_START_DATE.slice(0, 7) + '-01') return;
      setCurrentYear(prevY);
      setCurrentMonth(prevM);
      applyDate(candidate < SYSTEM_START_DATE ? SYSTEM_START_DATE : candidate);
      return;
    }

    const step = viewMode === 'week' ? 7 : 1;
    if (isAtMinDate) return;
    const d = parseLocalDate(inspectedDate);
    d.setDate(d.getDate() - step);
    const nextStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    applyDate(nextStr);
  };

  const handleNext = () => {
    if (viewMode === 'month') {
      const nextM = currentMonth === 12 ? 1 : currentMonth + 1;
      const nextY = currentMonth === 12 ? currentYear + 1 : currentYear;
      setCurrentYear(nextY);
      setCurrentMonth(nextM);
      applyDate(`${nextY}-${String(nextM).padStart(2, '0')}-01`);
      return;
    }

    const step = viewMode === 'week' ? 7 : 1;
    const d = parseLocalDate(inspectedDate);
    d.setDate(d.getDate() + step);
    const nextStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    applyDate(nextStr);
  };

  const handleToday = () => {
    const todayStr = new Date().toISOString().split('T')[0];
    applyDate(todayStr);
  };

  const monthNames = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro'
  ];

  const getFullDateDisplay = (dateStr: string): string => {
    try {
      const d = parseLocalDate(dateStr);
      const dayOfWeek = [
        'Domingo',
        'Segunda-feira',
        'Terça-feira',
        'Quarta-feira',
        'Quinta-feira',
        'Sexta-feira',
        'Sábado'
      ][d.getDay()];
      return `${dayOfWeek}, ${d.getDate()} de ${monthNames[d.getMonth()]} de ${d.getFullYear()}`;
    } catch {
      return formatDateBR(dateStr);
    }
  };

  const roleMap = useMemo(() => {
    const map = new Map<string, OperationalRole>();
    roles.forEach((r) => map.set(r.id, r));
    return map;
  }, [roles]);

  const getRoleAccent = (roleId: string) => {
    const code = roleMap.get(roleId)?.code || '';
    if (code.includes('FIN')) {
      return {
        dot: 'bg-blue-500',
        bar: 'bg-blue-500',
        badge: 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
      };
    }
    if (code.includes('DP') || code.includes('RH')) {
      return {
        dot: 'bg-amber-500',
        bar: 'bg-amber-500',
        badge: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      };
    }
    if (code.includes('OPS') || code.includes('COO')) {
      return {
        dot: 'bg-purple-500',
        bar: 'bg-purple-500',
        badge: 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
      };
    }
    return {
      dot: 'bg-emerald-500',
      bar: 'bg-emerald-500',
      badge: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
    };
  };

  const matchesRoleAndSearch = (roleId: string, title: string, code?: string) => {
    if (!isGlobalUser && !allowedRoleIdsSet.has(roleId)) return false;
    if (roleFilter !== 'all' && roleId !== roleFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return title.toLowerCase().includes(q) || Boolean(code && code.toLowerCase().includes(q));
  };

  // Monta a lista cronológica unificada de atividades para qualquer data
  const buildActivitiesForDate = (dateStr: string, includeGoogle = false): AgendaItemEntry[] => {
    const items: AgendaItemEntry[] = [];

    if (typeFilter === 'all' || typeFilter === 'rituals') {
      rituals.forEach((rit) => {
        if (!matchesRoleAndSearch(rit.roleId, rit.title, rit.code)) return;
        if (!isRitualScheduledForDate(rit, dateStr)) return;

        const role = roleMap.get(rit.roleId);
        const startTime = (rit.timeSlot || '08:00').trim();
        const endTime = addMinutesToTime(startTime, rit.durationMinutes || 30);
        const isCouncil =
          rit.type === 'board_council' || rit.title.toLowerCase().includes('conselho');

        items.push({
          kind: 'ritual',
          id: `rit-${rit.id}`,
          sortTime: startTime,
          timeLabel: `${startTime} – ${endTime}`,
          title: rit.title,
          subtitle: `${rit.agendaItems?.length || 0} tópicos na pauta • ${rit.durationMinutes} min`,
          code: rit.code || 'RITO',
          roleId: rit.roleId,
          roleTitle: role?.title || 'Diretoria',
          roleCode: role?.code || 'CAD',
          isCouncil,
          ritual: rit
        });
      });
    }

    if (typeFilter === 'all' || typeFilter === 'blocks') {
      const scheduledBlocksForDate = filterOverriddenBlocksForDate(
        blocks.filter((blk) => isBlockScheduledForDate(blk, dateStr))
      );

      scheduledBlocksForDate.forEach((blk) => {
        if (!matchesRoleAndSearch(blk.roleId, blk.title, blk.code)) return;

        const role = roleMap.get(blk.roleId);
        const rawWindow = blk.timeWindow || '08:00 - 08:30';
        const startPart = rawWindow.split('-')[0]?.trim() || '08:00';
        const formattedWindow = rawWindow.replace(/\s*-\s*/, ' – ');
        const freqInfo = formatBlockFrequency(blk);
        const freqPrefix =
          blk.specificDate || blk.frequency !== 'daily' ? `${freqInfo.label} • ` : '';

        items.push({
          kind: 'block',
          id: `blk-${blk.id}`,
          sortTime: startPart,
          timeLabel: formattedWindow,
          title: blk.title,
          subtitle: `${freqPrefix}${blk.deliverable || 'Rotina operacional padronizada'}`,
          code: blk.specificDate ? 'HOJE' : blk.code || 'POP',
          roleId: blk.roleId,
          roleTitle: role?.title || 'Cadeira',
          roleCode: role?.code || 'CAD',
          block: blk
        });
      });
    }

    if (includeGoogle && typeFilter !== 'rituals') {
      googleEvents.forEach((evt) => {
        if (searchQuery.trim() && !evt.summary.toLowerCase().includes(searchQuery.toLowerCase())) {
          return;
        }
        items.push({
          kind: 'google',
          id: `gcal-${evt.id}`,
          sortTime: evt.startTime || '09:00',
          timeLabel: `${evt.startTime} – ${evt.endTime}`,
          title: evt.summary,
          subtitle: evt.location ? `Local: ${evt.location}` : 'Google Agenda',
          code: 'G-CAL',
          googleEvent: evt
        });
      });
    }

    return items.sort((a, b) => a.sortTime.localeCompare(b.sortTime));
  };

  // Dados da Agenda do dia selecionado
  const dayAgenda = useMemo(() => {
    const weekend = isWeekend(inspectedDate);
    const items = buildActivitiesForDate(inspectedDate, true);
    const nextBusinessDayStr = weekend ? getNextBusinessDay(inspectedDate) : null;
    return {
      isWeekendDay: weekend,
      items,
      nextBusinessDayStr,
      nextBusinessDayFormatted: nextBusinessDayStr ? formatDateBR(nextBusinessDayStr) : null,
      fullDateDisplay: getFullDateDisplay(inspectedDate)
    };
  }, [
    inspectedDate,
    rituals,
    blocks,
    googleEvents,
    roleFilter,
    typeFilter,
    searchQuery,
    isGlobalUser,
    allowedRoleIdsSet
  ]);

  // Dados da Semana (disponível apenas com cadeira única selecionada)
  const weekSchedule = useMemo(() => {
    const baseDate = parseLocalDate(inspectedDate);
    const dow = baseDate.getDay();
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(baseDate);
    monday.setDate(baseDate.getDate() + diffToMonday);

    const names = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
    const days = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      days.push({
        dayName: names[i],
        dayNumber: d.getDate(),
        dateStr,
        dateFormatted: formatDateBR(dateStr),
        isWeekendDay: isWeekend(dateStr),
        items: buildActivitiesForDate(dateStr, dateStr === inspectedDate)
      });
    }
    return days;
  }, [
    inspectedDate,
    rituals,
    blocks,
    googleEvents,
    roleFilter,
    typeFilter,
    searchQuery,
    isGlobalUser,
    allowedRoleIdsSet
  ]);

  // Dados do Mês (disponível apenas com cadeira única selecionada)
  const monthGrid = useMemo(() => {
    const firstDay = new Date(currentYear, currentMonth - 1, 1);
    const totalDays = new Date(currentYear, currentMonth, 0).getDate();
    const startOffset = firstDay.getDay(); // 0 = Dom

    const cells: {
      dayNumber: number | null;
      dateStr: string | null;
      isWeekendDay: boolean;
      items: AgendaItemEntry[];
    }[] = [];

    for (let i = 0; i < startOffset; i++) {
      cells.push({ dayNumber: null, dateStr: null, isWeekendDay: false, items: [] });
    }

    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(
        day
      ).padStart(2, '0')}`;
      cells.push({
        dayNumber: day,
        dateStr,
        isWeekendDay: isWeekend(dateStr),
        items: buildActivitiesForDate(dateStr, false)
      });
    }

    return cells;
  }, [
    currentYear,
    currentMonth,
    rituals,
    blocks,
    roleFilter,
    typeFilter,
    searchQuery,
    isGlobalUser,
    allowedRoleIdsSet
  ]);

  const handleOpenItemModal = (entry: AgendaItemEntry) => {
    if (entry.kind === 'ritual') {
      setSelectedRitualForModal(entry.ritual);
    } else if (entry.kind === 'block') {
      setSelectedBlockForModal(entry.block);
    } else {
      setSelectedGoogleForModal(entry.googleEvent);
    }
  };

  // Lista de atividades que foram canceladas especificamente nesta data (para permitir restauração rápida)
  const cancelledTodayItems = useMemo(() => {
    const cancelledBlocks = blocks.filter(
      (b) =>
        matchesRoleAndSearch(b.roleId, b.title, b.code) &&
        Array.isArray(b.cancelledDates) &&
        b.cancelledDates.includes(inspectedDate)
    );
    const cancelledRituals = rituals.filter(
      (r) =>
        matchesRoleAndSearch(r.roleId, r.title, r.code) &&
        Array.isArray(r.cancelledDates) &&
        r.cancelledDates.includes(inspectedDate)
    );
    return { blocks: cancelledBlocks, rituals: cancelledRituals };
  }, [blocks, rituals, inspectedDate, roleFilter, searchQuery, isGlobalUser, allowedRoleIdsSet]);

  const handleRestoreBlockOnDate = async (blk: RoutineBlock) => {
    const targetRange = parseTimeWindow(blk.timeWindow);
    if (targetRange) {
      const activeSameRoleBlocks = filterOverriddenBlocksForDate(
        blocks.filter((b) => b.roleId === blk.roleId && isBlockScheduledForDate(b, inspectedDate))
      );
      const overlapping = activeSameRoleBlocks.find((b) => {
        const r = parseTimeWindow(b.timeWindow);
        return Boolean(r && rangesOverlap(targetRange, r));
      });
      if (overlapping) {
        if (
          overlapping.specificDate === inspectedDate &&
          confirm(
            `O horário ${blk.timeWindow} está ocupado pela atividade pontual "${overlapping.title}". Deseja remover a atividade substituta de hoje e restaurar "${blk.title}"?`
          )
        ) {
          await fetch(`/api/blocks/${overlapping.id}`, { method: 'DELETE' });
        } else {
          if (overlapping.specificDate !== inspectedDate) {
            alert(
              `Não é possível restaurar sem sobreposição: o horário conflita com "${overlapping.title}" (${overlapping.timeWindow}).`
            );
          }
          return;
        }
      }
    }

    const nextCancelled = (blk.cancelledDates || []).filter((d) => d !== inspectedDate);
    await fetch(`/api/blocks/${blk.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancelledDates: nextCancelled })
    });
    onRefreshData?.();
  };

  const handleRestoreRitualOnDate = async (rit: DailyRitual) => {
    const targetRange = parseRitualTimeRange(rit.timeSlot, rit.durationMinutes);
    if (targetRange) {
      const activeSameRoleBlocks = filterOverriddenBlocksForDate(
        blocks.filter((b) => b.roleId === rit.roleId && isBlockScheduledForDate(b, inspectedDate))
      );
      const overlapping = activeSameRoleBlocks.find((b) => {
        const r = parseTimeWindow(b.timeWindow);
        return Boolean(r && rangesOverlap(targetRange, r));
      });
      if (overlapping && overlapping.specificDate === inspectedDate) {
        if (
          confirm(
            `O horário deste rito está ocupado pela atividade pontual "${overlapping.title}". Deseja remover a substituta e restaurar o rito hoje?`
          )
        ) {
          await fetch(`/api/blocks/${overlapping.id}`, { method: 'DELETE' });
        } else {
          return;
        }
      }
    }

    const nextCancelled = (rit.cancelledDates || []).filter((d) => d !== inspectedDate);
    await fetch(`/api/rituals/${rit.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancelledDates: nextCancelled })
    });
    onRefreshData?.();
  };

  const todayIso = new Date().toISOString().split('T')[0];
  const selectedRoleObj = roleFilter !== 'all' ? roleMap.get(roleFilter) : null;

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-16">
      {/* ========================================================================= */}
      {/* BARRA SUPERIOR LIMPA: DATA + NAVEGADOR PADRÃO + SELETOR DE CADEIRA & VISÃO */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Título Limpo da Data / Período */}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {viewMode === 'day' && dayAgenda.fullDateDisplay}
                {viewMode === 'week' &&
                  `Semana de ${weekSchedule[0]?.dateFormatted} a ${weekSchedule[6]?.dateFormatted}`}
                {viewMode === 'month' && `${monthNames[currentMonth - 1]} de ${currentYear}`}
              </h1>
              {viewMode === 'day' && (
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                    dayAgenda.isWeekendDay
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800'
                  }`}
                >
                  {dayAgenda.isWeekendDay ? 'Fim de Semana' : 'Dia Útil'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {viewMode === 'day'
                ? `${dayAgenda.items.length} ${
                    dayAgenda.items.length === 1 ? 'atividade programada' : 'atividades programadas'
                  }${selectedRoleObj ? ` • ${selectedRoleObj.title}` : ''}`
                : selectedRoleObj
                ? `${selectedRoleObj.code || 'CAD'} • ${selectedRoleObj.title}`
                : 'Agenda Corporativa'}
            </p>
          </div>

          {/* Controles Principais: Navegador de Datas (padrão do sistema) + Alternador de Visão */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Navegador de Datas enxuto igual ao topo */}
            <div className="flex items-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1e293b] rounded-lg shrink-0 shadow-2xs overflow-hidden">
              <button
                type="button"
                onClick={handlePrev}
                disabled={viewMode !== 'month' && isAtMinDate}
                className={`px-2.5 py-1.5 transition-colors border-r border-slate-100 dark:border-[#1a2333] ${
                  viewMode !== 'month' && isAtMinDate
                    ? 'opacity-30 cursor-not-allowed text-slate-300 dark:text-slate-600'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                }`}
                title="Período anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <div className="relative flex items-center gap-1.5 px-3 py-1.5">
                <CalendarIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white tracking-wide">
                  {viewMode === 'month'
                    ? `${String(currentMonth).padStart(2, '0')}/${currentYear}`
                    : formatDateBR(inspectedDate)}
                </span>
                <input
                  type="date"
                  min={SYSTEM_START_DATE}
                  value={inspectedDate}
                  onChange={(e) => {
                    if (e.target.value) applyDate(e.target.value);
                  }}
                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  title="Selecionar data"
                />
                <button
                  type="button"
                  onClick={handleToday}
                  className="relative z-10 text-[10px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:underline ml-1 pl-2 border-l border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  Hoje
                </button>
              </div>

              <button
                type="button"
                onClick={handleNext}
                className="px-2.5 py-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors border-l border-slate-100 dark:border-[#1a2333] cursor-pointer"
                title="Próximo período"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Alternador de Visão: 1. Agenda | 2. Semanal | 3. Mensal */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200/80 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('day')}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                  viewMode === 'day'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Agenda
              </button>
              <button
                type="button"
                disabled={!isSingleChairSelected}
                onClick={() => {
                  if (isSingleChairSelected) setViewMode('week');
                }}
                className={`px-3 py-1 rounded-md transition-all ${
                  !isSingleChairSelected
                    ? 'opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-600'
                    : viewMode === 'week'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-2xs cursor-pointer'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer'
                }`}
                title={
                  !isSingleChairSelected
                    ? 'Selecione uma cadeira única para habilitar a visão Semanal'
                    : 'Visão Semanal'
                }
              >
                Semanal
              </button>
              <button
                type="button"
                disabled={!isSingleChairSelected}
                onClick={() => {
                  if (isSingleChairSelected) setViewMode('month');
                }}
                className={`px-3 py-1 rounded-md transition-all ${
                  !isSingleChairSelected
                    ? 'opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-600'
                    : viewMode === 'month'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-2xs cursor-pointer'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer'
                }`}
                title={
                  !isSingleChairSelected
                    ? 'Selecione uma cadeira única para habilitar a visão Mensal'
                    : 'Visão Mensal'
                }
              >
                Mensal
              </button>
            </div>
          </div>
        </div>

        {/* Linha Secundária Discreta: Seletor de Cadeira + Filtro de Tipo + Busca + Google Agenda */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {/* Seletor de Cadeiras com escopo de permissão */}
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                disabled={hasSingleAllowedRole}
                className={`bg-transparent font-medium text-slate-800 dark:text-slate-200 focus:outline-none text-xs ${
                  hasSingleAllowedRole ? 'cursor-default' : 'cursor-pointer'
                }`}
              >
                {!hasSingleAllowedRole && (
                  <option value="all" className="dark:bg-slate-900">
                    {isGlobalUser
                      ? `Todas as Cadeiras (${userAllowedRoles.length})`
                      : `Minhas Cadeiras (${userAllowedRoles.length})`}
                  </option>
                )}
                {userAllowedRoles.map((r) => (
                  <option key={r.id} value={r.id} className="dark:bg-slate-900">
                    {r.code ? `${r.code} • ${r.title}` : r.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Filtro de Tipo enxuto */}
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
              <ListTodo className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | 'rituals' | 'blocks')}
                className="bg-transparent font-medium text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer text-xs"
              >
                <option value="all" className="dark:bg-slate-900">
                  Todas as Atividades
                </option>
                <option value="rituals" className="dark:bg-slate-900">
                  Apenas Ritos & Reuniões
                </option>
                <option value="blocks" className="dark:bg-slate-900">
                  Apenas Rotinas (POPs)
                </option>
              </select>
            </div>

            {/* Busca rápida */}
            <div className="relative w-48 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar atividade..."
                className="w-full pl-8 pr-6 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-slate-400 dark:focus:border-slate-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Ação rápida de encaixar no dia + Google Agenda */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOverrideTargetBlock(null);
                setOverrideTargetRitual(null);
                setIsDayOverrideOpen(true);
              }}
              className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 px-3 py-1.5 rounded-lg transition-colors cursor-pointer font-semibold text-xs shadow-2xs"
              title="Agendar atividade apenas neste dia (podendo substituir o horário de uma existente)"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agendar no Dia</span>
            </button>

            {currentUser?.googleConnectedEmail ? (
              <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5 rounded-lg">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="text-[11px] text-slate-600 dark:text-slate-300 font-mono truncate max-w-[160px]">
                  {currentUser.googleConnectedEmail}
                </span>
                <button
                  type="button"
                  onClick={handleSyncGoogle}
                  disabled={isSyncingGoogle}
                  className="p-0.5 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
                  title="Sincronizar agora com Google Agenda"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingGoogle ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  className="p-0.5 text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
                  title="Desconectar Google Agenda"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleConnectGoogle}
                className="flex items-center gap-1.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer font-medium text-xs"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                <span>Google Agenda</span>
              </button>
            )}
          </div>
        </div>

        {syncFeedback && (
          <div
            className={`px-3 py-2 rounded-lg text-xs flex items-center justify-between border ${
              syncFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{syncFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncFeedback(null)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer ml-2"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 1. VISÃO PRINCIPAL: AGENDA (LISTA CRONOLÓGICA LIMPA DE ATIVIDADES DO DIA) */}
      {/* ========================================================================= */}
      {viewMode === 'day' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
          {dayAgenda.isWeekendDay && dayAgenda.items.length === 0 ? (
            <div className="py-16 px-4 text-center max-w-md mx-auto space-y-3">
              <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                <Coffee className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Sem expediente programado
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Não há atividades ou ritos agendados para este fim de semana.
                </p>
              </div>
              {dayAgenda.nextBusinessDayStr && (
                <button
                  type="button"
                  onClick={() => applyDate(dayAgenda.nextBusinessDayStr!)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer"
                >
                  <span>Avançar para {dayAgenda.nextBusinessDayFormatted}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : dayAgenda.items.length === 0 ? (
            <div className="py-16 px-4 text-center text-xs text-slate-400">
              Nenhuma atividade encontrada para os filtros selecionados nesta data.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {dayAgenda.items.map((entry) => {
                const accent =
                  entry.kind === 'google'
                    ? {
                        dot: 'bg-sky-500',
                        bar: 'bg-sky-500',
                        badge:
                          'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                      }
                    : getRoleAccent(entry.roleId);

                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleOpenItemModal(entry)}
                    className="w-full text-left px-4 sm:px-6 py-3.5 hover:bg-slate-50/90 dark:hover:bg-slate-900/60 transition-colors flex items-center justify-between gap-4 group cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 sm:gap-5 min-w-0 flex-1">
                      {/* Coluna de Horário */}
                      <div className="w-[105px] sm:w-[118px] shrink-0 font-mono text-xs sm:text-[13px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        {entry.timeLabel}
                      </div>

                      {/* Indicador sutil de cor */}
                      <span className={`w-1 h-8 rounded-full shrink-0 ${accent.bar}`} />

                      {/* Título e Resumo Limpo */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate group-hover:text-atlas-600 dark:group-hover:text-atlas-400 transition-colors">
                            {entry.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {roleFilter === 'all' && entry.kind !== 'google' && (
                            <>
                              <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                                {entry.roleTitle}
                              </span>
                              <span className="text-slate-300 dark:text-slate-700">•</span>
                            </>
                          )}
                          <span className="truncate">{entry.subtitle}</span>
                        </div>
                      </div>
                    </div>

                    {/* Tag discreta + Seta para abrir detalhes */}
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                          entry.kind === 'ritual' && entry.isCouncil
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            : entry.kind === 'ritual'
                            ? accent.badge
                            : entry.kind === 'google'
                            ? accent.badge
                            : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700'
                        }`}
                      >
                        {entry.kind === 'ritual'
                          ? entry.isCouncil
                            ? 'Conselho'
                            : 'Rito'
                          : entry.kind === 'google'
                          ? 'Google'
                          : entry.code}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Rodapé discreto quando há atividades canceladas apenas nesta data */}
          {(cancelledTodayItems.blocks.length > 0 || cancelledTodayItems.rituals.length > 0) && (
            <div className="px-4 sm:px-6 py-3 bg-slate-50/80 dark:bg-slate-900/40 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1.5">
              <span className="text-[11px] font-mono text-slate-400 block">
                Canceladas apenas em {formatDateBR(inspectedDate)}:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {cancelledTodayItems.blocks.map((blk) => (
                  <div
                    key={blk.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400"
                  >
                    <span className="line-through text-[11px]">
                      {blk.timeWindow} • {blk.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRestoreBlockOnDate(blk)}
                      className="text-[11px] font-semibold text-atlas-600 dark:text-atlas-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restaurar
                    </button>
                  </div>
                ))}
                {cancelledTodayItems.rituals.map((rit) => (
                  <div
                    key={rit.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400"
                  >
                    <span className="line-through text-[11px]">
                      {rit.timeSlot} • {rit.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRestoreRitualOnDate(rit)}
                      className="text-[11px] font-semibold text-atlas-600 dark:text-atlas-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restaurar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. VISÃO SEMANAL (HABILITADA APENAS PARA CADEIRA ÚNICA)                   */}
      {/* ========================================================================= */}
      {viewMode === 'week' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs overflow-x-auto">
          <div className="grid grid-cols-7 gap-2.5 min-w-[860px]">
            {weekSchedule.map((wDay) => {
              const isSelected = wDay.dateStr === inspectedDate;
              const isToday = wDay.dateStr === todayIso;

              return (
                <div
                  key={wDay.dateStr}
                  className={`rounded-xl border p-2.5 flex flex-col min-h-[320px] transition-colors ${
                    isSelected
                      ? 'border-atlas-500 bg-atlas-50/20 dark:bg-atlas-950/20'
                      : wDay.isWeekendDay
                      ? 'border-slate-200/60 dark:border-slate-800/60 bg-slate-50/40 dark:bg-slate-900/20'
                      : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0f172a]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      applyDate(wDay.dateStr);
                      setViewMode('day');
                    }}
                    className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800 text-left cursor-pointer hover:opacity-80"
                    title="Abrir agenda deste dia"
                  >
                    <div>
                      <span className="text-[10px] font-mono uppercase font-semibold text-slate-400 block">
                        {wDay.dayName}
                      </span>
                      <span
                        className={`text-sm font-bold font-mono ${
                          isToday
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {String(wDay.dayNumber).padStart(2, '0')}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">
                      {wDay.items.length > 0 ? `${wDay.items.length}` : '—'}
                    </span>
                  </button>

                  <div className="space-y-1.5 flex-1">
                    {wDay.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleOpenItemModal(item)}
                        className={`w-full text-left p-2 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                          item.kind === 'ritual'
                            ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/70 text-slate-900 dark:text-slate-100 hover:border-emerald-400'
                            : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {item.sortTime}
                        </div>
                        <div className="font-medium leading-snug line-clamp-2 mt-0.5">
                          {item.title}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. VISÃO MENSAL (HABILITADA APENAS PARA CADEIRA ÚNICA)                    */}
      {/* ========================================================================= */}
      {viewMode === 'month' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
          <div className="grid grid-cols-7 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 py-2.5 uppercase tracking-wider">
            <span>Dom</span>
            <span>Seg</span>
            <span>Ter</span>
            <span>Qua</span>
            <span>Qui</span>
            <span>Sex</span>
            <span>Sáb</span>
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800/80">
            {monthGrid.map((cell, idx) => {
              if (!cell.dayNumber || !cell.dateStr) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="min-h-[110px] bg-slate-50/30 dark:bg-slate-900/10"
                  />
                );
              }

              const dateStr = cell.dateStr;
              const isSelected = dateStr === inspectedDate;
              const isToday = dateStr === todayIso;

              return (
                <div
                  key={dateStr}
                  onClick={() => {
                    applyDate(dateStr);
                    setViewMode('day');
                  }}
                  className={`min-h-[110px] p-2 flex flex-col justify-between transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-atlas-50/40 dark:bg-atlas-950/30'
                      : cell.isWeekendDay
                      ? 'bg-slate-50/40 dark:bg-slate-900/20 text-slate-400'
                      : 'bg-white dark:bg-[#0f172a] hover:bg-slate-50/80 dark:hover:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span
                      className={`font-mono text-xs font-semibold px-1.5 py-0.5 rounded ${
                        isToday
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : isSelected
                          ? 'bg-atlas-600 text-white'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>
                    {cell.items.length > 0 && (
                      <span className="text-[10px] font-mono text-slate-400">
                        {cell.items.length} ativ.
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    {cell.items.slice(0, 3).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenItemModal(item);
                        }}
                        className="w-full text-left text-[10px] px-1.5 py-0.5 rounded truncate bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                        title={`${item.sortTime} • ${item.title}`}
                      >
                        <span className="font-mono font-semibold mr-1">{item.sortTime}</span>
                        <span>{item.title}</span>
                      </button>
                    ))}
                    {cell.items.length > 3 && (
                      <div className="text-[10px] font-mono text-slate-400 pl-1">
                        +{cell.items.length - 3} mais
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL DE DETALHES: RITO EXECUTIVO / CONSELHO                              */}
      {/* ========================================================================= */}
      {selectedRitualForModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedRitualForModal(null)}
        >
          <div
            className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {selectedRitualForModal.code || 'RITO'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {roleMap.get(selectedRitualForModal.roleId)?.title || 'Diretoria'}
                  </span>
                  {selectedRitualForModal.type === 'board_council' && (
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1">
                      <Landmark className="w-3 h-3" />
                      Conselho
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                  {selectedRitualForModal.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRitualForModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[10px] font-mono uppercase text-slate-400 block">
                  Horário Programado
                </span>
                <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                  {selectedRitualForModal.timeSlot} –{' '}
                  {addMinutesToTime(
                    selectedRitualForModal.timeSlot,
                    selectedRitualForModal.durationMinutes
                  )}{' '}
                  ({selectedRitualForModal.durationMinutes} min)
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[10px] font-mono uppercase text-slate-400 block">
                  Periodicidade
                </span>
                <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                  {formatRitualFrequency(selectedRitualForModal)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                Pauta Deliberativa ({selectedRitualForModal.agendaItems?.length || 0})
              </span>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {(selectedRitualForModal.agendaItems || []).map((item, idx) => {
                  const isChecked = Boolean(checkedPautaItems[selectedRitualForModal.id]?.[idx]);
                  return (
                    <div
                      key={idx}
                      onClick={() => togglePautaItem(selectedRitualForModal.id, idx)}
                      className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 transition-colors cursor-pointer ${
                        isChecked
                          ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 line-through opacity-75'
                          : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 mt-0.5 border ${
                          isChecked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <span className="leading-snug">{item}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = selectedRitualForModal;
                  setSelectedRitualForModal(null);
                  setOverrideTargetBlock(null);
                  setOverrideTargetRitual(target);
                  setIsDayOverrideOpen(true);
                }}
                className="py-2 px-3 rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Cancelar / Substituir no Dia</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setSelectedRitualForModal(null)}
                  className="py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectRole(selectedRitualForModal.roleId);
                    onSelectDate(inspectedDate);
                    setSelectedRitualForModal(null);
                    onGoToDispatch();
                  }}
                  className="py-2 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Abrir na Mesa de Despacho</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL DE DETALHES: ROTINA OPERACIONAL (POP)                               */}
      {/* ========================================================================= */}
      {selectedBlockForModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedBlockForModal(null)}
        >
          <div
            className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {selectedBlockForModal.code || 'POP'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {roleMap.get(selectedBlockForModal.roleId)?.title || 'Cadeira'}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                  {selectedBlockForModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBlockForModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[10px] font-mono uppercase text-slate-400 block">
                  Janela de Horário
                </span>
                <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                  {selectedBlockForModal.timeWindow}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[10px] font-mono uppercase text-slate-400 block">
                  Periodicidade
                </span>
                <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                  {formatBlockFrequency(selectedBlockForModal).label}
                </span>
              </div>
            </div>

            {selectedBlockForModal.deliverable && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <span className="text-[10px] font-mono uppercase font-semibold text-slate-400 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-atlas-500" />
                  Entregável Esperado
                </span>
                <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                  {selectedBlockForModal.deliverable}
                </p>
              </div>
            )}

            {selectedBlockForModal.sopMarkdown && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase font-semibold text-slate-400 block">
                  Resumo do Procedimento (POP)
                </span>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-3.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed sop-content prose prose-xs dark:prose-invert max-w-none">
                  {selectedBlockForModal.sopMarkdown.includes('<') ? (
                    <div dangerouslySetInnerHTML={{ __html: selectedBlockForModal.sopMarkdown }} />
                  ) : (
                    <ReactMarkdown>{selectedBlockForModal.sopMarkdown}</ReactMarkdown>
                  )}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = selectedBlockForModal;
                  setSelectedBlockForModal(null);
                  setOverrideTargetRitual(null);
                  setOverrideTargetBlock(target);
                  setIsDayOverrideOpen(true);
                }}
                className="py-2 px-3 rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>
                  {selectedBlockForModal.specificDate
                    ? 'Remover / Substituir Hoje'
                    : 'Cancelar / Substituir no Dia'}
                </span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setSelectedBlockForModal(null)}
                  className="py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectRole(selectedBlockForModal.roleId);
                    onSelectDate(inspectedDate);
                    setSelectedBlockForModal(null);
                    onGoToTimeline();
                  }}
                  className="py-2 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Ver na Cadência Diária</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL DE DETALHES: COMPROMISSO EXTERNO GOOGLE AGENDA                      */}
      {/* ========================================================================= */}
      {selectedGoogleForModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedGoogleForModal(null)}
        >
          <div
            className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                  Google Agenda
                </span>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1 leading-snug">
                  {selectedGoogleForModal.summary}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGoogleForModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-500 shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-white">
                {selectedGoogleForModal.startTime} – {selectedGoogleForModal.endTime}
              </span>
            </div>

            {(selectedGoogleForModal.location || selectedGoogleForModal.description) && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                {selectedGoogleForModal.location && (
                  <p>
                    <strong className="text-slate-800 dark:text-slate-200">Local:</strong>{' '}
                    {selectedGoogleForModal.location}
                  </p>
                )}
                {selectedGoogleForModal.description && (
                  <p className="whitespace-pre-line leading-relaxed">
                    {selectedGoogleForModal.description}
                  </p>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedGoogleForModal(null)}
                className="py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
              >
                Fechar
              </button>
              {selectedGoogleForModal.htmlLink && (
                <a
                  href={selectedGoogleForModal.htmlLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <span>Abrir no Google Agenda</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Cancelar Atividade do Dia / Colocar Outra no Horário Apenas na Data */}
      <DayOverrideModal
        isOpen={isDayOverrideOpen}
        onClose={() => setIsDayOverrideOpen(false)}
        dateStr={inspectedDate}
        roles={userAllowedRoles}
        defaultRoleId={roleFilter !== 'all' ? roleFilter : userAllowedRoles[0]?.id || ''}
        allBlocks={blocks}
        allRituals={rituals}
        initialTargetBlock={overrideTargetBlock}
        initialTargetRitual={overrideTargetRitual}
        onSuccess={() => {
          onRefreshData?.();
        }}
      />
    </div>
  );
};
