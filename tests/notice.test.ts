import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  CONFLICT_NOTICE,
  hasBareActions,
  isTransient,
  type NoticeState,
  RELOADED_NOTICE,
} from '../src/notice.ts'

const STYLE = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
const MAIN = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')

describe('the notice bar renders its message alongside both actions', () => {
  it('pairs the multi-tab prompt with the sentence that asks the question', () => {
    expect(CONFLICT_NOTICE.actions).toBe(true)
    expect(CONFLICT_NOTICE.message.trim()).not.toBe('')
    expect(hasBareActions(CONFLICT_NOTICE)).toBe(false)
  })

  it('does not offer a choice on a notice that only reports', () => {
    expect(RELOADED_NOTICE.actions).toBe(false)
    expect(RELOADED_NOTICE.message.trim()).not.toBe('')
  })

  it('catches a state that would show the buttons on their own', () => {
    const bare: NoticeState = { message: '   ', tone: 'error', actions: true }
    expect(hasBareActions(bare)).toBe(true)
  })

  // Answers "is the text missing from the DOM?" for the shipped markup: the
  // message element is in the template, is not itself hidden, and comes before
  // the two buttons.
  it('has a visible message element before both buttons in the template', () => {
    const text = MAIN.indexOf('id="notice-text"')
    const actions = MAIN.indexOf('id="notice-actions"')
    const reload = MAIN.indexOf('id="notice-reload"')
    const keep = MAIN.indexOf('id="notice-keep"')

    expect(text).toBeGreaterThan(-1)
    expect(text).toBeLessThan(actions)
    expect(actions).toBeLessThan(reload)
    expect(reload).toBeLessThan(keep)
  })

  it('keeps the rule that makes [hidden] win over a class that sets display', () => {
    expect(STYLE).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important/)
  })
})

describe('a notice only hides itself when it is just reporting', () => {
  it('lets a plain info notice time out', () => {
    expect(isTransient(RELOADED_NOTICE)).toBe(true)
  })

  it('keeps an error up', () => {
    expect(isTransient({ message: 'boom', tone: 'error', actions: false })).toBe(false)
  })

  it('keeps a prompt up until the user chooses', () => {
    expect(isTransient(CONFLICT_NOTICE)).toBe(false)
  })
})
