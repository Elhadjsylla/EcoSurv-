import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  ACCES_REFUSE,
  classeExiste,
  emailValide,
  escapeHtml,
  origineAutorisee,
  repondre,
  repondrePreVol,
  verifierAppelant,
} from "../_shared/securite.ts";

const LOG = "[invite-staff-member]";

interface InviteStaffRequest {
  nom: string;
  prenom: string;
  email: string;
  telephone?: string;
  role: "enseignant" | "caissier";
  classe_assignee?: string;
}

// Expéditeur : variable d'environnement RESEND_FROM, avec le domaine de test Resend seulement si elle est absente.
const RESEND_FROM = (Deno.env.get("RESEND_FROM") || "").trim() || "EcoSurv <onboarding@resend.dev>";

const MESSAGE_ERREUR_INTERNE = "Erreur interne du serveur. Réessayez plus tard.";

Deno.serve(async (req: Request) => {
  // 1. Gestion pré-vol CORS
  if (req.method === "OPTIONS") {
    return repondrePreVol(req);
  }

  if (req.method !== "POST") {
    return repondre(req, { error: "Méthode non autorisée" }, 405);
  }

  try {
    // 2. Vérification des clés et secrets serveur
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const siteUrl = Deno.env.get("SITE_URL");

    if (!supabaseUrl || !serviceRoleKey || !siteUrl?.trim() || !resendApiKey) {
      console.error(`${LOG} Configuration serveur incomplète (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SITE_URL ou RESEND_API_KEY).`);
      return repondre(req, { error: "Service temporairement indisponible." }, 500);
    }

    // 3. Authentification, rôle, compte actif et école active (seul un DIRECTEUR peut inviter)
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

    // Récupérer le nom de l'école
    const { data: ecoleData } = await supabaseAdmin
      .from("ecoles")
      .select("nom, ville")
      .eq("id", ecoleId)
      .maybeSingle();

    const nomEcole = ecoleData?.nom || "Votre établissement scolaire";
    const directeurNomComplet = `${callerProfile.prenom || ""} ${callerProfile.nom || ""}`.trim() || "La Direction";

    // 4. Lecture et validation du corps de la requête
    let payload: InviteStaffRequest;
    try {
      payload = (await req.json()) as InviteStaffRequest;
    } catch {
      return repondre(req, { error: "Requête invalide." }, 400);
    }
    const { nom, prenom, email, telephone, role, classe_assignee } = payload ?? ({} as InviteStaffRequest);

    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (typeof nom !== "string" || !nom.trim() || typeof prenom !== "string" || !prenom.trim() || !emailValide(cleanEmail)) {
      return repondre(req, { error: "Nom, prénom et email valide sont obligatoires." }, 400);
    }

    if (role !== "enseignant" && role !== "caissier") {
      return repondre(req, { error: "Le rôle doit être 'enseignant' ou 'caissier'." }, 400);
    }

    const cleanNom = nom.trim().toUpperCase();
    const cleanPrenom = prenom.trim();
    const cleanTelephone = typeof telephone === "string" ? telephone.trim() : "";

    // La classe n'a de sens que pour un enseignant ; elle doit exister dans les classes de l'école.
    const cleanClasse = role === "enseignant" && typeof classe_assignee === "string" ? classe_assignee.trim() : "";
    if (cleanClasse && !(await classeExiste(supabaseAdmin, ecoleId, cleanClasse, LOG))) {
      return repondre(req, { error: "Cette classe n'existe pas dans votre établissement." }, 400);
    }

    // 5. Vérifier si un profil existe déjà pour cet email
    const { data: existingProfile, error: existingError } = await supabaseAdmin
      .from("profils")
      .select("id")
      .eq("email", cleanEmail)
      .maybeSingle();

    if (existingError) {
      console.error(`${LOG} Recherche de profil existant impossible:`, existingError);
      return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
    }

    if (existingProfile) {
      return repondre(req, { error: "Cette adresse email ne peut pas être utilisée pour cette invitation. Veuillez vérifier l'adresse saisie." }, 400);
    }

    // 6. Lien de redirection : origine de la requête si elle est autorisée, sinon SITE_URL
    const resolvedOrigin = origineAutorisee(req) || siteUrl.trim().replace(/\/+$/, "");
    const targetRedirectUrl = `${resolvedOrigin}/set-password`;

    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: "invite",
      email: cleanEmail,
      options: {
        redirectTo: targetRedirectUrl,
        data: {
          nom: cleanNom,
          prenom: cleanPrenom,
          role: role,
          ecole_id: ecoleId,
        },
      },
    });

    if (linkError || !linkData?.properties?.action_link || !linkData?.user?.id) {
      console.error(`${LOG} Erreur generateLink:`, linkError);
      return repondre(req, { error: "L'invitation n'a pas pu être créée. Vérifiez l'adresse saisie ou réessayez plus tard." }, 500);
    }

    let actionLink: string = linkData.properties.action_link;
    const newUserId: string = linkData.user.id;
    try {
      const parsedLink = new URL(actionLink);
      parsedLink.searchParams.set("redirect_to", targetRedirectUrl);
      actionLink = parsedLink.toString();
    } catch {
      actionLink = actionLink.replace(/redirect_to=[^&]+/, `redirect_to=${encodeURIComponent(targetRedirectUrl)}`);
    }

    // 7. Enregistrement / mise à jour du profil dans public.profils.
    // actif: true : le compte invité n'a pas de mot de passe tant que le lien d'invitation n'est pas utilisé,
    // donc aucun accès avant. Le navigateur n'a plus à (et ne peut plus) modifier actif lui-même.
    const { error: profileUpsertError } = await supabaseAdmin
      .from("profils")
      .upsert({
        id: newUserId,
        ecole_id: ecoleId,
        role: role,
        nom: cleanNom,
        prenom: cleanPrenom,
        email: cleanEmail,
        telephone: cleanTelephone,
        actif: true,
      });

    if (profileUpsertError) {
      console.error(`${LOG} Erreur upsert profil:`, profileUpsertError);
      return repondre(req, { error: "Erreur lors de l'enregistrement du profil du personnel." }, 500);
    }

    // 8. Si enseignant et classe spécifiée, créer l'affectation dans affectations_enseignants
    if (cleanClasse) {
      const { error: affectationError } = await supabaseAdmin
        .from("affectations_enseignants")
        .upsert(
          {
            ecole_id: ecoleId,
            enseignant_id: newUserId,
            classe: cleanClasse,
          },
          { onConflict: "enseignant_id,classe,annee_scolaire" }
        );

      if (affectationError) {
        console.warn(`${LOG} Note affectation classe:`, affectationError);
      }
    }

    // 9. Envoi de l'email d'invitation avec Resend (le lien n'est jamais renvoyé au navigateur)
    const roleLabel = role === "enseignant" ? "Enseignant(e)" : "Caissier(ère)";
    const subject = `Invitation à rejoindre l'espace ${roleLabel} : ${nomEcole}`;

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
          .info-box { background: #0f172a; border-radius: 14px; border: 1px solid #334155; padding: 18px 20px; margin-bottom: 28px; }
          .info-row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px; }
          .info-row:last-child { margin-bottom: 0; }
          .info-label { color: #64748b; font-weight: 500; }
          .info-value { color: #f1f5f9; font-weight: 700; text-align: right; }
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
          </div>
          <div class="content">
            <div class="greeting">Bonjour ${escapeHtml(cleanPrenom)} ${escapeHtml(cleanNom)},</div>
            <p class="message">
              ${escapeHtml(directeurNomComplet)} vous invite à rejoindre l'espace professionnel de <strong>${escapeHtml(nomEcole)}</strong> sur EcoSurv en tant que <strong>${escapeHtml(roleLabel)}</strong>.
            </p>
            <div class="info-box">
              <div class="info-row">
                <span class="info-label">Établissement :</span>
                <span class="info-value">${escapeHtml(nomEcole)}</span>
              </div>
              <div class="info-row">
                <span class="info-label">Rôle attribué :</span>
                <span class="info-value">${escapeHtml(roleLabel)}</span>
              </div>
              ${cleanClasse ? `
              <div class="info-row">
                <span class="info-label">Classe assignée :</span>
                <span class="info-value">${escapeHtml(cleanClasse)}</span>
              </div>` : ''}
              <div class="info-row">
                <span class="info-label">Identifiant de connexion :</span>
                <span class="info-value">${escapeHtml(cleanEmail)}</span>
              </div>
            </div>
            <div class="cta-wrap">
              <a href="${escapeHtml(actionLink)}" class="cta-btn">Activer mon compte & Définir mon mot de passe</a>
            </div>
            <p class="notice">
              Ce lien d'invitation est sécurisé, personnel et à usage unique. Il expirera automatiquement après son utilisation.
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
        to: [cleanEmail],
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
        {
          success: false,
          memberId: newUserId,
          error: "Le compte a été créé, mais l'email d'invitation n'a pas pu être envoyé. Réessayez plus tard.",
        },
        200,
      );
    }

    return repondre(
      req,
      {
        success: true,
        memberId: newUserId,
        email: cleanEmail,
        message: `Invitation envoyée avec succès à ${cleanPrenom} ${cleanNom}.`,
      },
      200,
    );
  } catch (err) {
    console.error(`${LOG} Erreur inattendue:`, err);
    return repondre(req, { error: MESSAGE_ERREUR_INTERNE }, 500);
  }
});
