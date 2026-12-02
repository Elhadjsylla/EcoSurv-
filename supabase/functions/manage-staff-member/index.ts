import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  ACCES_REFUSE,
  classeExiste,
  escapeHtml,
  origineAutorisee,
  repondre,
  repondrePreVol,
  verifierAppelant,
} from "../_shared/securite.ts";

const LOG = "[manage-staff-member]";

interface ManageStaffRequest {
  action: "reset_password" | "update_member" | "toggle_active";
  member_id: string;
  nom?: string;
  prenom?: string;
  telephone?: string;
  role?: "enseignant" | "caissier";
  classe_assignee?: string;
  actif?: boolean;
}

// Expéditeur : variable d'environnement RESEND_FROM, avec le domaine de test Resend seulement si elle est absente.
const RESEND_FROM = (Deno.env.get("RESEND_FROM") || "").trim() || "EcoSurv <onboarding@resend.dev>";

const MESSAGE_ERREUR_INTERNE = "Erreur interne du serveur. Réessayez plus tard.";

/** Blocage d'un compte désactivé : environ 100 ans. 'none' lève le blocage. */
const DUREE_BLOCAGE = "876000h";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return repondrePreVol(req);
  }

  if (req.method !== "POST") {
    return repondre(req, { error: "Méthode non autorisée" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const siteUrl = Deno.env.get("SITE_URL");

    if (!supabaseUrl || !serviceRoleKey || !siteUrl?.trim()) {
      console.error(`${LOG} Configuration serveur incomplète (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ou SITE_URL).`);
      return repondre(req, { error: "Service temporairement indisponible." }, 500);
    }

    // 1. Authentification, rôle, compte actif et école active de l'appelant
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return repondre(req, { error: "Session non fournie. Veuillez vous reconnecter." }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const { data: { user: callerUser }, error: userError } = await supabaseAdmin.auth.getUser(token);

    if (userError || !callerUser) {
      return repondre(req, { error: "Session expirée ou non autorisée." }, 401);
    }

    const callerProfile = await verifierAppelant(supabaseAdmin, callerUser.id, ["directeur"], LOG);
    if (!callerProfile || !callerProfile.ecole_id) {
      return repondre(req, { error: ACCES_REFUSE }, 403);
    }
    const ecoleId = callerProfile.ecole_id;

    // 2. Lecture et validation du corps de la requête
    let payload: ManageStaffRequest;
    try {
      payload = (await req.json()) as ManageStaffRequest;
    } catch {
      return repondre(req, { error: "Requête invalide." }, 400);
    }
    const { action, member_id } = payload ?? ({} as ManageStaffRequest);

    if (!action || typeof member_id !== "string" || !member_id) {
      return repondre(req, { error: "Action et identifiant du membre obligatoires." }, 400);
    }

    // 3. Le membre ciblé doit appartenir STRICTEMENT à la même école (même réponse s'il n'existe pas)
    const { data: targetProfile, error: targetError } = await supabaseAdmin
      .from("profils")
      .select("id, ecole_id, role, nom, prenom, email, telephone, actif")
      .eq("id", member_id)
      .maybeSingle();

    if (targetError) {
      console.error(`${LOG} Lecture du membre ciblé impossible:`, targetError);
      return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
    }

    if (!targetProfile || targetProfile.ecole_id !== ecoleId) {
      return repondre(req, { error: "Membre du personnel introuvable." }, 404);
    }

    // Restriction stricte de rôle cible : seuls les enseignants et les caissiers sont gérés ici
    if (targetProfile.role !== "enseignant" && targetProfile.role !== "caissier") {
      return repondre(req, { error: ACCES_REFUSE }, 403);
    }

    // =========================================================================
    // ACTION A : RÉINITIALISATION DU MOT DE PASSE
    // =========================================================================
    if (action === "reset_password") {
      if (!resendApiKey) {
        console.error(`${LOG} RESEND_API_KEY non configurée.`);
        return repondre(req, { error: "Service temporairement indisponible." }, 500);
      }

      if (!targetProfile.email) {
        return repondre(req, { error: "Ce membre n'a pas d'adresse email enregistrée." }, 400);
      }

      // Lien de redirection : origine de la requête si elle est autorisée, sinon SITE_URL
      const resolvedOrigin = origineAutorisee(req) || siteUrl.trim().replace(/\/+$/, "");
      const targetRedirectUrl = `${resolvedOrigin}/set-password`;

      // Générer le lien de récupération sécurisé (envoyé uniquement par email, jamais au navigateur)
      const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
        type: "recovery",
        email: targetProfile.email,
        options: {
          redirectTo: targetRedirectUrl,
        },
      });

      if (linkError || !linkData?.properties?.action_link) {
        console.error(`${LOG} Erreur generateLink recovery:`, linkError);
        return repondre(req, { error: "Le lien de réinitialisation n'a pas pu être créé. Réessayez plus tard." }, 500);
      }

      let actionLink: string = linkData.properties.action_link;
      try {
        const parsedLink = new URL(actionLink);
        parsedLink.searchParams.set("redirect_to", targetRedirectUrl);
        actionLink = parsedLink.toString();
      } catch {
        actionLink = actionLink.replace(/redirect_to=[^&]+/, `redirect_to=${encodeURIComponent(targetRedirectUrl)}`);
      }

      // Récupérer le nom de l'école
      const { data: ecoleData } = await supabaseAdmin
        .from("ecoles")
        .select("nom")
        .eq("id", ecoleId)
        .maybeSingle();

      const nomEcole = ecoleData?.nom || "Votre établissement scolaire";
      const subject = `Réinitialisation de votre mot de passe EcoSurv : ${nomEcole}`;

      const htmlContent = `
        <!DOCTYPE html>
        <html lang="fr">
        <head>
          <meta charset="utf-8">
          <title>${escapeHtml(subject)}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0f172a; margin: 0; padding: 24px; color: #f8fafc; }
            .container { max-width: 560px; margin: 0 auto; background: #1e293b; border-radius: 20px; border: 1px solid #334155; overflow: hidden; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5); }
            .header { background: #1d4ed8; padding: 32px 24px; text-align: center; }
            .header h1 { margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px; }
            .header p { margin: 8px 0 0 0; font-size: 13px; color: #bfdbfe; font-weight: 500; }
            .content { padding: 32px 28px; }
            .greeting { font-size: 16px; font-weight: 700; color: #ffffff; margin-bottom: 12px; }
            .message { font-size: 14px; line-height: 1.6; color: #94a3b8; margin-bottom: 24px; }
            .cta-wrap { text-align: center; margin: 32px 0; }
            .cta-btn { display: inline-block; background: #2563eb; color: #ffffff !important; text-decoration: none; padding: 14px 32px; border-radius: 12px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.3); }
            .notice { font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 24px; text-align: center; border-top: 1px solid #334155; padding-top: 20px; }
            .footer { text-align: center; padding: 20px 24px; font-size: 11px; color: #475569; background: #0f172a; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>EcoSurv Mauritanie</h1>
              <p>Sécurité & Gestion des Accès</p>
            </div>
            <div class="content">
              <div class="greeting">Bonjour ${escapeHtml(targetProfile.prenom)} ${escapeHtml(targetProfile.nom)},</div>
              <p class="message">
                La direction de <strong>${escapeHtml(nomEcole)}</strong> a initié une demande de réinitialisation de votre mot de passe pour votre compte EcoSurv.
              </p>
              <div class="cta-wrap">
                <a href="${escapeHtml(actionLink)}" class="cta-btn">Définir un nouveau mot de passe</a>
              </div>
              <p class="notice">
                Ce lien sécurisé est personnel, temporaire et à usage unique. Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.
              </p>
            </div>
            <div class="footer">
              EcoSurv
            </div>
          </div>
        </body>
        </html>
      `;

      const resendResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: RESEND_FROM,
          to: [targetProfile.email],
          subject: subject,
          html: htmlContent,
        }),
      });

      if (!resendResponse.ok) {
        let resendDetail: unknown = null;
        try {
          resendDetail = await resendResponse.json();
        } catch {
          // corps non JSON
        }
        console.error(`${LOG} Erreur Resend API:`, resendResponse.status, resendDetail);
        return repondre(
          req,
          { success: false, error: "L'email de réinitialisation n'a pas pu être envoyé. Réessayez plus tard." },
          200,
        );
      }

      return repondre(
        req,
        { success: true, message: `Lien de réinitialisation envoyé avec succès à ${targetProfile.email}.` },
        200,
      );
    }

    // =========================================================================
    // ACTION B : MODIFIER LES ACCÈS, INFOS & RÔLE
    // =========================================================================
    if (action === "update_member") {
      const { nom, prenom, telephone, role, classe_assignee } = payload;

      const updateData: Record<string, string> = {};
      if (typeof nom === "string" && nom.trim()) updateData.nom = nom.trim().toUpperCase();
      if (typeof prenom === "string" && prenom.trim()) updateData.prenom = prenom.trim();
      if (typeof telephone === "string") updateData.telephone = telephone.trim();

      if (role !== undefined && role !== null) {
        if (role !== "enseignant" && role !== "caissier") {
          return repondre(req, { error: "Rôle non valide. Seuls les rôles Enseignant et Caissier peuvent être assignés." }, 400);
        }
        updateData.role = role;
      }

      const effectiveRole = role || targetProfile.role;
      const cleanClasse = effectiveRole === "enseignant" && typeof classe_assignee === "string" ? classe_assignee.trim() : "";

      // La classe doit exister dans les classes de l'école, vérifiée AVANT toute écriture
      if (cleanClasse && !(await classeExiste(supabaseAdmin, ecoleId, cleanClasse, LOG))) {
        return repondre(req, { error: "Cette classe n'existe pas dans votre établissement." }, 400);
      }

      if (Object.keys(updateData).length > 0) {
        const { error: updateError } = await supabaseAdmin
          .from("profils")
          .update(updateData)
          .eq("id", member_id)
          .eq("ecole_id", ecoleId);

        if (updateError) {
          console.error(`${LOG} Erreur update profil:`, updateError);
          return repondre(req, { error: "La mise à jour du profil n'a pas pu être enregistrée." }, 500);
        }
      }

      // Gestion de l'affectation de classe
      if (effectiveRole === "enseignant") {
        if (cleanClasse) {
          const { error: deleteError } = await supabaseAdmin
            .from("affectations_enseignants")
            .delete()
            .eq("enseignant_id", member_id)
            .eq("ecole_id", ecoleId);
          if (deleteError) {
            console.error(`${LOG} Erreur suppression affectations:`, deleteError);
            return repondre(req, { error: "L'affectation de classe n'a pas pu être enregistrée." }, 500);
          }

          const { error: insertError } = await supabaseAdmin
            .from("affectations_enseignants")
            .insert({
              ecole_id: ecoleId,
              enseignant_id: member_id,
              classe: cleanClasse,
            });
          if (insertError) {
            console.error(`${LOG} Erreur insertion affectation:`, insertError);
            return repondre(req, { error: "L'affectation de classe n'a pas pu être enregistrée." }, 500);
          }
        }
      } else {
        // Si le rôle n'est plus enseignant, retirer les affectations
        const { error: deleteError } = await supabaseAdmin
          .from("affectations_enseignants")
          .delete()
          .eq("enseignant_id", member_id)
          .eq("ecole_id", ecoleId);
        if (deleteError) {
          console.error(`${LOG} Erreur suppression affectations:`, deleteError);
          return repondre(req, { error: "L'affectation de classe n'a pas pu être retirée." }, 500);
        }
      }

      return repondre(
        req,
        {
          success: true,
          message: `Profil de ${updateData.prenom || targetProfile.prenom} ${updateData.nom || targetProfile.nom} mis à jour avec succès.`,
        },
        200,
      );
    }

    // =========================================================================
    // ACTION C : DÉSACTIVER / RÉACTIVER LE COMPTE
    // Désactivation : le compte est bloqué dans Supabase Auth (ban_duration). Un compte bloqué ne peut
    // plus se connecter ni rafraîchir sa session. Réactivation : le blocage est levé ('none').
    // Le blocage est posé AVANT la mise à jour du profil : s'il échoue, le profil n'est pas modifié.
    // =========================================================================
    if (action === "toggle_active") {
      // Garde-fou absolu : le directeur ne peut pas désactiver son propre compte
      if (member_id === callerUser.id) {
        return repondre(req, { error: "Vous ne pouvez pas désactiver votre propre compte administrateur." }, 400);
      }

      const targetNewActif = payload.actif !== undefined ? Boolean(payload.actif) : !targetProfile.actif;

      // 1. Bloquer ou débloquer le compte d'authentification
      const { error: banError } = await supabaseAdmin.auth.admin.updateUserById(member_id, {
        ban_duration: targetNewActif ? "none" : DUREE_BLOCAGE,
      });

      if (banError) {
        console.error(`${LOG} Erreur ${targetNewActif ? "déblocage" : "blocage"} du compte:`, member_id, banError);
        return repondre(req, { error: "Le changement de statut n'a pas pu être effectué. Réessayez plus tard." }, 500);
      }

      // 2. Mettre à jour la colonne actif en base ; la ligne modifiée est relue pour confirmer
      const { data: updatedRows, error: toggleError } = await supabaseAdmin
        .from("profils")
        .update({ actif: targetNewActif })
        .eq("id", member_id)
        .eq("ecole_id", ecoleId)
        .select("id");

      if (toggleError || !Array.isArray(updatedRows) || updatedRows.length !== 1) {
        console.error(`${LOG} Erreur mise à jour de actif:`, member_id, toggleError);

        // Retour à l'état d'origine du compte d'authentification, pour rester cohérent avec le profil
        const { error: revertError } = await supabaseAdmin.auth.admin.updateUserById(member_id, {
          ban_duration: targetProfile.actif ? "none" : DUREE_BLOCAGE,
        });
        if (revertError) {
          console.error(`${LOG} Retour arrière du blocage impossible, compte à vérifier à la main:`, member_id, revertError);
        }
        return repondre(req, { error: "Le changement de statut n'a pas pu être effectué. Réessayez plus tard." }, 500);
      }

      const actionLabel = targetNewActif ? "réactivé" : "désactivé";

      return repondre(
        req,
        {
          success: true,
          actif: targetNewActif,
          message: `Le compte de ${targetProfile.prenom} ${targetProfile.nom} a été ${actionLabel} avec succès.`,
        },
        200,
      );
    }

    return repondre(req, { error: "Action non reconnue." }, 400);
  } catch (err) {
    console.error(`${LOG} Erreur inattendue:`, err);
    return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
  }
});
