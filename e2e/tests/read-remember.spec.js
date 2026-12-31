const { test, expect } = require('@playwright/test');

const SCHEDULE_KEY = 'rrSchedule_Demo GK';
const FIRST = 'Which body adopted the Constitution of India?';
const SECOND = 'Who was the first President of India?';

async function openQuickRevision(page) {
  await page.click('#g-control-center-fab');
  await page.click('#g-menu-revision-btn');
  await expect(page.locator('#read-remember-page')).toBeVisible();
}

// Read & Remember's spaced repetition runs on the demo sheet, without an account.
test.describe('Read & Remember review', () => {
  // Each test loads the demo sheet and grades cards; the second also reloads the page.
  test.describe.configure({ timeout: 120000 });

  test.beforeEach(async ({ page }) => {
    page.on('dialog', d => d.accept());
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.click('#try-demo-btn');
    await expect(page.locator('#upload-file-main-btn')).toHaveText('Loaded: sample-questions.csv', { timeout: 15000 });
  });

  test('shows due cards, hides answers until asked, and schedules Again and Got it', async ({ page }) => {
    await openQuickRevision(page);
    const cards = page.locator('#read-remember-content .qa-pair');
    const summary = page.locator('#read-remember-content .rr-review-summary');
    await expect(cards).toHaveCount(9);
    await expect(page.locator('#read-remember-content .rr-review-actions')).toHaveCount(0);

    await page.click('#fab');
    await page.click('label:has(#rr-review-toggle)');
    await expect(summary).toHaveText('9 of 9 cards due. Recall the answer, then tap Show answer.');

    const first = cards.first();
    await expect(first).toContainText(FIRST);
    await expect(first.locator('.answer-text')).toBeHidden();
    await expect(first.locator('.rr-grade-btn')).toHaveCount(2);
    await expect(first.locator('.rr-grade-btn').first()).toBeHidden();
    await first.locator('.rr-show-answer').click();
    await expect(first.locator('.answer-text')).toBeVisible();
    await first.locator('[data-remembered="yes"]').click();

    await expect(cards).toHaveCount(8);
    await expect(summary).toHaveText('That card comes back tomorrow. 8 of 9 cards due. Recall the answer, then tap Show answer.');
    await expect(page.locator('#read-remember-content')).not.toContainText(FIRST);

    await expect(cards.first()).toContainText(SECOND);
    await cards.first().locator('.rr-show-answer').click();
    await cards.first().locator('[data-remembered="no"]').click();
    await expect(cards).toHaveCount(8);
    await expect(cards.last()).toContainText(SECOND);
    await expect(cards.last().locator('.answer-text')).toBeHidden();
    await expect(summary).toContainText('That card comes back again today.');

    const schedule = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), SCHEDULE_KEY);
    expect(Object.keys(schedule).sort()).toEqual([FIRST, SECOND].sort());
    expect(schedule[FIRST].box).toBe(2);
    expect(schedule[SECOND].box).toBe(1);
    const dayMs = 24 * 60 * 60 * 1000;
    expect(schedule[FIRST].due - schedule[SECOND].due).toBeGreaterThan(dayMs - 60000);
    expect(schedule[FIRST].due - schedule[SECOND].due).toBeLessThan(dayMs + 60000);
  });

  test('brings a card back once its wait is over and remembers review mode', async ({ page }) => {
    await openQuickRevision(page);
    await page.click('#fab');
    await page.click('label:has(#rr-review-toggle)');
    const cards = page.locator('#read-remember-content .qa-pair');
    await cards.first().locator('.rr-show-answer').click();
    await cards.first().locator('[data-remembered="yes"]').click();
    await expect(cards).toHaveCount(8);

    // Box 2 waits one day, box 3 waits three: move the clock by rewriting the stored due time.
    const shift = ms => page.evaluate(([k, by]) => {
      const s = JSON.parse(localStorage.getItem(k));
      for (const q of Object.keys(s)) s[q].due -= by;
      localStorage.setItem(k, JSON.stringify(s));
    }, [SCHEDULE_KEY, ms]);
    await shift(24 * 60 * 60 * 1000 + 1000);
    await page.reload({ waitUntil: 'networkidle' });
    await openQuickRevision(page);
    await expect(page.locator('#rr-review-toggle')).toBeChecked();
    await expect(cards).toHaveCount(9);
    await expect(cards.first()).toContainText(FIRST);

    await cards.first().locator('.rr-show-answer').click();
    await cards.first().locator('[data-remembered="yes"]').click();
    await expect(page.locator('#read-remember-content .rr-review-summary')).toContainText('That card comes back in 3 days.');
    const box = await page.evaluate(([k, q]) => JSON.parse(localStorage.getItem(k))[q].box, [SCHEDULE_KEY, FIRST]);
    expect(box).toBe(3);

    // Turning review mode off shows every question again, answers included.
    await page.click('#fab');
    await page.click('label:has(#rr-review-toggle)');
    await expect(cards).toHaveCount(9);
    await expect(cards.first().locator('.answer-text')).toBeVisible();
  });
});
