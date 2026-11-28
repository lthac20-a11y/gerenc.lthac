import React, { useState, useMemo, useEffect } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  Repeat,
  ShieldAlert,
  CheckCircle2,
  Clock,
  Calendar,
  AlertTriangle,
  Pencil,
  Trash2,
  Archive,
  RotateCcw,
  X,
  FileCheck2,
} from 'lucide-react';
import {
  Member,
  ReplacementRecord,
  WarningRecord,
  MONTH_COLUMNS,
} from '../types/league';
import {
  calculateReplacementDeadline,
  syncMemberReplacementsDeadlines,
  completeReplacementAndDismissAbsence,
  deleteReplacementWithCascade,
} from '../utils/leagueCalculations';
import {
  getCurrentYear,
  getCurrentMonthIndex,
  formatMonthKey,
  getReplacementDeadlineInfo,
  formatReferenceMonthYear,
} from '../utils/dateUtils';
import { useAuth } from '../context/AuthContext';
import { QuickReplacementModal, QuickWarningModal } from './CoordinationModals';
import { CustomDatePicker } from './CustomDatePicker';
import { ModalPortal } from './ModalPortal';

export type OccurrenceFilterType = 'todas' | 'reposicoes' | 'advertencias';

interface OccurrencesViewProps {
  members: Member[];
  onUpdateMember: (updated: Member) => void;
  onSelectMember: (member: Member) => void;
  initialFilter?: OccurrenceFilterType;
}

interface UnifiedOccurrenceItem {
  id: string;
  kind: 'reposicao' | 'advertencia';
  member: Member;
  isJustified: boolean;
  statusLabel: 'Pendente' | 'Concluído' | 'Justificado' | 'Ativa' | 'Arquivada';
  isOverdue: boolean;
  deadlineText?: string;
  dateOrPeriod: string;
  title: string;
  description: string;
  sortWeight: number; // Lower comes first (pending/active before completed/archived)
  replacement?: ReplacementRecord;
  warning?: WarningRecord;
}

export const OccurrencesView: React.FC<OccurrencesViewProps> = ({
  members,
  onUpdateMember,
  onSelectMember,
  initialFilter = 'todas',
}) => {
  const { isCoordination } = useAuth();

  const [filterType, setFilterType] = useState<OccurrenceFilterType>(initialFilter);
  const [searchTerm, setSearchTerm] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    setFilterType(initialFilter);
  }, [initialFilter]);

  const showFeedback = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  // Active members (exclude baixas)
  const activeMembers = useMemo(
    () =>
      members
        .filter((m) => !Boolean(m.isBaixa || m.status === 'baixa'))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [members]
  );

  // Summary counts
  const summaryCounts = useMemo(() => {
    let activeWarnings = 0;
    let pendingReplacements = 0;
    let completedReplacements = 0;
    let totalWarnings = 0;
    let totalReplacements = 0;

    activeMembers.forEach((m) => {
      (m.warnings || []).forEach((w) => {
        totalWarnings++;
        if (w.active && w.status !== 'justificada' && w.status !== 'arquivada') {
          activeWarnings++;
        }
      });
      (m.replacements || []).forEach((r) => {
        totalReplacements++;
        if (r.completed) {
          completedReplacements++;
        } else {
          pendingReplacements++;
        }
      });
    });

    return {
      activeWarnings,
      pendingReplacements,
      completedReplacements,
      totalWarnings,
      totalReplacements,
      totalAll: totalWarnings + totalReplacements,
    };
  }, [activeMembers]);

  // Unified items list
  const unifiedItems = useMemo<UnifiedOccurrenceItem[]>(() => {
    const items: UnifiedOccurrenceItem[] = [];

    activeMembers.forEach((member) => {
      // 1. Replacements
      (member.replacements || []).forEach((rep) => {
        const originMonth = rep.deadlineMonth || 'out/26';
        const totalJustifiedInMonth = (member.justifiedAbsences || []).filter(
          (a) => (a.monthKey || 'out/26') === originMonth
        ).length;
        const totalUnjustifiedInMonth = (member.unjustifiedAbsences || []).filter(
          (a) => (a.monthKey || 'out/26') === originMonth
        ).length;
        const totalShiftsAbsencesInMonth = (member.shifts || []).filter(
          (s) =>
            (s.monthKey || 'out/26') === originMonth &&
            (s.shiftStatus === 'falta_justificada' ||
              s.shiftStatus === 'falta_injustificada' ||
              s.description?.toLowerCase().includes('falta'))
        ).length;
        const totalReplacementsInMonth = (member.replacements || []).filter(
          (r) => (r.deadlineMonth || 'out/26') === originMonth
        ).length;

        const absencesInSameMonth = Math.max(
          rep.originalAbsenceCountInMonth || 1,
          totalJustifiedInMonth + totalUnjustifiedInMonth,
          totalShiftsAbsencesInMonth,
          totalReplacementsInMonth
        );

        const { deadlineText, isOverdue } = getReplacementDeadlineInfo(
          originMonth,
          absencesInSameMonth,
          rep.fixedDeadlineMonthKey
        );

        const isFromJustified =
          (member.justifiedAbsences || []).some(
            (a) => a.id === rep.absenceId || a.replacementId === rep.id
          ) || Boolean(rep.notes?.toLowerCase().includes('justificada'));

        const refLabel = formatReferenceMonthYear(
          rep.missedShiftDate,
          rep.deadlineMonth || 'out/26'
        );

        const statusLabel: UnifiedOccurrenceItem['statusLabel'] = rep.completed
          ? 'Concluído'
          : isFromJustified && rep.notes?.toLowerCase().includes('[justificado]')
          ? 'Justificado'
          : 'Pendente';

        const cleanNotes =
          rep.notes &&
          !rep.notes.toLowerCase().includes('falta referente ao mês') &&
          !rep.notes.toLowerCase().includes('falta justificada') &&
          !rep.notes.toLowerCase().includes('falta não justificada')
            ? rep.notes.replace(/\[justificado\]/gi, '').trim()
            : '';

        items.push({
          id: `rep-${member.id}-${rep.id}`,
          kind: 'reposicao',
          member,
          isJustified: isFromJustified,
          statusLabel,
          isOverdue: !rep.completed && isOverdue,
          deadlineText: !rep.completed ? deadlineText : undefined,
          dateOrPeriod: rep.completed
            ? rep.completedDate || refLabel
            : refLabel,
          title: `${rep.scheduledHours || 12}h · Ref: ${refLabel}`,
          description:
            cleanNotes ||
            (rep.completed
              ? `Reposição cumprida${rep.completedDate ? ` em ${rep.completedDate}` : ''}`
              : `Reposição pendente referente a ${refLabel}`),
          sortWeight: rep.completed ? 3 : isOverdue ? 0 : 1,
          replacement: rep,
        });
      });

      // 2. Warnings
      (member.warnings || []).forEach((warn) => {
        const isJustified = warn.status === 'justificada';
        const statusLabel: UnifiedOccurrenceItem['statusLabel'] = isJustified
          ? 'Justificado'
          : warn.active
          ? 'Ativa'
          : 'Arquivada';

        items.push({
          id: `warn-${member.id}-${warn.id}`,
          kind: 'advertencia',
          member,
          isJustified,
          statusLabel,
          isOverdue: false,
          dateOrPeriod: warn.date,
          title: `Advertência (${warn.severity || 'moderada'})`,
          description: warn.reason,
          sortWeight: warn.active && !isJustified ? 1 : 4,
          warning: warn,
        });
      });
    });

    return items.sort((a, b) => {
      if (a.sortWeight !== b.sortWeight) return a.sortWeight - b.sortWeight;
      return a.member.name.localeCompare(b.member.name);
    });
  }, [activeMembers]);

  // Apply filterType & searchTerm
  const filteredItems = useMemo(() => {
    return unifiedItems.filter((item) => {
      if (filterType === 'reposicoes' && item.kind !== 'reposicao') return false;
      if (filterType === 'advertencias' && item.kind !== 'advertencia') return false;

      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchesName = item.member.name.toLowerCase().includes(term);
        const matchesDesc = item.description.toLowerCase().includes(term);
        const matchesTitle = item.title.toLowerCase().includes(term);
        const matchesDate = item.dateOrPeriod.toLowerCase().includes(term);
        return matchesName || matchesDesc || matchesTitle || matchesDate;
      }

      return true;
    });
  }, [unifiedItems, filterType, searchTerm]);

  // Edit modals state
  const [editingReplacement, setEditingReplacement] = useState<{
    memberId: string;
    replacement: ReplacementRecord;
  } | null>(null);
  const [editingWarning, setEditingWarning] = useState<{
    memberId: string;
    warning: WarningRecord;
  } | null>(null);

  // Unified "+ Nova Ocorrência" Modal State
  const todayStr = new Date().toLocaleDateString('pt-BR');
  const defaultMonthKey = formatMonthKey(getCurrentMonthIndex(), getCurrentYear());

  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [newType, setNewType] = useState<'reposicao' | 'advertencia'>('reposicao');
  const [formMemberId, setFormMemberId] = useState<string>('');

  // Replacement fields
  const [repOriginMonth, setRepOriginMonth] = useState(defaultMonthKey);
  const [repHours, setRepHours] = useState(12);
  const [repMissedDate, setRepMissedDate] = useState('');
  const [repStatus, setRepStatus] = useState<'pendente' | 'justificado' | 'concluido'>('pendente');
  const [repCompletedDate, setRepCompletedDate] = useState(todayStr);
  const [repNotes, setRepNotes] = useState('');

  // Warning fields
  const [warnDate, setWarnDate] = useState(todayStr);
  const [warnSeverity, setWarnSeverity] = useState<'leve' | 'moderada' | 'grave'>('moderada');
  const [warnStatus, setWarnStatus] = useState<'ativa' | 'justificada' | 'arquivada'>('ativa');
  const [warnReason, setWarnReason] = useState('');

  const openNewOccurrenceModal = () => {
    setFormMemberId(activeMembers[0]?.id || '');
    setNewType(filterType === 'advertencias' ? 'advertencia' : 'reposicao');
    setRepOriginMonth(defaultMonthKey);
    setRepHours(12);
    setRepMissedDate('');
    setRepStatus('pendente');
    setRepCompletedDate(todayStr);
    setRepNotes('');
    setWarnDate(todayStr);
    setWarnSeverity('moderada');
    setWarnStatus('ativa');
    setWarnReason('');
    setIsNewModalOpen(true);
  };

  const handleSaveNewOccurrence = (e: React.FormEvent) => {
    e.preventDefault();
    const targetMember = activeMembers.find((m) => m.id === formMemberId);
    if (!targetMember) return;

    if (newType === 'reposicao') {
      const isCompleted = repStatus === 'concluido';
      const isJustified = repStatus === 'justificado';
      const deadlineText = calculateReplacementDeadline(repOriginMonth, 1);
      const cleanNotes = repNotes.trim();
      const finalNotes = isJustified
        ? `${cleanNotes ? `${cleanNotes} ` : ''}[Justificado]`
        : cleanNotes || `Reposição referente a ${repOriginMonth}`;

      const newRep: ReplacementRecord = {
        id: `rep-${Date.now()}`,
        memberId: targetMember.id,
        deadlineMonth: repOriginMonth,
        deadlineDescription: deadlineText,
        ...(repMissedDate.trim() ? { missedShiftDate: repMissedDate.trim() } : {}),
        scheduledHours: Number(repHours) || 12,
        completed: isCompleted,
        ...(isCompleted ? { completedDate: repCompletedDate.trim() || todayStr } : {}),
        notes: finalNotes,
      };

      const hoursToAdd = isCompleted ? Number(repHours) || 12 : 0;
      const updatedReplacements = syncMemberReplacementsDeadlines([
        ...targetMember.replacements,
        newRep,
      ]);

      onUpdateMember({
        ...targetMember,
        replacements: updatedReplacements,
        accumulatedHours: (targetMember.accumulatedHours || 0) + hoursToAdd,
        hoursUpdated: isCompleted ? true : targetMember.hoursUpdated,
      });

      showFeedback(
        isCompleted
          ? `Reposição concluída registrada para ${targetMember.name} (+${hoursToAdd}h).`
          : `Reposição registrada para ${targetMember.name}.`
      );
    } else {
      if (!warnReason.trim()) return;
      const isActive = warnStatus === 'ativa';
      const newWarn: WarningRecord = {
        id: `w-${Date.now()}`,
        date: warnDate.trim() || todayStr,
        reason: warnReason.trim(),
        severity: warnSeverity,
        active: isActive,
        status: warnStatus,
      };

      onUpdateMember({
        ...targetMember,
        warnings: [newWarn, ...(targetMember.warnings || [])],
      });

      showFeedback(`Advertência registrada para ${targetMember.name}.`);
    }

    setIsNewModalOpen(false);
  };

  // Inline Actions: Replacements
  const handleCompleteReplacement = (member: Member, rep: ReplacementRecord) => {
    const finalDate = new Date().toLocaleDateString('pt-BR');
    const { updatedMember, dismissedAbsence, hoursAdded } =
      completeReplacementAndDismissAbsence(member, rep.id, finalDate);
    onUpdateMember(updatedMember);

    if (dismissedAbsence) {
      showFeedback(
        `Reposição concluída em ${finalDate}! Falta de ${dismissedAbsence.date} quitada (+${hoursAdded}h para ${member.name}).`
      );
    } else {
      showFeedback(
        `Reposição concluída em ${finalDate}! (+${hoursAdded}h computadas para ${member.name}).`
      );
    }
  };

  const handleIssueLateWarning = (member: Member, rep: ReplacementRecord) => {
    const today = new Date().toLocaleDateString('pt-BR');
    const newWarning: WarningRecord = {
      id: `w-${Date.now()}`,
      date: today,
      reason: `Advertência por não reposição de plantão no prazo regulamentar (${rep.missedShiftDate || rep.deadlineMonth || 'escala'})`,
      severity: 'grave',
      active: true,
      status: 'ativa',
    };

    const updatedReplacements = member.replacements.map((r) =>
      r.id === rep.id ? { ...r, warningIssuedForDelay: true } : r
    );

    onUpdateMember({
      ...member,
      warnings: [newWarning, ...member.warnings],
      replacements: updatedReplacements,
    });

    showFeedback(`Advertência aplicada a ${member.name} por atraso na reposição.`);
  };

  const handleDeleteReplacement = (member: Member, repId: string) => {
    const { updatedMember } = deleteReplacementWithCascade(member, repId);
    onUpdateMember(updatedMember);
    showFeedback(`Reposição removida de ${member.name}.`);
  };

  // Inline Actions: Warnings
  const handleToggleWarningActive = (member: Member, warn: WarningRecord) => {
    const nextActive = !warn.active;
    const updatedWarnings = member.warnings.map((w) =>
      w.id === warn.id
        ? {
            ...w,
            active: nextActive,
            status: (nextActive ? 'ativa' : 'arquivada') as WarningRecord['status'],
          }
        : w
    );
    onUpdateMember({
      ...member,
      warnings: updatedWarnings,
    });
    showFeedback(
      nextActive
        ? `Advertência reativada para ${member.name}.`
        : `Advertência arquivada para ${member.name}.`
    );
  };

  const handleDeleteWarning = (member: Member, warnId: string) => {
    onUpdateMember({
      ...member,
      warnings: member.warnings.filter((w) => w.id !== warnId),
    });
    showFeedback(`Advertência removida de ${member.name}.`);
  };

  const renderTypeBadge = (kind: 'reposicao' | 'advertencia') => {
    if (kind === 'reposicao') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
          <Repeat className="w-3 h-3 shrink-0" />
          <span>Reposição</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30 whitespace-nowrap">
        <ShieldAlert className="w-3 h-3 shrink-0" />
        <span>Advertência</span>
      </span>
    );
  };

  const renderStatusBadge = (item: UnifiedOccurrenceItem) => {
    if (item.statusLabel === 'Concluído') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>Concluído</span>
        </span>
      );
    }
    if (item.statusLabel === 'Justificado') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap">
          <FileCheck2 className="w-3 h-3 shrink-0" />
          <span>Justificado</span>
        </span>
      );
    }
    if (item.statusLabel === 'Pendente') {
      return (
        <div className="flex items-center gap-1 flex-wrap">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${
              item.isOverdue
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            }`}
          >
            <Clock className="w-3 h-3 shrink-0" />
            <span>{item.isOverdue ? 'Pendente (Expirado)' : 'Pendente'}</span>
          </span>
          {item.isJustified && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap">
              Justificado
            </span>
          )}
        </div>
      );
    }
    if (item.statusLabel === 'Ativa') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-500/15 text-orange-300 border border-orange-500/35 whitespace-nowrap">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>Ativa</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700 whitespace-nowrap">
        <span>Arquivada</span>
      </span>
    );
  };

  return (
    <div className="flex-1 flex flex-col space-y-4 w-full max-w-full pb-20">
      {/* Feedback Toast */}
      {feedbackMsg && (
        <div className="bg-emerald-950/80 border border-emerald-700/60 text-emerald-200 px-4 py-3 rounded-xl text-xs font-medium flex items-center justify-between shadow-lg animate-fadeIn">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {feedbackMsg}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-emerald-400 hover:text-white cursor-pointer p-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. HEADER & SUMMARY CARDS */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-xl shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight font-display truncate">
                Central de Ocorrências
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Controle unificado de reposições de plantão e advertências disciplinares
              </p>
            </div>
          </div>

          {isCoordination && (
            <button
              type="button"
              onClick={openNewOccurrenceModal}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-sm transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Ocorrência</span>
            </button>
          )}
        </div>

        {/* 3 Quick Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-800/80">
          <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-slate-400 block truncate">
                Advertências Ativas
              </span>
              <span className="text-xl font-bold text-rose-400 font-mono tabular-nums mt-0.5 block">
                {summaryCounts.activeWarnings}
              </span>
            </div>
            <div className="w-9 h-9 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 shrink-0">
              <ShieldAlert className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-slate-400 block truncate">
                Reposições Pendentes
              </span>
              <span className="text-xl font-bold text-amber-400 font-mono tabular-nums mt-0.5 block">
                {summaryCounts.pendingReplacements}
              </span>
            </div>
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
              <Clock className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-slate-400 block truncate">
                Reposições Concluídas
              </span>
              <span className="text-xl font-bold text-emerald-400 font-mono tabular-nums mt-0.5 block">
                {summaryCounts.completedReplacements}
              </span>
            </div>
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
              <CheckCircle2 className="w-4.5 h-4.5" />
            </div>
          </div>
        </div>
      </div>

      {/* 2. SEGMENTED CONTROL + SEARCH BAR */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl overflow-x-auto scrollbar-none shrink-0">
          {[
            { id: 'todas' as const, label: 'Todas', count: summaryCounts.totalAll },
            { id: 'reposicoes' as const, label: 'Reposições', count: summaryCounts.totalReplacements },
            { id: 'advertencias' as const, label: 'Advertências', count: summaryCounts.totalWarnings },
          ].map((tab) => {
            const isActive = filterType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all duration-150 flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.98] min-h-[34px] ${
                  isActive
                    ? 'bg-slate-800 text-white border border-slate-700 shadow-xs'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    isActive ? 'text-emerald-400 font-bold' : 'text-slate-500'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative flex-1 max-w-full md:max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por nome do ligante..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-9 pl-9 pr-8 py-1 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500/50"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer p-0.5"
              aria-label="Limpar busca"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* 3. OCCURRENCES LIST (MOBILE CARDS + DESKTOP TABLE) */}
      {filteredItems.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-white mb-1">Nenhuma ocorrência encontrada</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {searchTerm
              ? 'Nenhum ligante ou registro corresponde à busca aplicada.'
              : 'Não existem ocorrências registradas para o filtro selecionado.'}
          </p>
          {isCoordination && !searchTerm && (
            <button
              type="button"
              onClick={openNewOccurrenceModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar Ocorrência</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Compact Cards (< 768px) */}
          <div key={`mob-${filterType}`} className="block md:hidden space-y-2.5 animate-fadeIn">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectMember(item.member)}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-white text-xs font-bold shrink-0">
                      {item.member.name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-white group-hover:text-emerald-400 transition-colors truncate block">
                        {item.member.name}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                        {item.dateOrPeriod}
                      </span>
                    </div>
                  </button>

                  {renderTypeBadge(item.kind)}
                </div>

                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white/95">{item.title}</p>
                  <p className="text-slate-400 leading-relaxed break-words">{item.description}</p>
                  {item.deadlineText && (
                    <p className="text-[11px] font-medium text-amber-300">{item.deadlineText}</p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 flex-wrap">
                  {renderStatusBadge(item)}

                  {isCoordination && (
                    <div className="flex items-center gap-1.5 ml-auto">
                      {item.kind === 'reposicao' && item.replacement && (
                        <>
                          {!item.replacement.completed && (
                            <button
                              type="button"
                              onClick={() => handleCompleteReplacement(item.member, item.replacement!)}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Concluir</span>
                            </button>
                          )}
                          {!item.replacement.completed &&
                            item.isOverdue &&
                            !item.replacement.warningIssuedForDelay && (
                              <button
                                type="button"
                                onClick={() => handleIssueLateWarning(item.member, item.replacement!)}
                                className="px-2 py-1 text-[11px] font-semibold bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-800/60 rounded-lg transition-colors cursor-pointer"
                              >
                                +1 ADV
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditingReplacement({
                                memberId: item.member.id,
                                replacement: item.replacement!,
                              })
                            }
                            className="p-1.5 text-slate-400 hover:text-emerald-400 bg-slate-800 rounded-lg border border-slate-700 cursor-pointer"
                            title="Editar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteReplacement(item.member, item.replacement!.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800 rounded-lg border border-slate-700 cursor-pointer"
                            title="Excluir"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {item.kind === 'advertencia' && item.warning && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleWarningActive(item.member, item.warning!)}
                            className="p-1.5 text-slate-400 hover:text-amber-300 bg-slate-800 rounded-lg border border-slate-700 cursor-pointer"
                            title={item.warning.active ? 'Arquivar' : 'Reativar'}
                          >
                            {item.warning.active ? (
                              <Archive className="w-3.5 h-3.5" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingWarning({
                                memberId: item.member.id,
                                warning: item.warning!,
                              })
                            }
                            className="p-1.5 text-slate-400 hover:text-emerald-400 bg-slate-800 rounded-lg border border-slate-700 cursor-pointer"
                            title="Editar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWarning(item.member, item.warning!.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800 rounded-lg border border-slate-700 cursor-pointer"
                            title="Excluir"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (>= 768px) */}
          <div
            key={`desk-${filterType}`}
            className="hidden md:block bg-slate-900 border border-slate-800 rounded-2xl shadow-sm overflow-hidden animate-fadeIn"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    <th className="py-3 px-4">Ligante</th>
                    <th className="py-3 px-3">Tipo</th>
                    <th className="py-3 px-3">Detalhes / Motivo</th>
                    <th className="py-3 px-3">Data / Ref.</th>
                    <th className="py-3 px-3">Status</th>
                    {isCoordination && <th className="py-3 px-4 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-800/35 transition-colors">
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectMember(item.member)}
                          className="flex items-center gap-2.5 text-left cursor-pointer group"
                        >
                          <div className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-white text-xs font-bold shrink-0">
                            {item.member.name.charAt(0)}
                          </div>
                          <div>
                            <span className="font-semibold text-white group-hover:text-emerald-400 transition-colors block">
                              {item.member.name}
                            </span>
                            <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                              {item.member.accumulatedHours}h acumuladas
                            </span>
                          </div>
                        </button>
                      </td>

                      <td className="py-3 px-3 align-top">{renderTypeBadge(item.kind)}</td>

                      <td className="py-3 px-3 align-top max-w-md">
                        <p className="font-semibold text-slate-200">{item.title}</p>
                        <p className="text-slate-400 mt-0.5 leading-relaxed break-words">
                          {item.description}
                        </p>
                        {item.deadlineText && (
                          <p className="text-[11px] text-amber-300 font-medium mt-1">
                            {item.deadlineText}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          {item.dateOrPeriod}
                        </span>
                      </td>

                      <td className="py-3 px-3 align-top">{renderStatusBadge(item)}</td>

                      {isCoordination && (
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {item.kind === 'reposicao' && item.replacement && (
                              <>
                                {!item.replacement.completed && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCompleteReplacement(item.member, item.replacement!)
                                    }
                                    className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Concluir (+{item.replacement.scheduledHours || 12}h)</span>
                                  </button>
                                )}
                                {!item.replacement.completed &&
                                  item.isOverdue &&
                                  !item.replacement.warningIssuedForDelay && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleIssueLateWarning(item.member, item.replacement!)
                                      }
                                      className="px-2 py-1 text-[11px] font-semibold bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-800/60 rounded-lg transition-colors cursor-pointer"
                                      title="Aplicar advertência por atraso"
                                    >
                                      +1 ADV
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingReplacement({
                                      memberId: item.member.id,
                                      replacement: item.replacement!,
                                    })
                                  }
                                  className="p-1.5 text-slate-400 hover:text-emerald-400 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                                  title="Editar reposição"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteReplacement(item.member, item.replacement!.id)
                                  }
                                  className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                                  title="Excluir reposição"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {item.kind === 'advertencia' && item.warning && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleWarningActive(item.member, item.warning!)
                                  }
                                  className="p-1.5 text-slate-400 hover:text-amber-300 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                                  title={item.warning.active ? 'Arquivar' : 'Reativar'}
                                >
                                  {item.warning.active ? (
                                    <Archive className="w-3.5 h-3.5" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingWarning({
                                      memberId: item.member.id,
                                      warning: item.warning!,
                                    })
                                  }
                                  className="p-1.5 text-slate-400 hover:text-emerald-400 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                                  title="Editar advertência"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWarning(item.member, item.warning!.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                                  title="Excluir advertência"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* UNIFIED "+ NOVA OCORRÊNCIA" MODAL */}
      {isNewModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
            <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto my-auto bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4 animate-modalPop">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`p-2 rounded-xl border ${
                      newType === 'reposicao'
                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                        : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    }`}
                  >
                    {newType === 'reposicao' ? (
                      <Repeat className="w-4.5 h-4.5" />
                    ) : (
                      <ShieldAlert className="w-4.5 h-4.5" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">Nova Ocorrência</h3>
                    <p className="text-[11px] text-slate-400">
                      Selecione o tipo e preencha os dados do registro
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveNewOccurrence} className="space-y-3.5 text-xs">
                {/* 1. First Field: Tipo de Ocorrência */}
                <div>
                  <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1.5">
                    Tipo de Ocorrência *
                  </label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setNewType('reposicao')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        newType === 'reposicao'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-xs'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      <span>Reposição</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewType('advertencia')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        newType === 'advertencia'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-xs'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Advertência</span>
                    </button>
                  </div>
                </div>

                {/* Common Field: Ligante */}
                <div>
                  <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                    Ligante / Integrante *
                  </label>
                  <select
                    required
                    value={formMemberId}
                    onChange={(e) => setFormMemberId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-medium focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.accumulatedHours}h)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Conditional Fields: Reposição vs Advertência */}
                {newType === 'reposicao' ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                          Mês de Origem *
                        </label>
                        <select
                          value={repOriginMonth}
                          onChange={(e) => setRepOriginMonth(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono"
                        >
                          {MONTH_COLUMNS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                          Carga Horária (h) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={48}
                          required
                          value={repHours}
                          onChange={(e) => setRepHours(Number(e.target.value))}
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                          Status *
                        </label>
                        <select
                          value={repStatus}
                          onChange={(e) =>
                            setRepStatus(
                              e.target.value as 'pendente' | 'justificado' | 'concluido'
                            )
                          }
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-medium"
                        >
                          <option value="pendente">Pendente</option>
                          <option value="justificado">Justificado</option>
                          <option value="concluido">Concluído</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                          Data da Falta (Opcional)
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: 15/11"
                          value={repMissedDate}
                          onChange={(e) => setRepMissedDate(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono"
                        />
                      </div>
                    </div>

                    {repStatus === 'concluido' && (
                      <div className="p-3 bg-emerald-950/30 border border-emerald-800/40 rounded-xl space-y-1.5">
                        <CustomDatePicker
                          label="Data em que foi realizada"
                          required
                          value={repCompletedDate}
                          onChange={(val) => setRepCompletedDate(val)}
                          format="BR"
                        />
                        <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Credita +{repHours}h automaticamente na carga horária.
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                        Observações / Motivo
                      </label>
                      <textarea
                        rows={2}
                        placeholder="Descreva os detalhes da reposição..."
                        value={repNotes}
                        onChange={(e) => setRepNotes(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white resize-none"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <CustomDatePicker
                          label="Data da Ocorrência"
                          required
                          value={warnDate}
                          onChange={(val) => setWarnDate(val)}
                          format="BR"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                          Gravidade *
                        </label>
                        <select
                          value={warnSeverity}
                          onChange={(e) =>
                            setWarnSeverity(e.target.value as 'leve' | 'moderada' | 'grave')
                          }
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-medium"
                        >
                          <option value="leve">Leve</option>
                          <option value="moderada">Moderada</option>
                          <option value="grave">Grave</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                        Status da Advertência *
                      </label>
                      <select
                        value={warnStatus}
                        onChange={(e) =>
                          setWarnStatus(
                            e.target.value as 'ativa' | 'justificada' | 'arquivada'
                          )
                        }
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-medium"
                      >
                        <option value="ativa">Ativa (Vigente no prontuário)</option>
                        <option value="justificada">Justificada</option>
                        <option value="arquivada">Arquivada / Concluída</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] text-slate-300 uppercase font-semibold block mb-1">
                        Motivo / Descrição da Advertência *
                      </label>
                      <textarea
                        rows={3}
                        required
                        placeholder="Descreva o motivo formal da advertência..."
                        value={warnReason}
                        onChange={(e) => setWarnReason(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white resize-none"
                      />
                    </div>
                  </>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsNewModalOpen(false)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl cursor-pointer transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className={`px-4 py-2 text-white font-semibold rounded-xl shadow cursor-pointer transition-colors ${
                      newType === 'reposicao'
                        ? 'bg-emerald-600 hover:bg-emerald-500'
                        : 'bg-rose-600 hover:bg-rose-500'
                    }`}
                  >
                    Salvar Ocorrência
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Edit Replacement Modal */}
      {editingReplacement && (
        <QuickReplacementModal
          members={members}
          editingReplacement={editingReplacement}
          onClose={() => setEditingReplacement(null)}
          onUpdateMember={onUpdateMember}
        />
      )}

      {/* Edit Warning Modal */}
      {editingWarning && (
        <QuickWarningModal
          members={members}
          editingWarning={editingWarning}
          onClose={() => setEditingWarning(null)}
          onUpdateMember={onUpdateMember}
        />
      )}
    </div>
  );
};
