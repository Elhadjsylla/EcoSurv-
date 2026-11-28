import React, { useState, useRef } from 'react';
import { motion, type Variants } from 'framer-motion';
import {
  Building2,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  MapPin,
  Users,
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Check,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore, UserProfile, EcoleInfo } from '../store/useAuthStore';
import { useEcoleStore } from '../store/useEcoleStore';
import { useNavigationStore } from '../store/useNavigationStore';
import { Select } from '../components/ui/Select';
import { LanguageSelector } from '../components/ui/LanguageSelector';
import { Logo } from '../components/ui/Logo';
import { AuthAside, AUTH_SMOOTH_EASE, useAuthPanelVariants } from '../components/auth/AuthAside';
import { requestActivationCode, setInitialSendError } from '../lib/email/sendActivationEmail';
import { LegalLinks } from '../components/legal/LegalLinks';
import { CGU_VERSION } from '../content/legalPages';
import { normalizeMauritanianPhone, PHONE_INVALID_MESSAGE } from '../lib/phone';
import { PhoneField } from '../components/ui/PhoneField';
import { PASSWORD_HINT, passwordConfirmError, passwordError } from '../lib/passwordRules';
import type { UserRole } from '../components/ui/Header';

interface RegisterPageProps {
  onReturnToLanding?: () => void;
  onNavigateToLogin?: () => void;
}

const SMOOTH_EASE = AUTH_SMOOTH_EASE;

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]';

// Les trois sections du formulaire, reprises dans le panneau de gauche.
// `required` = nombre de champs obligatoires de la section (effectif : optionnel).
const REGISTER_STEPS = [
  { id: 1, title: "Informations sur l'école", icon: Building2, required: 2 },
  { id: 2, title: "Responsable de l'établissement", icon: User, required: 4 },
  { id: 3, title: 'Sécurité du compte Directeur', icon: Lock, required: 2 },
] as const;


export const RegisterPage: React.FC<RegisterPageProps> = ({
  onReturnToLanding,
  onNavigateToLogin,
}) => {
  const [nomEcole, setNomEcole] = useState('');
  const [ville, setVille] = useState('');
  const [nomResponsable, setNomResponsable] = useState('');
  const [prenomResponsable, setPrenomResponsable] = useState('');
  const [email, setEmail] = useState('');
  const [telephone, setTelephone] = useState('');
  const [telephoneError, setTelephoneError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [effectifApprox, setEffectifApprox] = useState('');
  const [cguAccepted, setCguAccepted] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const passwordRef = useRef<HTMLInputElement>(null);

  // Avancement : champs obligatoires remplis par section, section en cours (focus)
  const [activeStep, setActiveStep] = useState<number>(1);
  const filledByStep = [
    [nomEcole, ville].filter((v) => v.trim()).length,
    [prenomResponsable, nomResponsable, email, telephone].filter((v) => v.trim()).length,
    [password, passwordConfirm].filter((v) => v).length,
  ];
  const progress =
    REGISTER_STEPS.reduce((sum, step, i) => sum + filledByStep[i] / step.required, 0) /
    REGISTER_STEPS.length;

  // Entrée animée : panneau de gauche (éléments depuis la gauche), formulaire (depuis le bas).
  // En mouvement réduit : simple fondu.
  const { shouldReduceMotion, panelItemVariants } = useAuthPanelVariants();
  const formVariants: Variants = {
    hidden: {},
    visible: { transition: { delayChildren: 0.2, staggerChildren: 0.09 } },
  };
  const formItemVariants: Variants = shouldReduceMotion
    ? { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { duration: 0.3 } } }
    : {
        hidden: { opacity: 0, y: 18 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: SMOOTH_EASE } },
      };

  const handleReturn = () => {
    if (onReturnToLanding) {
      onReturnToLanding();
    } else {
      useNavigationStore.getState().setViewMode('landing');
    }
  };

  const handleGoToLogin = () => {
    if (onNavigateToLogin) {
      onNavigateToLogin();
    } else {
      useNavigationStore.getState().navigateToLogin();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!cguAccepted) {
      setError('Cochez cette case pour continuer');
      return;
    }

    // Validation des champs obligatoires
    if (!nomEcole.trim()) {
      setError("Veuillez renseigner le nom de l'établissement.");
      return;
    }
    if (!ville.trim()) {
      setError('Veuillez renseigner la ville ou le quartier.');
      return;
    }
    if (!nomResponsable.trim() || !prenomResponsable.trim()) {
      setError('Veuillez renseigner le nom et le prénom du responsable.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Veuillez renseigner une adresse email valide.');
      return;
    }
    if (!telephone.trim()) {
      setError('Veuillez renseigner un numéro de téléphone / WhatsApp.');
      return;
    }
    // Forme unique enregistrée : +222XXXXXXXX (12 caractères, sous la limite de 30 du serveur).
    const telephoneNormalise = normalizeMauritanianPhone(telephone);
    if (!telephoneNormalise) {
      setTelephoneError(PHONE_INVALID_MESSAGE);
      setError(PHONE_INVALID_MESSAGE);
      return;
    }
    // Règle unique de mot de passe (src/lib/passwordRules.ts)
    const pwdError = passwordError(password) ?? passwordConfirmError(password, passwordConfirm);
    if (pwdError) {
      setError(pwdError);
      return;
    }

    // Validation des limites de taille (spécifications backend trigger inscrire_ecole_depuis_compte)
    if (nomEcole.trim().length > 150) {
      setError("Le nom de l'établissement ne peut pas dépasser 150 caractères.");
      return;
    }
    if (nomResponsable.trim().length > 100) {
      setError("Le nom du responsable ne peut pas dépasser 100 caractères.");
      return;
    }
    if (prenomResponsable.trim().length > 100) {
      setError("Le prénom du responsable ne peut pas dépasser 100 caractères.");
      return;
    }
    if (ville.trim().length > 100) {
      setError("La ville ou quartier ne peut pas dépasser 100 caractères.");
      return;
    }
    if (telephone.trim().length > 30) {
      setError("Le numéro de téléphone / WhatsApp ne peut pas dépasser 30 caractères.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      // 1. Inscription Auth Supabase avec métadonnées complètes pour le trigger inscrire_ecole_depuis_compte
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            type_inscription: 'ecole',
            nom_ecole: nomEcole.trim(),
            nom: nomResponsable.trim(),
            prenom: prenomResponsable.trim(),
            telephone: telephoneNormalise,
            ville: ville.trim(),
            effectif: effectifApprox || undefined,
            cgu_acceptees_le: new Date().toISOString(),
            cgu_version: CGU_VERSION,
          },
          emailRedirectTo: `${window.location.origin}/`,
        },
      });

      // Si Supabase Auth renvoie une erreur : arrêt immédiat, affichage de l'erreur, JAMAIS de redirection vers le succès
      if (signUpError) {
        const msg = signUpError.message.toLowerCase();
        if (msg.includes('already registered') || msg.includes('user already exists')) {
          setError('Un compte existe déjà avec cette adresse email. Veuillez vous connecter.');
        } else if (msg.includes('api key') || msg.includes('invalid api key')) {
          setError("Erreur d'authentification : clé API invalide ou non configurée. Contactez le support technique.");
        } else if (msg.includes('rate limit')) {
          setError("Trop de tentatives d'inscription. Veuillez patienter quelques minutes avant de réessayer.");
        } else if (msg.includes('database error saving new user')) {
          setError("Erreur lors de l'enregistrement de l'établissement (veuillez vérifier les informations renseignées).");
        } else {
          setError(signUpError.message || "Erreur lors de l'enregistrement de l'établissement.");
        }
        setSubmitting(false);
        return;
      }

      if (!signUpData?.user) {
        setError("Erreur : aucun compte utilisateur créé. Veuillez réessayer.");
        setSubmitting(false);
        return;
      }

      // Détection Supabase: si un compte existe déjà, Supabase renvoie identities: [] sans erreur explicite.
      // Dans ce cas, aucun compte ni école n'a été créé par le trigger.
      if (signUpData.user.identities && signUpData.user.identities.length === 0) {
        setError("Un compte existe déjà avec cette adresse email (" + email.trim() + "). Veuillez vous connecter ou utiliser une autre adresse.");
        setSubmitting(false);
        return;
      }

      // 2. Connexion immédiate pour obtenir une session active si confirmation auto
      const { data: signInData } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      const activeUser = signInData?.user || signUpData.user;

      // 3. Récupération du statut d'accès calculé par la RPC backend ou via requête profil
      let ecoleId: string | null = null;
      let statutActivation: 'en_attente' | 'active' | 'suspendue' = 'en_attente';
      let nomEnregistre = nomEcole.trim();

      try {
        const { data: rpcData, error: rpcError } = await supabase.rpc('mon_statut_acces');
        if (!rpcError && rpcData && rpcData.length > 0) {
          const row = rpcData[0];
          if (row.ecole_id) ecoleId = row.ecole_id;
          if (row.statut_activation) statutActivation = row.statut_activation;
          if (row.ecole_nom) nomEnregistre = row.ecole_nom;
        }
      } catch (rpcErr) {
        console.warn('[EcoSurv Inscription] RPC mon_statut_acces:', rpcErr);
      }

      // Fallback consultation du profil créé par le trigger si la RPC n'était pas disponible
      if (!ecoleId && activeUser.id) {
        try {
          const { data: profileRow } = await supabase
            .from('profils')
            .select('ecole_id, role, nom, prenom')
            .eq('id', activeUser.id)
            .maybeSingle();

          if (profileRow?.ecole_id) {
            ecoleId = profileRow.ecole_id;
            const { data: ecoleRow } = await supabase
              .from('ecoles')
              .select('id, nom, statut_activation')
              .eq('id', profileRow.ecole_id)
              .maybeSingle();
            if (ecoleRow?.nom) nomEnregistre = ecoleRow.nom;
            if (ecoleRow?.statut_activation) statutActivation = ecoleRow.statut_activation;
          }
        } catch (fetchErr) {
          console.warn('[EcoSurv Inscription] Consultation profil/école:', fetchErr);
        }
      }

      // 4. Initialisation du profil et de l'école dans le store pour l'écran d'attente
      const profile: UserProfile = {
        id: activeUser.id,
        ecole_id: ecoleId || `ecole-${activeUser.id.slice(0, 8)}`,
        nom: nomResponsable.trim(),
        prenom: prenomResponsable.trim(),
        telephone: telephoneNormalise,
        role: 'directeur' as UserRole,
        actif: true,
      };

      const ecoleInfo: EcoleInfo = {
        id: ecoleId || `ecole-${activeUser.id.slice(0, 8)}`,
        nom: nomEnregistre,
        ville: ville.trim(),
        telephone: telephoneNormalise,
        email: email.trim(),
        statut_activation: statutActivation,
        statut_abonnement: 'essai',
      };

      useAuthStore.getState().setUser(activeUser);
      useAuthStore.getState().setProfile(profile);
      useAuthStore.getState().setEcole(ecoleInfo);

      // Synchroniser useEcoleStore avec les vraies données de l'école créée
      useEcoleStore.getState().updateEcole({
        id: ecoleId || `ecole-${activeUser.id.slice(0, 8)}`,
        nom: nomEnregistre,
        ville: ville.trim(),
        telephone: telephoneNormalise,
        email: email.trim(),
        statut_activation: 'en_attente',
      });

      // 5. Demander l'envoi du code d'activation : le code est généré, enregistré et envoyé par le serveur.
      // Le navigateur ne le voit jamais. En cas d'échec, l'écran suivant propose de renvoyer.
      const sendResult = await requestActivationCode();
      setInitialSendError(sendResult.ok ? null : sendResult.error || null);

      // 6. Redirection vers l'écran de saisie du code OTP
      useNavigationStore.getState().navigateToPendingActivation();
    } catch (err: any) {
      console.error('[EcoSurv Inscription] Erreur inattendue:', err);
      setError(err?.message || "Une erreur est survenue lors de l'inscription.");
      setSubmitting(false);
    }
  };

  const TRANCHE_OPTIONS = [
    { value: '', label: "Sélectionnez une tranche d'élèves" },
    { value: 'moins_150', label: 'Moins de 150 élèves' },
    { value: '150_350', label: '150 à 350 élèves' },
    { value: '350_700', label: '350 à 700 élèves' },
    { value: 'plus_700', label: 'Plus de 700 élèves' },
  ];

  return (
    <div
      data-testid="register-page"
      className="min-h-screen lg:grid lg:grid-cols-[5fr_6fr] font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased selection:bg-[#1D4ED8] selection:text-white"
    >
      {/* Panneau de gauche (grands écrans) : marque, promesse et avancement */}
      <AuthAside
        heading={
          <>
            Créez l'espace de votre école{' '}
            <span className="text-[#60A5FA]">en trois étapes.</span>
          </>
        }
        description="Inscrivez vos élèves par classe, suivez les échéances en MRU, encaissez au guichet et suivez les absences sur téléphone et ordinateur."
        footer="Pensé pour les écoles en Mauritanie (MRU, +222)"
      >
        <ol className="space-y-[clamp(0.5rem,1.5vh,0.75rem)] max-w-md">
          {REGISTER_STEPS.map((step, i) => {
            const filled = filledByStep[i];
            const done = filled === step.required;
            const active = activeStep === step.id;
            return (
              <motion.li
                key={step.id}
                variants={panelItemVariants}
                data-testid={`register-step-${step.id}`}
                data-active={active}
                data-done={done}
                className={`flex items-center gap-4 rounded-2xl border bg-slate-900 px-4 py-[clamp(0.5rem,1.6vh,0.875rem)] transition-colors duration-300 ${
                  active ? 'border-[#1D4ED8]' : 'border-slate-800'
                }`}
              >
                <span
                  className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold transition-colors duration-300 ${
                    done
                      ? 'bg-[#1D4ED8] text-white'
                      : active
                        ? 'bg-white text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {active && !done && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full border-2 border-[#60A5FA] motion-safe:animate-ping [animation-duration:2.4s]"
                    />
                  )}
                  {done ? (
                    <motion.span
                      key="done"
                      initial={shouldReduceMotion ? false : { scale: 0, rotate: -30 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ duration: 0.3, ease: SMOOTH_EASE }}
                      className="flex"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </motion.span>
                  ) : (
                    step.id
                  )}
                </span>
                <span className="min-w-0 flex-1 text-[15px] font-semibold text-white">
                  {step.title}
                </span>
                <span className="shrink-0 overflow-hidden text-xs font-semibold tabular-nums text-slate-400">
                  <motion.span
                    key={filled}
                    initial={shouldReduceMotion ? false : { y: 10, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.25, ease: SMOOTH_EASE }}
                    className="inline-block"
                  >
                    {filled} sur {step.required}
                  </motion.span>
                </span>
              </motion.li>
            );
          })}
        </ol>
      </AuthAside>

      {/* Panneau de droite : retour, langue, connexion, puis le formulaire */}
      <main className="flex min-h-screen flex-col bg-white dark:bg-slate-900">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-5 pt-6 sm:px-8">
          <button
            type="button"
            onClick={handleReturn}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer ${FOCUS_RING}`}
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Retour au site</span>
          </button>

          <div className="flex items-center gap-3">
            <LanguageSelector />
            <button
              type="button"
              onClick={handleGoToLogin}
              className={`rounded text-xs font-bold text-[#1D4ED8] dark:text-blue-400 hover:underline cursor-pointer ${FOCUS_RING}`}
            >
              Déjà un compte ? Se connecter
            </button>
          </div>
        </div>

        <motion.div
          variants={formVariants}
          initial="hidden"
          animate="visible"
          className="mx-auto w-full max-w-xl flex-1 px-5 py-8 sm:px-8"
        >
          <motion.div variants={formItemVariants} className="mb-6 lg:hidden">
            <Logo height={30} />
          </motion.div>

          {/* Avancement : barre continue et section en cours */}
          <motion.div variants={formItemVariants} className="mb-6 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>
                Étape {activeStep} sur {REGISTER_STEPS.length}
              </span>
              <span className="truncate pl-3">{REGISTER_STEPS[activeStep - 1].title}</span>
            </div>
            <div
              role="progressbar"
              aria-label="Avancement du formulaire"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            >
              <motion.div
                data-testid="register-progress"
                className="h-full w-full origin-left rounded-full bg-[#1D4ED8]"
                initial={false}
                animate={{ scaleX: progress }}
                transition={{ duration: shouldReduceMotion ? 0 : 0.45, ease: SMOOTH_EASE }}
              />
            </div>
          </motion.div>

          <motion.div variants={formItemVariants} className="mb-8 space-y-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Créer mon école
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Renseignez les informations de votre école. Votre espace Directeur sera créé immédiatement en attente d'activation.
            </p>
          </motion.div>

          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs font-semibold text-rose-700 dark:text-rose-300 animate-scale-in"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Section 1 : Établissement */}
            <motion.div
              variants={formItemVariants}
              onFocusCapture={() => setActiveStep(1)}
              className="space-y-4"
            >
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" />
                <span>1. Informations sur l'école</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-nom-ecole"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Nom de l'école <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="reg-nom-ecole"
                      type="text"
                      required
                      value={nomEcole}
                      disabled={submitting}
                      onChange={(e) => setNomEcole(e.target.value)}
                      placeholder="Ex: Complexe Scolaire Al-Hikma"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-ville"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Ville / Quartier <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="reg-ville"
                      type="text"
                      required
                      value={ville}
                      disabled={submitting}
                      onChange={(e) => setVille(e.target.value)}
                      placeholder="Ex: Nouakchott — Tevragh-Zeina"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Effectif approximatif d'élèves (Optionnel) */}
              <div className="space-y-1.5">
                <Select
                  id="reg-effectif"
                  label="Effectif approximatif d'élèves"
                  options={TRANCHE_OPTIONS}
                  value={effectifApprox}
                  onChange={(val) => setEffectifApprox(val)}
                  disabled={submitting}
                  icon={<Users className="h-4 w-4" />}
                  placeholder="Sélectionnez une tranche d'élèves"
                  className="w-full"
                  triggerClassName="w-full h-11 bg-slate-50/50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-sm rounded-xl"
                />
              </div>
            </motion.div>

            {/* Section 2 : Responsable & Coordonnées */}
            <motion.div
              variants={formItemVariants}
              onFocusCapture={() => setActiveStep(2)}
              className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800"
            >
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5" />
                <span>2. Responsable de l'établissement</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-prenom"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Prénom du responsable <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="reg-prenom"
                    type="text"
                    required
                    value={prenomResponsable}
                    disabled={submitting}
                    onChange={(e) => setPrenomResponsable(e.target.value)}
                    placeholder="Ex: Mamadou"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-nom"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Nom de famille <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="reg-nom"
                    type="text"
                    required
                    value={nomResponsable}
                    disabled={submitting}
                    onChange={(e) => setNomResponsable(e.target.value)}
                    placeholder="Ex: Diallo"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-email"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Email professionnel <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="reg-email"
                      type="email"
                      name="email"
                      autoComplete="email"
                      required
                      value={email}
                      disabled={submitting}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="exemple@exemple.com"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-tel"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Téléphone / WhatsApp <span className="text-rose-500">*</span>
                  </label>
                  <PhoneField
                    id="reg-tel"
                    size="md"
                    tone="soft"
                    required
                    value={telephone}
                    disabled={submitting}
                    error={telephoneError}
                    placeholder="46 00 00 00"
                    onChange={(val) => {
                      setTelephone(val);
                      if (telephoneError) setTelephoneError(null);
                    }}
                  />
                </div>
              </div>
            </motion.div>

            {/* Section 3 : Mot de passe */}
            <motion.div
              variants={formItemVariants}
              onFocusCapture={() => setActiveStep(3)}
              className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800"
            >
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                <span>3. Sécurité du compte Directeur</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-pwd"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Mot de passe <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={passwordRef}
                      id="reg-pwd"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={password}
                      disabled={submitting}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Masquer' : 'Afficher'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{PASSWORD_HINT}</p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="reg-pwd-confirm"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Confirmer le mot de passe <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="reg-pwd-confirm"
                      type={showPasswordConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={passwordConfirm}
                      disabled={submitting}
                      onChange={(e) => setPasswordConfirm(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasswordConfirm((v) => !v)}
                      aria-label={showPasswordConfirm ? 'Masquer' : 'Afficher'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      {showPasswordConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Acceptation des conditions (obligatoire) */}
            <motion.div variants={formItemVariants} className="pt-2">
              <label htmlFor="reg-cgu" className="flex items-start gap-3 cursor-pointer text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                <input
                  id="reg-cgu"
                  type="checkbox"
                  checked={cguAccepted}
                  disabled={submitting}
                  onChange={(e) => setCguAccepted(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 dark:border-slate-600 accent-[#1D4ED8]"
                />
                <span>
                  J'ai lu et j'accepte les{' '}
                  <a
                    href="/cgu"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`font-semibold text-[#1D4ED8] dark:text-blue-400 underline underline-offset-2 rounded ${FOCUS_RING}`}
                  >
                    Conditions d'utilisation
                  </a>{' '}
                  et la{' '}
                  <a
                    href="/confidentialite"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`font-semibold text-[#1D4ED8] dark:text-blue-400 underline underline-offset-2 rounded ${FOCUS_RING}`}
                  >
                    Politique de confidentialité
                  </a>
                </span>
              </label>
              {!cguAccepted && (
                <p className="mt-2 pl-7 text-xs text-slate-500 dark:text-slate-400">Cochez cette case pour continuer</p>
              )}
            </motion.div>

            {/* Submit Button */}
            <motion.div variants={formItemVariants} className="pt-4">
              <button
                type="submit"
                disabled={submitting || !cguAccepted}
                className={`w-full h-12 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-sm transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:scale-[1.01] active:scale-[0.99] ${FOCUS_RING}`}
              >
                {submitting ? (
                  <>
                    <div className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    <span>Création de votre école en cours…</span>
                  </>
                ) : (
                  <>
                    <span>Créer mon école et accéder à l'espace</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </motion.div>

            {/* Ce qui se passe après l'inscription : le code d'activation est envoyé par email (voir handleSubmit, étape 5) */}
            <motion.p
              variants={formItemVariants}
              className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400"
            >
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8] dark:text-blue-400" />
              <span>
                Après l'inscription, nous envoyons un code d'activation à cette adresse email. Si l'envoi échoue, vous pourrez demander un nouveau code sur l'écran suivant. Votre école reste en attente d'activation jusqu'à la saisie du code.
              </span>
            </motion.p>
          </form>
        </motion.div>

        {/* Footer */}
        <div className="px-5 pb-6 text-center text-[11px] text-slate-400 dark:text-slate-500 space-y-2">
          <LegalLinks className="!text-[11px]" />
          <div>&copy; {new Date().getFullYear()} EcoSurv</div>
        </div>
      </main>
    </div>
  );
};
