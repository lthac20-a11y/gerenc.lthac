import React from 'react';
import { Member } from '../types/league';
import { ReplacementsView } from './ReplacementsView';
import { DisciplinaryView } from './DisciplinaryView';

interface PendingViewProps {
  members: Member[];
  onUpdateMember: (updated: Member) => void;
  onSelectMember: (member: Member) => void;
}

export const PendingView: React.FC<PendingViewProps> = ({
  members,
  onUpdateMember,
  onSelectMember,
}) => {
  return (
    <div className="w-full max-w-full flex flex-col">
      {/* 1ª Seção (Topo): Gestão de Reposições */}
      <ReplacementsView
        members={members}
        onUpdateMember={onUpdateMember}
        onSelectMember={onSelectMember}
        embedded
      />

      {/* Divisor sutil compatível com o tema escuro */}
      <div className="my-6 sm:my-8 border-t border-slate-800/80" aria-hidden="true" />

      {/* 2ª Seção (Abaixo): Conselho Disciplinar & Advertências (ADV) */}
      <DisciplinaryView
        members={members}
        onUpdateMember={onUpdateMember}
        onSelectMember={onSelectMember}
        embedded
      />
    </div>
  );
};
