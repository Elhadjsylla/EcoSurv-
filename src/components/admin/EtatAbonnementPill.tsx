import React from 'react';
import { STATUS_PILL } from './adminUi';
import type { EtatAbonnement } from '../../lib/abonnement';

export const LIBELLE_ETAT_ABONNEMENT: Record<EtatAbonnement, string> = {
  essai: 'Essai',
  actif: 'Actif',
  offert: 'Offert',
  expire: 'Expiré',
  bloque: 'Bloqué',
};

const STYLE_ETAT: Record<EtatAbonnement, string> = {
  essai: STATUS_PILL.wait,
  actif: STATUS_PILL.ok,
  offert: STATUS_PILL.info,
  expire: STATUS_PILL.bad,
  bloque: STATUS_PILL.bad,
};

/** Pastille d'état d'abonnement CALCULÉ (essai, actif, offert, expiré, bloqué). Sans état connu : tiret. */
export const EtatAbonnementPill: React.FC<{ etat?: EtatAbonnement | null; className?: string }> = ({ etat, className = '' }) => {
  if (!etat) return <span className="text-[11px] font-semibold text-slate-400">—</span>;
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${STYLE_ETAT[etat]} ${className}`}>
      {LIBELLE_ETAT_ABONNEMENT[etat]}
    </span>
  );
};
