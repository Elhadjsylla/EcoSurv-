import { supabase } from './supabase';
import { BUCKET_PREUVES, type EtatAbonnement, type StatutDeclaration } from './abonnement';

/**
 * Abonnements côté super admin : état calculé de toutes les écoles (fonction abonnements_ecoles), file des déclarations
 * en attente, aperçu des preuves par URL signée de courte durée, et actions (fonctions SQL réservées au super admin).
 * Aucune écriture directe dans les tables d'abonnement. À n'appeler que depuis la console super admin.
 */

/** Durée de validité des URL signées de preuve, en secondes (jamais plus de 60). */
export const DUREE_URL_PREUVE_S = 60;

export interface AbonnementEcole {
  ecole_id: string;
  nom: string;
  etat: EtatAbonnement;
  palier_code: string | null;
  essai_fin: string | null;
  periode_fin: string | null;
  offert_jusqu: string | null;
  eleves_actifs: number;
  declaration_en_attente: boolean;
}

export interface DeclarationEnAttente {
  id: string;
  ecole_id: string;
  palier_code: string;
  nb_mois: number;
  montant: number;
  devise: string;
  reference: string;
  preuve_path: string;
  declare_le: string;
  statut: StatutDeclaration;
}

const ETATS: EtatAbonnement[] = ['essai', 'actif', 'offert', 'expire', 'bloque'];

/** État calculé de toutes les écoles. Lève une erreur si l'appelant n'est pas super admin (refus 42501 côté base). */
export async function chargerAbonnementsEcoles(): Promise<AbonnementEcole[]> {
  const { data, error } = await supabase.rpc('abonnements_ecoles');
  if (error) throw error;
  const lignes = (data ?? []) as Array<Record<string, unknown>>;
  return lignes
    .filter((l) => ETATS.includes(l.etat as EtatAbonnement))
    .map((l) => ({
      ecole_id: String(l.ecole_id),
      nom: String(l.nom ?? ''),
      etat: l.etat as EtatAbonnement,
      palier_code: (l.palier_code as string) ?? null,
      essai_fin: (l.essai_fin as string) ?? null,
      periode_fin: (l.periode_fin as string) ?? null,
      offert_jusqu: (l.offert_jusqu as string) ?? null,
      eleves_actifs: Number(l.eleves_actifs ?? 0) || 0,
      declaration_en_attente: Boolean(l.declaration_en_attente),
    }));
}

/** File des déclarations en attente, de la plus ancienne à la plus récente. */
export async function chargerDeclarationsEnAttente(): Promise<DeclarationEnAttente[]> {
  const { data, error } = await supabase
    .from('paiements_abonnement')
    .select('id, ecole_id, palier_code, nb_mois, montant, devise, reference, preuve_path, declare_le, statut')
    .eq('statut', 'en_attente')
    .order('declare_le', { ascending: true })
    .limit(100);
  if (error) throw error;
  return (data ?? []).map((d) => ({
    id: String(d.id),
    ecole_id: String(d.ecole_id),
    palier_code: String(d.palier_code),
    nb_mois: Number(d.nb_mois),
    montant: Number(d.montant),
    devise: String(d.devise ?? 'MRU'),
    reference: String(d.reference),
    preuve_path: String(d.preuve_path),
    declare_le: String(d.declare_le),
    statut: d.statut as StatutDeclaration,
  }));
}

/**
 * URL signée de 60 secondes au plus pour afficher une preuve en image. Jamais d'URL publique ; l'URL n'est ni stockée
 * ni journalisée. Retourne null si la création échoue.
 */
export async function urlSigneePreuve(chemin: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET_PREUVES).createSignedUrl(chemin, DUREE_URL_PREUVE_S);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

// ---------------------------------------------------------------------
// Actions (chacune appelle une fonction SQL qui contrôle le rôle et écrit l'audit)
// ---------------------------------------------------------------------

export async function validerPaiement(paiementId: string): Promise<void> {
  const { error } = await supabase.rpc('valider_paiement_abonnement', { p_paiement_id: paiementId });
  if (error) throw error;
}

export async function rejeterPaiement(paiementId: string, motif: string): Promise<void> {
  const { error } = await supabase.rpc('rejeter_paiement_abonnement', { p_paiement_id: paiementId, p_motif: motif.trim() });
  if (error) throw error;
}

export async function prolongerEssai(ecoleId: string, jours: number): Promise<void> {
  const { error } = await supabase.rpc('prolonger_essai_ecole', { p_ecole_id: ecoleId, p_jours: jours });
  if (error) throw error;
}

/** jusqu : date ISO de fin, ou null pour une offre sans date de fin. */
export async function offrirEcole(ecoleId: string, jusqu: string | null, motif: string): Promise<void> {
  const { error } = await supabase.rpc('offrir_ecole', { p_ecole_id: ecoleId, p_jusqu: jusqu, p_motif: motif.trim() });
  if (error) throw error;
}

export async function retirerOffre(ecoleId: string): Promise<void> {
  const { error } = await supabase.rpc('retirer_offre_ecole', { p_ecole_id: ecoleId });
  if (error) throw error;
}

export async function changerPalier(ecoleId: string, palier: string, motif: string): Promise<void> {
  const { error } = await supabase.rpc('changer_palier_ecole', { p_ecole_id: ecoleId, p_palier: palier, p_motif: motif.trim() });
  if (error) throw error;
}

export async function activerPeriode(ecoleId: string, palier: string, nbMois: number, motif: string): Promise<void> {
  const { error } = await supabase.rpc('activer_periode_ecole', {
    p_ecole_id: ecoleId,
    p_palier: palier,
    p_nb_mois: nbMois,
    p_motif: motif.trim(),
  });
  if (error) throw error;
}

export async function modifierInstructions(texte: string): Promise<void> {
  const { error } = await supabase.rpc('modifier_instructions_paiement', { p_texte: texte });
  if (error) throw error;
}

// ---------------------------------------------------------------------
// Messages d'erreur (formes et codes de M2)
// ---------------------------------------------------------------------

interface ErreurPostgrest {
  message?: string;
  code?: string;
  details?: string | null;
}

/** Message clair pour une erreur d'action d'abonnement, sans détail technique. */
export function messageErreurAdmin(erreur: unknown): string {
  const e = (erreur ?? {}) as ErreurPostgrest;
  const m = e.message ?? '';

  if (e.code === '42501') return 'Action refusée : elle est réservée au super administrateur.';
  if (m.includes('palier_insuffisant')) {
    try {
      const d = JSON.parse(e.details ?? '{}') as { eleves_actifs?: number; max_eleves?: number };
      if (typeof d.eleves_actifs === 'number' && typeof d.max_eleves === 'number') {
        return `Palier trop petit : l'école compte ${d.eleves_actifs} élèves actifs, le palier en accepte ${d.max_eleves}.`;
      }
    } catch {
      /* détail illisible : message générique ci-dessous */
    }
    return "Palier trop petit pour le nombre d'élèves actifs de l'école.";
  }
  if (m.includes('déjà traitée') && !m.includes('introuvable')) return 'Cette déclaration a déjà été traitée. Actualisez la liste.';
  if (m.includes('introuvable ou déjà traitée')) return 'Déclaration introuvable ou déjà traitée. Actualisez la liste.';
  if (m.includes('Déclaration introuvable')) return 'Déclaration introuvable. Actualisez la liste.';
  if (m.includes('École bloquée')) return "L'école est bloquée (abonnement suspendu) : action impossible.";
  if (m.includes('non offerte')) return "Cette école n'a pas d'offre à retirer.";
  if (m.includes('École introuvable')) return 'École introuvable. Actualisez la liste.';
  if (m.includes('Motif requis')) return 'Le motif est obligatoire (3 à 500 caractères pour un rejet, 3 à 300 sinon).';
  if (m.includes('Durée : 1 à 60')) return "La prolongation doit durer de 1 à 60 jours.";
  if (m.includes('Durée')) return 'Choisissez une durée de 1, 3, 6 ou 12 mois.';
  if (m.includes('date de fin')) return 'La date de fin doit être dans le futur.';
  if (m.includes('Palier inconnu')) return 'Palier inconnu.';
  if (m.includes('Texte requis')) return 'Les instructions ne doivent pas dépasser 4000 caractères.';
  return "L'action n'a pas abouti. Réessayez dans quelques instants.";
}
