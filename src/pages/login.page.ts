import type { Locator, Page } from '@playwright/test';

/**
 * Sign-in modal on Cinex WEB.
 * UI copy is Spanish; locators match what the user sees on the site.
 */
export class LoginPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  popup(): Locator {
    return this.page.locator('#login-register-popup');
  }

  signInLink(): Locator {
    return this.page
      .locator('header')
      .getByRole('link', { name: /ingresa|iniciar sesi[oó]n/i })
      .filter({ visible: true })
      .first();
  }

  async open() {
    await this.signInLink().click();
    await this.popup().waitFor({ state: 'visible' });
  }

  /** Fill email/password and submit (Aceptar). */
  async submit(email: string, password: string) {
    const popup = this.popup();
    await popup.waitFor({ state: 'visible', timeout: 15_000 });
    await popup.locator('#username').fill(email);
    await popup.locator('input[type="password"]:visible').first().fill(password);
    await popup.getByRole('button', { name: /^Aceptar$/i }).click();
    await popup.waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => undefined);
    await this.signInLink().waitFor({ state: 'hidden', timeout: 30_000 });
  }

  /** Open + submit only if the Sign-in link is still visible. */
  async ensureLoggedIn(email: string, password: string) {
    if (await this.signInLink().isVisible().catch(() => false)) {
      await this.open();
      await this.submit(email, password);
    }
  }
}
