import React, { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { AdminDialog } from './AdminDialog';
import { FOCUS_RING } from './adminUi';
import {
  DUREES_MOIS,
  formatMontant,
  type PalierAbonnement,
} from '../../lib/abonnement';
import {
  activerPeriode,
  changerPalier,
  messageErreurAdmin,
  modifierInstructions,
  offrirEcole,
  prolongerEssai,
  rejeterPaiement,
  retirerOffre,
  validerPaiement,
  type AbonnementEcole,
  type DeclarationEnAttente,
} from '../../lib/abonnementAdmin';

export type ActionDemandee =
  | { type: 'valider'; declaration: DeclarationEnAttente; ecoleNom: string }
  | { type: 'rejeter'; declaration: DeclarationEnAttente; ecoleNom: string }
  | { type: 'prolonger'; ecole: AbonnementEcole }
  | { type: 'offrir'; ecole: AbonnementEcole }
  | { type: 'retirer_offre'; ecole: AbonnementEcole }
  | { type: 'palier'; ecole: AbonnementEcole }
  | { type: 'periode'; ecole: AbonnementEcole }
  | { type: 'instructions'; texte: string };

interface Props {
  demande: ActionDemandee;
  paliers: PalierAbonnement[];
  onClose: () => void;
  /** Appelée après une action réussie, avec le message de confirmation à afficher. */
  onDone: (message: string) => void;
}

const champ =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white';
const etiquette = 'mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300';

const boutonPrimaire = `inline-flex min-h-[40px] items-center justify-center rounded-xl bg-[#1D4ED8] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer ${FOCUS_RING}`;
const boutonDanger = `inline-flex min-h-[40px] items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-60 cursor-pointer ${FOCUS_RING}`;
const boutonSecondaire = `inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${FOCUS_RING}`;

function motifValide(motif: string, max: number): boolean {
  const t = motif.trim();
  return t.length >= 3 && t.length <= max;
}

/**
 * Fenêtre de confirmation et de saisie d'une action d'abonnement. Chaque action financière ou destructive nomme l'école
 * (et le montant quand il existe) avant d'être envoyée ; le contrôle réel du rôle et des valeurs est fait par la base.
 */
export const AdminAbonnementActions: React.FC<Props> = ({ demande, paliers, onClose, onDone }) => {
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const [motif, setMotif] = useState('');
  const [jours, setJours] = useState(7);
  const [dateFin, setDateFin] = useState('');
  const [palierCode, setPalierCode] = useState<string>(
    demande.type === 'palier' || demande.type === 'periode'
      ? (demande.ecole.palier_code ?? paliers[0]?.code ?? '')
      : ''
  );
  const [duree, setDuree] = useState<number>(1);

  // Les paliers peuvent arriver après l'ouverture de la fenêtre : on présélectionne le premier dès qu'ils sont là.
  useEffect(() => {
    if (!palierCode && paliers[0]) setPalierCode(paliers[0].code);
  }, [palierCode, paliers]);

  const palierChoisi = paliers.find((p) => p.code === palierCode) ?? null;

  const executer = async (action: () => Promise<void>, messageSucces: string) => {
    setOccupe(true);
    setErreur(null);
    try {
      await action();
      onDone(messageSucces);
    } catch (err) {
      setErreur(messageErreurAdmin(err));
      setOccupe(false);
    }
  };

  let titre = '';
  let question: React.ReactNode = null;
  let corps: React.ReactNode = null;
  let valide = true;
  let libelleBouton = 'Confirmer';
  let danger = false;
  let soumettre: () => void = () => {};

  switch (demande.type) {
    case 'valider': {
      const d = demande.declaration;
      titre = 'Valider le paiement';
      question = (
        <>
          Valider <strong>{formatMontant(d.montant, d.devise)}</strong> pour <strong>{demande.ecoleNom}</strong> ?
        </>
      );
      corps = (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Palier {d.palier_code}, {d.nb_mois} mois, référence {d.reference}. La période d'abonnement est activée tout de suite et
          l'école retrouve l'accès.
        </p>
      );
      libelleBouton = 'Valider le paiement';
      soumettre = () => void executer(() => validerPaiement(d.id), `Paiement validé pour ${demande.ecoleNom}.`);
      break;
    }
    case 'rejeter': {
      const d = demande.declaration;
      titre = 'Rejeter la déclaration';
      question = (
        <>
          Rejeter le paiement de <strong>{formatMontant(d.montant, d.devise)}</strong> déclaré par{' '}
          <strong>{demande.ecoleNom}</strong> ?
        </>
      );
      corps = (
        <div>
          <label htmlFor="abo-motif" className={etiquette}>
            Motif du rejet (3 à 500 caractères, visible du directeur)
          </label>
          <textarea
            id="abo-motif"
            value={motif}
            onChange={(e) => setMotif(e.target.value)}
            rows={3}
            maxLength={500}
            disabled={occupe}
            className={champ}
          />
          <p className="mt-1 text-right text-[11px] text-slate-400 tabular-nums">{motif.trim().length} / 500</p>
        </div>
      );
      valide = motifValide(motif, 500);
      libelleBouton = 'Rejeter la déclaration';
      danger = true;
      soumettre = () => void executer(() => rejeterPaiement(d.id, motif), `Déclaration de ${demande.ecoleNom} rejetée.`);
      break;
    }
    case 'prolonger': {
      titre = "Prolonger l'essai";
      question = (
        <>
          Prolonger l'essai de <strong>{demande.ecole.nom}</strong> de <strong>{jours}</strong> jour{jours > 1 ? 's' : ''} ?
        </>
      );
      corps = (
        <div>
          <label htmlFor="abo-jours" className={etiquette}>
            Nombre de jours (1 à 60)
          </label>
          <input
            id="abo-jours"
            type="number"
            min={1}
            max={60}
            step={1}
            value={jours}
            onChange={(e) => setJours(Math.trunc(Number(e.target.value)))}
            disabled={occupe}
            className={champ}
          />
        </div>
      );
      valide = Number.isInteger(jours) && jours >= 1 && jours <= 60;
      libelleBouton = "Prolonger l'essai";
      soumettre = () => void executer(() => prolongerEssai(demande.ecole.ecole_id, jours), `Essai de ${demande.ecole.nom} prolongé de ${jours} jour(s).`);
      break;
    }
    case 'offrir': {
      titre = "Offrir l'accès";
      question = (
        <>
          Offrir l'accès à <strong>{demande.ecole.nom}</strong>, sans paiement ?
        </>
      );
      corps = (
        <div className="space-y-3">
          <div>
            <label htmlFor="abo-motif" className={etiquette}>
              Motif (3 à 300 caractères)
            </label>
            <input
              id="abo-motif"
              type="text"
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              maxLength={300}
              disabled={occupe}
              placeholder="Ex. école de test"
              className={champ}
            />
          </div>
          <div>
            <label htmlFor="abo-fin" className={etiquette}>
              Date de fin (facultatif, vide = sans date de fin)
            </label>
            <input
              id="abo-fin"
              type="date"
              value={dateFin}
              onChange={(e) => setDateFin(e.target.value)}
              min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}
              disabled={occupe}
              className={champ}
            />
          </div>
        </div>
      );
      valide = motifValide(motif, 300);
      libelleBouton = "Offrir l'accès";
      soumettre = () =>
        void executer(
          () => offrirEcole(demande.ecole.ecole_id, dateFin ? new Date(`${dateFin}T23:59:00Z`).toISOString() : null, motif),
          `Accès offert à ${demande.ecole.nom}.`
        );
      break;
    }
    case 'retirer_offre': {
      titre = "Retirer l'offre";
      question = (
        <>
          Retirer l'offre de <strong>{demande.ecole.nom}</strong> ?
        </>
      );
      corps = (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          L'école reviendra à son essai ou à sa période payée. Si aucun n'est en cours, elle sera expirée.
        </p>
      );
      libelleBouton = "Retirer l'offre";
      danger = true;
      soumettre = () => void executer(() => retirerOffre(demande.ecole.ecole_id), `Offre retirée à ${demande.ecole.nom}.`);
      break;
    }
    case 'palier': {
      titre = 'Changer de palier';
      question = (
        <>
          Passer <strong>{demande.ecole.nom}</strong> au palier <strong>{palierChoisi?.nom ?? '…'}</strong> ?
        </>
      );
      corps = (
        <div className="space-y-3">
          <div>
            <label htmlFor="abo-palier" className={etiquette}>
              Palier
            </label>
            <select id="abo-palier" value={palierCode} onChange={(e) => setPalierCode(e.target.value)} disabled={occupe} className={champ}>
              {paliers.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.nom} ({p.max_eleves === null ? 'sans plafond' : `jusqu'à ${p.max_eleves} élèves`})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">Élèves actifs de l'école : {demande.ecole.eleves_actifs}</p>
          </div>
          <div>
            <label htmlFor="abo-motif" className={etiquette}>
              Motif (3 à 300 caractères)
            </label>
            <input id="abo-motif" type="text" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={300} disabled={occupe} className={champ} />
          </div>
        </div>
      );
      valide = Boolean(palierChoisi) && motifValide(motif, 300);
      libelleBouton = 'Changer de palier';
      soumettre = () => void executer(() => changerPalier(demande.ecole.ecole_id, palierCode, motif), `Palier de ${demande.ecole.nom} changé.`);
      break;
    }
    case 'periode': {
      const total = palierChoisi?.prix_mensuel != null ? palierChoisi.prix_mensuel * duree : null;
      titre = 'Activer une période';
      question = (
        <>
          Activer <strong>{duree} mois</strong> du palier <strong>{palierChoisi?.nom ?? '…'}</strong> pour{' '}
          <strong>{demande.ecole.nom}</strong>
          {total !== null && palierChoisi ? (
            <>
              {' '}
              (valeur : <strong>{formatMontant(total, palierChoisi.devise)}</strong>)
            </>
          ) : (
            <> (contrat sur mesure, sans montant)</>
          )}{' '}
          ?
        </>
      );
      corps = (
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ouvre une période payée sans déclaration (par exemple pour Réseau, ou un paiement reçu autrement). Si une période est en
            cours, la nouvelle commence à sa fin.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="abo-palier" className={etiquette}>
                Palier
              </label>
              <select id="abo-palier" value={palierCode} onChange={(e) => setPalierCode(e.target.value)} disabled={occupe} className={champ}>
                {paliers.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.nom}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="abo-duree" className={etiquette}>
                Durée
              </label>
              <select id="abo-duree" value={duree} onChange={(e) => setDuree(Number(e.target.value))} disabled={occupe} className={champ}>
                {DUREES_MOIS.map((m) => (
                  <option key={m} value={m}>
                    {m} mois
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="abo-motif" className={etiquette}>
              Motif (3 à 300 caractères)
            </label>
            <input id="abo-motif" type="text" value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={300} disabled={occupe} className={champ} />
          </div>
        </div>
      );
      valide = Boolean(palierChoisi) && motifValide(motif, 300);
      libelleBouton = 'Activer la période';
      soumettre = () =>
        void executer(() => activerPeriode(demande.ecole.ecole_id, palierCode, duree, motif), `Période de ${duree} mois activée pour ${demande.ecole.nom}.`);
      break;
    }
    case 'instructions': {
      titre = 'Publier les instructions de paiement';
      question = <>Publier ces instructions pour tous les directeurs d'établissement ?</>;
      corps = (
        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
          {demande.texte.trim() ? demande.texte : '(texte vide : les directeurs verront « instructions non disponibles »)'}
        </p>
      );
      libelleBouton = 'Publier';
      soumettre = () => void executer(() => modifierInstructions(demande.texte), 'Instructions de paiement mises à jour.');
      break;
    }
  }

  return (
    <AdminDialog titre={titre} onClose={onClose} occupe={occupe}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valide && !occupe) soumettre();
        }}
      >
        <p className="text-sm text-slate-800 dark:text-slate-100">{question}</p>
        {corps}
        {erreur && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{erreur}</span>
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={occupe} className={boutonSecondaire}>
            Annuler
          </button>
          <button type="submit" disabled={!valide || occupe} className={danger ? boutonDanger : boutonPrimaire}>
            {occupe ? 'Envoi en cours…' : libelleBouton}
          </button>
        </div>
      </form>
    </AdminDialog>
  );
};
