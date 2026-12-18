import { test, expect } from '@playwright/test'
test('live local Ollama mix and browser render', async ({ page }) => {
  test.skip(process.env.STRIDE_LIVE_OLLAMA !== '1', 'Requires local DeepSeek R1 on port 11439')
  test.setTimeout(150000)
  await page.goto('/')
  await expect(page.locator('#name')).toHaveText('Hill repeats')
  await page.click('#aiPanel summary')
  await page.fill('#endpoint', 'http://127.0.0.1:11439/v1')
  await page.fill('#model', 'deepseek-r1:latest')
  await page.click('#compose')
  await expect(page.locator('#compose')).toBeEnabled({ timeout: 110000 })
  await expect(page.locator('#mixStatus')).toContainText('Mix ready')
  await page.selectOption('#length', '1')
  await page.click('#generate')
  await expect(page.locator('#player')).toBeVisible({ timeout: 25000 })
  await expect
    .poll(() => page.locator('#audio').evaluate((audio: HTMLAudioElement) => audio.duration))
    .toBeGreaterThan(59)
})
