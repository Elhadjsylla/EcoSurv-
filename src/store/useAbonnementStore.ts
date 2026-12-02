import { create } from 'zustand';
import { chargerMonAbonnement, type MonAbonnement } from '../lib/abonnement';

/** Deux rafraîchissements espacés de moins de ce délai sont fusionnés (retours d'onglet rapprochés), sauf demande explicite. */
const DELAI_MINIMUM_MS = 10_000;

interface AbonnementState {
  /** Dernier état connu de l'abonnement de l'école ; null tant qu'il n'a pas été lu (ou sans école). */
  abonnement: MonAbonnement | null;
  /** Vrai une fois qu'une lecture a abouti (même sans ligne). */
  charge: boolean;
  /** Relit l'état. Ne lève jamais d'erreur : en cas d'échec, l'état précédent est conservé. */
  refresh: (options?: { force?: boolean }) => Promise<void>;
  reset: () => void;
}

let enCours: Promise<void> | null = null;
let dernierRafraichissement = 0;
// Incrémenté à chaque reset : une réponse arrivée après une déconnexion est ignorée.
let generation = 0;

export const useAbonnementStore = create<AbonnementState>((set) => ({
  abonnement: null,
  charge: false,

  refresh: (options) => {
    if (enCours) return enCours;
    if (!options?.force && Date.now() - dernierRafraichissement < DELAI_MINIMUM_MS) return Promise.resolve();

    const generationAuDepart = generation;
    enCours = (async () => {
      try {
        const abonnement = await chargerMonAbonnement();
        if (generationAuDepart !== generation) return;
        dernierRafraichissement = Date.now();
        set({ abonnement, charge: true });
      } catch (err) {
        // Échec réseau, fonction absente, etc. : on garde l'état précédent. Le blocage réel est fait par la base.
        console.warn("[Abonnement] Lecture de l'état impossible (état précédent conservé):", err);
      } finally {
        enCours = null;
      }
    })();
    return enCours;
  },

  reset: () => {
    generation += 1;
    enCours = null;
    dernierRafraichissement = 0;
    set({ abonnement: null, charge: false });
  },
}));
