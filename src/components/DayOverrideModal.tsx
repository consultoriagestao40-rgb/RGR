'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { X, Clock, AlertTriangle, CalendarCheck, Sparkles, Ban } from 'lucide-react';
import { OperationalRole, RoutineBlock, DailyRitual } from '@/lib/types';
import { formatDateBR, isBlockScheduledForDate, isRitualScheduledForDate, filterOverriddenBlocksForDate } from '@/lib/frequency';
import {
  parseTimeWindow,
  parseRitualTimeRange,
  rangesOverlap,
  suggestFreeWindowsForRoleOnDate
} from '@/lib/schedule-conflicts';
import { useEscKey } from '@/lib/use-esc-key';

interface DayOverrideModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateStr: string;
  roles: OperationalRole[];
  defaultRoleId: string;
  allBlocks: RoutineBlock[];
  allRituals: DailyRitual[];
  /** Se aberto a partir de uma atividade específica que o usuário quer cancelar/substituir no dia */
  initialTargetBlock?: RoutineBlock | null;
  initialTargetRitual?: DailyRitual | null;
  onSuccess: () => void;
}

function addMinutesToClock(timeStr: string, minutesToAdd: number): string {
  const [hStr, mStr] = (timeStr || '08:00').split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return '09:00';
  const total = h * 60 + m + (minutesToAdd || 30);
  const endH = String(Math.floor((total % 1440) / 60)).padStart(2, '0');
  const endM = String(total % 60).padStart(2, '0');
  return `${endH}:${endM}`;
}

export const DayOverrideModal: React.FC<DayOverrideModalProps> = ({
  isOpen,
  onClose,
  dateStr,
  roles,
  defaultRoleId,
  allBlocks,
  allRituals,
  initialTargetBlock,
  initialTargetRitual,
  onSuccess
}) => {
  useEscKey(isOpen, onClose);

  const [mode, setMode] = useState<'replace_or_add' | 'cancel_only'>('replace_or_add');
  const [roleId, setRoleId] = useState<string>(defaultRoleId);
  const [timeWindow, setTimeWindow] = useState<string>('09:00 - 10:00');
  const [title, setTitle] = useState<string>('');
  const [deliverable, setDeliverable] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [confirmCancelConflicts, setConfirmCancelConflicts] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setMode('replace_or_add');

    if (initialTargetBlock) {
      setRoleId(initialTargetBlock.roleId);
      setTimeWindow(initialTargetBlock.timeWindow || '09:00 - 10:00');
      setConfirmCancelConflicts(true);
    } else if (initialTargetRitual) {
      setRoleId(initialTargetRitual.roleId);
      const end = addMinutesToClock(initialTargetRitual.timeSlot, initialTargetRitual.durationMinutes || 30);
      setTimeWindow(`${initialTargetRitual.timeSlot} - ${end}`);
      setConfirmCancelConflicts(true);
    } else {
      const targetRole = defaultRoleId && defaultRoleId !== 'all' ? defaultRoleId : roles[0]?.id || '';
      setRoleId(targetRole);
      const roleBlocks = allBlocks.filter((b) => b.roleId === targetRole);
      const roleRituals = allRituals.filter((r) => r.roleId === targetRole);
      const free = suggestFreeWindowsForRoleOnDate(dateStr, 60, roleBlocks, roleRituals);
      setTimeWindow(free[0] || '09:00 - 10:00');
      setConfirmCancelConflicts(false);
    }

    setTitle('');
    setDeliverable('');
    setNotes('');
  }, [isOpen, initialTargetBlock, initialTargetRitual, defaultRoleId, dateStr]);

  const roleBlocks = useMemo(
    () => allBlocks.filter((b) => b.roleId === roleId),
    [allBlocks, roleId]
  );
  const roleRituals = useMemo(
    () => allRituals.filter((r) => r.roleId === roleId),
    [allRituals, roleId]
  );

  // Detecta conflitos ativos exatamente nesta data (dateStr) para a cadeira selecionada
  const dayConflictInfo = useMemo(() => {
    const range = parseTimeWindow(timeWindow);
    if (!range) {
      return {
        invalidFormat: true,
        conflictingBlocks: [] as RoutineBlock[],
        conflictingRituals: [] as DailyRitual[],
        freeSuggestions: suggestFreeWindowsForRoleOnDate(dateStr, 60, roleBlocks, roleRituals)
      };
    }

    const activeBlocksToday = filterOverriddenBlocksForDate(
      roleBlocks.filter((b) => isBlockScheduledForDate(b, dateStr))
    );
    const activeRitualsToday = roleRituals.filter((r) => isRitualScheduledForDate(r, dateStr));

    const conflictingBlocks = activeBlocksToday.filter((b) => {
      const r = parseTimeWindow(b.timeWindow);
      return Boolean(r && rangesOverlap(range, r));
    });

    const conflictingRituals = activeRitualsToday.filter((rit) => {
      const r = parseRitualTimeRange(rit.timeSlot, rit.durationMinutes);
      return Boolean(r && rangesOverlap(range, r));
    });

    const dur = range.endMin - range.startMin;
    const freeSuggestions = suggestFreeWindowsForRoleOnDate(dateStr, dur, roleBlocks, roleRituals);

    return {
      invalidFormat: false,
      conflictingBlocks,
      conflictingRituals,
      freeSuggestions
    };
  }, [timeWindow, dateStr, roleBlocks, roleRituals]);

  if (!isOpen) return null;

  const hasTargetToCancelOnly = Boolean(initialTargetBlock || initialTargetRitual);
  const totalConflicts =
    dayConflictInfo.conflictingBlocks.length + dayConflictInfo.conflictingRituals.length;

  const cancelBlockForDate = async (blk: RoutineBlock) => {
    if (blk.specificDate === dateStr) {
      // Se já era uma atividade pontual apenas deste dia, basta removê-la
      await fetch(`/api/blocks/${blk.id}`, { method: 'DELETE' });
      return;
    }
    const nextCancelled = Array.from(new Set([...(blk.cancelledDates || []), dateStr]));
    await fetch(`/api/blocks/${blk.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancelledDates: nextCancelled })
    });
  };

  const cancelRitualForDate = async (rit: DailyRitual) => {
    const nextCancelled = Array.from(new Set([...(rit.cancelledDates || []), dateStr]));
    await fetch(`/api/rituals/${rit.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancelledDates: nextCancelled })
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'cancel_only') {
      try {
        setIsSaving(true);
        if (initialTargetBlock) {
          await cancelBlockForDate(initialTargetBlock);
        } else if (initialTargetRitual) {
          await cancelRitualForDate(initialTargetRitual);
        }
        onSuccess();
        onClose();
      } catch (err: any) {
        setErrorMsg(err?.message || 'Erro ao cancelar atividade do dia.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    // Modo Encaixar / Substituir
    if (dayConflictInfo.invalidFormat) {
      setErrorMsg('Informe uma janela de horário válida no formato HH:MM - HH:MM (ex: 09:00 - 10:30).');
      return;
    }

    if (!title.trim()) {
      setErrorMsg('Informe o título da atividade que entrará neste horário.');
      return;
    }

    if (totalConflicts > 0 && !confirmCancelConflicts) {
      setErrorMsg(
        'Não é permitido sobrepor horários. Marque a opção para cancelar a atividade existente neste dia ou escolha um horário livre.'
      );
      return;
    }

    try {
      setIsSaving(true);

      // 1. Cancela apenas nesta data todas as atividades/ritos conflitantes (e o alvo inicial se houver)
      const blocksToCancel = new Map<string, RoutineBlock>();
      dayConflictInfo.conflictingBlocks.forEach((b) => blocksToCancel.set(b.id, b));
      if (initialTargetBlock) {
        blocksToCancel.set(initialTargetBlock.id, initialTargetBlock);
      }

      const ritualsToCancel = new Map<string, DailyRitual>();
      dayConflictInfo.conflictingRituals.forEach((r) => ritualsToCancel.set(r.id, r));
      if (initialTargetRitual) {
        ritualsToCancel.set(initialTargetRitual.id, initialTargetRitual);
      }

      for (const blk of Array.from(blocksToCancel.values())) {
        await cancelBlockForDate(blk);
      }
      for (const rit of Array.from(ritualsToCancel.values())) {
        await cancelRitualForDate(rit);
      }

      // 2. Cria a nova atividade pontual exclusivamente para esta data (specificDate = dateStr)
      const res = await fetch('/api/blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roleId,
          code: 'EXTRA',
          version: 'v1.0',
          homologatedBy: 'Ajuste de Agenda do Dia',
          timeWindow: timeWindow.trim(),
          title: title.trim(),
          deliverable: deliverable.trim() || 'Atividade programada especificamente para esta data',
          sopMarkdown: notes.trim()
            ? `### Atividade Pontual (${formatDateBR(dateStr)})\n\n${notes.trim()}`
            : `### Atividade Pontual (${formatDateBR(dateStr)})\n\nAtividade alocada exclusivamente para a agenda do dia ${formatDateBR(dateStr)}.`,
          frequency: 'daily',
          specificDate: dateStr
        })
      });

      if (!res.ok) {
        throw new Error('Falha ao salvar a nova atividade do dia.');
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao salvar alteração na agenda.');
    } finally {
      setIsSaving(false);
    }
  };

  const targetLabel = initialTargetBlock?.title || initialTargetRitual?.title;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              Exceção de Agenda • Apenas em {formatDateBR(dateStr)}
            </span>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-1">
              {hasTargetToCancelOnly
                ? 'Cancelar ou Substituir Atividade do Dia'
                : 'Agendar Atividade neste Dia'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Se aberto a partir de uma atividade existente, permite escolher Substituir vs Apenas Cancelar */}
        {hasTargetToCancelOnly && (
          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setMode('replace_or_add')}
              className={`py-2 px-3 rounded-lg font-medium transition-all cursor-pointer ${
                mode === 'replace_or_add'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Cancelar e colocar outra
            </button>
            <button
              type="button"
              onClick={() => setMode('cancel_only')}
              className={`py-2 px-3 rounded-lg font-medium transition-all cursor-pointer ${
                mode === 'cancel_only'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Apenas cancelar hoje
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {mode === 'cancel_only' ? (
            <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold">
                <Ban className="w-4 h-4 shrink-0" />
                <span>Cancelar somente em {formatDateBR(dateStr)}</span>
              </div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                A atividade <strong>{targetLabel}</strong> será removida apenas da agenda de{' '}
                <strong>{formatDateBR(dateStr)}</strong> (sem gerar atraso), continuando normalmente nos
                demais dias programados.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 font-medium block mb-1">
                    Cadeira
                  </label>
                  <select
                    value={roleId}
                    onChange={(e) => setRoleId(e.target.value)}
                    disabled={hasTargetToCancelOnly || roles.length <= 1}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-medium"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code ? `${r.code} • ${r.title}` : r.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-slate-600 dark:text-slate-400 font-medium block mb-1">
                    Horário Programado
                  </label>
                  <input
                    type="text"
                    value={timeWindow}
                    onChange={(e) => setTimeWindow(e.target.value)}
                    placeholder="09:00 - 10:30"
                    required
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-mono font-semibold"
                  />
                </div>
              </div>

              {/* Sugestões rápidas de janelas livres no dia */}
              {dayConflictInfo.freeSuggestions.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-slate-400">Horários livres hoje:</span>
                  {dayConflictInfo.freeSuggestions.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => {
                        setTimeWindow(slot);
                        if (!hasTargetToCancelOnly) setConfirmCancelConflicts(false);
                      }}
                      className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              )}

              {/* Alerta de sobreposição detectada no dia */}
              {totalConflicts > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 space-y-2.5">
                  <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <p className="font-semibold">
                        Horário ocupado em {formatDateBR(dateStr)}:
                      </p>
                      <ul className="space-y-1 text-[11px] text-amber-800 dark:text-amber-300">
                        {dayConflictInfo.conflictingBlocks.map((b) => (
                          <li key={b.id} className="font-medium">
                            • <span className="font-mono">{b.timeWindow}</span> — {b.title}
                          </li>
                        ))}
                        {dayConflictInfo.conflictingRituals.map((r) => (
                          <li key={r.id} className="font-medium">
                            • <span className="font-mono">{r.timeSlot}</span> — {r.title} (Rito)
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <label className="flex items-start gap-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/60 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={confirmCancelConflicts}
                      onChange={(e) => setConfirmCancelConflicts(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400 text-slate-900 focus:ring-0"
                    />
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 leading-snug">
                      Cancelar {totalConflicts === 1 ? 'a atividade acima' : 'as atividades acima'}{' '}
                      <strong>apenas no dia {formatDateBR(dateStr)}</strong> e colocar esta nova no horário
                    </span>
                  </label>
                </div>
              )}

              <div>
                <label className="text-slate-600 dark:text-slate-400 font-medium block mb-1">
                  Nova Atividade para {formatDateBR(dateStr)}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Reunião Extraordinária com Cliente / Auditoria Externa"
                  required
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-medium"
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 font-medium block mb-1">
                  Entregável / Objetivo
                </label>
                <input
                  type="text"
                  value={deliverable}
                  onChange={(e) => setDeliverable(e.target.value)}
                  placeholder="Ex: Ata de alinhamento ou demanda resolvida"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 font-medium block mb-1">
                  Observações / Detalhes (opcional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contexto ou motivo da substituição neste dia..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
              {errorMsg}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer"
            >
              Voltar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className={`py-2 px-4 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                mode === 'cancel_only'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100'
              }`}
            >
              {isSaving ? (
                <span>Salvando...</span>
              ) : mode === 'cancel_only' ? (
                <>
                  <Ban className="w-3.5 h-3.5" />
                  <span>Confirmar Cancelamento no Dia</span>
                </>
              ) : (
                <>
                  <CalendarCheck className="w-3.5 h-3.5" />
                  <span>
                    {totalConflicts > 0 && confirmCancelConflicts
                      ? 'Cancelar Conflito Hoje e Agendar'
                      : 'Agendar no Dia'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
