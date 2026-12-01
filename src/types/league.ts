export type MemberStatus = 'ativo' | 'licenciado' | 'egresso' | 'desligado' | 'baixa';

export type RoleInLeague = 
  | 'Ligante'
  | 'Coordenação';

export interface ShiftRecord {
  id: string;
  date: string; // YYYY-MM-DD or DD/MM
  monthKey: string; // e.g., 'jan/26', 'fev/26', etc.
  hours: number;
  type: 'plantao' | 'aula' | 'reuniao' | 'evento' | 'reposicao' | 'outro';
  shiftStatus?: 'concluido' | 'falta_justificada' | 'falta_injustificada';
  description?: string;
  isExcused?: boolean; // Abonado
  absenceId?: string;
  replacementId?: string;
}

export interface AbsenceRecord {
  id: string;
  date: string;
  monthKey?: string;
  type: 'justificada' | 'injustificada';
  reason: string;
  hasMedicalCertificate?: boolean;
  requiresReplacement: boolean;
  shiftId?: string;
  replacementId?: string;
  warningId?: string;
}

export interface ReplacementRecord {
  id: string;
  memberId: string;
  absenceId?: string;
  shiftId?: string;
  faltaOrigemId?: string; // ID da falta de origem para vínculo estrito 1:1
  scheduledDate?: string; // e.g. "xx/10" or "18/10/2026"
  scheduledHours: number;
  completed: boolean;
  completedDate?: string;
  deadlineMonth?: string;
  deadlineDescription?: string; // e.g. "Reposição no mês seguinte" ou "Nos 2 próximos meses"
  missedShiftDate?: string;
  warningIssuedForDelay?: boolean;
  notes?: string;
  originalAbsenceCountInMonth?: number; // Total de faltas originais no mês de origem (1 ou 2)
  fixedDeadlineMonthKey?: string; // Mês limite fixo (ex: 'dez/26')
}

export interface WarningRecord {
  id: string;
  date: string;
  reason: string;
  severity: 'leve' | 'moderada' | 'grave';
  active: boolean;
  status?: 'ativa' | 'justificada' | 'arquivada';
  notes?: string;
  archiveReason?: string;
  archivedAt?: string;
}

export interface DayShiftSlots {
  diurno: string;
  noturno1: string;
  noturno2: string;
}

export interface Member {
  id: string;
  name: string;
  entryDate: string; // DD/MM/YYYY
  role: RoleInLeague;
  status: MemberStatus;
  isBaixa?: boolean; // Inativação reversível sem perda de histórico
  accumulatedHours: number;
  hoursUpdated: boolean; // HS ATU
  warnings: WarningRecord[]; // ADV count = active warnings length
  justifiedAbsences: AbsenceRecord[]; // F.J
  unjustifiedAbsences: AbsenceRecord[]; // F.N.J
  replacements: ReplacementRecord[]; // REP
  shifts: ShiftRecord[];
  email?: string;
  phone?: string;
  studentId?: string; // Matrícula / RA
  notes?: string;
  certificateEmitted?: boolean; // Controle de status do certificado (emitido ou pendente)
  badgeCollected?: boolean; // Carteirinha / Crachá Recolhido (Sim / Não)
  badgeCollectedDate?: string; // Data da devolução da carteirinha/crachá
  badgeNotes?: string; // Observação de devolução do crachá
}

export interface LeadershipMemberConfig {
  id: string;
  role: string;
  name: string;
  description: string;
  badge: string;
  badgeColor?: string;
  institution?: string;
  isPreceptor?: boolean;
}

export interface LeagueConfig {
  leagueName: string;
  leagueAcronym: string;
  institution: string; // Universidade / Faculdade
  coordinatorName: string;
  coordinatorTitle: string;
  presidentName: string;
  minHoursForCertificate: number; // e.g., 180
  minActiveMonthsForCertificate: number; // e.g., 6 or 12
  maxUnjustifiedAbsencesAllowed?: number; // e.g., 0
  maxActiveWarningsAllowed: number; // e.g., 0 or 1
  defaultShiftHours?: number; // e.g., 12
  requireAllReplacementsCompleted: boolean; // true
  cityState: string;
  leadershipBoard?: LeadershipMemberConfig[];
  monthlyRoster?: Record<string, DayShiftSlots>;
}

export interface CertificateEligibility {
  isEligible: boolean;
  memberId: string;
  memberName: string;
  currentHours: number;
  requiredHours: number;
  hoursMet: boolean;
  activeMonths: number;
  requiredMonths: number;
  timeMet: boolean;
  activeWarningsCount: number;
  warningsMet: boolean;
  pendingReplacementsCount: number;
  replacementsMet: boolean;
  unjustifiedAbsencesCount: number;
  absencesMet: boolean;
  reasonsPending: string[];
}

export const MONTH_COLUMNS = [
  'jan/26',
  'fev/26',
  'mar/26',
  'abr/26',
  'mai/26',
  'jun/26',
  'jul/26',
  'ago/26',
  'set/26',
  'out/26',
  'nov/26',
  'dez/26',
];

export interface RegimentalRule {
  id: string;
  badge: string;
  badgeColor?: string;
  title: string;
  tag: string;
  description: string;
}

export const DEFAULT_REGIMENTAL_RULES: RegimentalRule[] = [
  {
    id: 'rule-1',
    badge: '1',
    badgeColor: 'amber',
    title: '1 Falta no Mês',
    tag: 'Prazo: Mês seguinte',
    description: 'Deverá ser reposta impreterivelmente no mês imediatamente seguinte à escala faltosa.',
  },
  {
    id: 'rule-2',
    badge: '2',
    badgeColor: 'blue',
    title: '2 Faltas no Mesmo Mês',
    tag: 'Prazo: 2 meses',
    description: 'O acadêmico terá os próximos 2 meses consecutivos para repor esses 2 plantões.',
  },
  {
    id: 'rule-3',
    badge: '!',
    badgeColor: 'rose',
    title: 'Não Repor no Prazo',
    tag: 'Penalidade',
    description: 'O descumprimento do prazo regimental resulta em +1 advertência formal no cadastro.',
  },
];
