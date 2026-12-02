// Outils de sécurité communs aux fonctions Edge de gestion (invite-staff-member, manage-staff-member, invite-parent).
// Importé par chemin relatif : la CLI Supabase l'embarque au déploiement de chaque fonction.

/** Origines autorisées quand la variable ALLOWED_ORIGINS est absente ou vide. */
const ORIGINES_PAR_DEFAUT = ["https://www.ecosurv.app", "https://ecosurv.app"];

/** Liste des origines autorisées : ALLOWED_ORIGINS (séparées par des virgules), sinon les deux domaines de production. */
export function originesAutorisees(): string[] {
  const liste = (Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((o: string) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return liste.length > 0 ? liste : ORIGINES_PAR_DEFAUT;
}

/** Origine de la requête, normalisée, si elle figure dans la liste autorisée ; sinon chaîne vide. */
export function origineAutorisee(req: Request): string {
  const brute = (req.headers.get("origin") || "").trim();
  if (!brute) return "";
  let origine = "";
  try {
    origine = new URL(brute).origin;
  } catch {
    return "";
  }
  return originesAutorisees().includes(origine) ? origine : "";
}

/**
 * En-têtes CORS : Access-Control-Allow-Origin n'est renvoyé que pour une origine autorisée.
 * Pour toute autre origine, le navigateur bloque la lecture de la réponse.
 */
export function enTetesCors(req: Request): Record<string, string> {
  const enTetes: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  const origine = origineAutorisee(req);
  if (origine) enTetes["Access-Control-Allow-Origin"] = origine;
  return enTetes;
}

/** Réponse JSON avec les en-têtes CORS de la requête. */
export function repondre(req: Request, corps: Record<string, unknown>, statut: number): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...enTetesCors(req), "Content-Type": "application/json" },
  });
}

/** Réponse à la requête de pré-vol OPTIONS. */
export function repondrePreVol(req: Request): Response {
  return new Response("ok", { headers: enTetesCors(req) });
}

/** Message unique renvoyé quand l'appelant n'a pas le droit d'agir. */
export const ACCES_REFUSE = "Accès refusé";

export interface ProfilAppelant {
  id: string;
  ecole_id: string | null;
  role: string;
  nom: string | null;
  prenom: string | null;
}

/**
 * Vérifie que l'appelant a un profil actif, un rôle autorisé et, s'il est rattaché à une école,
 * que l'accès de cette école est autorisé par la fonction SQL ecole_acces_autorise (école activée ET
 * abonnement en cours : essai, période payée ou offerte). Le super_admin n'a pas d'école : seul son profil
 * actif est exigé. Retourne le profil, ou null si l'accès doit être refusé (le détail part dans les logs).
 * Prérequis : migration M2 de l'abonnement appliquée. Sans elle, la fonction SQL est absente, l'appel échoue
 * et l'accès est refusé pour tout le monde sauf le super_admin (refus par défaut).
 */
export async function verifierAppelant(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  userId: string,
  rolesAutorises: string[],
  prefixeLog: string,
): Promise<ProfilAppelant | null> {
  const { data: profil, error: profilError } = await supabaseAdmin
    .from("profils")
    .select("id, ecole_id, role, nom, prenom, actif")
    .eq("id", userId)
    .maybeSingle();

  if (profilError) {
    console.error(`${prefixeLog} Lecture du profil appelant impossible:`, profilError);
    return null;
  }
  if (!profil || !rolesAutorises.includes(profil.role) || profil.actif !== true) {
    console.error(`${prefixeLog} Appelant refusé (profil absent, rôle non autorisé ou compte inactif).`, userId);
    return null;
  }
  if (profil.role === "super_admin") {
    return profil as ProfilAppelant;
  }
  if (!profil.ecole_id) {
    console.error(`${prefixeLog} Appelant sans école.`, userId);
    return null;
  }

  const { data: acces, error: ecoleError } = await supabaseAdmin.rpc("ecole_acces_autorise", {
    p_ecole_id: profil.ecole_id,
  });

  if (ecoleError || acces !== true) {
    console.error(`${prefixeLog} Accès de l'école refusé (introuvable, non active ou abonnement échu).`, profil.ecole_id, ecoleError);
    return null;
  }
  return profil as ProfilAppelant;
}

/** Adresse email : 254 caractères au plus, format nom@domaine.ext sans espace. */
export function emailValide(email: string): boolean {
  if (email.length === 0 || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Vérifie que la classe existe parmi les classes de l'école (table classes_ecole, colonnes ecole_id et nom). */
export async function classeExiste(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  ecoleId: string,
  classe: string,
  prefixeLog: string,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("classes_ecole")
    .select("id")
    .eq("ecole_id", ecoleId)
    .eq("nom", classe)
    .limit(1);
  if (error) {
    console.error(`${prefixeLog} Vérification de la classe impossible:`, error);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** Échappe une valeur avant insertion dans le HTML d'un email. */
export function escapeHtml(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
