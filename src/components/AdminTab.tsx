'use client';

import React, { useState, useEffect } from 'react';
import { 
  Plus, 
  Trash2, 
  Edit3, 
  ArrowRight,
  Landmark,
  CheckSquare,
  Calendar,
  Clock,
  Sparkles,
  Loader2,
  Upload,
  Image as ImageIcon,
  X
} from 'lucide-react';
import { OperationalRole, RoutineBlock, DailyRitual, SystemUser, RitualType, RitualFrequency, MonthlyScheduleType } from '@/lib/types';
import { WEEK_DAYS, formatRitualFrequency, formatBlockFrequency } from '@/lib/frequency';
import { checkBlockScheduleConflicts } from '@/lib/schedule-conflicts';
import { RichTextEditor } from './RichTextEditor';
import { useEscKey } from '@/lib/use-esc-key';

interface AdminTabProps {
  roles: OperationalRole[];
  selectedRoleId: string;
  blocks: RoutineBlock[];
  rituals: DailyRitual[];
  onRefreshData: () => void;
  onSelectRole: (roleId: string) => void;
  triggerNewRoleModal?: boolean;
  onResetTrigger?: () => void;
  defaultSection?: 'blocks' | 'rituals' | 'roles';
  onOpenRoleProfile?: (roleId: string) => void;
}

export const AdminTab: React.FC<AdminTabProps> = ({
  roles,
  selectedRoleId,
  blocks,
  rituals,
  onRefreshData,
  onSelectRole,
  triggerNewRoleModal,
  onResetTrigger,
  defaultSection,
  onOpenRoleProfile
}) => {
  const currentRole = roles.find(r => r.id === selectedRoleId) || roles[0];
  const [activeSection, setActiveSection] = useState<'blocks' | 'rituals' | 'roles'>(defaultSection || 'blocks');

  // Role form
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<OperationalRole | null>(null);
  const [roleTitle, setRoleTitle] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [roleDept, setRoleDept] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [roleGoogleEmail, setRoleGoogleEmail] = useState('');
  const [isGeneratingDesc, setIsGeneratingDesc] = useState(false);

  const handleGenerateAiDescription = async () => {
    if (!roleTitle.trim()) {
      alert('Informe primeiro o Título do Cargo / Cadeira para que a IA possa elaborar a descrição.');
      return;
    }
    setIsGeneratingDesc(true);
    try {
      const res = await fetch('/api/ai/role-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: roleTitle.trim(),
          department: roleDept.trim(),
          code: roleCode.trim()
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.description) {
          setRoleDesc(data.description);
        }
      }
    } catch (err) {
      console.error('Error generating description with AI:', err);
    } finally {
      setIsGeneratingDesc(false);
    }
  };

  // Block form
  const [isBlockModalOpen, setIsBlockModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<RoutineBlock | null>(null);
  const [blockCode, setBlockCode] = useState('');
  const [blockTimeWindow, setBlockTimeWindow] = useState('');
  const [blockTitle, setBlockTitle] = useState('');
  const [blockDeliverable, setBlockDeliverable] = useState('');
  const [blockSopMarkdown, setBlockSopMarkdown] = useState('');
  const [blockFrequency, setBlockFrequency] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [blockMonthlyRule, setBlockMonthlyRule] = useState<'specific_day' | 'window' | 'first_business_day' | 'fifth_business_day' | 'last_business_day'>('specific_day');
  const [blockDayOfWeek, setBlockDayOfWeek] = useState<number>(5);
  const [blockDayOfMonth, setBlockDayOfMonth] = useState<number>(20);
  const [blockDayOfMonthEnd, setBlockDayOfMonthEnd] = useState<number>(30);
  const [blockAllowOverride, setBlockAllowOverride] = useState<boolean>(false);
  const [blockConflictError, setBlockConflictError] = useState<string | null>(null);
  const [blockVersion, setBlockVersion] = useState('v1.0');
  const [blockHomologated, setBlockHomologated] = useState('Diretoria Executiva');
  const [blockImagesList, setBlockImagesList] = useState<{ id: string; url: string; caption?: string }[]>([]);

  // Ritual form
  const [isRitualModalOpen, setIsRitualModalOpen] = useState(false);

  // Fechar modais ao pressionar ESC
  useEscKey(isBlockModalOpen, () => setIsBlockModalOpen(false));
  useEscKey(isRitualModalOpen, () => setIsRitualModalOpen(false));
  const [editingRitual, setEditingRitual] = useState<DailyRitual | null>(null);
  const [ritualCode, setRitualCode] = useState('');
  const [ritualTimeSlot, setRitualTimeSlot] = useState('');
  const [ritualTitle, setRitualTitle] = useState('');
  const [ritualDuration, setRitualDuration] = useState(15);
  const [ritualItemsText, setRitualItemsText] = useState('');
  const [ritualType, setRitualType] = useState<RitualType>('operational_cadence');
  const [ritualFreq, setRitualFreq] = useState<RitualFrequency>('daily');
  const [ritualWeekDays, setRitualWeekDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ritualIncludeWeekends, setRitualIncludeWeekends] = useState<boolean>(false);
  const [ritualMonthDay, setRitualMonthDay] = useState<number>(1);
  const [ritualMonthlyType, setRitualMonthlyType] = useState<MonthlyScheduleType>('specific_day');

  const toggleWeekDay = (dayVal: number) => {
    setRitualWeekDays(prev => {
      if (prev.includes(dayVal)) {
        if (prev.length === 1) return prev;
        return prev.filter(d => d !== dayVal);
      } else {
        return [...prev, dayVal].sort((a, b) => a - b);
      }
    });
  };

  // Trigger from outside
  useEffect(() => {
    if (triggerNewRoleModal) {
      setActiveSection('roles');
      handleOpenRoleModal();
      if (onResetTrigger) onResetTrigger();
    }
  }, [triggerNewRoleModal]);

  useEffect(() => {
    if (defaultSection) {
      setActiveSection(defaultSection);
    }
  }, [defaultSection]);

  // Role Actions
  const handleOpenRoleModal = (role?: OperationalRole) => {
    if (role) {
      setEditingRole(role);
      setRoleCode(role.code || '');
      setRoleTitle(role.title);
      setRoleDept(role.department);
      setRoleDesc(role.description);
      setRoleGoogleEmail(role.googleCalendarEmail || '');
    } else {
      setEditingRole(null);
      setRoleCode(`CAD-${(roles.length + 1).toString().padStart(2, '0')}`);
      setRoleTitle('');
      setRoleDept('Operações & Facilities');
      setRoleDesc('');
      setRoleGoogleEmail('');
    }
    setIsRoleModalOpen(true);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleTitle || !roleDept) return;

    if (editingRole) {
      await fetch(`/api/roles/${editingRole.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: roleTitle,
          code: roleCode,
          department: roleDept,
          description: roleDesc,
          googleCalendarEmail: roleGoogleEmail.trim() || undefined
        })
      });
    } else {
      const res = await fetch('/api/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: roleTitle,
          code: roleCode,
          department: roleDept,
          description: roleDesc,
          googleCalendarEmail: roleGoogleEmail.trim() || undefined
        })
      });
      const created = await res.json();
      if (created.id) onSelectRole(created.id);
    }
    setIsRoleModalOpen(false);
    onRefreshData();
  };

  const handleDeleteRole = async (id: string) => {
    if (!confirm('Deseja excluir esta cadeira operacional e todos os seus blocos normativos?')) return;
    await fetch(`/api/roles/${id}`, { method: 'DELETE' });
    onRefreshData();
  };

  // Block Actions
  const handleOpenBlockModal = (block?: RoutineBlock) => {
    if (block) {
      setEditingBlock(block);
      setBlockCode(block.code || '');
      setBlockTimeWindow(block.timeWindow);
      setBlockTitle(block.title);
      setBlockDeliverable(block.deliverable);
      setBlockSopMarkdown(block.sopMarkdown);
      setBlockFrequency(block.frequency || 'daily');
      const detectedRule =
        block.dayOfMonth === 111
          ? 'first_business_day'
          : block.dayOfMonth === 555
          ? 'fifth_business_day'
          : block.dayOfMonth === 999
          ? 'last_business_day'
          : block.dayOfMonthEnd && block.dayOfMonth && block.dayOfMonthEnd > block.dayOfMonth
          ? 'window'
          : 'specific_day';
      setBlockMonthlyRule(detectedRule);
      setBlockDayOfWeek(block.dayOfWeek ?? 5);
      setBlockDayOfMonth(block.dayOfMonth && block.dayOfMonth <= 31 ? block.dayOfMonth : 20);
      setBlockDayOfMonthEnd(block.dayOfMonthEnd ?? 30);
      setBlockVersion(block.version || 'v1.0');
      setBlockHomologated(block.homologatedBy || 'Diretoria Executiva');
      setBlockImagesList(block.images || []);
    } else {
      setEditingBlock(null);
      setBlockCode(`POP-FAC-00${blocks.length + 1}`);
      setBlockTimeWindow('08:00 - 08:30');
      setBlockTitle('');
      setBlockDeliverable('');
      setBlockSopMarkdown('### Procedimento Operacional Padrão (POP)\n\n**Objetivo:** ...\n\n1. Passo um\n2. Passo dois');
      setBlockFrequency('daily');
      setBlockMonthlyRule('specific_day');
      setBlockDayOfWeek(5);
      setBlockDayOfMonth(20);
      setBlockDayOfMonthEnd(30);
      setBlockVersion('v1.0');
      setBlockHomologated('Diretoria Executiva');
      setBlockImagesList([]);
    }
    setBlockAllowOverride(Boolean(block?.overrideBlockIds && block.overrideBlockIds.length > 0));
    setBlockConflictError(null);
    setIsBlockModalOpen(true);
  };

  const handleSaveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTitle || !blockDeliverable || !blockTimeWindow || !currentRole) return;

    let computedDayOfMonth: number | null = null;
    let computedDayOfMonthEnd: number | null = null;
    if (blockFrequency === 'monthly') {
      if (blockMonthlyRule === 'first_business_day') computedDayOfMonth = 111;
      else if (blockMonthlyRule === 'fifth_business_day') computedDayOfMonth = 555;
      else if (blockMonthlyRule === 'last_business_day') computedDayOfMonth = 999;
      else if (blockMonthlyRule === 'window') {
        const start = Math.max(1, Math.min(31, Number(blockDayOfMonth) || 1));
        const end = Math.max(start + 1, Math.min(31, Number(blockDayOfMonthEnd) || 30));
        computedDayOfMonth = start;
        computedDayOfMonthEnd = end;
      } else {
        computedDayOfMonth = Math.max(1, Math.min(31, Number(blockDayOfMonth) || 1));
      }
    }

    const conflictCheck = checkBlockScheduleConflicts(
      {
        id: editingBlock?.id,
        roleId: currentRole.id,
        timeWindow: blockTimeWindow.trim(),
        frequency: blockFrequency,
        dayOfWeek: blockFrequency === 'weekly' ? Number(blockDayOfWeek) : null,
        dayOfMonth: computedDayOfMonth,
        dayOfMonthEnd: computedDayOfMonthEnd
      },
      blocks,
      rituals
    );

    if (conflictCheck.invalidFormat) {
      setBlockConflictError('Use o formato de horário HH:MM - HH:MM (ex: 08:00 - 09:00).');
      return;
    }

    if (conflictCheck.hasConflict && (!conflictCheck.canOverrideOnDay || !blockAllowOverride)) {
      setBlockConflictError(
        conflictCheck.canOverrideOnDay
          ? 'Horário já ocupado. Escolha um horário livre ou marque a substituição apenas nos dias desta atividade.'
          : 'Não é permitido sobrepor atividades na mesma cadeira. Escolha um horário livre.'
      );
      return;
    }

    const blockPayload = {
      code: blockCode,
      timeWindow: blockTimeWindow,
      title: blockTitle,
      deliverable: blockDeliverable,
      sopMarkdown: blockSopMarkdown,
      frequency: blockFrequency,
      dayOfWeek: blockFrequency === 'weekly' ? Number(blockDayOfWeek) : null,
      dayOfMonth: computedDayOfMonth,
      dayOfMonthEnd: computedDayOfMonthEnd,
      overrideBlockIds:
        conflictCheck.hasConflict && conflictCheck.canOverrideOnDay && blockAllowOverride
          ? conflictCheck.conflictingBlocks.map((b) => b.id)
          : [],
      version: blockVersion,
      homologatedBy: blockHomologated,
      images: blockImagesList
    };

    if (editingBlock) {
      await fetch(`/api/blocks/${editingBlock.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(blockPayload)
      });
    } else {
      await fetch('/api/blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roleId: currentRole.id,
          ...blockPayload
        })
      });
    }
    setIsBlockModalOpen(false);
    onRefreshData();
  };

  const handleDeleteBlock = async (id: string) => {
    if (!confirm('Deseja excluir este procedimento operacional?')) return;
    await fetch(`/api/blocks/${id}`, { method: 'DELETE' });
    onRefreshData();
  };

  // Ritual Actions
  const handleOpenRitualModal = (ritual?: DailyRitual) => {
    if (ritual) {
      setEditingRitual(ritual);
      setRitualCode(ritual.code || '');
      setRitualTimeSlot(ritual.timeSlot);
      setRitualTitle(ritual.title);
      setRitualDuration(ritual.durationMinutes);
      setRitualItemsText(ritual.agendaItems.join('\n'));
      setRitualType(ritual.type || (ritual.code?.startsWith('CON') || ritual.title.toLowerCase().includes('conselho') ? 'board_council' : 'operational_cadence'));
      setRitualFreq(ritual.frequency || 'daily');
      setRitualWeekDays(ritual.weekDays || [1, 2, 3, 4, 5]);
      setRitualIncludeWeekends(ritual.includeWeekends || false);
      setRitualMonthDay(ritual.monthDay || 1);
      setRitualMonthlyType(ritual.monthlyType || 'specific_day');
    } else {
      setEditingRitual(null);
      setRitualCode(`RIT-0${rituals.length + 1}`);
      setRitualTimeSlot('08:30');
      setRitualTitle('Despacho Matinal com Diretoria');
      setRitualDuration(15);
      setRitualItemsText('Validação de saldos e liquidez\nHomologação do lote de pagamentos\nDeliberação executiva');
      setRitualType('operational_cadence');
      setRitualFreq('daily');
      setRitualWeekDays([1, 2, 3, 4, 5]);
      setRitualIncludeWeekends(false);
      setRitualMonthDay(1);
      setRitualMonthlyType('specific_day');
    }
    setIsRitualModalOpen(true);
  };

  const handleSaveRitual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ritualTitle || !ritualTimeSlot || !currentRole) return;

    const items = ritualItemsText.split('\n').map(s => s.trim()).filter(Boolean);

    const ritualPayload = {
      code: ritualCode,
      timeSlot: ritualTimeSlot,
      title: ritualTitle,
      type: ritualType,
      frequency: ritualFreq,
      weekDays: ritualFreq === 'daily' && !ritualIncludeWeekends ? [1, 2, 3, 4, 5] : (ritualFreq === 'weekly' ? ritualWeekDays : undefined),
      includeWeekends: ritualIncludeWeekends,
      monthDay: ritualFreq === 'monthly' ? Number(ritualMonthDay) : undefined,
      monthlyType: ritualFreq === 'monthly' ? ritualMonthlyType : undefined,
      durationMinutes: Number(ritualDuration),
      agendaItems: items
    };

    if (editingRitual) {
      await fetch(`/api/rituals/${editingRitual.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ritualPayload)
      });
    } else {
      await fetch('/api/rituals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roleId: currentRole.id,
          ...ritualPayload
        })
      });
    }
    setIsRitualModalOpen(false);
    onRefreshData();
  };

  const handleDeleteRitual = async (id: string) => {
    if (!confirm('Deseja excluir este rito de despacho?')) return;
    await fetch(`/api/rituals/${id}`, { method: 'DELETE' });
    onRefreshData();
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      
      {/* Top Header */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-[#1e293b] rounded-xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-[10px] font-mono font-medium uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              Administração
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Arquitetura de Governança
            </span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Matriz de Cadeiras, POPs e Ritos
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Parametrização formal de papéis, janelas de horário e procedimentos homologados.
          </p>
        </div>

        {/* Section switcher */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0">
          <button
            onClick={() => setActiveSection('blocks')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              activeSection === 'blocks'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-semibold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            POPs & Rotinas ({blocks.length})
          </button>
          <button
            onClick={() => setActiveSection('rituals')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              activeSection === 'rituals'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-semibold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Ritos ({rituals.length})
          </button>
          <button
            onClick={() => setActiveSection('roles')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              activeSection === 'roles'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-semibold'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Cadeiras ({roles.length})
          </button>
        </div>
      </div>

      {/* SECTION: BLOCKS */}
      {activeSection === 'blocks' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-[#1e293b] rounded-xl p-3.5 shadow-xs">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Cadeira Selecionada:</span>
              <select
                value={selectedRoleId}
                onChange={(e) => onSelectRole(e.target.value)}
                className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 font-semibold text-slate-900 dark:text-white cursor-pointer"
              >
                {roles.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.code || 'CAD'} • {r.title}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={() => handleOpenBlockModal()}
              className="px-3.5 py-2 bg-atlas-600 hover:bg-atlas-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Nova Atividade / POP (Diária, Semanal ou Mensal)</span>
            </button>
          </div>

          <div className="space-y-2">
            {blocks.map(block => (
              <div
                key={block.id}
                className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-[#1e293b] rounded-xl p-4 flex items-center justify-between text-xs shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors gap-3"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {block.code || 'POP-01'}
                  </span>
                  <span className="font-mono font-semibold text-atlas-600 dark:text-atlas-400 whitespace-nowrap">
                    {block.timeWindow}
                  </span>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-semibold text-slate-900 dark:text-white">{block.title}</h4>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 whitespace-nowrap">
                        {formatBlockFrequency(block).label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      <strong className="text-slate-700 dark:text-slate-300">Entregável:</strong> {block.deliverable}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                    {block.version || 'v1.0'}
                  </span>
                  <button
                    onClick={() => handleOpenBlockModal(block)}
                    className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="Editar POP"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeleteBlock(block.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                    title="Excluir POP"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: RITUALS */}
      {activeSection === 'rituals' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              Ritos de: <strong className="text-slate-900 dark:text-white">{currentRole?.title}</strong>
            </span>
            <button
              onClick={() => handleOpenRitualModal()}
              className="px-3.5 py-1.5 bg-atlas-600 hover:bg-atlas-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Rito</span>
            </button>
          </div>

          <div className="space-y-2">
            {rituals.map(rit => (
              <div
                key={rit.id}
                className="bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-[#1e293b] rounded-xl p-4 flex items-center justify-between text-xs shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {rit.timeSlot} • {rit.durationMinutes} min
                    </span>
                    <h4 className="font-semibold text-slate-900 dark:text-white">{rit.title}</h4>
                    {rit.type === 'board_council' || rit.code?.startsWith('CON') || rit.title.toLowerCase().includes('conselho') ? (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1">
                        <Landmark className="w-3 h-3 text-amber-500" />
                        Pauta de Conselho
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                        <CheckSquare className="w-3 h-3 text-slate-400" />
                        Cadência Operacional
                      </span>
                    )}

                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {formatRitualFrequency(rit)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {rit.agendaItems.length} {rit.type === 'board_council' ? 'pautas com votação nominal deliberativa' : 'itens de verificação diária'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleOpenRitualModal(rit)}
                    className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="Editar Rito"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeleteRitual(rit.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                    title="Excluir Rito"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: ROLES */}
      {activeSection === 'roles' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              Cadeiras Operacionais Cadastradas
            </span>
            <button
              onClick={() => handleOpenRoleModal()}
              className="px-3.5 py-1.5 bg-atlas-600 hover:bg-atlas-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Cadeira</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {roles.map(role => (
              <div
                key={role.id}
                className={`p-4 rounded-xl border text-xs flex flex-col justify-between shadow-xs transition-all ${
                  selectedRoleId === role.id 
                    ? 'bg-slate-50/80 dark:bg-slate-900/60 border-slate-900 dark:border-blue-500/80 ring-1 ring-slate-900/20 dark:ring-blue-500/20' 
                    : 'bg-white dark:bg-[#111827] border-slate-200/90 dark:border-[#1e293b] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {role.code || 'CAD-01'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          if (onOpenRoleProfile) {
                            onOpenRoleProfile(role.id);
                          } else {
                            handleOpenRoleModal(role);
                          }
                        }}
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Editar Perfil da Cadeira"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => handleDeleteRole(role.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Excluir Cadeira"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <h4 className="font-semibold text-slate-900 dark:text-white text-sm">{role.title}</h4>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium block mt-0.5">
                    {role.department}
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 line-clamp-3 leading-relaxed">
                    {role.description}
                  </p>
                  {role.googleCalendarEmail ? (
                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 rounded-md border border-emerald-200/80 dark:border-emerald-800/60 font-mono">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="truncate">{role.googleCalendarEmail}</span>
                    </div>
                  ) : (
                    <div className="mt-2 text-[10px] text-slate-400 italic">
                      Sem Google Agenda vinculada
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs">
                  {onOpenRoleProfile && (
                    <button
                      onClick={() => onOpenRoleProfile(role.id)}
                      className="text-xs text-atlas-600 dark:text-atlas-400 hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Editar Perfil</span>
                    </button>
                  )}
                  <button
                    onClick={() => onSelectRole(role.id)}
                    className="text-slate-900 dark:text-blue-400 hover:text-blue-600 font-medium flex items-center gap-1 cursor-pointer group ml-auto"
                  >
                    <span>Ativar Cadeira</span>
                    <ArrowRight className="w-3.5 h-3.5 transform group-hover:translate-x-0.5 transition-transform" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Role Modal */}
      {isRoleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-md">
          <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-xs text-slate-800 dark:text-white shadow-2xl animate-in fade-in">
            <h3 className="text-sm font-bold mb-3">{editingRole ? 'Editar Cadeira' : 'Cadastrar Nova Cadeira'}</h3>
            <form onSubmit={handleSaveRole} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Código da Cadeira</label>
                  <input
                    type="text"
                    value={roleCode}
                    onChange={(e) => setRoleCode(e.target.value)}
                    placeholder="Ex: CAD-SUP-04"
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Departamento</label>
                  <input
                    type="text"
                    value={roleDept}
                    onChange={(e) => setRoleDept(e.target.value)}
                    placeholder="Ex: Suprimentos, Operações..."
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Título do Cargo / Cadeira</label>
                <input
                  type="text"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="Ex: Supervisor Operacional de Postos"
                  required
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Google Agenda do Operador / Colaborador</span>
                  <span className="text-[10px] text-slate-400 font-normal ml-auto">(Convite Automático)</span>
                </label>
                <input
                  type="email"
                  value={roleGoogleEmail}
                  onChange={(e) => setRoleGoogleEmail(e.target.value)}
                  placeholder="exemplo: colaborador.ponta@gmail.com"
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400 font-mono text-xs"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Ao sincronizar, o RGR convida este e-mail para que as rotinas e ritos apareçam no app Google Agenda do celular do colaborador.
                </p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-600 dark:text-slate-400 font-medium">Escopo de Atuação e Responsabilidade</label>
                  <button
                    type="button"
                    onClick={handleGenerateAiDescription}
                    disabled={isGeneratingDesc}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 text-[11px] font-semibold hover:bg-purple-100 dark:hover:bg-purple-900/60 transition-colors cursor-pointer disabled:opacity-50"
                    title="Gerar descrição executiva automaticamente com IA"
                  >
                    {isGeneratingDesc ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin text-purple-600" />
                        <span>Gerando...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                        <span>Gerar com IA</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  value={roleDesc}
                  onChange={(e) => setRoleDesc(e.target.value)}
                  rows={3}
                  placeholder="Descreva o objetivo da cadeira e a missão do profissional (ou clique em 'Gerar com IA')..."
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400 leading-relaxed"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsRoleModalOpen(false)}
                  className="px-3.5 py-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-atlas-600 hover:bg-atlas-700 rounded-lg text-white font-semibold text-xs shadow-xs cursor-pointer"
                >
                  Salvar Cadeira
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Block Modal */}
      {isBlockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-md overflow-y-auto">
          <div className="w-full max-w-4xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-xs text-slate-800 dark:text-white shadow-2xl my-6 animate-in fade-in max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingBlock ? 'Editar POP & Bloco Operacional' : 'Novo POP & Bloco Operacional'}
              </h3>
              <button
                type="button"
                onClick={() => setIsBlockModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBlock} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Código</label>
                  <input
                    type="text"
                    value={blockCode}
                    onChange={(e) => setBlockCode(e.target.value)}
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Janela de Horário</label>
                  <input
                    type="text"
                    value={blockTimeWindow}
                    onChange={(e) => setBlockTimeWindow(e.target.value)}
                    placeholder="08:00 - 08:30"
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Versão</label>
                  <input
                    type="text"
                    value={blockVersion}
                    onChange={(e) => setBlockVersion(e.target.value)}
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
              </div>

              {currentRole && (() => {
                let pStart: number | null = null;
                let pEnd: number | null = null;
                if (blockFrequency === 'monthly') {
                  if (blockMonthlyRule === 'first_business_day') pStart = 111;
                  else if (blockMonthlyRule === 'fifth_business_day') pStart = 555;
                  else if (blockMonthlyRule === 'last_business_day') pStart = 999;
                  else if (blockMonthlyRule === 'window') {
                    pStart = Number(blockDayOfMonth) || 1;
                    pEnd = Number(blockDayOfMonthEnd) || 30;
                  } else {
                    pStart = Number(blockDayOfMonth) || 1;
                  }
                }
                const liveCheck = checkBlockScheduleConflicts(
                  {
                    id: editingBlock?.id,
                    roleId: currentRole.id,
                    timeWindow: blockTimeWindow,
                    frequency: blockFrequency,
                    dayOfWeek: blockFrequency === 'weekly' ? Number(blockDayOfWeek) : null,
                    dayOfMonth: pStart,
                    dayOfMonthEnd: pEnd
                  },
                  blocks,
                  rituals
                );
                if (!liveCheck.hasConflict && !blockConflictError) return null;
                return (
                  <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2 text-xs">
                    {liveCheck.hasConflict && (
                      <div className="space-y-1 text-amber-900 dark:text-amber-200">
                        <p className="font-semibold">Conflito de horário detectado:</p>
                        {liveCheck.conflictingBlocks.map((cb) => (
                          <p key={cb.id} className="text-[11px]">
                            • <span className="font-mono font-semibold">{cb.timeWindow}</span> — {cb.title}
                          </p>
                        ))}
                        {liveCheck.conflictingRituals.map((cr) => (
                          <p key={cr.id} className="text-[11px]">
                            • <span className="font-mono font-semibold">{cr.timeSlot}</span> — {cr.title} (Rito)
                          </p>
                        ))}
                      </div>
                    )}
                    {liveCheck.suggestedWindows.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] text-slate-500">Horários livres:</span>
                        {liveCheck.suggestedWindows.map((slot) => (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => {
                              setBlockTimeWindow(slot);
                              setBlockConflictError(null);
                            }}
                            className="text-[11px] font-mono px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-slate-800 dark:text-slate-200 hover:bg-amber-100 cursor-pointer"
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    )}
                    {liveCheck.hasConflict && liveCheck.canOverrideOnDay && (
                      <label className="flex items-center gap-2 pt-1.5 border-t border-amber-200/70 dark:border-amber-800/60 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={blockAllowOverride}
                          onChange={(e) => {
                            setBlockAllowOverride(e.target.checked);
                            if (e.target.checked) setBlockConflictError(null);
                          }}
                        />
                        <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                          Cancelar/substituir a atividade acima apenas no(s) dia(s) em que esta ocorrer
                        </span>
                      </label>
                    )}
                    {blockConflictError && (
                      <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        {blockConflictError}
                      </p>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Título da Atividade / Macroprocesso</label>
                <input
                  type="text"
                  value={blockTitle}
                  onChange={(e) => setBlockTitle(e.target.value)}
                  required
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              {/* Periodicidade da Atividade: Diária, Semanal ou Mensal */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2.5">
                <label className="text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1.5 text-xs">
                  <Calendar className="w-3.5 h-3.5 text-atlas-500" />
                  Periodicidade da Atividade (Diária, Semanal ou Mensal)
                </label>

                <div className="grid grid-cols-3 gap-1.5 bg-slate-200/70 dark:bg-slate-800 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBlockFrequency('daily')}
                    className={`py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      blockFrequency === 'daily'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Diária (Seg a Sex)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlockFrequency('weekly')}
                    className={`py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      blockFrequency === 'weekly'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Semanal
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlockFrequency('monthly')}
                    className={`py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      blockFrequency === 'monthly'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    Mensal
                  </button>
                </div>

                {blockFrequency === 'weekly' && (
                  <div className="pt-1">
                    <label className="text-[11px] text-slate-500 block mb-1 font-medium">Dia da Semana:</label>
                    <select
                      value={blockDayOfWeek}
                      onChange={(e) => setBlockDayOfWeek(Number(e.target.value))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                    >
                      <option value={1}>Segunda-feira</option>
                      <option value={2}>Terça-feira</option>
                      <option value={3}>Quarta-feira</option>
                      <option value={4}>Quinta-feira</option>
                      <option value={5}>Sexta-feira</option>
                    </select>
                  </div>
                )}

                {blockFrequency === 'monthly' && (
                  <div className="pt-1 space-y-2">
                    <div>
                      <label className="text-[11px] text-slate-500 block mb-1 font-medium">Regra no Mês:</label>
                      <select
                        value={blockMonthlyRule}
                        onChange={(e) => setBlockMonthlyRule(e.target.value as any)}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="specific_day">Dia específico do mês</option>
                        <option value="window">Janela de dias no mês (ex: dia 20 a 30)</option>
                        <option value="first_business_day">1º Dia Útil do mês</option>
                        <option value="fifth_business_day">5º Dia Útil do mês</option>
                        <option value="last_business_day">Último Dia Útil do mês</option>
                      </select>
                    </div>

                    {blockMonthlyRule === 'specific_day' && (
                      <div>
                        <label className="text-[11px] text-slate-500 block mb-1 font-medium">Dia do Mês (1 a 31):</label>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={blockDayOfMonth}
                          onChange={(e) => setBlockDayOfMonth(Number(e.target.value))}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    )}

                    {blockMonthlyRule === 'window' && (
                      <div className="space-y-1">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] text-slate-500 block mb-1 font-medium">Do dia:</label>
                            <input
                              type="number"
                              min={1}
                              max={30}
                              value={blockDayOfMonth}
                              onChange={(e) => setBlockDayOfMonth(Number(e.target.value))}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] text-slate-500 block mb-1 font-medium">Até o dia:</label>
                            <input
                              type="number"
                              min={2}
                              max={31}
                              value={blockDayOfMonthEnd}
                              onChange={(e) => setBlockDayOfMonthEnd(Number(e.target.value))}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Monitorada em todos os dias úteis dentro desta janela.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Entregável Obrigatório (Critério de Aceite)</label>
                <input
                  type="text"
                  value={blockDeliverable}
                  onChange={(e) => setBlockDeliverable(e.target.value)}
                  required
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              {/* Anexos de Fotos do Passo a Passo */}
              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-xl space-y-2">
                <label className="text-slate-700 dark:text-slate-300 font-semibold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-blue-500" />
                    <span>Fotos & Prints do Passo a Passo (PNG, JPG)</span>
                  </span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    Anexe imagens do seu computador
                  </span>
                </label>

                <label className="flex px-3 py-2 bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 text-xs items-center justify-center gap-2 cursor-pointer hover:border-blue-500 hover:text-blue-600 transition-colors">
                  <Upload className="w-4 h-4 text-slate-400" />
                  <span>Clique para anexar foto / print do passo a passo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = (event) => {
                        const base64 = event.target?.result as string;
                        if (base64) {
                          setBlockImagesList(prev => [
                            ...prev,
                            { id: `img-${Date.now()}`, url: base64, caption: file.name }
                          ]);
                        }
                      };
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                {blockImagesList.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {blockImagesList.map(img => (
                      <div key={img.id} className="flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 rounded-lg">
                        <img src={img.url} alt="Miniatura" className="w-6 h-6 rounded object-cover border border-slate-300" />
                        <span className="text-[10px] truncate max-w-[140px] text-slate-700 dark:text-slate-300">{img.caption || 'Foto'}</span>
                        <button
                          type="button"
                          onClick={() => setBlockImagesList(prev => prev.filter(i => i.id !== img.id))}
                          className="text-rose-500 hover:text-rose-700 font-bold ml-1 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Editor Rico Visual com Formatação Padronizada */}
              <div className="space-y-1">
                <label className="text-slate-700 dark:text-slate-300 font-semibold flex items-center justify-between">
                  <span>Procedimento Operacional Padrão (Passo a Passo com Formatação Visual)</span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    Negrito, listas, títulos e fotos com layout estruturado
                  </span>
                </label>
                <RichTextEditor
                  value={blockSopMarkdown}
                  onChange={(html) => setBlockSopMarkdown(html)}
                  placeholder="Escreva o passo a passo com fotos, regras e procedimentos detalhados..."
                  minHeight="320px"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsBlockModalOpen(false)}
                  className="px-3.5 py-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-atlas-600 hover:bg-atlas-700 rounded-lg text-white font-semibold text-xs shadow-xs cursor-pointer"
                >
                  Salvar Procedimento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ritual Modal */}
      {isRitualModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-md overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-xs text-slate-800 dark:text-white shadow-2xl animate-in fade-in my-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{editingRitual ? 'Editar Rito' : 'Novo Rito de Despacho'}</h3>
              <button
                type="button"
                onClick={() => setIsRitualModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRitual} className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Horário</label>
                  <input
                    type="text"
                    value={ritualTimeSlot}
                    onChange={(e) => setRitualTimeSlot(e.target.value)}
                    placeholder="08:30"
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Duração (Minutos)</label>
                  <input
                    type="number"
                    value={ritualDuration}
                    onChange={(e) => setRitualDuration(Number(e.target.value))}
                    min={5}
                    max={60}
                    required
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Título do Rito</label>
                <input
                  type="text"
                  value={ritualTitle}
                  onChange={(e) => setRitualTitle(e.target.value)}
                  required
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-medium">Natureza do Rito</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRitualType('operational_cadence')}
                    className={`p-2.5 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                      ritualType === 'operational_cadence'
                        ? 'bg-slate-50 dark:bg-slate-800/80 border-slate-900 dark:border-blue-500 text-slate-900 dark:text-blue-300 ring-1 ring-slate-900/20'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="font-semibold text-xs flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                      Cadência Operacional
                    </span>
                    <span className="text-[10px] text-slate-400 leading-tight">Checklist diário de rotina e pendências</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRitualType('board_council')}
                    className={`p-2.5 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                      ritualType === 'board_council'
                        ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-300 ring-1 ring-amber-500/20'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="font-semibold text-xs flex items-center gap-1.5">
                      <Landmark className="w-3.5 h-3.5 text-amber-500" />
                      Pauta de Conselho
                    </span>
                    <span className="text-[10px] text-slate-400 leading-tight">Votação nominal e ata deliberativa</span>
                  </button>
                </div>
              </div>
              {/* Periodicidade & Frequência de Execução */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1.5 text-xs">
                    <Calendar className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                    Periodicidade & Frequência
                  </label>
                  <span className="text-[10px] text-slate-500 font-medium font-mono">
                    {ritualFreq === 'daily' && (!ritualIncludeWeekends ? 'Dias Úteis (Seg a Sex)' : 'Todos os Dias')}
                    {ritualFreq === 'weekly' && `${ritualWeekDays.length}x na semana`}
                    {ritualFreq === 'monthly' && (ritualMonthlyType === 'specific_day' ? `Dia ${ritualMonthDay}` : ritualMonthlyType === 'first_business_day' ? '1º dia útil' : 'Último dia útil')}
                  </span>
                </div>

                {/* Frequency Type Tabs */}
                <div className="grid grid-cols-3 gap-1 bg-slate-200/70 dark:bg-slate-800 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setRitualFreq('daily');
                      setRitualWeekDays([1, 2, 3, 4, 5]);
                    }}
                    className={`py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      ritualFreq === 'daily'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Diário
                  </button>
                  <button
                    type="button"
                    onClick={() => setRitualFreq('weekly')}
                    className={`py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      ritualFreq === 'weekly'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Semanal
                  </button>
                  <button
                    type="button"
                    onClick={() => setRitualFreq('monthly')}
                    className={`py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                      ritualFreq === 'monthly'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Mensal
                  </button>
                </div>

                {/* Sub-options for Daily */}
                {ritualFreq === 'daily' && (
                  <div className="pt-1">
                    <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={!ritualIncludeWeekends}
                        onChange={(e) => setRitualIncludeWeekends(!e.target.checked)}
                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                      />
                      <span>
                        <strong>Apenas dias úteis</strong> (Segunda a Sexta — <em>não roda aos finais de semana</em>)
                      </span>
                    </label>
                    {ritualIncludeWeekends && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 pl-5">
                        ⚠️ Atenção: Rito configurado para rodar inclusive aos Sábados e Domingos.
                      </p>
                    )}
                  </div>
                )}

                {/* Sub-options for Weekly */}
                {ritualFreq === 'weekly' && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      Selecione os dias da semana em que este rito ocorre:
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {WEEK_DAYS.map(day => {
                        const isSelected = ritualWeekDays.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            type="button"
                            onClick={() => toggleWeekDay(day.value)}
                            className={`py-1 px-1 rounded-md text-[11px] font-semibold border transition-all text-center cursor-pointer ${
                              isSelected
                                ? 'bg-atlas-600 text-white border-atlas-600 shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                            }`}
                            title={day.fullName}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                      Ocorrência: {ritualWeekDays.length}x na semana ({ritualWeekDays.map(d => WEEK_DAYS.find(w => w.value === d)?.label).join(', ')})
                    </p>
                  </div>
                )}

                {/* Sub-options for Monthly */}
                {ritualFreq === 'monthly' && (
                  <div className="space-y-2 pt-1 text-[11px]">
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRitualMonthlyType('specific_day')}
                        className={`p-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                          ritualMonthlyType === 'specific_day'
                            ? 'bg-atlas-600 text-white border-atlas-600 font-semibold'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Dia Fixo do Mês
                      </button>
                      <button
                        type="button"
                        onClick={() => setRitualMonthlyType('first_business_day')}
                        className={`p-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                          ritualMonthlyType === 'first_business_day'
                            ? 'bg-atlas-600 text-white border-atlas-600 font-semibold'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        1º Dia Útil
                      </button>
                      <button
                        type="button"
                        onClick={() => setRitualMonthlyType('last_business_day')}
                        className={`p-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                          ritualMonthlyType === 'last_business_day'
                            ? 'bg-atlas-600 text-white border-atlas-600 font-semibold'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Último Dia Útil
                      </button>
                    </div>

                    {ritualMonthlyType === 'specific_day' && (
                      <div className="flex items-center gap-2">
                        <label className="text-slate-600 dark:text-slate-400">Todo dia:</label>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={ritualMonthDay}
                          onChange={(e) => setRitualMonthDay(Number(e.target.value))}
                          className="w-16 px-2 py-1 text-center font-mono font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
                        />
                        <span className="text-slate-500">de cada mês</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Pauta com Editor Rico com Formatação */}
              <div className="space-y-1">
                <label className="text-slate-700 dark:text-slate-300 font-semibold flex items-center justify-between">
                  <span>Itens da Pauta & Roteiro do Rito (Formatação Visual)</span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    Pautas estruturadas, tópicos e formatação de texto
                  </span>
                </label>
                <RichTextEditor
                  value={ritualItemsText}
                  onChange={(html) => setRitualItemsText(html)}
                  placeholder="Liste as pautas, tópicos deliberativos e orientações deste rito..."
                  minHeight="220px"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsRitualModalOpen(false)}
                  className="px-3.5 py-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 rounded-lg text-white font-semibold text-xs shadow-xs cursor-pointer"
                >
                  Salvar Rito
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
