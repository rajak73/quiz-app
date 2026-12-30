const { test, expect } = require('@playwright/test');

// Study Mode needs no account: everything here runs without signing up.
test.describe('Guest', () => {
  test.beforeEach(async ({ page }) => {
    page.on('dialog', d => d.accept());
  });

  test('can study without an account and is asked to log in for Compete', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });

    expect(page.url()).toContain('/index.html');
    await expect(page.locator('#user-name-display')).toHaveText('Guest');
    await expect(page.locator('#study-empty-help')).toBeVisible();
    await expect(page.locator('#logout-btn')).toHaveText('Log in');

    await page.click('#mode-tab-compete');
    await expect(page.locator('#compete-login-prompt')).toBeVisible();
    await expect(page.locator('#public-test-card')).toBeHidden();
  });

  test('demo questions load from the sample sheet', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.click('#try-demo-btn');

    await expect(page.locator('#upload-file-main-btn')).toHaveText('Loaded: sample-questions.csv', { timeout: 15000 });
    await expect(page.locator('.subject-btn.active')).toHaveAttribute('data-subject', 'Demo GK');
    await expect(page.locator('#study-empty-help')).toBeHidden();
    const sheets = await page.evaluate(() => allQuestionsData.map(s => [s.sheetName, s.questions.length]));
    expect(sheets).toEqual([['Indian Polity and History', 9], ['Geography and Science', 9]]);
  });

  test('a valid upload stays usable when browser storage is full', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.click('#try-demo-btn');
    await expect(page.locator('#upload-file-main-btn')).toHaveText('Loaded: sample-questions.csv', { timeout: 15000 });
    await page.evaluate(() => {
      for (const size of [100000, 1000, 10]) {
        try {
          for (let i = 0; ; i++) localStorage.setItem(`fill-${size}-${i}`, 'x'.repeat(size));
        } catch (e) { if (e.name !== 'QuotaExceededError') throw e; }
      }
    });

    const message = page.waitForEvent('dialog');
    await page.setInputFiles('#universal-file-input', {
      name: 'second.csv', mimeType: 'text/csv',
      buffer: Buffer.from(require('fs').readFileSync('../frontend/samples/sample-questions.csv', 'utf8').replace('Indian Polity and History', 'Second sheet')),
    });
    expect((await message).message()).toMatch(/storage is full/i);
    await expect(page.locator('#upload-file-main-btn')).toHaveText('Loaded: second.csv');
    expect(await page.evaluate(() => allQuestionsData[0].sheetName)).toBe('Second sheet');
    expect(await page.evaluate(() => localStorage.getItem('activeFile_Demo GK'))).toBeNull();
  });

  test('chat shows markup from the question or the model as text', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      showPopup('aiResult');
      setupChatUI('<img src=x onerror="window.pwned=1">');
      await typeWriterEffect(createBubble('ai'), formatChatText('**Bold** <script>window.pwned=2</script>'));
    });

    const chat = page.locator('#ai-answer-content');
    await expect(chat.locator('img, script')).toHaveCount(0);
    await expect(chat.locator('strong')).toHaveText('Bold');
    await expect(chat).toContainText('<img src=x onerror="window.pwned=1">');
    await expect(chat).toContainText('<script>window.pwned=2</script>');
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  });

  test('follows the system dark setting and the theme toggle', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    // The body fades between themes, so wait for the transition to end.
    await expect.poll(background).toBe('rgb(15, 23, 42)');
    await page.click('#floating-theme-toggle');
    await expect.poll(background).toBe('rgb(255, 255, 255)');
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(background).toBe('rgb(255, 255, 255)');
  });

  test('logging out keeps Study data', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.setItem('subjects', JSON.stringify(['Kept Subject']));
      localStorage.setItem('testHistory_Kept Subject', '[]');
      localStorage.setItem('isAuthenticated', 'true');
      localStorage.setItem('userName', 'Someone');
    });
    await page.reload({ waitUntil: 'networkidle' });

    await page.click('#logout-btn');
    await page.waitForURL('**/login.html');
    const kept = await page.evaluate(() => [
      localStorage.getItem('subjects'), localStorage.getItem('testHistory_Kept Subject'),
      localStorage.getItem('isAuthenticated'), localStorage.getItem('userName'),
    ]);
    expect(kept).toEqual(['["Kept Subject"]', '[]', null, null]);
  });
});
