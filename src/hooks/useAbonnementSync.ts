import { useEffect } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { useAbonnementStore } from '../store/useAbonnementStore';

const INTERVALLE_MS = 5 * 60 * 1000;

/**
 * Tient l'état d'abonnement à jour pendant la session : lecture dès qu'un compte rattaché à une école est connecté,
 * puis à chaque retour sur l'onglet et toutes les 5 minutes. Le super admin et les comptes sans école sont ignorés.
 * La lecture ne bloque jamais l'affichage.
 */
export function useAbonnementSync(): void {
  const profilId = useAuthStore((s) => s.profile?.id);
  const role = useAuthStore((s) => s.profile?.role);
  const ecoleId = useAuthStore((s) => s.profile?.ecole_id);

  useEffect(() => {
    if (!profilId || !ecoleId || role === 'super_admin') return;

    const rafraichir = () => {
      void useAbonnementStore.getState().refresh();
    };
    const auRetourSurOnglet = () => {
      if (document.visibilityState === 'visible') rafraichir();
    };

    rafraichir();
    const minuteur = window.setInterval(rafraichir, INTERVALLE_MS);
    document.addEventListener('visibilitychange', auRetourSurOnglet);
    window.addEventListener('focus', rafraichir);
    return () => {
      window.clearInterval(minuteur);
      document.removeEventListener('visibilitychange', auRetourSurOnglet);
      window.removeEventListener('focus', rafraichir);
    };
  }, [profilId, ecoleId, role]);
}
