import type { DataCenter, MetaResponse, World } from '../api/types'

const HOME_DATA_CENTERS = new Set(['chaos', 'light'])

export interface HomeWorldGroup {
  dataCenter: DataCenter
  worlds: World[]
}

export function getHomeWorldGroups(meta: MetaResponse | null): HomeWorldGroup[] {
  if (!meta) {
    return []
  }
  return meta.dataCenters
    .filter((dataCenter) => HOME_DATA_CENTERS.has(dataCenter.id))
    .map((dataCenter) => ({ dataCenter, worlds: dataCenter.worlds }))
}

export function getHomeWorlds(meta: MetaResponse | null): World[] {
  return getHomeWorldGroups(meta).flatMap((group) => group.worlds)
}
