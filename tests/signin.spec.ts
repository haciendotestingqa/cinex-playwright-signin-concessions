import { attachEvidence, expect, linkXray, test } from '../src/fixtures/xray';
import { HomePage } from '../src/pages/home.page';
import { LoginPage } from '../src/pages/login.page';

/**
 * Sign-in TE → Jira [CINEX-38](https://haciendotestingqa.atlassian.net/browse/CINEX-38)
 * - PR26 (CINEX-27): Sign-in entry modal
 * - PR27 (CINEX-28): email/password login (.env)
 *
 * Auth gatekeeper for purchase flows (Concessions requires a session).
 */
test.describe('Demo · Sign-in (PR26–PR27) → TE CINEX-38', () => {
  test('Cinex-WEB-PR26 — Sign-in entry modal', async ({ page }, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR26');
    const home = new HomePage(page);
    const login = new LoginPage(page);

    await home.gotoHome();
    await expect(home.signInLink).toBeVisible();
    await attachEvidence(home.signInLink, testInfo);
    await home.signInLink.click();

    const loginUi = login
      .popup()
      .or(page.getByRole('dialog').filter({ hasText: /ingresar|iniciar|login|correo|email/i }))
      .or(page.locator('input[type="email"], input[type="password"]').first());
    await expect(loginUi.first()).toBeVisible({ timeout: 15_000 });
  });

  test('Cinex-WEB-PR27 — Sign in with email and password', async ({ page }, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR27');
    const email = process.env.CINEX_USER_EMAIL;
    const password = process.env.CINEX_USER_PASSWORD;
    test.skip(!email || !password, 'Set CINEX_USER_EMAIL and CINEX_USER_PASSWORD in .env');

    const home = new HomePage(page);
    const login = new LoginPage(page);
    await home.gotoHome();
    await login.ensureLoggedIn(email!, password!);

    await expect(home.signInLink).toBeHidden({ timeout: 30_000 });
    const header = page.locator('header.header, header').first();
    await expect(header).toBeVisible();
    await attachEvidence(header, testInfo, { fullWidth: true, maxHeight: 140 });
  });
});
