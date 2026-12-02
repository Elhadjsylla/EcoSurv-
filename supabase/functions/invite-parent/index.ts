import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  ACCES_REFUSE,
  emailValide,
  escapeHtml,
  origineAutorisee,
  repondre,
  repondrePreVol,
  verifierAppelant,
} from "../_shared/securite.ts";

const LOG = "[invite-parent]";

/** Valeurs permises pour le lien de parenté (identiques au type LienParente de l'interface). */
const LIENS_PARENTE = ["pere", "mere", "tuteur", "autre"] as const;
type LienParente = (typeof LIENS_PARENTE)[number];

interface InviteParentRequest {
  eleve_id: string;
  nom_tuteur: string;
  prenom_tuteur?: string;
  email_tuteur: string;
  telephone_tuteur?: string;
  lien_parente?: LienParente;
}

// Expéditeur : variable d'environnement RESEND_FROM, avec le domaine de test Resend seulement si elle est absente.
const RESEND_FROM = (Deno.env.get("RESEND_FROM") || "").trim() || "EcoSurv <onboarding@resend.dev>";

const MESSAGE_ERREUR_INTERNE = "Erreur interne du serveur. Réessayez plus tard.";
const MESSAGE_ADRESSE_REFUSEE =
  "Cette adresse email ne peut pas être utilisée pour cette invitation. Veuillez vérifier l'adresse saisie ou utiliser une autre adresse.";

Deno.serve(async (req: Request) => {
  // 1. Gestion pré-vol CORS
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

    // 2. Authentification, rôle, compte actif et école active de l'appelant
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

    // 3. Déduction stricte de l'école côté serveur
    const callerProfile = await verifierAppelant(supabaseAdmin, callerUser.id, ["directeur", "super_admin"], LOG);
    if (!callerProfile) {
      return repondre(req, { error: ACCES_REFUSE }, 403);
    }

    // 4. Lecture et validation du payload
    let payload: InviteParentRequest;
    try {
      payload = (await req.json()) as InviteParentRequest;
    } catch {
      return repondre(req, { error: "Requête invalide." }, 400);
    }
    const { eleve_id, nom_tuteur, prenom_tuteur, email_tuteur, telephone_tuteur, lien_parente } =
      payload ?? ({} as InviteParentRequest);

    const cleanEmail = typeof email_tuteur === "string" ? email_tuteur.trim().toLowerCase() : "";

    if (typeof eleve_id !== "string" || !eleve_id || typeof nom_tuteur !== "string" || !nom_tuteur.trim() || !cleanEmail) {
      return repondre(req, { error: "L'identifiant de l'élève, le nom du tuteur et son email sont obligatoires." }, 400);
    }

    if (!emailValide(cleanEmail)) {
      return repondre(req, { error: "L'adresse email du tuteur n'est pas valide." }, 400);
    }

    if (lien_parente !== undefined && lien_parente !== null && !LIENS_PARENTE.includes(lien_parente)) {
      return repondre(req, { error: "Lien de parenté non valide." }, 400);
    }

    const cleanNom = nom_tuteur.trim().toUpperCase();
    const cleanPrenom = typeof prenom_tuteur === "string" ? prenom_tuteur.trim() : "";
    const cleanPhone = typeof telephone_tuteur === "string" ? telephone_tuteur.trim() : "";
    const validLien: LienParente = lien_parente || "tuteur";

    // 5. Vérifier que l'élève appartient bien à l'école du directeur (même réponse s'il n'existe pas)
    const { data: eleveData, error: eleveError } = await supabaseAdmin
      .from("eleves")
      .select("id, ecole_id, nom, prenom, classe, matricule")
      .eq("id", eleve_id)
      .maybeSingle();

    if (eleveError) {
      console.error(`${LOG} Lecture de l'élève impossible:`, eleveError);
      return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
    }

    if (!eleveData || (callerProfile.ecole_id && eleveData.ecole_id !== callerProfile.ecole_id)) {
      return repondre(req, { error: "Élève introuvable." }, 404);
    }

    const targetEcoleId = callerProfile.ecole_id || eleveData.ecole_id;

    // 6. Récupérer le nom de l'école
    const { data: ecoleData } = await supabaseAdmin
      .from("ecoles")
      .select("nom")
      .eq("id", targetEcoleId)
      .maybeSingle();

    const nomEcole = ecoleData?.nom || "Votre établissement scolaire";

    // Lien de redirection : origine de la requête si elle est autorisée, sinon SITE_URL
    const resolvedOrigin = origineAutorisee(req) || siteUrl.trim().replace(/\/+$/, "");
    const targetRedirectUrl = `${resolvedOrigin}/set-password`;

    // 7. Vérifier si un profil existe déjà avec cet email
    const { data: existingProfile, error: existingError } = await supabaseAdmin
      .from("profils")
      .select("id, ecole_id, role, nom, prenom, actif")
      .eq("email", cleanEmail)
      .maybeSingle();

    if (existingError) {
      console.error(`${LOG} Recherche de profil existant impossible:`, existingError);
      return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
    }

    // Garde-fou rôle : si l'email appartient déjà à un membre du personnel
    if (existingProfile && existingProfile.role !== "parent") {
      return repondre(req, { error: MESSAGE_ADRESSE_REFUSEE }, 400);
    }

    // Garde-fou multi-école : si l'email appartient à un parent d'une AUTRE école (ecole_id différent)
    if (existingProfile && existingProfile.ecole_id && existingProfile.ecole_id !== targetEcoleId) {
      return repondre(req, { error: MESSAGE_ADRESSE_REFUSEE }, 409);
    }

    // 8. Cas PARENT EXISTANT (même école) : Rattachement de l'enfant sans upsert de profil ni génération de lien
    if (existingProfile) {
      const { data: existingLink, error: existingLinkError } = await supabaseAdmin
        .from("parents_eleves")
        .select("id")
        .eq("parent_id", existingProfile.id)
        .eq("eleve_id", eleve_id)
        .maybeSingle();

      if (existingLinkError) {
        console.error(`${LOG} Recherche de liaison existante impossible:`, existingLinkError);
        return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
      }

      if (existingLink) {
        return repondre(
          req,
          {
            success: true,
            isExistingParent: true,
            alreadyLinked: true,
            message: "Cet élève est déjà relié à ce compte parent.",
          },
          200,
        );
      }

      // Cas FRATRIE / NOUVEL ENFANT pour un parent existant (SANS upsert sur profils !)
      const { error: linkErr } = await supabaseAdmin
        .from("parents_eleves")
        .upsert(
          {
            ecole_id: targetEcoleId,
            parent_id: existingProfile.id,
            eleve_id: eleve_id,
            lien: validLien,
            principal: true,
          },
          { onConflict: "parent_id,eleve_id" }
        );

      if (linkErr) {
        console.error(`${LOG} Erreur création liaison fratrie:`, linkErr);
        return repondre(req, { error: "L'élève n'a pas pu être relié au compte parent. Réessayez plus tard." }, 500);
      }

      // Si Resend est configuré, on envoie un email d'information de rattachement (SANS lien magique ni token !)
      if (resendApiKey) {
        const subject = `Nouvel enfant rattaché à votre compte EcoSurv : ${eleveData.prenom} ${eleveData.nom}`;
        const loginUrl = `${resolvedOrigin}/login`;
        const siblingHtml = `
          <!DOCTYPE html>
          <html lang="fr">
          <head>
            <meta charset="utf-8">
            <title>${escapeHtml(subject)}</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0f172a; margin: 0; padding: 24px; color: #f8fafc; }
              .container { max-width: 560px; margin: 0 auto; background: #1e293b; border-radius: 20px; border: 1px solid #334155; overflow: hidden; }
              .header { background: #7c3aed; padding: 32px 24px; text-align: center; }
              .header h1 { margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; }
              .content { padding: 32px 28px; }
              .message { font-size: 14px; line-height: 1.6; color: #94a3b8; }
              .card { background: #0f172a; border-radius: 12px; padding: 16px; border: 1px solid #334155; margin: 20px 0; }
              .cta-wrap { text-align: center; margin: 28px 0; }
              .cta-btn { display: inline-block; background: #7c3aed; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-weight: 700; font-size: 14px; }
              .footer { text-align: center; padding: 20px; font-size: 11px; color: #475569; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h1>EcoSurv Espace Famille</h1>
              </div>
              <div class="content">
                <p class="message">Bonjour ${escapeHtml(existingProfile.prenom || "")} ${escapeHtml(existingProfile.nom || "")},</p>
                <p class="message">
                  L'établissement <strong>${escapeHtml(nomEcole)}</strong> a rattaché un nouvel élève à votre compte Famille existant :
                </p>
                <div class="card">
                  <div style="font-weight: 800; font-size: 16px; color: #ffffff;">${escapeHtml(eleveData.prenom)} ${escapeHtml(eleveData.nom)}</div>
                  <div style="font-size: 12px; color: #a78bfa; margin-top: 4px;">Classe : ${escapeHtml(eleveData.classe || "")} • Matr. #${escapeHtml(eleveData.matricule || "")}</div>
                </div>
                <p class="message">
                  Vous pouvez dès à présent consulter son dossier, ses notes et sa situation financière directement dans votre Espace Famille avec vos identifiants habituels.
                </p>
                <div class="cta-wrap">
                  <a href="${escapeHtml(loginUrl)}" class="cta-btn">Accéder à mon Espace Famille</a>
                </div>
              </div>
              <div class="footer">
                EcoSurv • Système de Gestion Scolaire
              </div>
            </div>
          </body>
          </html>
        `;

        try {
          const siblingRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: RESEND_FROM,
              to: [cleanEmail],
              subject: subject,
              html: siblingHtml,
            }),
          });
          if (!siblingRes.ok) {
            console.warn(`${LOG} Email fratrie non envoyé:`, siblingRes.status);
          }
        } catch (resendErr) {
          console.warn(`${LOG} Note envoi email fratrie:`, resendErr);
        }
      }

      return repondre(
        req,
        {
          success: true,
          isExistingParent: true,
          message: "Compte parent existant, enfant rattaché.",
        },
        200,
      );
    }

    // =========================================================================
    // CAS NOUVEAU PARENT : CRÉATION DE COMPTE + LIAISON + INVITATION
    // Le lien d'invitation part uniquement par email ; il n'est jamais renvoyé au navigateur.
    // =========================================================================

    // Tentative unique : Générer un lien d'invitation (crée l'utilisateur dans auth.users de façon native)
    const { data: inviteLinkData, error: inviteLinkError } = await supabaseAdmin.auth.admin.generateLink({
      type: "invite",
      email: cleanEmail,
      options: {
        redirectTo: targetRedirectUrl,
        data: {
          role: "parent",
          nom: cleanNom,
          prenom: cleanPrenom,
          telephone: cleanPhone,
          ecole_id: targetEcoleId,
        },
      },
    });

    // Si generateLink('invite') échoue, l'utilisateur existe déjà dans auth.users ou l'adresse est refusée.
    // Refus neutre, aucun repli recovery ou magiclink, aucun lien généré.
    if (inviteLinkError || !inviteLinkData?.user) {
      console.warn(`${LOG} Échec generateLink type 'invite':`, inviteLinkError);
      return repondre(req, { error: MESSAGE_ADRESSE_REFUSEE }, 409);
    }

    const parentUserId: string = inviteLinkData.user.id;
    let actionLink: string | null = inviteLinkData.properties?.action_link || null;
    // Garantir que le paramètre redirect_to dans le lien d'action pointe strictement vers targetRedirectUrl
    if (actionLink) {
      try {
        const parsedLink = new URL(actionLink);
        parsedLink.searchParams.set("redirect_to", targetRedirectUrl);
        actionLink = parsedLink.toString();
      } catch {
        // En cas d'URL non standard, remplacement direct du paramètre
        actionLink = actionLink.replace(/redirect_to=[^&]+/, `redirect_to=${encodeURIComponent(targetRedirectUrl)}`);
      }
    }

    // Enregistrement ou mise à jour du profil dans public.profils
    const { error: profileError } = await supabaseAdmin
      .from("profils")
      .upsert(
        {
          id: parentUserId,
          ecole_id: targetEcoleId,
          role: "parent",
          nom: cleanNom,
          prenom: cleanPrenom,
          telephone: cleanPhone,
          email: cleanEmail,
          actif: true,
        },
        { onConflict: "id" }
      );

    if (profileError) {
      console.error(`${LOG} Erreur upsert profil parent:`, profileError);
      return repondre(req, { error: "Le profil du tuteur n'a pas pu être enregistré. Réessayez plus tard." }, 500);
    }

    // Création de la liaison dans public.parents_eleves
    const { error: linkError } = await supabaseAdmin
      .from("parents_eleves")
      .upsert(
        {
          ecole_id: targetEcoleId,
          parent_id: parentUserId,
          eleve_id: eleve_id,
          lien: validLien,
          principal: true,
        },
        { onConflict: "parent_id,eleve_id" }
      );

    if (linkError) {
      console.error(`${LOG} Erreur parents_eleves:`, linkError);
      return repondre(req, { error: "L'élève n'a pas pu être relié au compte du tuteur. Réessayez plus tard." }, 500);
    }

    // Envoi de l'email via Resend
    let emailSent = false;

    if (resendApiKey && actionLink) {
      const subject = `Activation de votre Espace Famille EcoSurv : ${nomEcole}`;
      const welcomeHtml = `
        <!DOCTYPE html>
        <html lang="fr">
        <head>
          <meta charset="utf-8">
          <title>${escapeHtml(subject)}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0f172a; margin: 0; padding: 24px; color: #f8fafc; }
            .container { max-width: 560px; margin: 0 auto; background: #1e293b; border-radius: 20px; border: 1px solid #334155; overflow: hidden; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5); }
            .header { background: #7c3aed; padding: 32px 24px; text-align: center; }
            .header h1 { margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; }
            .header p { margin: 8px 0 0 0; font-size: 13px; color: #ddd6fe; }
            .content { padding: 32px 28px; }
            .greeting { font-size: 16px; font-weight: 700; color: #ffffff; margin-bottom: 12px; }
            .message { font-size: 14px; line-height: 1.6; color: #94a3b8; margin-bottom: 20px; }
            .card { background: #0f172a; border-radius: 12px; padding: 16px; border: 1px solid #334155; margin: 20px 0; }
            .cta-wrap { text-align: center; margin: 30px 0; }
            .cta-btn { display: inline-block; background: #7c3aed; color: #ffffff !important; text-decoration: none; padding: 14px 32px; border-radius: 12px; font-weight: 700; font-size: 14px; }
            .notice { font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 24px; text-align: center; border-top: 1px solid #334155; padding-top: 20px; }
            .footer { text-align: center; padding: 20px; font-size: 11px; color: #475569; background: #0f172a; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>EcoSurv Mauritanie</h1>
              <p>Portail Famille & Scolarité</p>
            </div>
            <div class="content">
              <div class="greeting">Bonjour ${escapeHtml(cleanPrenom)} ${escapeHtml(cleanNom)},</div>
              <p class="message">
                La direction de l'établissement <strong>${escapeHtml(nomEcole)}</strong> a créé votre accès tuteur légal sur la plateforme EcoSurv suite à l'inscription de :
              </p>
              <div class="card">
                <div style="font-weight: 800; font-size: 16px; color: #ffffff;">${escapeHtml(eleveData.prenom)} ${escapeHtml(eleveData.nom)}</div>
                <div style="font-size: 12px; color: #a78bfa; margin-top: 4px;">Classe : ${escapeHtml(eleveData.classe)}</div>
              </div>
              <p class="message">
                Votre Espace Famille vous permet de suivre l'assiduité, les notes, les quittances de paiement et le calendrier des échéances de scolarité en temps réel.
              </p>
              <div class="cta-wrap">
                <a href="${escapeHtml(actionLink)}" class="cta-btn">Activer mon Espace Famille</a>
              </div>
              <p class="notice">
                Ce lien sécurisé est personnel, temporaire et à usage unique.
              </p>
            </div>
            <div class="footer">
              EcoSurv
            </div>
          </div>
        </body>
        </html>
      `;

      try {
        const resendRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: RESEND_FROM,
            to: [cleanEmail],
            subject: subject,
            html: welcomeHtml,
          }),
        });

        if (resendRes.ok) {
          emailSent = true;
        } else {
          let resendDetail: unknown = null;
          try {
            resendDetail = await resendRes.json();
          } catch {
            // corps non JSON
          }
          console.error(`${LOG} Erreur Resend:`, resendRes.status, resendDetail);
        }
      } catch (err) {
        console.error(`${LOG} Erreur réseau Resend:`, err);
      }
    } else {
      console.error(`${LOG} Email d'invitation non envoyé : RESEND_API_KEY absente ou lien d'invitation manquant.`);
    }

    return repondre(
      req,
      {
        success: true,
        isNewParent: true,
        emailSent: emailSent,
        message: emailSent
          ? `Compte tuteur créé et rattaché avec succès à ${eleveData.prenom} ${eleveData.nom}.`
          : `Compte tuteur créé et rattaché à ${eleveData.prenom} ${eleveData.nom}, mais l'email d'invitation n'a pas pu être envoyé.`,
      },
      200,
    );
  } catch (err) {
    console.error(`${LOG} Erreur inattendue:`, err);
    return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
  }
});
