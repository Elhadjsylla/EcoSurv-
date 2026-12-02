import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, CreditCard, Gift, Inbox, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { AdminEcoleItem } from './AdminEcolesPage';
import {
  AdminCard,
  AdminPage,
  AdminPageHeader,
  AnimatedNumber,
  FOCUS_RING,
  STATUS_PILL,
} from '../../components/admin/adminUi';
import { AdminAbonnementActions, type ActionDemandee } from '../../components/admin/AdminAbonnementActions';
import { EtatAbonnementPill, LIBELLE_ETAT_ABONNEMENT } from '../../components/admin/EtatAbonnementPill';
import { useAuthStore } from '../../store/useAuthStore';
import {
  chargerInstructionsPaiement,
  chargerPaliers,
  formatDate,
  formatMontant,
  type EtatAbonnement,
  type PalierAbonnement,
} from '../../lib/abonnement';
import {
  DUREE_URL_PREUVE_S,
  chargerDeclarationsEnAttente,
  urlSigneePreuve,
  type AbonnementEcole,
  type DeclarationEnAttente,
} from '../../lib/abonnementAdmin';

interface AdminAbonnementsPageProps {
  ecoles: AdminEcoleItem[];
  /** Recharge les écoles et leur état d'abonnement calculé. */
  onRefresh: () => Promise<void> | void;
  isLoading?: boolean;
  /** Vrai si l'état calculé (abonnements_ecoles) n'a pas pu être chargé. */
  abonnementsErreur?: boolean;
}

/** Garde stricte : rien n'est monté, affiché ni chargé hors super administrateur. */
export const AdminAbonnementsPage: React.FC<AdminAbonnementsPageProps> = (props) => {
  const role = useAuthStore((s) => s.profile?.role);
  if (role !== 'super_admin') return null;
  return <AdminAbonnementsContenu {...props} />;
};

/** Convertit une école de la console en école d'abonnement, si son état calculé est connu. */
function versAbonnementEcole(e: AdminEcoleItem): AbonnementEcole | null {
  if (!e.etat_abonnement) return null;
  return {
    ecole_id: e.id,
    nom: e.nom,
    etat: e.etat_abonnement,
    palier_code: e.palier_code ?? null,
    essai_fin: e.essai_fin ?? null,
    periode_fin: e.periode_fin ?? null,
    offert_jusqu: e.offert_jusqu ?? null,
    eleves_actifs: e.eleves_actifs ?? 0,
    declaration_en_attente: Boolean(e.declaration_en_attente),
  };
}

function echeance(a: AbonnementEcole): string {
  switch (a.etat) {
    case 'essai':
      return a.essai_fin ? `Essai jusqu'au ${formatDate(a.essai_fin)}` : '—';
    case 'actif':
      return a.periode_fin ? `Payé jusqu'au ${formatDate(a.periode_fin)}` : '—';
    case 'offert':
      return a.offert_jusqu ? `Offert jusqu'au ${formatDate(a.offert_jusqu)}` : 'Offert, sans date de fin';
    case 'expire': {
      const depuis = formatDate(a.periode_fin ?? a.essai_fin);
      return depuis ? `Expiré depuis le ${depuis}` : 'Expiré';
    }
    default:
      return 'Suspendu';
  }
}

/**
 * Aperçu d'une preuve : image uniquement, par URL signée de 60 secondes. L'URL n'est jamais stockée ni ouverte dans un
 * autre onglet ; au bout de 60 secondes l'image est retirée de l'écran.
 */
const ApercuPreuve: React.FC<{ chemin: string }> = ({ chemin }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [etat, setEtat] = useState<'repos' | 'chargement' | 'pret' | 'expire' | 'erreur'>('repos');
  const minuteur = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (minuteur.current) window.clearTimeout(minuteur.current);
    },
    []
  );

  const afficher = async () => {
    if (minuteur.current) window.clearTimeout(minuteur.current);
    setEtat('chargement');
    const signee = await urlSigneePreuve(chemin);
    if (!signee) {
      setUrl(null);
      setEtat('erreur');
      return;
    }
    setUrl(signee);
    setEtat('pret');
    minuteur.current = window.setTimeout(() => {
      setUrl(null);
      setEtat('expire');
    }, DUREE_URL_PREUVE_S * 1000);
  };

  return (
    <div className="space-y-2">
      {etat === 'pret' && url ? (
        <img
          src={url}
          alt="Capture du paiement déclaré"
          referrerPolicy="no-referrer"
          onError={() => {
            setUrl(null);
            setEtat('erreur');
          }}
          className="max-h-96 w-auto max-w-full rounded-xl border border-slate-200 dark:border-slate-700"
        />
      ) : (
        <button
          type="button"
          onClick={() => void afficher()}
          disabled={etat === 'chargement'}
          className={`rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${FOCUS_RING}`}
        >
          {etat === 'chargement' ? 'Chargement…' : etat === 'repos' ? 'Voir la capture' : 'Recharger la capture'}
        </button>
      )}
      {etat === 'pret' && (
        <p className="text-[11px] text-slate-500">L'image disparaît au bout de {DUREE_URL_PREUVE_S} secondes (lien privé).</p>
      )}
      {etat === 'expire' && <p className="text-[11px] text-slate-500">Lien expiré. Rechargez la capture pour la revoir.</p>}
      {etat === 'erreur' && (
        <p role="alert" className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
          La capture n'a pas pu être affichée (fichier absent ou qui n'est pas une image).
        </p>
      )}
    </div>
  );
};

const bouton =
  'rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';

const AdminAbonnementsContenu: React.FC<AdminAbonnementsPageProps> = ({ ecoles, onRefresh, isLoading = false, abonnementsErreur = false }) => {
  const [declarations, setDeclarations] = useState<DeclarationEnAttente[]>([]);
  const [paliers, setPaliers] = useState<PalierAbonnement[]>([]);
  const [instructions, setInstructions] = useState('');
  const [brouillon, setBrouillon] = useState('');
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState(false);
  const [action, setAction] = useState<ActionDemandee | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [filtreEtat, setFiltreEtat] = useState<'all' | EtatAbonnement>('all');

  const charger = useCallback(async () => {
    setChargement(true);
    const [d, p, i] = await Promise.allSettled([
      chargerDeclarationsEnAttente(),
      chargerPaliers(),
      chargerInstructionsPaiement(),
    ]);
    if (d.status === 'fulfilled') setDeclarations(d.value);
    if (p.status === 'fulfilled') setPaliers(p.value);
    if (i.status === 'fulfilled') {
      setInstructions(i.value);
      setBrouillon(i.value);
    }
    setErreurChargement([d, p, i].some((r) => r.status === 'rejected'));
    setChargement(false);
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), 4500);
    return () => window.clearTimeout(t);
  }, [message]);

  const nomEcole = useCallback((id: string) => ecoles.find((e) => e.id === id)?.nom ?? 'École inconnue', [ecoles]);

  const compte = (etat: EtatAbonnement) => ecoles.filter((e) => e.etat_abonnement === etat).length;
  const resume = [
    { id: 'actif', label: 'Abonnements actifs', value: compte('actif'), icon: CheckCircle2, hint: 'Période payée en cours' },
    { id: 'essai', label: 'En essai', value: compte('essai'), icon: Clock, hint: "Essai de 7 jours en cours" },
    { id: 'offert', label: 'Offerts', value: compte('offert'), icon: Gift, hint: 'Accès offert par EcoSurv' },
    { id: 'expire', label: 'Expirés ou bloqués', value: compte('expire') + compte('bloque'), icon: ShieldAlert, hint: "Accès coupé : essai terminé, période échue ou suspension" },
  ];

  const lignes = useMemo(() => {
    const terme = recherche.trim().toLowerCase();
    return ecoles.filter((e) => {
      if (terme && !e.nom.toLowerCase().includes(terme)) return false;
      if (filtreEtat !== 'all' && e.etat_abonnement !== filtreEtat) return false;
      return true;
    });
  }, [ecoles, recherche, filtreEtat]);

  const actionTerminee = async (msg: string) => {
    setAction(null);
    setMessage(msg);
    await Promise.allSettled([Promise.resolve(onRefresh()), charger()]);
  };

  const instructionsModifiees = brouillon !== instructions;

  return (
    <AdminPage>
      {message && (
        <div role="status" className="fixed right-5 top-5 z-50 flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-semibold text-white">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{message}</span>
        </div>
      )}

      <AdminPageHeader
        title="Abonnements"
        subtitle="État calculé de chaque école, déclarations de paiement à traiter et instructions de paiement"
        actions={
          <button
            type="button"
            onClick={() => void actionTerminee('Données actualisées.')}
            disabled={isLoading || chargement}
            className={`inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${FOCUS_RING}`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading || chargement ? 'motion-safe:animate-spin text-[#1D4ED8]' : ''}`} />
            <span>Actualiser</span>
          </button>
        }
      />

      {(abonnementsErreur || erreurChargement) && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Certaines données d'abonnement n'ont pas pu être chargées
            {abonnementsErreur ? " (état calculé des écoles : les compteurs et pastilles peuvent être incomplets)" : ''}. Utilisez « Actualiser ».
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {resume.map((s) => {
          const Icone = s.icon;
          return (
            <AdminCard key={s.id} testId={`abo-${s.id}`} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{s.label}</span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#1D4ED8] dark:bg-blue-950/60 dark:text-blue-300">
                  <Icone className="h-5 w-5" />
                </span>
              </div>
              <div className="text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                <AnimatedNumber value={s.value} />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{s.hint}</p>
            </AdminCard>
          );
        })}
      </div>

      {/* File des déclarations à traiter */}
      <AdminCard testId="abo-file" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Inbox className="h-4 w-4 text-[#1D4ED8] dark:text-blue-300" />
            <span>Déclarations à traiter</span>
          </div>
          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${declarations.length > 0 ? STATUS_PILL.wait : STATUS_PILL.neutral}`}>
            {declarations.length}
          </span>
        </div>

        {declarations.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">{chargement ? 'Chargement…' : 'Aucune déclaration en attente.'}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {declarations.map((d) => {
              const nom = nomEcole(d.ecole_id);
              return (
                <li key={d.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{nom}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Palier {d.palier_code} · {d.nb_mois} mois ·{' '}
                        <strong className="tabular-nums">{formatMontant(d.montant, d.devise)}</strong>
                      </p>
                      <p className="text-xs text-slate-500">
                        Référence : <span className="font-mono">{d.reference}</span> · déclarée le {formatDate(d.declare_le)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setAction({ type: 'valider', declaration: d, ecoleNom: nom })}
                        className={`inline-flex min-h-[36px] items-center rounded-xl bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#1E40AF] cursor-pointer ${FOCUS_RING}`}
                      >
                        Valider
                      </button>
                      <button
                        type="button"
                        onClick={() => setAction({ type: 'rejeter', declaration: d, ecoleNom: nom })}
                        className={`inline-flex min-h-[36px] items-center rounded-xl border border-rose-200 px-3.5 py-1.5 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-50 cursor-pointer dark:border-rose-900 dark:hover:bg-rose-950/40 ${FOCUS_RING}`}
                      >
                        Rejeter
                      </button>
                    </div>
                  </div>
                  <ApercuPreuve chemin={d.preuve_path} />
                </li>
              );
            })}
          </ul>
        )}
      </AdminCard>

      {/* Écoles */}
      <AdminCard testId="abo-table-card" className="!p-0 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <CreditCard className="h-4 w-4 text-[#1D4ED8] dark:text-blue-300" />
            <span>État des abonnements par école</span>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                aria-label="Rechercher une école"
                placeholder="Rechercher une école"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 sm:w-56 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
              />
            </div>
            <select
              value={filtreEtat}
              onChange={(e) => setFiltreEtat(e.target.value as 'all' | EtatAbonnement)}
              aria-label="Filtrer par état d'abonnement"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#1D4ED8] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les états</option>
              {(Object.keys(LIBELLE_ETAT_ABONNEMENT) as EtatAbonnement[]).map((k) => (
                <option key={k} value={k}>
                  {LIBELLE_ETAT_ABONNEMENT[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <th className="px-4 py-3">Établissement</th>
                <th className="px-4 py-3">État</th>
                <th className="px-4 py-3">Palier</th>
                <th className="px-4 py-3">Échéance</th>
                <th className="px-4 py-3 text-right">Élèves actifs</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium dark:divide-slate-800">
              {lignes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    {ecoles.length === 0 ? 'Aucun établissement enregistré.' : 'Aucune école ne correspond à ces critères.'}
                  </td>
                </tr>
              ) : (
                lignes.map((e) => {
                  const a = versAbonnementEcole(e);
                  return (
                    <tr key={e.id} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3.5">
                        <div className="font-bold text-slate-900 dark:text-white">{e.nom}</div>
                        {e.declaration_en_attente && (
                          <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_PILL.wait}`}>
                            Déclaration en attente
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <EtatAbonnementPill etat={e.etat_abonnement} />
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                        {paliers.find((p) => p.code === e.palier_code)?.nom ?? e.palier_code ?? '—'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">{a ? echeance(a) : '—'}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                        {a ? a.eleves_actifs : '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        {a ? (
                          <div className="flex flex-wrap gap-1.5">
                            {a.etat !== 'offert' && (
                              <button type="button" className={`${bouton} ${FOCUS_RING}`} onClick={() => setAction({ type: 'prolonger', ecole: a })}>
                                Prolonger l'essai
                              </button>
                            )}
                            {a.etat === 'offert' ? (
                              <button type="button" className={`${bouton} ${FOCUS_RING}`} onClick={() => setAction({ type: 'retirer_offre', ecole: a })}>
                                Retirer l'offre
                              </button>
                            ) : (
                              <button type="button" className={`${bouton} ${FOCUS_RING}`} onClick={() => setAction({ type: 'offrir', ecole: a })}>
                                Offrir
                              </button>
                            )}
                            <button type="button" className={`${bouton} ${FOCUS_RING}`} onClick={() => setAction({ type: 'palier', ecole: a })}>
                              Palier
                            </button>
                            <button type="button" className={`${bouton} ${FOCUS_RING}`} onClick={() => setAction({ type: 'periode', ecole: a })}>
                              Activer une période
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </AdminCard>

      {/* Instructions de paiement */}
      <AdminCard testId="abo-instructions" className="space-y-3">
        <div className="text-sm font-bold text-slate-900 dark:text-white">Instructions de paiement</div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Texte libre affiché à tous les directeurs sur leur page Abonnement (opérateur, numéro, consignes).
        </p>
        <label htmlFor="abo-instructions-texte" className="sr-only">
          Instructions de paiement
        </label>
        <textarea
          id="abo-instructions-texte"
          value={brouillon}
          onChange={(e) => setBrouillon(e.target.value)}
          rows={5}
          maxLength={4000}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400 tabular-nums">{brouillon.length} / 4000</span>
          <button
            type="button"
            disabled={!instructionsModifiees}
            onClick={() => setAction({ type: 'instructions', texte: brouillon })}
            className={`inline-flex min-h-[36px] items-center rounded-xl bg-[#1D4ED8] px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer ${FOCUS_RING}`}
          >
            Publier les instructions
          </button>
        </div>
      </AdminCard>

      {action && (
        <AdminAbonnementActions
          // Une nouvelle action repart d'un formulaire vierge
          key={`${action.type}-${'ecole' in action ? action.ecole.ecole_id : 'declaration' in action ? action.declaration.id : 'instructions'}`}
          demande={action}
          paliers={paliers}
          onClose={() => setAction(null)}
          onDone={(msg) => void actionTerminee(msg)}
        />
      )}
    </AdminPage>
  );
};
