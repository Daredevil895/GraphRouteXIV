import type { DataCenter, MetaResponse, World } from '../api/types'

export interface HomeWorldGroup {
  dataCenter: DataCenter
  worlds: World[]
}

/** Every data center is a valid home (ADR 0008): the travel matrix is physical, not EU-only. */
export function getHomeWorldGroups(meta: MetaResponse | null): HomeWorldGroup[] {
  if (!meta) {
    return []
  }
  return meta.dataCenters.map((dataCenter) => ({ dataCenter, worlds: dataCenter.worlds }))
}

export function getHomeWorlds(meta: MetaResponse | null): World[] {
  return getHomeWorldGroups(meta).flatMap((group) => group.worlds)
}
