/**
 * The notice bar's content, kept away from the DOM so it can be checked.
 *
 * The bar can offer the user a choice (Reload / Keep mine), and the buttons
 * only make sense next to the sentence that asks the question. It shipped once
 * showing the two buttons and nothing else — see the `[hidden]` note in
 * style.css for why — so the message and the actions now travel together in
 * one value instead of as two arguments that can drift apart.
 */

export type NoticeTone = 'info' | 'error'

export interface NoticeState {
  /** What the bar says. Never empty; `hasBareActions` is the guard. */
  message: string
  tone: NoticeTone
  /** Whether the Reload / Keep mine buttons are shown alongside the message. */
  actions: boolean
  /** Whether the "Save here anyway" button is shown; see `newerDataNotice`. */
  unlock?: boolean
}

/** Another tab wrote the storage key, so autosave here is paused. */
export const CONFLICT_NOTICE: NoticeState = {
  message: 'Changed in another tab — autosave is paused here.',
  tone: 'error',
  actions: true,
}

/**
 * Storage holds a newer build's data, so this tab is not saving. It stays up
 * until the user takes the one way out it offers.
 */
export function newerDataNotice(message: string): NoticeState {
  return { message, tone: 'error', actions: false, unlock: true }
}

/** The user chose Reload, and the other tab's version is now loaded. */
export const RELOADED_NOTICE: NoticeState = {
  message: 'Reloaded the version from the other tab.',
  tone: 'info',
  actions: false,
}

/**
 * True when a state would put buttons on screen with nothing to explain them.
 * That is the regression this module exists to make visible.
 */
export function hasBareActions(state: NoticeState): boolean {
  return state.actions && state.message.trim() === ''
}

/**
 * Whether the bar should hide itself after a few seconds. A notice that only
 * reports can go; one that is waiting for the user to make a choice stays
 * until they act on it.
 */
export function isTransient(state: NoticeState): boolean {
  return state.tone === 'info' && !state.actions
}
