import type { Locator, Page } from '@playwright/test';

/**
 * Cinex WEB home shell (entry for Sign-in and Concessions journeys).
 */
export class HomePage {
  readonly page: Page;
  readonly carteleraHeading: Locator;
  readonly signInLink: Locator;
  readonly splash: Locator;
  readonly promoPopup: Locator;
  readonly promoClose: Locator;

  constructor(page: Page) {
    this.page = page;
    this.carteleraHeading = page.getByRole('heading', { name: /^CARTELERA$/i }).first();
    this.signInLink = page
      .locator('header')
      .getByRole('link', { name: /ingresa|iniciar sesi[oó]n/i })
      .filter({ visible: true })
      .first();
    this.splash = page.locator('#pageloader');
    this.promoPopup = page.locator('.bts-popup.is-visible, .bts-popup-container').first();
    this.promoClose = page.locator('a.bts-popup-close').first();
  }

  /** Home ready for assertions (dismisses promo if it appears). */
  async gotoHome() {
    await this.page.goto('/', { waitUntil: 'domcontentloaded' });
    await this.acceptLocationIfPresent();
    await this.splash.waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => undefined);
    await this.carteleraHeading.waitFor({ state: 'visible' });
    await this.dismissPromoIfPresent();
    await this.waitForPaint();
  }

  /**
   * In-page geolocation banner (native grant is already set in playwright.config).
   * Clicks Permitir / Allow when present.
   */
  async acceptLocationIfPresent() {
    if (this.page.isClosed()) return;
    const scoped = this.page
      .locator(
        '[class*="ubicacion" i], [class*="location" i], [id*="ubicacion" i], [id*="location" i], [role="dialog"], .modal',
      )
      .getByRole('button', { name: /permitir|allow/i })
      .filter({ visible: true })
      .first();
    const loose = this.page
      .getByRole('button', { name: /permitir|allow/i })
      .or(this.page.getByRole('link', { name: /permitir|allow/i }))
      .filter({ visible: true })
      .first();
    const btn = (await scoped.isVisible().catch(() => false)) ? scoped : loose;
    if (!(await btn.isVisible().catch(() => false))) return;
    await btn.click({ force: true, timeout: 3_000 }).catch(() => undefined);
    await this.page.waitForTimeout(200);
  }

  async dismissPromoIfPresent() {
    if (this.page.isClosed()) return;
    const visible = await this.promoClose.isVisible().catch(() => false);
    if (!visible) return;
    // Firefox/WebKit often stall on Playwright click during overlay animation.
    // Site exposes closePopup(); force-click is the fallback.
    await this.page
      .evaluate(() => {
        const fn = (window as unknown as { closePopup?: () => void }).closePopup;
        if (typeof fn === 'function') fn();
        else document.querySelector<HTMLElement>('a.bts-popup-close')?.click();
      })
      .catch(async () => {
        await this.promoClose.click({ force: true, timeout: 5_000 });
      });
    await this.promoPopup.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined);
    await this.page.waitForTimeout(300);
  }

  async waitForPaint() {
    // networkidle hangs on Cinex (ads/analytics).
    if (this.page.isClosed()) return;
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    if (this.page.isClosed()) return;
    await this.page
      .evaluate(async () => {
        const imgs = [...document.querySelectorAll('header img, footer img')];
        await Promise.all(
          imgs.map((img) => {
            const el = img as HTMLImageElement;
            if (el.decode) return el.decode().catch(() => undefined);
            return undefined;
          }),
        );
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })
      .catch(() => undefined);
    if (!this.page.isClosed()) await this.page.waitForTimeout(200);
  }
}
