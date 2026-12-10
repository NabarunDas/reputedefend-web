"use server"

import { loadTelloyaNavState, type TelloyaNavState } from "./telloya-nav-state"

export type { TelloyaNavState }

/** Read-only. The navigation uses this entitlement and does not grant a workspace. */
export async function loadTelloyaNavPhaseAction(): Promise<TelloyaNavState> {
  return loadTelloyaNavState()
}
