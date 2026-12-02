import React, { useState, useEffect } from 'react';
import { Menu } from 'lucide-react';
import { AdminSidebar, AdminTab } from '../../components/admin/AdminSidebar';
import { AdminDashboardPage } from './AdminDashboardPage';
import { AdminEcolesPage, AdminEcoleItem } from './AdminEcolesPage';
import { AdminUsersPage, AdminUserRow } from './AdminUsersPage';
import { AdminAbonnementsPage } from './AdminAbonnementsPage';
import { AdminAuditPage } from './AdminAuditPage';
import { supabase } from '../../lib/supabase';
import { Logo } from '../../components/ui/Logo';
import { useThemeStore } from '../../store/useThemeStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useNavigationStore } from '../../store/useNavigationStore';
import { chargerAbonnementsEcoles, type AbonnementEcole } from '../../lib/abonnementAdmin';

interface SuperAdminConsoleProps {
  onReturnToLanding?: () => void;
}

/**
 * Garde : la console n'est montée que pour un profil super_admin. Sinon, rien n'est affiché ni chargé,
 * et l'utilisateur est renvoyé vers son portail (ou vers la connexion sans session).
 * Les données restent de toute façon protégées par la RLS côté base.
 */
export const SuperAdminConsole: React.FC<SuperAdminConsoleProps> = (props) => {
  const role = useAuthStore((s) => s.profile?.role);

  useEffect(() => {
    if (role === 'super_admin') return;
    if (role) {
      useNavigationStore.getState().navigateToUserPortal(role);
    } else {
      useNavigationStore.getState().navigateToLogin();
    }
  }, [role]);

  if (role !== 'super_admin') return null;
  return <SuperAdminConsoleContent {...props} />;
};

const SuperAdminConsoleContent: React.FC<SuperAdminConsoleProps> = ({ onReturnToLanding }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [ecoles, setEcoles] = useState<AdminEcoleItem[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [abonnementsErreur, setAbonnementsErreur] = useState(false);
  const theme = useThemeStore((s) => s.theme);

  const fetchAdminData = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      // 1. Fetch schools from Supabase
      const { data: ecolesData, error: ecolesError } = await supabase
        .from('ecoles')
        .select('*')
        .order('created_at', { ascending: false });

      // 2. Fetch profiles from Supabase
      const { data: profilsData, error: profilsError } = await supabase
        .from('profils')
        .select('*');

      // 3. État d'abonnement CALCULÉ (le statut « expiré » n'est jamais stocké) : un échec n'empêche pas le reste de s'afficher.
      const abonnements = new Map<string, AbonnementEcole>();
      try {
        (await chargerAbonnementsEcoles()).forEach((a) => abonnements.set(a.ecole_id, a));
        setAbonnementsErreur(false);
      } catch (err) {
        console.warn('[SuperAdminConsole] État des abonnements indisponible:', err);
        setAbonnementsErreur(true);
      }

      if (ecolesError || profilsError) {
        setLoadError(true);
      } else {
        setLastUpdated(new Date());
      }

      if (!ecolesError && ecolesData) {
        const mappedEcoles: AdminEcoleItem[] = ecolesData.map((e: any) => {
          const directeur = profilsData?.find((p: any) => p.ecole_id === e.id && p.role === 'directeur');
          return {
            id: e.id,
            nom: e.nom,
            ville: e.ville || '—',
            telephone: e.telephone,
            email: e.email,
            statut_activation: e.statut_activation || 'active',
            statut_abonnement: e.statut_abonnement || 'essai',
            created_at: e.created_at,
            directeur_nom: directeur ? `${directeur.prenom} ${directeur.nom}` : 'Non assigné',
            directeur_email: directeur?.email || e.email,
            etat_abonnement: abonnements.get(e.id)?.etat,
            palier_code: abonnements.get(e.id)?.palier_code ?? null,
            essai_fin: abonnements.get(e.id)?.essai_fin ?? null,
            periode_fin: abonnements.get(e.id)?.periode_fin ?? null,
            offert_jusqu: abonnements.get(e.id)?.offert_jusqu ?? null,
            eleves_actifs: abonnements.get(e.id)?.eleves_actifs,
            declaration_en_attente: abonnements.get(e.id)?.declaration_en_attente ?? false,
          };
        });
        setEcoles(mappedEcoles);
      }

      if (!profilsError && profilsData) {
        const mappedUsers: AdminUserRow[] = profilsData.map((p: any) => {
          const ecole = ecolesData?.find((e: any) => e.id === p.ecole_id);
          return {
            id: p.id,
            nom: p.nom,
            prenom: p.prenom,
            email: p.email || '—',
            role: p.role,
            telephone: p.telephone,
            ecole_nom: ecole?.nom,
            actif: p.actif ?? true,
          };
        });
        setUsers(mappedUsers);
      }
    } catch (err) {
      console.warn('[SuperAdminConsole] Erreur chargement données:', err);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased selection:bg-[#1D4ED8] selection:text-white">
      {/* Sidebar dedicated to Super Admin (Responsive: Desktop standard, Mobile slide-over drawer) */}
      <AdminSidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onReturnToLanding={onReturnToLanding}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        aTraiterCount={ecoles.filter((e) => e.declaration_en_attente).length}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        {/* Mobile Top Header */}
        <header className="md:hidden flex items-center justify-between p-3.5 px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-2 -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              aria-label="Ouvrir le menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              <Logo variant={theme === 'dark' ? 'inverse' : 'couleur'} height={24} />
            </div>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 border border-blue-200 dark:border-blue-800">
            Super administrateur
          </span>
        </header>

        {/* Tab View Content */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden w-full">
          {activeTab === 'dashboard' && (
            <AdminDashboardPage
              onNavigateTab={setActiveTab}
              ecoles={ecoles}
              users={users}
              isLoading={isLoading}
              loadError={loadError}
              lastUpdated={lastUpdated}
              onRefresh={fetchAdminData}
            />
          )}

          {activeTab === 'ecoles' && (
            <AdminEcolesPage
              ecoles={ecoles}
              onRefresh={fetchAdminData}
              isLoading={isLoading}
            />
          )}

          {activeTab === 'utilisateurs' && (
            <AdminUsersPage
              users={users}
              onRefresh={fetchAdminData}
            />
          )}

          {activeTab === 'abonnements' && (
            <AdminAbonnementsPage
              ecoles={ecoles}
              onRefresh={fetchAdminData}
              isLoading={isLoading}
              abonnementsErreur={abonnementsErreur}
            />
          )}

          {activeTab === 'audit' && (
            <AdminAuditPage />
          )}
        </main>
      </div>
    </div>
  );
};
