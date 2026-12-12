/**
 * Recette (EVO-058) : le profil courant est-il testeur, son compte un compte de test ? Fourni par l'espace connecté
 * (`AccessPages`) aux écrans qui n'ont pas le profil sous la main : avis de testeur d'un module (bibliothèque, séance),
 * mention des invitations d'un testeur (suiveurs).
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Callout } from '../../design/kit';

export interface TesterState { tester: boolean; testAccount: boolean }

const TesterContext = createContext<TesterState>({ tester: false, testAccount: false });

export function TesterProvider({ tester, testAccount, children }: { tester?: boolean; testAccount?: boolean; children: ReactNode }) {
  const value = useMemo(() => ({ tester: tester === true, testAccount: testAccount === true }), [tester, testAccount]);
  return <TesterContext.Provider value={value}>{children}</TesterContext.Provider>;
}

export const useTester = () => useContext(TesterContext);

/** Mention d'une invitation envoyée par un testeur : le compte créé sera un compte de test, testeur lui aussi. */
export function TesterInviteNote() {
  return <Callout tone="info">Invitation de testeur : ce compte sera un compte de test, testeur lui aussi.</Callout>;
}
