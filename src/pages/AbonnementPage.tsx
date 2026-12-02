import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Upload } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { cn } from '../lib/utils';
import { getWhatsAppUrl } from '../config/contact';
import { useAuthStore } from '../store/useAuthStore';
import { useAbonnementStore } from '../store/useAbonnementStore';
import {
  DUREES_MOIS,
  PREUVE_TYPES_ACCEPTES,
  chargerHistorique,
  chargerInstructionsPaiement,
  chargerPaliers,
  declarerPaiement,
  formatDate,
  formatMontant,
  messageErreurAbonnement,
  verifierPreuve,
  type DeclarationPaiement,
  type DureeMois,
  type MonAbonnement,
  type PalierAbonnement,
  type StatutDeclaration,
} from '../lib/abonnement';

const LIBELLE_STATUT: Record<StatutDeclaration, string> = {
  en_attente: 'En attente de vérification',
  valide: 'Validé',
  rejete: 'Rejeté',
};

const STYLE_STATUT: Record<StatutDeclaration, string> = {
  en_attente: 'bg-warning-surface text-warning-text border-warning-border',
  valide: 'bg-success-surface text-success-text border-success-border',
  rejete: 'bg-danger-surface text-danger-text border-danger-border',
};

/** Phrase décrivant l'état actuel de l'abonnement. */
function decrireEtat(a: MonAbonnement): { titre: string; detail: string } {
  switch (a.etat) {
    case 'essai':
      return { titre: 'Période d’essai', detail: a.essai_fin ? `Jusqu’au ${formatDate(a.essai_fin)}` : '' };
    case 'actif':
      return { titre: 'Abonnement actif', detail: a.periode_fin ? `Payé jusqu’au ${formatDate(a.periode_fin)}` : '' };
    case 'offert':
      return {
        titre: 'Abonnement offert',
        detail: a.offert_jusqu ? `Jusqu’au ${formatDate(a.offert_jusqu)}` : 'Sans date de fin',
      };
    case 'bloque':
      return { titre: 'Abonnement suspendu', detail: '' };
    default:
      return {
        titre: a.periode_fin ? 'Abonnement expiré' : 'Essai terminé',
        detail: formatDate(a.periode_fin ?? a.essai_fin) ? `Depuis le ${formatDate(a.periode_fin ?? a.essai_fin)}` : '',
      };
  }
}

export const AbonnementPage: React.FC = () => {
  const ecoleId = useAuthStore((s) => s.profile?.ecole_id ?? null);
  const abonnement = useAbonnementStore((s) => s.abonnement);
  const refresh = useAbonnementStore((s) => s.refresh);

  const [paliers, setPaliers] = useState<PalierAbonnement[]>([]);
  const [instructions, setInstructions] = useState<string | null>(null);
  const [historique, setHistorique] = useState<DeclarationPaiement[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState(false);

  const [palierCode, setPalierCode] = useState<string | null>(null);
  const [duree, setDuree] = useState<DureeMois>(1);
  const [reference, setReference] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);
  const [erreurFichier, setErreurFichier] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);

  const charger = useCallback(async () => {
    if (!ecoleId) return;
    setChargement(true);
    const [p, i, h] = await Promise.allSettled([
      chargerPaliers(),
      chargerInstructionsPaiement(),
      chargerHistorique(ecoleId),
    ]);
    if (p.status === 'fulfilled') setPaliers(p.value);
    if (i.status === 'fulfilled') setInstructions(i.value);
    if (h.status === 'fulfilled') setHistorique(h.value);
    setErreurChargement([p, i, h].some((r) => r.status === 'rejected'));
    setChargement(false);
  }, [ecoleId]);

  useEffect(() => {
    void charger();
    void refresh({ force: true });
  }, [charger, refresh]);

  const achetables = useMemo(() => paliers.filter((p) => p.achetable), [paliers]);
  const nonAchetables = useMemo(() => paliers.filter((p) => !p.achetable), [paliers]);
  const eleves = abonnement?.eleves_actifs ?? 0;
  const plafondMax = achetables.reduce<number>((m, p) => Math.max(m, p.max_eleves ?? 0), 0);

  const convient = useCallback((p: PalierAbonnement) => p.max_eleves === null || eleves <= p.max_eleves, [eleves]);

  // Palier présélectionné : le palier actuel s'il convient, sinon le plus petit qui couvre les élèves actifs.
  useEffect(() => {
    if (palierCode || achetables.length === 0) return;
    const actuel = achetables.find((p) => p.code === abonnement?.palier_code && convient(p));
    const premier = achetables.find(convient);
    const choix = actuel ?? premier;
    if (choix) setPalierCode(choix.code);
  }, [achetables, abonnement?.palier_code, convient, palierCode]);

  const palier = achetables.find((p) => p.code === palierCode) ?? null;
  const total = palier?.prix_mensuel != null ? palier.prix_mensuel * duree : null;

  const enAttente = Boolean(abonnement?.declaration_en_attente) || historique.some((d) => d.statut === 'en_attente');
  const suspendu = abonnement?.etat === 'bloque';
  const formulaireBloque = enAttente || suspendu;

  const choisirFichier = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    setSucces(null);
    setErreur(null);
    if (!f) {
      setFichier(null);
      setErreurFichier(null);
      return;
    }
    const probleme = verifierPreuve(f);
    setErreurFichier(probleme);
    setFichier(probleme ? null : f);
    if (probleme) e.target.value = '';
  };

  const soumettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (envoi || formulaireBloque || !ecoleId) return;
    setErreur(null);
    setSucces(null);

    if (!palier) return setErreur('Choisissez un palier.');
    if (!convient(palier)) return setErreur('Ce palier ne couvre pas le nombre d’élèves actifs de votre établissement.');
    const ref = reference.trim();
    if (ref.length < 3 || ref.length > 100) return setErreur('La référence doit comporter entre 3 et 100 caractères.');
    const probleme = verifierPreuve(fichier);
    if (probleme || !fichier) return setErreur(probleme ?? 'Ajoutez la capture de votre paiement.');

    setEnvoi(true);
    try {
      await declarerPaiement({ ecoleId, palierCode: palier.code, nbMois: duree, reference: ref, preuve: fichier });
      setSucces('Déclaration envoyée. EcoSurv la vérifie et active votre abonnement dès sa validation.');
      setReference('');
      setFichier(null);
      const champ = document.getElementById('abo-capture') as HTMLInputElement | null;
      if (champ) champ.value = '';
    } catch (err) {
      setErreur(messageErreurAbonnement(err));
    } finally {
      setEnvoi(false);
      // L'état et l'historique sont relus après chaque action, réussie ou non.
      void refresh({ force: true });
      void charger();
    }
  };

  if (!ecoleId) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto">
        <p className="text-sm text-secondary">Aucun établissement n’est rattaché à ce compte.</p>
      </div>
    );
  }

  const etat = abonnement ? decrireEtat(abonnement) : null;
  const coupe = abonnement?.etat === 'expire' || abonnement?.etat === 'bloque';
  const pourcentage =
    abonnement && abonnement.max_eleves
      ? Math.min(100, Math.round((abonnement.eleves_actifs / abonnement.max_eleves) * 100))
      : 0;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-main">Abonnement</h1>
        <p className="text-sm text-secondary">
          Choisissez un palier selon le nombre d’élèves, puis déclarez votre paiement. L’abonnement est mensuel.
        </p>
      </header>

      {coupe && abonnement && (
        <div role="alert" className="rounded-md border border-danger-border bg-danger-surface p-4 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 shrink-0 text-danger-text mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-danger-text">
              {abonnement.etat === 'bloque'
                ? 'L’abonnement de votre établissement est suspendu'
                : abonnement.periode_fin
                  ? 'Votre abonnement a expiré'
                  : 'Votre essai est terminé'}
            </p>
            <p className="text-sm text-danger-text">
              {abonnement.etat === 'bloque'
                ? 'Contactez EcoSurv pour rétablir l’accès.'
                : 'Les autres comptes de l’établissement n’ont plus accès à l’application. Déclarez votre paiement pour rétablir l’accès. Vos données ne sont pas supprimées.'}
            </p>
          </div>
        </div>
      )}

      {erreurChargement && (
        <div role="alert" className="rounded-md border border-warning-border bg-warning-surface p-4 flex items-center justify-between gap-3">
          <p className="text-sm text-warning-text">Certaines informations n’ont pas pu être chargées.</p>
          <Button variant="outline" size="sm" onClick={() => void charger()}>
            Réessayer
          </Button>
        </div>
      )}

      {/* État actuel */}
      <Card className="space-y-4">
        <h2 className="text-sm font-bold text-main">État actuel</h2>
        {!abonnement || !etat ? (
          <p className="text-sm text-secondary">{chargement ? 'Chargement…' : 'État indisponible pour le moment.'}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-lg font-extrabold text-main">{etat.titre}</span>
              {etat.detail && <span className="text-sm text-secondary">{etat.detail}</span>}
              {abonnement.palier_nom && (
                <span className="text-sm text-secondary">Palier : {abonnement.palier_nom}</span>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-secondary">
                <span>Élèves actifs</span>
                <span className="tabular-nums text-main">
                  {abonnement.max_eleves === null
                    ? `${abonnement.eleves_actifs} (sans plafond)`
                    : `${abonnement.eleves_actifs} / ${abonnement.max_eleves}`}
                </span>
              </div>
              {abonnement.max_eleves !== null && (
                <div
                  className="h-2 rounded-sm bg-surface-subtle border border-subtle overflow-hidden"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={abonnement.max_eleves}
                  aria-valuenow={abonnement.eleves_actifs}
                  aria-label="Élèves actifs par rapport au plafond"
                >
                  <div
                    className={cn('h-full', pourcentage >= 90 ? 'bg-warning' : 'bg-primary')}
                    style={{ width: `${pourcentage}%` }}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </Card>

      {/* Choix du palier et de la durée */}
      <Card className="space-y-5">
        <h2 className="text-sm font-bold text-main">Palier et durée</h2>

        <div role="radiogroup" aria-label="Palier" className="grid gap-3 sm:grid-cols-3">
          {achetables.map((p) => {
            const ok = convient(p);
            const actif = p.code === palierCode;
            return (
              <button
                key={p.code}
                type="button"
                role="radio"
                aria-checked={actif}
                disabled={!ok || formulaireBloque}
                onClick={() => setPalierCode(p.code)}
                className={cn(
                  'text-left rounded-md border p-4 space-y-1 transition-colors focus-halo cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                  actif ? 'border-2 border-primary bg-surface' : 'border-subtle bg-surface hover:border-default'
                )}
              >
                <span className="block text-sm font-extrabold text-main">{p.nom}</span>
                <span className="block text-xs text-secondary">
                  {p.max_eleves === null ? 'Sans plafond' : `Jusqu’à ${p.max_eleves} élèves`}
                </span>
                <span className="block text-base font-bold text-main tabular-nums">
                  {p.prix_mensuel !== null ? `${formatMontant(p.prix_mensuel, p.devise)} / mois` : ''}
                </span>
                {!ok && (
                  <span className="block text-xs font-semibold text-danger-text">
                    Trop petit : {eleves} élèves actifs
                  </span>
                )}
              </button>
            );
          })}

          {nonAchetables.map((p) => (
            <div key={p.code} className="rounded-md border border-subtle bg-surface-subtle p-4 space-y-1">
              <span className="block text-sm font-extrabold text-main">{p.nom}</span>
              <span className="block text-xs text-secondary">
                {plafondMax > 0 ? `Plus de ${plafondMax} élèves` : 'Grandes structures'}
              </span>
              <a
                href={getWhatsAppUrl(`Bonjour, je souhaite le palier ${p.nom} pour mon établissement.`)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-sm font-bold text-primary-text underline underline-offset-2 focus-halo"
              >
                Nous contacter
              </a>
            </div>
          ))}
        </div>

        {achetables.length === 0 && !chargement && (
          <p className="text-sm text-secondary">Les paliers ne sont pas disponibles pour le moment.</p>
        )}

        <fieldset className="space-y-2" disabled={formulaireBloque}>
          <legend className="text-xs font-bold text-secondary">Durée</legend>
          <div role="radiogroup" aria-label="Durée en mois" className="flex flex-wrap gap-2">
            {DUREES_MOIS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={duree === m}
                onClick={() => setDuree(m)}
                className={cn(
                  'min-h-[44px] sm:min-h-0 sm:h-9 px-4 rounded-md border text-sm font-semibold focus-halo cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed',
                  duree === m ? 'border-primary bg-primary text-on-primary' : 'border-default bg-surface text-secondary hover:text-main'
                )}
              >
                {m} mois
              </button>
            ))}
          </div>
          {palier && total !== null && (
            <p className="text-sm text-secondary">
              Total à payer :{' '}
              <strong className="text-main tabular-nums">{formatMontant(total, palier.devise)}</strong>{' '}
              ({formatMontant(palier.prix_mensuel ?? 0, palier.devise)} × {duree} mois, sans remise)
            </p>
          )}
        </fieldset>
      </Card>

      {/* Instructions et déclaration */}
      <Card className="space-y-5">
        <h2 className="text-sm font-bold text-main">Payer, puis déclarer votre paiement</h2>

        <div className="rounded-md border border-subtle bg-surface-subtle p-4 flex items-start gap-3">
          <Info className="h-4 w-4 shrink-0 text-primary-text mt-0.5" aria-hidden="true" />
          {instructions && instructions.trim() ? (
            <p className="text-sm text-main whitespace-pre-wrap leading-relaxed">{instructions}</p>
          ) : (
            <p className="text-sm text-secondary">
              Les instructions de paiement ne sont pas encore disponibles. Contactez EcoSurv.
            </p>
          )}
        </div>

        {enAttente && (
          <div role="status" className="rounded-md border border-warning-border bg-warning-surface p-4 text-sm text-warning-text">
            Une déclaration est en attente de vérification. Vous pourrez en envoyer une nouvelle une fois qu’elle aura été traitée.
          </div>
        )}
        {suspendu && (
          <div role="status" className="rounded-md border border-danger-border bg-danger-surface p-4 text-sm text-danger-text">
            Les déclarations de paiement sont désactivées tant que l’abonnement est suspendu. Contactez EcoSurv.
          </div>
        )}

        <form onSubmit={soumettre} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="abo-reference" className="block text-xs font-bold text-secondary">
              Référence du paiement
            </label>
            <input
              id="abo-reference"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={100}
              disabled={formulaireBloque || envoi}
              autoComplete="off"
              placeholder="Numéro de transaction de l’opérateur"
              className="w-full h-10 px-3 rounded-sm border border-default bg-surface-input text-sm text-main placeholder:text-muted focus-halo disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="abo-capture" className="block text-xs font-bold text-secondary">
              Capture du paiement (JPEG, PNG ou WebP, 5 Mo au plus)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="abo-capture"
                type="file"
                accept={PREUVE_TYPES_ACCEPTES.join(',')}
                onChange={choisirFichier}
                disabled={formulaireBloque || envoi}
                className="block w-full text-sm text-secondary file:mr-3 file:rounded-sm file:border file:border-default file:bg-surface-subtle file:px-3 file:py-2 file:text-xs file:font-semibold file:text-main disabled:opacity-60"
              />
            </div>
            {fichier && (
              <p className="text-xs text-secondary">
                {fichier.name} ({(fichier.size / 1024 / 1024).toFixed(2).replace('.', ',')} Mo)
              </p>
            )}
            {erreurFichier && <p className="text-xs font-semibold text-danger-text">{erreurFichier}</p>}
          </div>

          {erreur && (
            <div role="alert" className="rounded-md border border-danger-border bg-danger-surface p-3 text-sm text-danger-text flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{erreur}</span>
            </div>
          )}
          {succes && (
            <div role="status" className="rounded-md border border-success-border bg-success-surface p-3 text-sm text-success-text flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{succes}</span>
            </div>
          )}

          <Button
            type="submit"
            loading={envoi}
            loadingText="Envoi en cours…"
            disabled={formulaireBloque || !palier || !convient(palier)}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Déclarer mon paiement
          </Button>
        </form>
      </Card>

      {/* Historique */}
      <Card className="space-y-3">
        <h2 className="text-sm font-bold text-main">Historique des déclarations</h2>
        {historique.length === 0 ? (
          <p className="text-sm text-secondary">{chargement ? 'Chargement…' : 'Aucune déclaration pour le moment.'}</p>
        ) : (
          <ul className="divide-y divide-subtle">
            {historique.map((d) => (
              <li key={d.id} className="py-3 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-main tabular-nums">
                    {formatDate(d.declare_le)} · {formatMontant(d.montant, d.devise)} · {d.nb_mois} mois
                  </span>
                  <span className={cn('inline-flex rounded-sm border px-2 py-0.5 text-xs font-semibold', STYLE_STATUT[d.statut])}>
                    {LIBELLE_STATUT[d.statut] ?? d.statut}
                  </span>
                </div>
                <p className="text-xs text-secondary">
                  Référence : {d.reference}
                  {d.statut === 'valide' && d.periode_fin ? ` · Valable jusqu’au ${formatDate(d.periode_fin)}` : ''}
                </p>
                {d.statut === 'rejete' && d.motif_rejet && (
                  <p className="text-xs font-semibold text-danger-text">Motif : {d.motif_rejet}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};
