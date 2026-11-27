import type { TFunction } from 'i18next'

import type { AppError } from '../store/planner'

export function describeError(error: AppError, t: TFunction): string {
  switch (error.kind) {
    case 'infeasible':
      return t('errors.infeasible', { moves: error.maxMoves ?? 0 })
    case 'itemsUnavailable':
      return t('errors.itemsUnavailableText')
    case 'busy':
      return t('errors.busy')
    case 'prices':
      return t('errors.prices')
    case 'notFound':
      return t('errors.notFound')
    case 'badRequest':
      return t('errors.badRequest')
    case 'network':
      return t('errors.network')
    case 'server':
      return t('errors.server')
    case 'solver':
      return t('errors.solver')
    default:
      return t('errors.unknown')
  }
}
