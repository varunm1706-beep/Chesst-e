import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { Chess, type Square } from 'chess.js'
import type { ModeId, Question } from '../src/contracts'

const rows: Record<string, { value: string | number | string[] }> = JSON.parse(
  execFileSync('python', ['-c',
    "import sqlite3,json; db=sqlite3.connect('data/questions.sqlite3'); print(json.dumps({id:json.loads(answer) for id,answer in db.execute('select id, answer from questions')}))",
  ], { encoding: 'utf-8' }),
)
const modes: ModeId[] = ['evaluation', 'elo', 'mate', 'hunter', 'opening', 'judge']
const evidence = process.env.CHESSTLE_SCREENSHOTS || '.cache/screenshots'

async function screenshot(page: Page, name: string) {
  await page.screenshot({ path: `${evidence}/${name}.jpg`, type: 'jpeg', quality: 90, animations: 'disabled' })
}

function quiet(page: Page) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', item => { if (item.type() === 'error') errors.push(item.text()) })
  return errors
}

async function pickMove(page: Page, q: Question, move: string, drag = false) {
  const start = page.locator(`[data-square="${move.slice(0, 2)}"]`)
  const end = page.locator(`[data-square="${move.slice(2, 4)}"]`)
  if (drag) {
    const from = (await start.boundingBox())!
    const to = (await end.boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
    await page.mouse.up()
  } else {
    await start.click()
    const chess = new Chess(q.fen)
    const legal = new Set(chess.moves({ square: move.slice(0, 2) as Square, verbose: true }).map(item => item.to))
    const invalid = ['a1', 'h1', 'a8', 'h8'].find(square => square !== move.slice(0, 2) && !legal.has(square as Square))!
    await page.locator(`[data-square="${invalid}"]`).click()
    await expect(page.getByRole('button', { name: 'Submit move' })).toBeDisabled()
    // Retarget the piece by clicking outside the board selection and then the origin.
    const pressed = page.locator('[data-square][aria-pressed="true"]')
    if (await pressed.count()) await pressed.click()
    await start.click()
    await end.click()
  }
  if (move[4]) {
    const type = ({ q: 'queen', r: 'rook', n: 'knight', b: 'bishop' })[move[4]]
    await page.getByRole('button', { name: new RegExp(`Promote to (White|Black) ${type}`) }).click()
  }
  await expect(page.getByRole('button', { name: 'Submit move' })).toBeEnabled()
}

async function replayMatch(page: Page) {
  await page.getByRole('button', { name: 'Next move', exact: true }).click()
  await expect(page.locator('.replay-ply')).toHaveText(/^1\//)
  await page.getByRole('button', { name: 'Previous move' }).click()
  await expect(page.locator('.replay-ply')).toHaveText('Start position')
  await page.getByRole('button', { name: 'Autoplay', exact: true }).click()
  await expect(page.locator('.replay-ply')).toHaveText(/^1\//)
  await page.getByRole('button', { name: 'Pause autoplay' }).click()
  await page.getByRole('button', { name: 'Restart replay' }).click()
  await expect(page.locator('.replay-ply')).toHaveText('Start position')
}

async function answer(page: Page, q: Question, drag = false) {
  const { value } = rows[q.id]
  switch (q.mode) {
    case 'evaluation':
      await page.getByRole('slider', { name: 'Estimated evaluation' }).fill(String(Math.round(Number(value) * 20) / 20))
      break
    case 'elo':
      await replayMatch(page)
      await page.getByRole('spinbutton', { name: 'Estimated rating' }).fill(String(value))
      break
    case 'mate':
      await page.getByRole('button', { name: String(value), exact: true }).click()
      break
    case 'hunter':
      await pickMove(page, q, (value as string[])[0], drag)
      break
    case 'opening': {
      const choice = q.options.find(option => option.id === (value as string[])[0])!
      await page.getByRole('searchbox').fill(choice.aliases?.[0] || choice.name)
      await page.getByRole('button', { name: choice.name, exact: true }).click()
      break
    }
    case 'judge':
      await page.getByRole('button', { name: 'Replay move' }).click()
      await expect(page.locator('.replay-ply')).toHaveText(/^1\/1/)
      await page.getByRole('button', { name: String(value), exact: true }).click()
      break
  }
  await expect(page.locator('.move-badge')).toHaveCount(0)
  await page.getByRole('button', { name: q.mode === 'hunter' ? 'Submit move' : 'Submit guess' }).click()
  await expect(page.getByRole('heading', { name: 'Perfect round' })).toBeVisible()
  if (q.mode === 'hunter' || q.mode === 'judge') {
    await expect(page.locator('.move-badge')).toHaveAttribute('data-rating', q.mode === 'hunter' ? q.target : String(value))
  }
  if (q.mode === 'mate' || q.mode === 'opening') {
    await page.getByRole('button', { name: 'Replay solution' }).click()
    await expect(page.locator('.replay-ply')).toHaveText(/^1\//)
  }
  if (q.mode === 'elo') {
    await page.getByRole('button', { name: 'Next move', exact: true }).click()
    await expect(page.locator('.move-badge')).toBeVisible()
    await expect(page.locator('.head-to-head')).toContainText(String(value))
    await expect(page.locator('.explanation')).toContainText(/checkmate|resignation/)
  }
}

test('desktop home and six-round daily challenge survive refresh', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors = quiet(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Play daily challenge' })).toBeVisible()
  await expect(page.locator('.hero-date')).toContainText('ready')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await screenshot(page, 'desktop-home')
  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  const initial = page.waitForResponse(response => response.url().includes('/api/daily?'))
  await page.getByRole('link', { name: 'Play daily challenge' }).click()
  let daily = await (await initial).json()
  await expect(page.locator('.board-square')).toHaveCount(64)
  await screenshot(page, 'desktop-daily')
  for (const [index, mode] of modes.entries()) {
    const q: Question = daily.question
    expect(q.mode).toBe(mode)
    expect(q).not.toHaveProperty('answer')
    await answer(page, q)
    if (index === 0) {
      await page.reload()
      await expect(page.getByRole('heading', { name: 'Perfect round' })).toBeVisible()
      await expect(page.locator('.game-points')).toContainText('100')
    }
    const response = page.waitForResponse(item => item.url().endsWith('/api/daily/next'))
    await page.getByRole('button', { name: index === 5 ? 'See daily results' : 'Next round' }).click()
    daily = await (await response).json()
  }
  await expect(page.getByRole('heading', { name: 'Daily results' })).toBeVisible()
  await expect(page.locator('.total-score')).toHaveText('600/600')
  await expect(page.getByRole('list', { name: 'Daily round breakdown' }).locator('li')).toHaveCount(6)
  await screenshot(page, 'desktop-results')
  await page.getByRole('button', { name: 'Copy results' }).click()
  await expect(page.getByRole('button', { name: 'Copied results' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('600/600')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Daily results' })).toBeVisible()
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('link', { name: 'View today’s result' })).toBeVisible()
  expect(errors).toEqual([])
})

test('every practice mode plays and deals a different position', async ({ page }) => {
  const errors = quiet(page)
  await page.goto('/#practice')
  for (const mode of modes) {
    const response = page.waitForResponse(item => item.url().includes(`/api/practice?mode=${mode}`))
    await page.locator(`.mode-list a[href="#practice/${mode}"]`).click()
    const q = await (await response).json() as Question
    await answer(page, q, mode === 'hunter')
    await expect(page.locator('.practice-stats')).toContainText('1 played')
    const next = page.waitForResponse(item => item.url().includes(`/api/practice?mode=${mode}`))
    await page.getByRole('button', { name: 'Next puzzle' }).click()
    expect((await (await next).json()).id).not.toBe(q.id)
    await expect(page.locator('.game-top')).toContainText('Round 2')
    await page.getByRole('link', { name: 'All puzzles' }).click()
    await expect(page.getByRole('heading', { name: 'Practice room' })).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('mobile home and board remain usable with reduced motion', async ({ page }) => {
  const errors = quiet(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('.hero-date')).toContainText('ready')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await screenshot(page, 'mobile-home')
  await page.getByRole('link', { name: 'Play daily challenge' }).click()
  await expect(page.getByRole('heading', { name: 'Who has the edge?' })).toBeVisible()
  const board = (await page.getByRole('group', { name: 'Chessboard' }).boundingBox())!
  expect(board.width).toBeGreaterThan(300)
  expect(board.width).toBeCloseTo(board.height, 0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.getByRole('slider', { name: 'Board evaluation' }).fill('-1.6')
  await expect(page.locator('.guess-number span')).toHaveText('Black advantage')
  await screenshot(page, 'mobile-daily')
  await page.getByRole('button', { name: 'Submit guess' }).click()
  await expect(page.getByRole('region', { name: 'Round result' })).toBeVisible()
  expect(errors).toEqual([])
})

test('a transient API failure shows a reason and can be retried', async ({ page }) => {
  await page.route('**/api/daily?*', route => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Local game service temporarily unavailable.' }),
  }))
  await page.goto('/#daily')
  await expect(page.getByRole('alert')).toHaveText('Local game service temporarily unavailable.')
  await page.unroute('**/api/daily?*')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Who has the edge?' })).toBeVisible()
})

test('board notes toggle, clear and leave the answer untouched', async ({ page }) => {
  await page.goto('/#practice/hunter')
  const from = page.locator('[data-square="g1"]')
  const to = page.locator('[data-square="f3"]')
  async function arrow() {
    await from.hover()
    await page.mouse.down({ button: 'right' })
    await to.hover()
    await page.mouse.up({ button: 'right' })
  }
  await arrow()
  await expect(page.locator('[data-arrow="g1f3"]')).toHaveCount(1)
  await arrow()
  await expect(page.locator('[data-arrow]')).toHaveCount(0)
  await from.click({ button: 'right', modifiers: ['Shift'] })
  await expect(page.locator('.annotations rect')).toHaveAttribute('fill','#16aa56')
  await to.click()
  await expect(page.locator('.annotations rect')).toHaveCount(0)
  await page.getByRole('button', { name: 'Draw on board' }).click()
  await from.dragTo(to)
  await expect(page.locator('[data-arrow="g1f3"]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Submit move' })).toBeDisabled()
})

test('Move Hunter restores the submitted move and separates it from the solution', async ({ page }) => {
  const response = page.waitForResponse(item => item.url().includes('/api/practice?mode=hunter'))
  await page.goto('/#practice/hunter')
  const q: Question = await (await response).json()
  if (q.mode !== 'hunter') throw new Error('Expected a hunter position')
  const accepted = rows[q.id].value as string[]
  const moves = new Chess(q.fen).moves({ verbose: true }).map(move => move.lan)
  const guess = moves.find(move => !accepted.includes(move)) ?? accepted[0]
  await pickMove(page, q, guess)
  await page.getByRole('button', { name: 'Submit move' }).click()
  const badge = page.locator('.move-badge')
  await expect(badge).toBeVisible()
  const rating = await badge.getAttribute('data-rating')
  expect(rating === q.target).toBe(accepted.includes(guess))
  await page.reload()
  await expect(badge).toHaveAttribute('data-rating', rating!)
  await expect(page.locator(`[data-square="${guess.slice(2,4)}"]`)).toHaveClass(/board-square--last/)
  await page.getByRole('button', { name: 'Replay solution' }).click()
  await expect(badge).toHaveAttribute('data-rating', q.target)
  await page.getByRole('button', { name: 'Your move' }).click()
  await expect(badge).toHaveAttribute('data-rating', rating!)
  await screenshot(page, 'desktop-move-review')
})
