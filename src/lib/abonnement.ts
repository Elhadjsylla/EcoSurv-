import { supabase } from './supabase';

/**
 * Abonnement de l'école : lecture de l'état (fonction mon_abonnement), des paliers, des instructions de paiement,
 * de l'historique des déclarations, et déclaration d'un paiement (envoi de la capture puis fonction
 * declarer_paiement_abonnement). Aucune écriture directe dans les tables d'abonnement : tout passe par la fonction.
 */

export type EtatAbonnement = 'essai' | 'actif' | 'offert' | 'expire' | 'bloque';

export interface MonAbonnement {
  ecole_id: string;
  etat: EtatAbonnement;
  palier_code: string | null;
  palier_nom: string | null;
  /** Plafond d'élèves actifs ; null = sans plafond. */
  max_eleves: number | null;
  eleves_actifs: number;
  prix_mensuel: number | null;
  devise: string | null;
  essai_fin: string | null;
  periode_fin: string | null;
  offert_jusqu: string | null;
  jours_restants: number | null;
  declaration_en_attente: boolean;
}

export interface PalierAbonnement {
  code: string;
  nom: string;
  ordre: number;
  max_eleves: number | null;
  prix_mensuel: number | null;
  devise: string;
  achetable: boolean;
}

export type StatutDeclaration = 'en_attente' | 'valide' | 'rejete';

export interface DeclarationPaiement {
  id: string;
  palier_code: string;
  nb_mois: number;
  montant: number;
  devise: string;
  reference: string;
  statut: StatutDeclaration;
  declare_le: string;
  traite_le: string | null;
  motif_rejet: string | null;
  periode_debut: string | null;
  periode_fin: string | null;
}

export const DUREES_MOIS = [1, 3, 6, 12] as const;
export type DureeMois = (typeof DUREES_MOIS)[number];

export const PREUVE_TYPES_ACCEPTES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const PREUVE_TAILLE_MAX = 5 * 1024 * 1024; // 5 Mo
const EXTENSION_PAR_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
export const BUCKET_PREUVES = 'preuves-abonnement';

const ETATS: EtatAbonnement[] = ['essai', 'actif', 'offert', 'expire', 'bloque'];

const enNombre = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Convertit une ligne de mon_abonnement(). Retourne null si la ligne est inexploitable (état inconnu). */
function lireAbonnement(row: Record<string, unknown> | null | undefined): MonAbonnement | null {
  if (!row) return null;
  const etat = row.etat as EtatAbonnement;
  if (!ETATS.includes(etat)) return null;
  return {
    ecole_id: String(row.ecole_id),
    etat,
    palier_code: (row.palier_code as string) ?? null,
    palier_nom: (row.palier_nom as string) ?? null,
    max_eleves: enNombre(row.max_eleves),
    eleves_actifs: enNombre(row.eleves_actifs) ?? 0,
    prix_mensuel: enNombre(row.prix_mensuel),
    devise: (row.devise as string) ?? null,
    essai_fin: (row.essai_fin as string) ?? null,
    periode_fin: (row.periode_fin as string) ?? null,
    offert_jusqu: (row.offert_jusqu as string) ?? null,
    jours_restants: enNombre(row.jours_restants),
    declaration_en_attente: Boolean(row.declaration_en_attente),
  };
}

/**
 * État d'abonnement de l'école de rattachement de l'appelant. Retourne null s'il n'y a pas de ligne
 * (compte sans école) ; lève une erreur si l'appel échoue (l'appelant conserve alors l'état précédent).
 */
export async function chargerMonAbonnement(): Promise<MonAbonnement | null> {
  const { data, error } = await supabase.rpc('mon_abonnement');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return lireAbonnement(row as Record<string, unknown> | null);
}

export async function chargerPaliers(): Promise<PalierAbonnement[]> {
  const { data, error } = await supabase
    .from('paliers_abonnement')
    .select('code, nom, ordre, max_eleves, prix_mensuel, devise, achetable')
    .order('ordre', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((p) => ({
    code: String(p.code),
    nom: String(p.nom),
    ordre: Number(p.ordre),
    max_eleves: enNombre(p.max_eleves),
    prix_mensuel: enNombre(p.prix_mensuel),
    devise: String(p.devise ?? 'MRU'),
    achetable: Boolean(p.achetable),
  }));
}

/** Instructions de paiement (texte libre saisi par EcoSurv). Chaîne vide si rien n'est renseigné. */
export async function chargerInstructionsPaiement(): Promise<string> {
  const { data, error } = await supabase.from('abonnement_instructions').select('texte').maybeSingle();
  if (error) throw error;
  return String(data?.texte ?? '');
}

export async function chargerHistorique(ecoleId: string): Promise<DeclarationPaiement[]> {
  const { data, error } = await supabase
    .from('paiements_abonnement')
    .select('id, palier_code, nb_mois, montant, devise, reference, statut, declare_le, traite_le, motif_rejet, periode_debut, periode_fin')
    .eq('ecole_id', ecoleId)
    .order('declare_le', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((d) => ({
    id: String(d.id),
    palier_code: String(d.palier_code),
    nb_mois: Number(d.nb_mois),
    montant: Number(d.montant),
    devise: String(d.devise ?? 'MRU'),
    reference: String(d.reference),
    statut: d.statut as StatutDeclaration,
    declare_le: String(d.declare_le),
    traite_le: (d.traite_le as string) ?? null,
    motif_rejet: (d.motif_rejet as string) ?? null,
    periode_debut: (d.periode_debut as string) ?? null,
    periode_fin: (d.periode_fin as string) ?? null,
  }));
}

/** Contrôle côté client de la capture : jpeg, png ou webp, 5 Mo au plus. Retourne un message ou null. */
export function verifierPreuve(fichier: File | null): string | null {
  if (!fichier) return 'Ajoutez la capture de votre paiement.';
  if (!(PREUVE_TYPES_ACCEPTES as readonly string[]).includes(fichier.type)) {
    return 'La capture doit être une image JPEG, PNG ou WebP.';
  }
  if (fichier.size <= 0) return 'Ce fichier est vide.';
  if (fichier.size > PREUVE_TAILLE_MAX) return 'La capture dépasse 5 Mo. Choisissez une image plus légère.';
  return null;
}

export interface ParametresDeclaration {
  ecoleId: string;
  palierCode: string;
  nbMois: DureeMois;
  reference: string;
  preuve: File;
}

/**
 * Déclare un paiement : identifiant généré ici, envoi de la capture sous <ecole_id>/<id>/<nom aléatoire>.<extension>
 * (sans écrasement), puis appel de declarer_paiement_abonnement. Le montant n'est jamais envoyé : il est calculé
 * par la fonction. Lève l'erreur d'origine (stockage ou fonction) ; utiliser messageErreurAbonnement pour l'afficher.
 */
export async function declarerPaiement(p: ParametresDeclaration): Promise<string> {
  const erreurPreuve = verifierPreuve(p.preuve);
  if (erreurPreuve) throw new ErreurLocale(erreurPreuve);

  const id = crypto.randomUUID();
  const extension = EXTENSION_PAR_TYPE[p.preuve.type];
  const chemin = `${p.ecoleId}/${id}/${crypto.randomUUID()}.${extension}`;

  const { error: erreurEnvoi } = await supabase.storage
    .from(BUCKET_PREUVES)
    .upload(chemin, p.preuve, { upsert: false, contentType: p.preuve.type });
  if (erreurEnvoi) throw new ErreurEnvoiPreuve();

  const { error } = await supabase.rpc('declarer_paiement_abonnement', {
    p_id: id,
    p_palier: p.palierCode,
    p_nb_mois: p.nbMois,
    p_reference: p.reference.trim(),
    p_preuve_path: chemin,
  });
  if (error) throw error;
  return id;
}

/** Erreur dont le message est déjà destiné à l'utilisateur. */
export class ErreurLocale extends Error {}
/** Échec d'envoi de la capture (le détail technique n'est pas affiché). */
export class ErreurEnvoiPreuve extends Error {}

interface ErreurPostgrest {
  message?: string;
  code?: string;
  details?: string | null;
}

const MESSAGE_PAR_DEFAUT = "L'opération n'a pas abouti. Réessayez dans quelques instants.";

/** Message clair et neutre pour une erreur d'abonnement (aucun détail technique, aucun identifiant). */
export function messageErreurAbonnement(erreur: unknown): string {
  if (erreur instanceof ErreurLocale) return erreur.message;
  if (erreur instanceof ErreurEnvoiPreuve) {
    return "La capture n'a pas pu être envoyée. Vérifiez votre connexion et réessayez.";
  }
  const e = (erreur ?? {}) as ErreurPostgrest;
  const message = e.message ?? '';

  if (message.includes('declaration_en_attente')) {
    return "Une déclaration est déjà en attente de vérification. Attendez son traitement avant d'en envoyer une autre.";
  }
  if (message.includes('reference_deja_utilisee')) {
    return 'Cette référence a déjà été utilisée pour un autre paiement de votre établissement.';
  }
  if (message.includes('palier_insuffisant')) {
    const d = lireDetail(e.details);
    const eleves = enNombre(d?.eleves_actifs);
    const max = enNombre(d?.max_eleves);
    if (eleves !== null && max !== null) {
      return `Votre établissement compte ${eleves} élèves actifs, et ce palier en accepte ${max} au plus. Choisissez un palier plus élevé.`;
    }
    return "Ce palier ne couvre pas le nombre d'élèves actifs de votre établissement. Choisissez un palier plus élevé.";
  }
  if (message.includes('preuve_invalide')) {
    return "La capture n'a pas pu être vérifiée. Utilisez une image JPEG, PNG ou WebP de 5 Mo au plus, puis réessayez.";
  }
  if (e.code === '42501') {
    return "Le paiement n'est pas possible pour cet établissement (compte suspendu ou accès non autorisé). Contactez EcoSurv.";
  }
  if (e.code === '22023') {
    if (message.includes('Référence')) return 'La référence doit comporter entre 3 et 100 caractères.';
    if (message.includes('Durée')) return 'Choisissez une durée de 1, 3, 6 ou 12 mois.';
    if (message.includes('Palier')) return "Ce palier n'est pas disponible en ligne. Contactez EcoSurv.";
  }
  return MESSAGE_PAR_DEFAUT;
}

function lireDetail(details: string | null | undefined): Record<string, unknown> | null {
  if (!details) return null;
  try {
    const v = JSON.parse(details);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface LimiteEleves {
  maxEleves: number | null;
  elevesActifs: number | null;
  palierSuivant: string | null;
}

/**
 * Reconnaît l'erreur limite_eleves_atteinte renvoyée par la base à l'ajout d'un élève.
 * Le détail JSON contient max_eleves, eleves_actifs et palier_suivant. Retourne null pour toute autre erreur.
 */
export function lireLimiteEleves(erreur: unknown): LimiteEleves | null {
  const e = (erreur ?? {}) as ErreurPostgrest;
  if (!(e.message ?? '').includes('limite_eleves_atteinte')) return null;
  const d = lireDetail(e.details);
  return {
    maxEleves: enNombre(d?.max_eleves),
    elevesActifs: enNombre(d?.eleves_actifs),
    palierSuivant: typeof d?.palier_suivant === 'string' ? d.palier_suivant : null,
  };
}

// ---------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------

const formatNombre = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

/** « 3 600 MRU » : sans décimales, espace ordinaire. */
export function formatMontant(montant: number, devise = 'MRU'): string {
  return `${formatNombre.format(montant).replace(/[  ]/g, ' ')} ${devise}`;
}

/** Date en UTC : « 09/12/2026 » (ou « 09/12 » sans l'année). Chaîne vide si la date est absente ou invalide. */
export function formatDate(iso: string | null | undefined, avecAnnee = true): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    ...(avecAnnee ? { year: 'numeric' as const } : {}),
    timeZone: 'UTC',
  });
}

/** L'accès à l'application est-il coupé (expiré ou bloqué) d'après cet état ? */
export function accesCoupe(a: MonAbonnement | null | undefined): boolean {
  return a?.etat === 'expire' || a?.etat === 'bloque';
}
