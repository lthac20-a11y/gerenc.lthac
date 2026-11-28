import React, { useState, useMemo, useEffect } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  X,
  CheckCircle2,
  Users,
  Lock,
  Unlock,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { DayShiftSlots, Member } from '../types/league';
import {
  getCurrentYear,
  getCurrentMonthIndex,
  getDaysInMonth,
  FULL_MONTH_NAMES,
} from '../utils/dateUtils';
import { ModalPortal } from './ModalPortal';

interface MonthlyCalendarViewProps {
  roster: Record<string, DayShiftSlots>;
  onSaveDayRoster: (dateKey: string, slots: DayShiftSlots) => Promise<void> | void;
  members?: Member[];
}

interface MonthReleaseState {
  internos: boolean;
  ligantes: boolean;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const EMPTY_SLOTS: DayShiftSlots = {
  diurno: '',
  noturno1: '',
  noturno2: '',
};

const DEFAULT_RELEASE_STATE: MonthReleaseState = {
  internos: false,
  ligantes: false,
};

function buildMonthKey(year: number, monthIndex: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  return `${year}-${mm}`;
}

function buildDateKey(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function formatDateKeyBR(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export const MonthlyCalendarView: React.FC<MonthlyCalendarViewProps> = ({
  roster,
  onSaveDayRoster,
  members = [],
}) => {
  const { escalaProfile, isAuthenticated } = useAuth();
  const isCoordinationProfile = escalaProfile === 'coordenacao';

  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(
    () => buildDateKey(today.getFullYear(), today.getMonth(), today.getDate()),
    [today]
  );

  const [selectedYear, setSelectedYear] = useState<number>(() => getCurrentYear());
  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number>(() =>
    getCurrentMonthIndex()
  );

  const selectedMonthKey = useMemo(
    () => buildMonthKey(selectedYear, selectedMonthIndex),
    [selectedYear, selectedMonthIndex]
  );

  // Real-time release status for selected month (escala_liberacoes/{YYYY-MM})
  const [releaseState, setReleaseState] = useState<MonthReleaseState>(DEFAULT_RELEASE_STATE);
  const [updatingReleaseKey, setUpdatingReleaseKey] = useState<'internos' | 'ligantes' | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;

    setReleaseError(null);
    const releaseDocRef = doc(db, 'escala_liberacoes', selectedMonthKey);
    const unsubscribe = onSnapshot(
      releaseDocRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<MonthReleaseState>;
          setReleaseState({
            internos: Boolean(data.internos),
            ligantes: Boolean(data.ligantes),
          });
        } else {
          setReleaseState(DEFAULT_RELEASE_STATE);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `escala_liberacoes/${selectedMonthKey}`);
      }
    );

    return () => unsubscribe();
  }, [isAuthenticated, selectedMonthKey]);

  const canEditSelectedMonth = useMemo(() => {
    if (escalaProfile === 'coordenacao') return true;
    if (escalaProfile === 'interno') return releaseState.internos;
    return releaseState.ligantes;
  }, [escalaProfile, releaseState.internos, releaseState.ligantes]);

  const handleToggleRelease = async (target: 'internos' | 'ligantes') => {
    if (!isCoordinationProfile || updatingReleaseKey) return;

    const nextState: MonthReleaseState = {
      internos: target === 'internos' ? !releaseState.internos : releaseState.internos,
      ligantes: target === 'ligantes' ? !releaseState.ligantes : releaseState.ligantes,
    };

    setUpdatingReleaseKey(target);
    setReleaseError(null);

    try {
      await setDoc(doc(db, 'escala_liberacoes', selectedMonthKey), nextState);
    } catch (err) {
      setReleaseError('Não foi possível salvar a alteração de liberação no servidor.');
      handleFirestoreError(err, OperationType.WRITE, `escala_liberacoes/${selectedMonthKey}`);
    } finally {
      setUpdatingReleaseKey(null);
    }
  };

  // Selected day for Shift Registration Modal (YYYY-MM-DD)
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [draftDiurno, setDraftDiurno] = useState('');
  const [draftNoturno1, setDraftNoturno1] = useState('');
  const [draftNoturno2, setDraftNoturno2] = useState('');
  const [isSavingDay, setIsSavingDay] = useState(false);
  const [saveDayError, setSaveDayError] = useState<string | null>(null);

  // Active member names for optional browser datalist autocomplete
  const activeMemberNames = useMemo(
    () =>
      members
        .filter((m) => !m.isBaixa && m.status !== 'baixa')
        .map((m) => m.name)
        .sort((a, b) => a.localeCompare(b)),
    [members]
  );

  const handlePrevMonth = () => {
    if (selectedMonthIndex > 0) {
      setSelectedMonthIndex((prev) => prev - 1);
    } else {
      setSelectedYear((prev) => prev - 1);
      setSelectedMonthIndex(11);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonthIndex < 11) {
      setSelectedMonthIndex((prev) => prev + 1);
    } else {
      setSelectedYear((prev) => prev + 1);
      setSelectedMonthIndex(0);
    }
  };

  const handleGoToday = () => {
    setSelectedYear(today.getFullYear());
    setSelectedMonthIndex(today.getMonth());
  };

  const isCurrentMonth =
    selectedYear === today.getFullYear() && selectedMonthIndex === today.getMonth();

  // Compute calendar cells (leading nulls + day numbers + trailing nulls)
  const calendarCells = useMemo(() => {
    const daysInMonth = getDaysInMonth(selectedMonthIndex, selectedYear);
    const firstWeekday = new Date(selectedYear, selectedMonthIndex, 1).getDay(); // 0 = Sun
    const cells: Array<{ day: number | null; dateKey: string | null }> = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, dateKey: null });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        dateKey: buildDateKey(selectedYear, selectedMonthIndex, d),
      });
    }

    while (cells.length % 7 !== 0) {
      cells.push({ day: null, dateKey: null });
    }

    return cells;
  }, [selectedMonthIndex, selectedYear]);

  // Monthly occupancy stats
  const monthSummary = useMemo(() => {
    const daysInMonth = getDaysInMonth(selectedMonthIndex, selectedYear);
    let filledDiurno = 0;
    let filledNoturno = 0;
    let completeDays = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const key = buildDateKey(selectedYear, selectedMonthIndex, d);
      const slots = roster[key] || EMPTY_SLOTS;
      const dCount = slots.diurno.trim() ? 1 : 0;
      const nCount = (slots.noturno1.trim() ? 1 : 0) + (slots.noturno2.trim() ? 1 : 0);
      filledDiurno += dCount;
      filledNoturno += nCount;
      if (dCount === 1 && nCount === 2) {
        completeDays++;
      }
    }

    return {
      daysInMonth,
      filledDiurno,
      filledNoturno,
      totalNoturnoSlots: daysInMonth * 2,
      completeDays,
    };
  }, [roster, selectedMonthIndex, selectedYear]);

  const handleOpenDayModal = (dateKey: string) => {
    const existing = roster[dateKey] || EMPTY_SLOTS;
    setDraftDiurno(existing.diurno || '');
    setDraftNoturno1(existing.noturno1 || '');
    setDraftNoturno2(existing.noturno2 || '');
    setSaveDayError(null);
    setSelectedDateKey(dateKey);
  };

  const handleSaveDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDateKey || !canEditSelectedMonth || isSavingDay) return;

    setIsSavingDay(true);
    setSaveDayError(null);

    try {
      await onSaveDayRoster(selectedDateKey, {
        diurno: draftDiurno.trim(),
        noturno1: draftNoturno1.trim(),
        noturno2: draftNoturno2.trim(),
      });
      setSelectedDateKey(null);
    } catch {
      setSaveDayError('Erro ao salvar a escala deste dia. Verifique sua permissão ou conexão.');
    } finally {
      setIsSavingDay(false);
    }
  };

  const selectedMonthLabel = `${FULL_MONTH_NAMES[selectedMonthIndex]} de ${selectedYear}`;

  return (
    <div className="flex-1 flex flex-col space-y-4 w-full max-w-full pb-20">
      {/* 1. HEADER & MONTH NAVIGATION */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-xl shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white tracking-tight font-display truncate">
                  Escala de Plantões
                </h2>
                {canEditSelectedMonth ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    <Unlock className="w-3 h-3" />
                    <span>Preenchimento liberado</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    <Lock className="w-3 h-3" />
                    <span>Aguardando liberação</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {canEditSelectedMonth
                  ? 'Clique em qualquer data do calendário para preencher, editar ou remover nomes nos plantões Diurno e Noturno'
                  : 'Modo visualização: clique em qualquer data para consultar os plantonistas escalados neste mês'}
              </p>
            </div>
          </div>

          {/* Month Summary Metrics */}
          <div className="flex items-center gap-3 sm:gap-4 text-xs font-mono tabular-nums shrink-0 bg-slate-950/70 border border-slate-800/80 px-3.5 py-2 rounded-xl">
            <div className="flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="text-slate-400">D:</span>
              <span className="font-bold text-white">
                {monthSummary.filledDiurno}/{monthSummary.daysInMonth}
              </span>
            </div>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <div className="flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-slate-400">N:</span>
              <span className="font-bold text-white">
                {monthSummary.filledNoturno}/{monthSummary.totalNoturnoSlots}
              </span>
            </div>
            <span className="text-slate-700 hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <div className="hidden sm:flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-slate-400">Completos:</span>
              <span className="font-bold text-emerald-400">{monthSummary.completeDays}</span>
            </div>
          </div>
        </div>

        {/* Month Selector Bar */}
        <div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 hover:text-white transition-all duration-150 cursor-pointer active:scale-[0.98] shrink-0 min-h-[36px]"
            aria-label="Mês anterior"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Mês Anterior</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm sm:text-base font-bold text-white font-display tracking-wide truncate">
              {selectedMonthLabel}
            </span>
            {!isCurrentMonth && (
              <button
                type="button"
                onClick={handleGoToday}
                className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-md transition-colors cursor-pointer shrink-0"
              >
                Hoje
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleNextMonth}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 hover:text-white transition-all duration-150 cursor-pointer active:scale-[0.98] shrink-0 min-h-[36px]"
            aria-label="Próximo mês"
          >
            <span className="hidden sm:inline">Próximo Mês</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Discreet Lock Notice for non-coordination users when month is locked */}
        {!canEditSelectedMonth && (
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              O preenchimento da escala de <strong className="text-amber-100">{selectedMonthLabel}</strong> está bloqueado para o seu perfil e aguarda liberação pela coordenação.
            </span>
          </div>
        )}

        {/* Compact Status Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/30 border border-emerald-500/60" />
              <span>Turno completo (D: 1/1 · N: 2/2)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500/30 border border-amber-500/60" />
              <span>Parcial / Vaga aberta (N: 1/2)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 border border-slate-700" />
              <span>Sem inscritos (0/1 · 0/2)</span>
            </span>
          </div>
          <span className="text-slate-500 hidden sm:inline">
            D = Diurno (1 vaga) · N = Noturno (2 vagas)
          </span>
        </div>
      </div>

      {/* 1B. RELEASE CONTROL PANEL (EXCLUSIVELY FOR COORDENAÇÃO) */}
      {isCoordinationProfile && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 bg-amber-500/10 text-amber-300 border border-amber-500/25 rounded-xl shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-bold text-white font-display truncate">
                  Controle de Liberação — {selectedMonthLabel}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Coordenação/Editores sempre têm edição liberada neste calendário
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300 self-start sm:self-auto shrink-0">
              <Unlock className="w-3.5 h-3.5" />
              <span>Coordenação: Sempre Liberado</span>
            </span>
          </div>

          {releaseError && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-800/70 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{releaseError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Switch: Liberar para Internos */}
            <button
              type="button"
              role="switch"
              aria-checked={releaseState.internos}
              disabled={updatingReleaseKey !== null}
              onClick={() => handleToggleRelease('internos')}
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer active:scale-[0.99] disabled:opacity-60 ${
                releaseState.internos
                  ? 'bg-emerald-950/25 border-emerald-500/40 hover:border-emerald-500/60'
                  : 'bg-slate-950/75 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="text-left min-w-0">
                <span className="text-xs font-bold text-white block">
                  Liberar para Internos
                </span>
                <span
                  className={`text-[11px] font-semibold inline-flex items-center gap-1 mt-0.5 ${
                    releaseState.internos ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {releaseState.internos ? (
                    <>
                      <Unlock className="w-3 h-3" />
                      <span>Liberado</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" />
                      <span>Bloqueado</span>
                    </>
                  )}
                </span>
              </div>

              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  releaseState.internos
                    ? 'bg-emerald-600 border-emerald-400/60'
                    : 'bg-slate-800 border-slate-700'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    releaseState.internos ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {/* Switch: Liberar para Ligantes */}
            <button
              type="button"
              role="switch"
              aria-checked={releaseState.ligantes}
              disabled={updatingReleaseKey !== null}
              onClick={() => handleToggleRelease('ligantes')}
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer active:scale-[0.99] disabled:opacity-60 ${
                releaseState.ligantes
                  ? 'bg-emerald-950/25 border-emerald-500/40 hover:border-emerald-500/60'
                  : 'bg-slate-950/75 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="text-left min-w-0">
                <span className="text-xs font-bold text-white block">
                  Liberar para Ligantes
                </span>
                <span
                  className={`text-[11px] font-semibold inline-flex items-center gap-1 mt-0.5 ${
                    releaseState.ligantes ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {releaseState.ligantes ? (
                    <>
                      <Unlock className="w-3 h-3" />
                      <span>Liberado</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3" />
                      <span>Bloqueado</span>
                    </>
                  )}
                </span>
              </div>

              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  releaseState.ligantes
                    ? 'bg-emerald-600 border-emerald-400/60'
                    : 'bg-slate-800 border-slate-700'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    releaseState.ligantes ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      )}

      {/* 2. MONTHLY 7-COLUMN CALENDAR GRID */}
      <div
        key={`${selectedYear}-${selectedMonthIndex}`}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-2 sm:p-4 shadow-sm animate-fadeIn overflow-hidden"
      >
        {/* Weekday Header (Dom a Sáb) */}
        <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-1.5 sm:mb-2">
          {WEEKDAYS.map((weekday, idx) => (
            <div
              key={weekday}
              className={`text-center py-1.5 text-[11px] sm:text-xs font-bold uppercase tracking-wider rounded-lg ${
                idx === 0 || idx === 6
                  ? 'text-slate-400 bg-slate-950/40'
                  : 'text-slate-300 bg-slate-950/70'
              }`}
            >
              {weekday}
            </div>
          ))}
        </div>

        {/* Day Cells Grid */}
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {calendarCells.map((cell, idx) => {
            if (!cell.day || !cell.dateKey) {
              return (
                <div
                  key={`empty-${idx}`}
                  className="min-h-[70px] sm:min-h-[98px] lg:min-h-[112px] rounded-xl bg-slate-950/30 border border-slate-800/40"
                />
              );
            }

            const slots = roster[cell.dateKey] || EMPTY_SLOTS;
            const diurnoFilled = slots.diurno.trim().length > 0;
            const noturnoCount =
              (slots.noturno1.trim().length > 0 ? 1 : 0) +
              (slots.noturno2.trim().length > 0 ? 1 : 0);

            const isDiurnoFull = diurnoFilled;
            const isNoturnoFull = noturnoCount === 2;
            const isAllFull = isDiurnoFull && isNoturnoFull;
            const isToday = cell.dateKey === todayKey;

            const tooltipNames = [
              slots.diurno.trim() ? `Diurno: ${slots.diurno.trim()}` : 'Diurno: Vago',
              slots.noturno1.trim() ? `Noturno 1: ${slots.noturno1.trim()}` : 'Noturno 1: Vago',
              slots.noturno2.trim() ? `Noturno 2: ${slots.noturno2.trim()}` : 'Noturno 2: Vago',
            ].join('\n');

            return (
              <button
                key={cell.dateKey}
                type="button"
                onClick={() => handleOpenDayModal(cell.dateKey!)}
                title={tooltipNames}
                className={`group min-h-[70px] sm:min-h-[98px] lg:min-h-[112px] p-1 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition-all duration-150 cursor-pointer active:scale-[0.98] min-w-0 ${
                  isToday
                    ? 'bg-slate-800/80 border-emerald-500/70 ring-1 ring-emerald-500/30 hover:bg-slate-800'
                    : isAllFull
                    ? 'bg-emerald-950/20 border-emerald-800/50 hover:border-emerald-500/60 hover:bg-emerald-950/30'
                    : 'bg-slate-950/75 border-slate-800/90 hover:border-slate-600 hover:bg-slate-900'
                }`}
              >
                {/* Top Row: Day Number */}
                <div className="flex items-center justify-between gap-1 w-full">
                  <span
                    className={`text-xs sm:text-sm font-bold font-mono tabular-nums leading-none ${
                      isToday
                        ? 'text-emerald-400'
                        : isAllFull
                        ? 'text-emerald-200'
                        : 'text-slate-200 group-hover:text-white'
                    }`}
                  >
                    {String(cell.day).padStart(2, '0')}
                  </span>

                  {isToday && (
                    <span className="hidden sm:inline-block text-[9px] font-bold uppercase tracking-wider text-emerald-400">
                      Hoje
                    </span>
                  )}
                </div>

                {/* Compact Occupancy Indicators: D: X/1 and N: Y/2 */}
                <div className="space-y-1 w-full mt-1">
                  {/* Diurno Badge */}
                  <div
                    className={`w-full px-1 sm:px-1.5 py-0.5 rounded-md border text-[9px] sm:text-[11px] font-mono tabular-nums font-semibold flex items-center justify-between gap-0.5 transition-colors ${
                      isDiurnoFull
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/10 text-amber-300/90 border-amber-500/25'
                    }`}
                  >
                    <span className="truncate">D: {diurnoFilled ? 1 : 0}/1</span>
                    {diurnoFilled && (
                      <span className="hidden lg:inline truncate max-w-[60px] text-[10px] font-sans font-medium text-emerald-200/90">
                        {slots.diurno.trim().split(' ')[0]}
                      </span>
                    )}
                  </div>

                  {/* Noturno Badge */}
                  <div
                    className={`w-full px-1 sm:px-1.5 py-0.5 rounded-md border text-[9px] sm:text-[11px] font-mono tabular-nums font-semibold flex items-center justify-between gap-0.5 transition-colors ${
                      isNoturnoFull
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : noturnoCount === 1
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-slate-900/90 text-slate-400 border-slate-700/80'
                    }`}
                  >
                    <span className="truncate">N: {noturnoCount}/2</span>
                    {noturnoCount > 0 && (
                      <span className="hidden lg:inline truncate max-w-[60px] text-[10px] font-sans font-medium opacity-90">
                        {[slots.noturno1, slots.noturno2]
                          .map((n) => n.trim().split(' ')[0])
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. SHIFT REGISTRATION / VIEW MODAL (DIALOG) */}
      {selectedDateKey && (
        <ModalPortal>
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
            <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto my-auto bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4 animate-modalPop">
              {/* Modal Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-xl shrink-0">
                    <CalendarDays className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-white font-display truncate">
                      Escala — {formatDateKeyBR(selectedDateKey)}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      {canEditSelectedMonth
                        ? 'Preencha os nomes dos plantonistas ou deixe em branco para liberar a vaga'
                        : 'Visualização dos plantonistas escalados nesta data'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedDateKey(null)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
                  aria-label="Fechar janela"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!canEditSelectedMonth && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Edição bloqueada pela coordenação para este mês.</span>
                </div>
              )}

              {saveDayError && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-rose-950/70 border border-rose-800/80 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{saveDayError}</span>
                </div>
              )}

              {/* Active member name suggestions */}
              <datalist id="roster-ligantes-suggestions">
                {activeMemberNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>

              <form onSubmit={handleSaveDay} className="space-y-4 text-xs">
                {/* Section 1: Diurno (1 Vaga) */}
                <div className="bg-slate-950/60 border border-amber-500/25 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                      <h4 className="text-xs sm:text-sm font-bold text-white">
                        Diurno
                      </h4>
                    </div>
                    <span className="text-[11px] font-mono font-semibold text-amber-300">
                      1 Vaga
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="diurno-slot-input"
                      className="text-[10px] text-slate-400 uppercase font-semibold block mb-1"
                    >
                      Plantonista
                    </label>
                    <div className="relative">
                      <input
                        id="diurno-slot-input"
                        type="text"
                        list={canEditSelectedMonth ? 'roster-ligantes-suggestions' : undefined}
                        placeholder={canEditSelectedMonth ? 'Nome do plantonista' : 'Vago'}
                        value={draftDiurno}
                        disabled={!canEditSelectedMonth}
                        readOnly={!canEditSelectedMonth}
                        maxLength={120}
                        onChange={(e) => setDraftDiurno(e.target.value)}
                        className={`w-full px-3 py-2 pr-8 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 ${
                          !canEditSelectedMonth ? 'opacity-80 cursor-not-allowed text-slate-200' : ''
                        }`}
                      />
                      {canEditSelectedMonth && draftDiurno && (
                        <button
                          type="button"
                          onClick={() => setDraftDiurno('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-400 p-0.5 cursor-pointer"
                          title="Limpar vaga"
                          aria-label="Limpar vaga do plantão diurno"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 2: Noturno (2 Vagas) */}
                <div className="bg-slate-950/60 border border-sky-500/25 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Moon className="w-4 h-4 text-sky-400 shrink-0" />
                      <h4 className="text-xs sm:text-sm font-bold text-white">
                        Noturno
                      </h4>
                    </div>
                    <span className="text-[11px] font-mono font-semibold text-sky-300">
                      2 Vagas
                    </span>
                  </div>

                  {/* Vaga 1 */}
                  <div>
                    <label
                      htmlFor="noturno-slot-1"
                      className="text-[10px] text-slate-400 uppercase font-semibold block mb-1 flex items-center gap-1"
                    >
                      <Users className="w-3 h-3 text-slate-500" />
                      <span>Vaga 1</span>
                    </label>
                    <div className="relative">
                      <input
                        id="noturno-slot-1"
                        type="text"
                        list={canEditSelectedMonth ? 'roster-ligantes-suggestions' : undefined}
                        placeholder={canEditSelectedMonth ? 'Nome do plantonista 1' : 'Vago'}
                        value={draftNoturno1}
                        disabled={!canEditSelectedMonth}
                        readOnly={!canEditSelectedMonth}
                        maxLength={120}
                        onChange={(e) => setDraftNoturno1(e.target.value)}
                        className={`w-full px-3 py-2 pr-8 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 ${
                          !canEditSelectedMonth ? 'opacity-80 cursor-not-allowed text-slate-200' : ''
                        }`}
                      />
                      {canEditSelectedMonth && draftNoturno1 && (
                        <button
                          type="button"
                          onClick={() => setDraftNoturno1('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-400 p-0.5 cursor-pointer"
                          title="Limpar Vaga 1"
                          aria-label="Limpar vaga 1 do plantão noturno"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Vaga 2 */}
                  <div>
                    <label
                      htmlFor="noturno-slot-2"
                      className="text-[10px] text-slate-400 uppercase font-semibold block mb-1 flex items-center gap-1"
                    >
                      <Users className="w-3 h-3 text-slate-500" />
                      <span>Vaga 2</span>
                    </label>
                    <div className="relative">
                      <input
                        id="noturno-slot-2"
                        type="text"
                        list={canEditSelectedMonth ? 'roster-ligantes-suggestions' : undefined}
                        placeholder={canEditSelectedMonth ? 'Nome do plantonista 2' : 'Vago'}
                        value={draftNoturno2}
                        disabled={!canEditSelectedMonth}
                        readOnly={!canEditSelectedMonth}
                        maxLength={120}
                        onChange={(e) => setDraftNoturno2(e.target.value)}
                        className={`w-full px-3 py-2 pr-8 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 ${
                          !canEditSelectedMonth ? 'opacity-80 cursor-not-allowed text-slate-200' : ''
                        }`}
                      />
                      {canEditSelectedMonth && draftNoturno2 && (
                        <button
                          type="button"
                          onClick={() => setDraftNoturno2('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-400 p-0.5 cursor-pointer"
                          title="Limpar Vaga 2"
                          aria-label="Limpar vaga 2 do plantão noturno"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSelectedDateKey(null)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-medium cursor-pointer transition-colors"
                  >
                    {canEditSelectedMonth ? 'Cancelar' : 'Fechar'}
                  </button>
                  {canEditSelectedMonth && (
                    <button
                      type="submit"
                      disabled={isSavingDay}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold rounded-xl shadow cursor-pointer transition-colors flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isSavingDay ? 'Salvando...' : 'Salvar'}</span>
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
