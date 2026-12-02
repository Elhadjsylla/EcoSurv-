import React from 'react';
import { EcranEtatEcole } from './EcranEtatEcole';
import { useAuthStore } from '../../store/useAuthStore';

/** École suspendue par EcoSurv (statut d'activation « suspendue ») : distincte de l'attente d'activation et de l'abonnement expiré. */
export const EcoleSuspendueScreen: React.FC = () => {
  const nomEcole = useAuthStore((s) => s.ecole?.nom);
  return (
    <EcranEtatEcole titre="Votre établissement est suspendu" nomEcole={nomEcole}>
      <p>L'accès de votre établissement a été suspendu par EcoSurv.</p>
      <p>Si vous pensez qu'il s'agit d'une erreur, contactez EcoSurv.</p>
    </EcranEtatEcole>
  );
};
