import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAbonnementStore } from '../../store/useAbonnementStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useNavigationStore } from '../../store/useNavigationStore';
import { formatDate } from '../../lib/abonnement';

/**
 * Compte à rebours d'abonnement, visible du directeur uniquement (rôle réel du compte), à côté du menu de profil.
 * Un clic mène à la page Abonnement. Masqué pour une école offerte.
 */
export const EssaiBadge: React.FC = () => {
  const estDirecteur = useAuthStore((s) => s.profile?.role) === 'directeur';
  const abonnement = useAbonnementStore((s) => s.abonnement);
  const navigate = useNavigationStore((s) => s.navigate);

  if (!estDirecteur || !abonnement || abonnement.etat === 'offert') return null;

  let court: string;
  let long: string;
  let alerte = false;

  if (abonnement.etat === 'essai') {
    const jours = Math.max(0, abonnement.jours_restants ?? 0);
    long = `Essai : ${jours} ${jours > 1 ? 'jours restants' : 'jour restant'}`;
    court = `Essai : ${jours} j`;
    alerte = jours <= 2;
  } else if (abonnement.etat === 'actif') {
    const fin = formatDate(abonnement.periode_fin, false);
    if (!fin) return null;
    long = `Abonnement jusqu'au ${fin}`;
    court = `Jusqu'au ${fin}`;
  } else {
    long = abonnement.etat === 'bloque' ? 'Abonnement suspendu' : 'Abonnement expiré';
    court = long;
    alerte = true;
  }

  return (
    <button
      type="button"
      onClick={() => navigate('abonnement')}
      aria-label={`${long}. Ouvrir la page Abonnement`}
      className={cn(
        'flex items-center gap-1.5 h-9 px-2.5 rounded-sm border text-xs font-semibold shrink-0 transition-colors focus-halo cursor-pointer tabular-nums',
        alerte
          ? 'bg-danger-surface text-danger-text border-danger-border'
          : 'bg-surface-subtle text-secondary border-subtle hover:text-main'
      )}
    >
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="hidden md:inline">{long}</span>
      <span className="md:hidden">{court}</span>
    </button>
  );
};
