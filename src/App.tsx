import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useThemeStore } from './store/useThemeStore';
import { useAuthStore } from './store/useAuthStore';
import { useEcoleStore } from './store/useEcoleStore';
import { Sidebar, NavTab } from './components/ui/Sidebar';
import { TeacherSidebar, TeacherNavTab } from './components/enseignant/TeacherSidebar';
import { CaissierSidebar, CaissierNavTab } from './components/caissier/CaissierSidebar';
import { ParentSidebar, ParentNavTab } from './components/parent/ParentSidebar';
import { Header } from './components/ui/Header';
import { Logo } from './components/ui/Logo';
import { useNavigationStore, selectCurrentRoute } from './store/useNavigationStore';
import { useSwipeNavigation } from './hooks/useSwipeNavigation';
import { DirectorDashboard } from './components/dashboard/DirectorDashboard';
import { ElevesPage } from './pages/ElevesPage';
import { EcheancesPage } from './pages/EcheancesPage';
import { PaiementsAttentePage } from './pages/PaiementsAttentePage';
import { RelancesPage } from './pages/RelancesPage';
import { RapportsPage } from './pages/RapportsPage';
import { ConfigPage } from './pages/ConfigPage';
import { TeacherDashboard } from './pages/enseignant/TeacherDashboard';
import { TeacherClassesPage } from './pages/enseignant/TeacherClassesPage';
import { TeacherAbsencesPage } from './pages/enseignant/TeacherAbsencesPage';
import { DeclarationsAbsencePage } from './pages/DeclarationsAbsencePage';
import { TeacherGradesPage } from './pages/enseignant/TeacherGradesPage';
import { CaissierGuichetPage } from './pages/caissier/CaissierGuichetPage';
import { CaissierJournalPage } from './pages/caissier/CaissierJournalPage';
import { CaissierImpayesPage } from './pages/caissier/CaissierImpayesPage';
import { ParentDashboardPage } from './pages/parent/ParentDashboardPage';
import { ParentPaiementsPage } from './pages/parent/ParentPaiementsPage';
import { ParentPedagogiePage } from './pages/parent/ParentPedagogiePage';
import { ParentAssiduitePage } from './pages/parent/ParentAssiduitePage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { PendingActivationScreen } from './pages/PendingActivationScreen';
import { AbonnementPage } from './pages/AbonnementPage';
import { AbonnementExpireScreen } from './components/abonnement/AbonnementExpireScreen';
import { useAbonnementSync } from './hooks/useAbonnementSync';
import { useAbonnementStore } from './store/useAbonnementStore';
import { accesCoupe } from './lib/abonnement';
import { SuperAdminConsole } from './pages/admin/SuperAdminConsole';
import { SetPasswordPage } from './pages/SetPasswordPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { AdaptiveTableDemo } from './components/ui/AdaptiveTableDemo';
import { DesignPreviewPage } from './pages/dev/DesignPreviewPage';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { ToastNotification } from './components/ui/ToastNotification';
import { isRoleSimulatorAllowed } from './config/features';
import { supabase } from './lib/supabase';
import { parsePath, getPathForState, getLegalSlug } from './lib/router';
import { LegalPage } from './pages/LegalPage';
import { PORTAL_HOME, isRouteAllowedForRole } from './store/useNavigationStore';
import type { UserRole, PortalRole, UserProfile } from './store/useAuthStore';

/** Page de réinitialisation du mot de passe (lien reçu par email) : elle gère elle-même la session de récupération. */
const isResetPasswordPath = (): boolean =>
  (window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/') === '/reset-password';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppContent() {
  const initTheme = useThemeStore((s) => s.initTheme);

  useEffect(() => {
    initTheme();
  }, [initTheme]);

  useSwipeNavigation();

  // État de chargement initial : tant que Supabase n'a pas vérifié la session,
  // on ne redirige vers AUCUN écran pour éviter de jeter l'utilisateur sur la landing page.
  const [isAuthResolving, setIsAuthResolving] = useState(true);

  // Mode d'affichage : Landing vitrine vs Application opérationnelle
  const viewMode = useNavigationStore((s) => s.viewMode);
  const setViewMode = useNavigationStore((s) => s.setViewMode);

  // Rôle actif et écran courant
  const userRole = useNavigationStore((s) => s.userRole);
  const currentRole = useNavigationStore((s) => s.portal);
  const currentRoute = useNavigationStore(selectCurrentRoute);
  const navigate = useNavigationStore((s) => s.navigate);
  const switchPortal = useNavigationStore((s) => s.switchPortal);

  const authProfile = useAuthStore((s) => s.profile);
  const isRealAccount = Boolean(authProfile?.ecole_id && authProfile.ecole_id !== 'ecole-demo');
  const allowSimulation = authProfile?.role === 'directeur' && isRoleSimulatorAllowed(isRealAccount);

  // État d'abonnement : lu sans bloquer l'affichage, puis tenu à jour (retour sur l'onglet, toutes les 5 minutes).
  // Il ne dépend que de mon_abonnement() : l'interface se comporte pareil avant et après le blocage côté base.
  useAbonnementSync();
  const abonnement = useAbonnementStore((s) => s.abonnement);
  const abonnementCoupe = Boolean(authProfile && authProfile.role !== 'super_admin' && accesCoupe(abonnement));

  // État propre au portail Directeur
  const [elevesStatutFilter, setElevesStatutFilter] = useState<string>('all');

  // État propre au portail Caissier
  const [preselectedEleveForGuichet, setPreselectedEleveForGuichet] = useState<string | undefined>(undefined);

  // État propre au portail Parent
  const [selectedParentChildId, setSelectedParentChildId] = useState<string>('');

  // Notification inter-onglets
  const [sessionChangedNotice, setSessionChangedNotice] = useState<string | null>(null);

  // Un utilisateur déjà connecté qui arrive sur l'écran de connexion rejoint son
  // portail. Fait dans un effet : mettre à jour le store pendant le rendu
  // déclenchait « Cannot update a component (AppContent) while rendering ».
  useEffect(() => {
    if ((viewMode === 'login' || viewMode === 'forgot_password') && authProfile) {
      useNavigationStore.getState().navigateToUserPortal(authProfile.role);
    }
  }, [viewMode, authProfile]);

  const isInitialResolvingRef = useRef<boolean>(true);
  const isSyncingRef = useRef<boolean>(false);

  // 1. Résolution de la session Supabase au démarrage / rafraîchissement (F5)
  useEffect(() => {
    let isMounted = true;

    // Détection stricte d'un flux d'activation de compte ou de réinitialisation de mot de passe
    const checkIsActivationOrRecovery = (): boolean => {
      const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/' : '/';
      if (path === '/set-password' || path === '/reinitialisation') return true;

      const hash = typeof window !== 'undefined' ? window.location.hash : '';
      if (hash.includes('type=invite') || hash.includes('type=recovery')) return true;

      const search = typeof window !== 'undefined' ? window.location.search : '';
      if (search.includes('type=invite') || search.includes('type=recovery')) return true;

      return false;
    };

    const resolveSession = async () => {
      try {
        // Pages légales publiques : aucune résolution de session ni redirection.
        if (getLegalSlug(window.location.pathname)) {
          useAuthStore.getState().setLoading(false);
          return;
        }

        // Réinitialisation du mot de passe : la page lit elle-même la session de récupération.
        // Aucun chargement de profil, aucune redirection vers /set-password ni vers un portail.
        if (isResetPasswordPath()) {
          useAuthStore.getState().setLoading(false);
          useNavigationStore.getState().setViewMode('reset_password');
          return;
        }

        const isActivationLink = checkIsActivationOrRecovery();
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();

        if (sessionError || !session?.user) {
          // Aucune session en base
          useAuthStore.getState().setLoading(false);
          const match = parsePath(window.location.pathname);
          if (isActivationLink || match.viewMode === 'set_password') {
            useNavigationStore.getState().navigateToSetPassword();
          } else if (match.viewMode === 'app' || match.viewMode === 'admin_console') {
            // Tentative d'accès à une route protégée sans session -> Login
            useNavigationStore.getState().setViewMode('login');
            window.history.replaceState(null, '', '/login');
          } else {
            useNavigationStore.getState().setViewMode(match.viewMode);
          }
          if (isMounted) setIsAuthResolving(false);
          return;
        }

        // Si l'utilisateur arrive via un lien d'activation (invitation parent/personnel ou recovery) :
        // Le profil peut être inactif (actif: false, ex: personnel invité en attente de premier mot de passe).
        // On NE DOIT PAS le déconnecter ni l'envoyer sur la landing page !
        if (isActivationLink) {
          useAuthStore.getState().setUser(session.user);
          const { data: profile } = await supabase
            .from('profils')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          if (profile) {
            useAuthStore.getState().setProfile(profile as UserProfile);
            if (profile.ecole_id) {
              const { data: ecoleData } = await supabase
                .from('ecoles')
                .select('id, nom, ville, adresse, telephone, email, annee_scolaire, statut_activation, statut_abonnement')
                .eq('id', profile.ecole_id)
                .maybeSingle();
              if (ecoleData) {
                useAuthStore.getState().setEcole(ecoleData);
                useEcoleStore.getState().updateEcole({
                  id: ecoleData.id,
                  nom: ecoleData.nom || '',
                  ville: ecoleData.ville || '',
                  adresse: ecoleData.adresse || '',
                  telephone: ecoleData.telephone || '',
                  email: ecoleData.email || '',
                  annee_scolaire: ecoleData.annee_scolaire || '',
                  statut_activation: ecoleData.statut_activation,
                  statut_abonnement: ecoleData.statut_abonnement as any,
                });
              }
            }
          }
          useNavigationStore.getState().navigateToSetPassword();
          window.history.replaceState(null, '', '/set-password');
          if (isMounted) setIsAuthResolving(false);
          return;
        }

        // Session valide standard : charger le profil utilisateur
        const { data: profile, error: profileError } = await supabase
          .from('profils')
          .select('*')
          .eq('id', session.user.id)
          .maybeSingle();

        if (profileError || !profile || !profile.actif) {
          console.warn('[EcoSurv Auth] Profil introuvable ou désactivé.');
          await supabase.auth.signOut();
          useAuthStore.getState().logout();
          useNavigationStore.getState().setViewMode('login');
          window.history.replaceState(null, '', '/login');
          if (isMounted) setIsAuthResolving(false);
          return;
        }

        // Profil actif
        useAuthStore.getState().setUser(session.user);
        useAuthStore.getState().setProfile(profile as UserProfile);

        // État d'abonnement : lecture en arrière-plan, sans bloquer le chargement. Il ne dépend que de mon_abonnement()
        // (lisible même quand l'accès aux données est coupé), jamais du rôle calculé par la base.
        if (profile.role !== 'super_admin' && profile.ecole_id) {
          void useAbonnementStore.getState().refresh({ force: true });
        }

        // Charger l'école
        if (profile.ecole_id) {
          const { data: ecoleData } = await supabase
            .from('ecoles')
            .select('id, nom, ville, adresse, telephone, email, annee_scolaire, statut_activation, statut_abonnement')
            .eq('id', profile.ecole_id)
            .maybeSingle();

          if (ecoleData) {
            useAuthStore.getState().setEcole(ecoleData);
            useEcoleStore.getState().updateEcole({
              id: ecoleData.id,
              nom: ecoleData.nom || '',
              ville: ecoleData.ville || '',
              adresse: ecoleData.adresse || '',
              telephone: ecoleData.telephone || '',
              email: ecoleData.email || '',
              annee_scolaire: ecoleData.annee_scolaire || '',
              statut_activation: ecoleData.statut_activation,
              statut_abonnement: ecoleData.statut_abonnement as any,
            });
            if (ecoleData.statut_activation !== 'active') {
              useNavigationStore.getState().navigateToPendingActivation();
              window.history.replaceState(null, '', '/activation');
              if (isMounted) setIsAuthResolving(false);
              return;
            }
          }
        }

        // Restauration exacte de l'URL courante demandée lors du F5
        const currentPath = window.location.pathname;
        const match = parsePath(currentPath);
        const role = profile.role as UserRole;

        if (role === 'super_admin') {
          // Aucun portail métier pour le super admin : il rejoint sa console ou reste sur landing
          if (match.viewMode === 'set_password') {
            useNavigationStore.getState().navigateToSetPassword();
          } else if (match.viewMode === 'landing') {
            useNavigationStore.getState().setViewMode('landing');
          } else {
            useNavigationStore.getState().navigateToAdminConsole();
            window.history.replaceState(null, '', getPathForState('admin_console'));
          }
          if (isMounted) setIsAuthResolving(false);
          return;
        }

        // Utilisateur non super_admin tentant d'accéder à /admin -> redirigé vers son portail
        if (match.viewMode === 'admin_console') {
          const portalRole: PortalRole = role;
          useNavigationStore.getState().setUserRole(portalRole);
          useNavigationStore.getState().launchAppWithPortal(portalRole);
          window.history.replaceState(null, '', getPathForState('app', PORTAL_HOME[portalRole]));
          if (isMounted) setIsAuthResolving(false);
          return;
        }

        const portalRole: PortalRole = role;
        useNavigationStore.getState().setUserRole(portalRole);

        if (portalRole !== 'directeur') {
          // Pour un profil caissier, enseignant ou parent : si l'URL demande un autre portail que le sien,
          // ne change PAS le portail ; redirige vers PORTAL_HOME du rôle réel avec history.replaceState.
          if (match.viewMode === 'app' && match.route && match.portal === portalRole && isRouteAllowedForRole(portalRole, match.route)) {
            useNavigationStore.getState().launchAppWithRoute(portalRole, match.route);
          } else if (match.viewMode === 'set_password') {
            useNavigationStore.getState().navigateToSetPassword();
          } else if (match.viewMode === 'landing') {
            useNavigationStore.getState().setViewMode('landing');
          } else {
            const homeRoute = PORTAL_HOME[portalRole];
            useNavigationStore.getState().launchAppWithRoute(portalRole, homeRoute);
            window.history.replaceState(null, '', getPathForState('app', homeRoute));
          }
        } else {
          // Rôle directeur
          if (match.viewMode === 'app' && match.route) {
            const targetPortal = (match.portal && match.portal !== 'directeur' && !allowSimulation)
              ? 'directeur'
              : (match.portal || portalRole);
            const targetRoute = (targetPortal === 'directeur' && !isRouteAllowedForRole('directeur', match.route))
              ? PORTAL_HOME.directeur
              : match.route;
            useNavigationStore.getState().launchAppWithRoute(targetPortal, targetRoute);
            if (targetPortal !== match.portal || targetRoute !== match.route) {
              window.history.replaceState(null, '', getPathForState('app', targetRoute));
            }
          } else if (match.viewMode === 'set_password') {
            useNavigationStore.getState().navigateToSetPassword();
          } else if (match.viewMode === 'landing') {
            useNavigationStore.getState().setViewMode('landing');
          } else {
            useNavigationStore.getState().launchAppWithPortal(portalRole);
            const homePath = getPathForState('app', PORTAL_HOME[portalRole]);
            window.history.replaceState(null, '', homePath);
          }
        }
      } catch (err) {
        console.error('[EcoSurv Auth] Erreur vérification session:', err);
        useAuthStore.getState().setLoading(false);
        useNavigationStore.getState().setViewMode('login');
      } finally {
        if (isMounted) setIsAuthResolving(false);
        isInitialResolvingRef.current = false;
      }
    };

    resolveSession();

    // Écoute des événements d'authentification dynamiques et synchronisation inter-onglets
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!isMounted) return;

      // Pages légales publiques : les événements d'authentification ne doivent pas rediriger.
      if (getLegalSlug(window.location.pathname)) return;

      // Réinitialisation du mot de passe : la page gère la session de récupération ; seule la
      // déconnexion (après le changement) suit le traitement normal (retour à la connexion).
      if (isResetPasswordPath() && event !== 'SIGNED_OUT') return;

      // Conserver la logique PASSWORD_RECOVERY telle quelle
      if (event === 'PASSWORD_RECOVERY') {
        useNavigationStore.getState().navigateToSetPassword();
        window.history.replaceState(null, '', '/set-password');
        return;
      }

      // Conserver la logique invite/recovery telle quelle sur SIGNED_IN
      if (event === 'SIGNED_IN') {
        const hash = typeof window !== 'undefined' ? window.location.hash : '';
        if (hash.includes('type=invite') || hash.includes('type=recovery')) {
          useNavigationStore.getState().navigateToSetPassword();
          window.history.replaceState(null, '', '/set-password');
          return;
        }
      }

      // SIGNED_OUT : vide useAuthStore, remets la navigation à l'accueil de connexion, sans rechargement forcé
      if (event === 'SIGNED_OUT') {
        useAuthStore.getState().logout();
        useNavigationStore.getState().setViewMode('login');
        window.history.replaceState(null, '', '/login');
        // Vider les états locaux sensibles
        setPreselectedEleveForGuichet(undefined);
        setSelectedParentChildId('');
        setElevesStatutFilter('all');
        return;
      }

      // SIGNED_IN et TOKEN_REFRESHED :
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (!session?.user) return;

        const currentProfile = useAuthStore.getState().profile;

        // Compare session.user.id avec useAuthStore.profile?.id.
        // S'ils sont identiques et que l'établissement rattaché est déjà chargé, ne fais RIEN.
        if (currentProfile && currentProfile.id === session.user.id && (!currentProfile.ecole_id || useAuthStore.getState().ecole)) {
          return;
        }

        // Si la résolution initiale est encore en cours sans profil chargé, ne pas doubler l'exécution
        if (!currentProfile && isInitialResolvingRef.current) {
          return;
        }

        // S'ils diffèrent : resynchroniser
        if (isSyncingRef.current) return;
        isSyncingRef.current = true;

        try {
          const { data: profile, error: profileError } = await supabase
            .from('profils')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          if (profileError || !profile || !profile.actif) {
            console.warn('[EcoSurv Auth] Profil introuvable ou désactivé suite au changement de session.');
            useAuthStore.getState().logout();
            useNavigationStore.getState().setViewMode('login');
            window.history.replaceState(null, '', '/login');
            return;
          }

          useAuthStore.getState().setUser(session.user);
          useAuthStore.getState().setProfile(profile as UserProfile);

          if (profile.ecole_id) {
            const { data: ecoleData } = await supabase
              .from('ecoles')
              .select('id, nom, ville, adresse, telephone, email, annee_scolaire, statut_activation, statut_abonnement')
              .eq('id', profile.ecole_id)
              .maybeSingle();

            if (ecoleData) {
              useAuthStore.getState().setEcole(ecoleData);
              useEcoleStore.getState().updateEcole({
                id: ecoleData.id,
                nom: ecoleData.nom || '',
                ville: ecoleData.ville || '',
                adresse: ecoleData.adresse || '',
                telephone: ecoleData.telephone || '',
                email: ecoleData.email || '',
                annee_scolaire: ecoleData.annee_scolaire || '',
                statut_activation: ecoleData.statut_activation,
                statut_abonnement: ecoleData.statut_abonnement as any,
              });
              if (ecoleData.statut_activation !== 'active') {
                useNavigationStore.getState().navigateToPendingActivation();
                window.history.replaceState(null, '', '/activation');
                return;
              }
            } else {
              useAuthStore.getState().setEcole(null);
            }
          } else {
            useAuthStore.getState().setEcole(null);
          }

          // Vider les états locaux sensibles (élève sélectionné, reçu, échéance ciblée)
          setPreselectedEleveForGuichet(undefined);
          setSelectedParentChildId('');
          setElevesStatutFilter('all');

          // Réinitialise la navigation sur l'accueil du nouveau rôle
          const newRole = profile.role as UserRole;
          if (newRole === 'super_admin') {
            useNavigationStore.getState().navigateToAdminConsole();
            window.history.replaceState(null, '', getPathForState('admin_console'));
          } else {
            const newPortalRole: PortalRole = newRole;
            useNavigationStore.getState().setUserRole(newPortalRole);
            const homeRoute = PORTAL_HOME[newPortalRole];
            useNavigationStore.getState().launchAppWithRoute(newPortalRole, homeRoute);
            window.history.replaceState(null, '', getPathForState('app', homeRoute));
          }

          // Affiche une notification claire : « Votre session a changé dans un autre onglet. »
          setSessionChangedNotice('Votre session a changé dans un autre onglet.');
        } catch (err) {
          console.error('[EcoSurv Auth] Erreur lors de la resynchronisation de session inter-onglets:', err);
        } finally {
          isSyncingRef.current = false;
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // 2. Synchronisation de la barre d'adresse lors des navigations dans l'application
  useEffect(() => {
    if (isAuthResolving) return;

    // Pages légales : l'URL est celle de la page, elle n'est pas réécrite.
    if (getLegalSlug(window.location.pathname)) return;

    const targetPath = getPathForState(viewMode, currentRoute);
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }, [viewMode, currentRoute, isAuthResolving]);

  // 3. Prise en charge des boutons Précédent / Suivant du navigateur (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const match = parsePath(window.location.pathname);
      const currentProfile = useAuthStore.getState().profile;
      // Avec une session, ni la connexion ni l'inscription ne s'affichent : retour vers l'espace de l'utilisateur.
      if ((match.viewMode === 'login' || match.viewMode === 'register' || match.viewMode === 'forgot_password') && currentProfile) {
        useNavigationStore.getState().navigateToUserPortal(currentProfile.role);
      } else if (match.viewMode === 'app' && match.route) {
        if (currentProfile && currentProfile.role !== 'super_admin') {
          const uRole = currentProfile.role as PortalRole;
          if (uRole !== 'directeur') {
            if (match.portal !== uRole || !isRouteAllowedForRole(uRole, match.route)) {
              const homeRoute = PORTAL_HOME[uRole];
              navigate(homeRoute);
              window.history.replaceState(null, '', getPathForState('app', homeRoute));
              return;
            }
          }
        }
        navigate(match.route);
      } else if (match.viewMode === 'admin_console') {
        // Console réservée au super_admin : sinon retour au portail du compte, ou à la connexion sans session.
        if (currentProfile?.role === 'super_admin') {
          setViewMode('admin_console');
        } else if (currentProfile) {
          useNavigationStore.getState().navigateToUserPortal(currentProfile.role);
        } else {
          setViewMode('login');
        }
      } else {
        setViewMode(match.viewMode);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [navigate, setViewMode]);

  // Abonnement expiré ou suspendu : le directeur est ramené sur la page Abonnement (une seule fois par changement
  // d'écran, sans boucle : la page est déjà l'écran courant ensuite). Les autres rôles voient l'écran d'expiration.
  useEffect(() => {
    if (!abonnementCoupe || authProfile?.role !== 'directeur' || viewMode !== 'app') return;
    if (currentRoute !== 'abonnement') navigate('abonnement');
  }, [abonnementCoupe, authProfile?.role, viewMode, currentRoute, navigate]);

  // Sécurité et cloisonnement :
  // - Si le simulateur n'est pas autorisé pour ce compte, le portail DOIT rester strictement égal au rôle d'origine.
  useEffect(() => {
    if (!allowSimulation && currentRole !== userRole) {
      switchPortal(userRole);
    }
  }, [userRole, currentRole, allowSimulation, switchPortal]);

  // Surveillance active et immédiate du statut du compte :
  // Si le compte est désactivé par la direction, la session est coupée sur-le-champ
  useEffect(() => {
    if (!authProfile?.id) return;

    // 1. Écoute temps réel des changements sur le profil
    const channel = supabase
      .channel(`profil-status-${authProfile.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profils',
          filter: `id=eq.${authProfile.id}`,
        },
        async (payload: any) => {
          if (payload.new && payload.new.actif === false) {
            console.warn('[Security] Compte désactivé en temps réel par la direction.');
            await supabase.auth.signOut();
            useAuthStore.getState().logout();
            setViewMode('login');
            alert("Votre compte a été désactivé par l'administration de l'établissement.");
          }
        }
      )
      .subscribe();

    // 2. Vérification systématique lors du focus / reprise d'activité
    const verifyActiveState = async () => {
      const { data, error } = await supabase
        .from('profils')
        .select('actif')
        .eq('id', authProfile.id)
        .maybeSingle();

      if (!error && data && data.actif === false) {
        console.warn('[Security] Compte inactif détecté au focus.');
        await supabase.auth.signOut();
        useAuthStore.getState().logout();
        setViewMode('login');
        alert("Votre compte a été désactivé par l'administration de l'établissement.");
      }
    };

    window.addEventListener('focus', verifyActiveState);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('focus', verifyActiveState);
    };
  }, [authProfile?.id, setViewMode]);

  // L'écran courant n'appartient qu'au portail actif : les switchs de rendu
  // ci-dessous ne sont évalués que pour ce portail.
  const activeDirectorTab = currentRoute as NavTab;
  const activeTeacherTab = currentRoute as TeacherNavTab;
  const activeCaissierTab = currentRoute as CaissierNavTab;
  const activeParentTab = currentRoute as ParentNavTab;

  const handleNavigateToElevesWithFilter = (statut: string) => {
    setElevesStatutFilter(statut);
    navigate('eleves');
  };

  const handleGoToGuichetWithEleve = (eleveId: string) => {
    setPreselectedEleveForGuichet(eleveId);
    navigate('caissier_guichet');
  };

  // Les raccourcis du Header (notifications, profil) ciblent des écrans Directeur
  const handleHeaderNavigate = (tab: string) => {
    if (userRole === 'directeur' && currentRole === 'directeur') {
      navigate(tab as NavTab);
    }
  };

  const renderDirectorContent = () => {
    switch (activeDirectorTab) {
      case 'dashboard':
        return <DirectorDashboard onNavigateToEleves={handleNavigateToElevesWithFilter} />;
      case 'eleves':
        return (
          <ElevesPage
            initialStatutFilter={elevesStatutFilter}
            onFilterChange={(statut) => setElevesStatutFilter(statut)}
          />
        );
      case 'echeances':
        return <EcheancesPage />;
      case 'paiements_attente':
        return <PaiementsAttentePage />;
      case 'declarations_absence':
        return <DeclarationsAbsencePage />;
      case 'relances':
        return <RelancesPage />;
      case 'rapports':
        return <RapportsPage />;
      case 'config':
        return <ConfigPage />;
      case 'abonnement':
        return <AbonnementPage />;
      default:
        return <DirectorDashboard onNavigateToEleves={handleNavigateToElevesWithFilter} />;
    }
  };

  const renderTeacherContent = () => {
    switch (activeTeacherTab) {
      case 'teacher_dashboard':
        return (
          <TeacherDashboard
            onNavigateToTab={navigate}
          />
        );
      case 'teacher_classes':
        return <TeacherClassesPage />;
      case 'teacher_absences':
        return <TeacherAbsencesPage />;
      case 'teacher_declarations':
        return <DeclarationsAbsencePage />;
      case 'teacher_grades':
        return <TeacherGradesPage />;
      default:
        return (
          <TeacherDashboard
            onNavigateToTab={navigate}
          />
        );
    }
  };

  const renderCaissierContent = () => {
    switch (activeCaissierTab) {
      case 'caissier_guichet':
        return <CaissierGuichetPage preselectedEleveId={preselectedEleveForGuichet} />;
      case 'caissier_journal':
        return <CaissierJournalPage />;
      case 'caissier_impayes':
        return (
          <CaissierImpayesPage
            onGoToGuichetWithEleve={handleGoToGuichetWithEleve}
          />
        );
      default:
        return <CaissierGuichetPage />;
    }
  };

  const renderParentContent = () => {
    switch (activeParentTab) {
      case 'parent_dashboard':
        return (
          <ParentDashboardPage
            selectedChildId={selectedParentChildId}
            onSelectChild={setSelectedParentChildId}
            onNavigateTab={navigate}
          />
        );
      case 'parent_paiements':
        return (
          <ParentPaiementsPage
            selectedChildId={selectedParentChildId}
            onSelectChild={setSelectedParentChildId}
          />
        );
      case 'parent_pedagogie':
        return (
          <ParentPedagogiePage
            selectedChildId={selectedParentChildId}
            onSelectChild={setSelectedParentChildId}
          />
        );
      case 'parent_assiduite':
        return (
          <ParentAssiduitePage
            selectedChildId={selectedParentChildId}
            onSelectChild={setSelectedParentChildId}
          />
        );
      default:
        return (
          <ParentDashboardPage
            selectedChildId={selectedParentChildId}
            onSelectChild={setSelectedParentChildId}
            onNavigateTab={navigate}
          />
        );
    }
  };

  // Pages légales : publiques, affichées avec ou sans session, sans redirection.
  const legalSlug = getLegalSlug(window.location.pathname);
  if (legalSlug) {
    return <LegalPage slug={legalSlug} />;
  }

  if (isAuthResolving) {
    return (
      <div key="auth-resolving" className="flex flex-col items-center justify-center min-h-screen bg-slate-900 text-white font-['Plus_Jakarta_Sans',sans-serif]">
        <div className="flex flex-col items-center space-y-4 animate-in fade-in duration-300">
          <Logo variant="inverse" height={40} />
          <div className="space-y-1 text-center">
            <p className="text-xs text-slate-400 font-medium">Chargement sécurisé de votre session...</p>
          </div>
          <div className="w-6 h-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin mt-2"></div>
        </div>
      </div>
    );
  }

  if (import.meta.env.DEV && (window.location.pathname === '/design-preview' || window.location.hash === '#design-preview')) {
    return <DesignPreviewPage />;
  }

  if (import.meta.env.DEV && window.location.hash === '#demo-adaptive-table') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white p-4">
        <AdaptiveTableDemo />
      </div>
    );
  }

  if (viewMode === 'landing') {
    return (
      <div key="landing-page" className="animate-page-enter">
        <LandingPage />
      </div>
    );
  }

  const renderNotice = () => {
    if (!sessionChangedNotice) return null;
    return createPortal(
      <ToastNotification
        message={sessionChangedNotice}
        type="warning"
        duration={6000}
        onClose={() => setSessionChangedNotice(null)}
      />,
      document.body
    );
  };

  if (viewMode === 'login') {
    // La redirection vers le portail est faite par l'effet dédié plus haut
    if (authProfile) return null;
    return (
      <div key="login-page" className="animate-page-enter">
        {renderNotice()}
        <LoginPage onReturnToLanding={() => setViewMode('landing')} />
      </div>
    );
  }

  if (viewMode === 'register') {
    return (
      <div key="register-page" className="animate-page-enter">
        <RegisterPage onReturnToLanding={() => setViewMode('landing')} />
      </div>
    );
  }

  if (viewMode === 'forgot_password') {
    // Déjà connecté : la redirection vers le portail est faite par l'effet dédié plus haut
    if (authProfile) return null;
    return (
      <div key="forgot-password-page" className="animate-page-enter">
        <ForgotPasswordPage />
      </div>
    );
  }

  if (viewMode === 'reset_password') {
    return (
      <div key="reset-password-page" className="animate-page-enter">
        <ResetPasswordPage />
      </div>
    );
  }

  if (viewMode === 'pending_activation') {
    return (
      <div key="pending-activation-page" className="animate-page-enter">
        <PendingActivationScreen />
      </div>
    );
  }

  if (viewMode === 'set_password') {
    return (
      <div key="set-password-page" className="animate-page-enter">
        <SetPasswordPage />
      </div>
    );
  }

  if (viewMode === 'admin_console') {
    return (
      <div key="admin-console-page" className="animate-page-enter">
        {renderNotice()}
        <SuperAdminConsole onReturnToLanding={() => setViewMode('landing')} />
      </div>
    );
  }

  // Rôle effectif : la source de vérité absolue est authProfile.role.
  // Pour un profil caissier, enseignant ou parent, le portail visible ne peut JAMAIS dépasser ce que ce rôle autorise.
  const realUserRole = (authProfile && authProfile.role !== 'super_admin') ? (authProfile.role as PortalRole) : userRole;
  const effectiveRole: PortalRole = (realUserRole !== 'directeur') ? realUserRole : currentRole;

  // Abonnement expiré ou suspendu.
  if (abonnementCoupe) {
    if (realUserRole !== 'directeur') {
      return (
        <div key="abonnement-expire" className="animate-page-enter">
          <AbonnementExpireScreen />
        </div>
      );
    }
    // Directeur : uniquement la page Abonnement (sans barre latérale), avec le menu de profil pour se déconnecter.
    return (
      <div key="abonnement-directeur" className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased animate-page-enter">
        {renderNotice()}
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
          <Header
            currentRole="directeur"
            onNavigateTab={() => {}}
            onReturnToLanding={() => setViewMode('landing')}
            hideNavigation
          />
          <main className="flex-1 overflow-y-auto overflow-x-hidden">
            <ErrorBoundary name="Abonnement">
              <AbonnementPage />
            </ErrorBoundary>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div key="app-view" className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased animate-page-enter">
      {renderNotice()}
      {/* Dynamic Sidebar based on current role with ErrorBoundary */}
      <ErrorBoundary name="Barre latérale">
        {effectiveRole === 'enseignant' && (
          <TeacherSidebar
            activeTab={activeTeacherTab}
            onTabChange={navigate}
          />
        )}
        {effectiveRole === 'caissier' && (
          <CaissierSidebar
            activeTab={activeCaissierTab}
            onTabChange={navigate}
          />
        )}
        {effectiveRole === 'parent' && (
          <ParentSidebar
            activeTab={activeParentTab}
            onTabChange={navigate}
            selectedChildId={selectedParentChildId}
            onSelectChild={setSelectedParentChildId}
          />
        )}
        {effectiveRole === 'directeur' && (
          <Sidebar
            activeTab={activeDirectorTab}
            onTabChange={navigate}
          />
        )}
      </ErrorBoundary>

      {/* Main Area with ErrorBoundary */}
      <div key={authProfile?.id || 'anon'} className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <Header
          currentRole={effectiveRole}
          onRoleChange={switchPortal}
          onNavigateTab={handleHeaderNavigate}
          onReturnToLanding={() => setViewMode('landing')}
        />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <ErrorBoundary name="Contenu principal">
            {effectiveRole === 'enseignant' && renderTeacherContent()}
            {effectiveRole === 'caissier' && renderCaissierContent()}
            {effectiveRole === 'parent' && renderParentContent()}
            {effectiveRole === 'directeur' && renderDirectorContent()}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary name="EcoSurv">
      <QueryClientProvider client={queryClient}>
        <AppContent />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;

