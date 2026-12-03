/**
 * Accessibility and mobile-geometry pass (Track D of the S+ review).
 *
 * axe-core (pinned devDependency) is injected into the page and run with the
 * WCAG 2.1 A/AA tags on both themes at a desktop and a phone width. Only
 * critical/serious violations fail the test; everything found is printed so
 * the run log carries the full list.
 *
 * The geometry test matters because Playwright scrolls elements into view
 * before clicking: a control can be "clickable" in a test yet sit outside the
 * 390 px viewport in reality. So the bounding boxes are asserted to be inside
 * the viewport, and an elementFromPoint hit-test proves the centre of the Run
 * button is the button itself, not whatever overlaps it.
 */

import { createRequire } from 'node:module'

import { expect, test, type Page } from '@playwright/test'

const require = createRequire(import.meta.url)
const AXE_PATH = require.resolve('axe-core/axe.min.js')

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'phone-390', width: 390, height: 844 },
] as const

const THEMES = ['dark', 'light'] as const

interface AxeViolation {
  id: string
  impact: string | undefined
  help: string
  count: number
}

async function runAxe(page: Page): Promise<AxeViolation[]> {
  // The app's CSP is `script-src 'self'` (no unsafe-inline), so axe cannot be
  // injected as an inline script. Serve it from the page's own origin instead:
  // the route fulfills the request with the pinned axe.min.js, and the browser
  // sees a same-origin script, which 'self' allows.
  await page.route('**/axe-inject.js', async (route) => {
    await route.fulfill({ path: AXE_PATH, contentType: 'text/javascript' })
  })
  await page.addScriptTag({ url: '/axe-inject.js' })
  return page.evaluate(async () => {
    const w = window as unknown as {
      axe: {
        run: (
          context: unknown,
          options: unknown,
        ) => Promise<{
          violations: { id: string; impact?: string; help: string; nodes: unknown[] }[]
        }>
      }
    }
    const results = await w.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      count: v.nodes.length,
    }))
  })
}

/** Load the page with the given colour scheme, so `prefers-color-scheme` picks the theme. */
async function loadWithTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.emulateMedia({ colorScheme: theme })
  await page.goto('/')
  await page.locator('#editor .cm-content').waitFor()
  await expect(page.locator('html')).toHaveAttribute(
    'data-theme',
    theme === 'light' ? 'light' : 'dark',
  )
}

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`axe WCAG 2.1 A/AA: ${vp.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await loadWithTheme(page, theme)

      const violations = await runAxe(page)
      for (const v of violations) {
        console.log(`axe ${vp.name} ${theme}: ${v.id} (${v.impact ?? '?'}) x${v.count} — ${v.help}`)
      }
      const blocking = violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      )
      expect(blocking).toEqual([])
    })
  }
}

test('at 390px every toolbar control is inside the viewport and Run is hit-testable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadWithTheme(page, 'dark')

  for (const selector of ['#filename', '#open', '#download', '#run', '#stop', '#run-mode', '#font-smaller', '#font-larger', '#theme-toggle', '#about-open']) {
    const box = await page.locator(selector).boundingBox()
    expect(box, `${selector} has a box`).not.toBeNull()
    if (box === null) return
    expect(box.x, `${selector} left edge`).toBeGreaterThanOrEqual(0)
    expect(box.y, `${selector} top edge`).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, `${selector} right edge`).toBeLessThanOrEqual(390)
    expect(box.y + box.height, `${selector} bottom edge`).toBeLessThanOrEqual(844)
  }

  // Playwright would scroll #run into view before clicking, so prove the tap
  // lands on the button itself at its on-screen position.
  const run = page.locator('#run')
  const box = await run.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const hit = await page.evaluate(
    (point) => {
      const el = document.elementFromPoint(point.x, point.y)
      return el?.closest('button')?.id ?? null
    },
    { x: centre.x, y: centre.y },
  )
  expect(hit).toBe('run')
})

for (const theme of THEMES) {
  test(`axe WCAG 2.1 A/AA: About dialog, ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loadWithTheme(page, theme)
    await page.getByRole('button', { name: /About/i }).click()
    await expect(page.getByRole('dialog')).toBeVisible()

    const violations = await runAxe(page)
    for (const v of violations) {
      console.log(`axe about ${theme}: ${v.id} (${v.impact ?? '?'}) x${v.count} — ${v.help}`)
    }
    const blocking = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    expect(blocking).toEqual([])
  })
}
