import type { TFunction } from 'i18next'

import type { AppError } from '../store/planner'

/** Put the server `detail` into the main message for 400/404 (contract v2 §3). */
function withDetail(message: string, detail?: string): string {
  const trimmed = detail?.trim()
  return trimmed ? `${message} ${trimmed}` : message
}

export function describeError(error: AppError, t: TFunction): string {
  switch (error.kind) {
    case 'infeasible':
      return withDetail(t('errors.infeasible', { moves: error.maxMoves ?? 0 }), error.detail)
    case 'itemsUnavailable':
      return t('errors.itemsUnavailableText')
    case 'busy':
      return error.retryAfterSec
        ? t('errors.busyRetry', { seconds: error.retryAfterSec })
        : t('errors.busy')
    case 'prices':
      return t('errors.prices')
    case 'notFound':
      return withDetail(t('errors.notFound'), error.detail)
    case 'badRequest':
      return withDetail(t('errors.badRequest'), error.detail)
    case 'network':
      return t('errors.network')
    case 'server':
      return withDetail(t('errors.server'), error.detail)
    case 'solver':
      return t('errors.solver')
    default:
      return t('errors.unknown')
  }
}
