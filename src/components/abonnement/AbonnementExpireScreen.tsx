import React from 'react';
import { EcranEtatEcole } from './EcranEtatEcole';
import { useAbonnementStore } from '../../store/useAbonnementStore';
import { useAuthStore } from '../../store/useAuthStore';

/**
 * Écran des comptes qui ne sont pas directeur quand l'abonnement de l'école est expiré ou suspendu.
 * Aucune donnée n'est affichée ni chargée ; le directeur est la seule personne à pouvoir rétablir l'accès.
 */
export const AbonnementExpireScreen: React.FC = () => {
  const etat = useAbonnementStore((s) => s.abonnement?.etat);
  const nomEcole = useAuthStore((s) => s.ecole?.nom);

  if (etat === 'bloque') {
    return (
      <EcranEtatEcole titre="L'accès de l'établissement est suspendu" nomEcole={nomEcole}>
        <p>L'abonnement de l'école est suspendu. Contactez le directeur de votre établissement.</p>
      </EcranEtatEcole>
    );
  }
  return (
    <EcranEtatEcole titre="L'abonnement de l'école est expiré" nomEcole={nomEcole}>
      <p>Contactez le directeur de votre établissement pour rétablir l'accès.</p>
      <p>Aucune donnée n'a été supprimée.</p>
    </EcranEtatEcole>
  );
};
