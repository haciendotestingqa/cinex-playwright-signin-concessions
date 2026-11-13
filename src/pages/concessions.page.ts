import type { Locator, Page } from '@playwright/test';
import { LoginPage } from './login.page';

/**
 * Concessions (Dulcería) — complex selection, catalog, cart, payment.
 * Stable site IDs (#complejosearch, #btncomprarinsitu) + role/name where the UI allows it.
 */
export class ConcessionsPage {
  readonly page: Page;
  readonly login: LoginPage;

  constructor(page: Page) {
    this.page = page;
    this.login = new LoginPage(page);
  }

  async ensureLoggedIn(email: string, password: string) {
    await this.login.ensureLoggedIn(email, password);
  }

  async goToConcessions() {
    await this.page
      .locator('header a.nav-link, header a')
      .filter({ hasText: /^DULCERÍA$/i })
      .filter({ visible: true })
      .first()
      .click();
    if (await this.login.popup().isVisible().catch(() => false)) {
      throw new Error('Concessions opened the login modal: call ensureLoggedIn first');
    }
  }

  complexSelect(): Locator {
    return this.page.locator('#complejosearch').or(this.page.locator('select').first());
  }

  enterCatalogButton(): Locator {
    return this.page.locator('#btncomprarinsitu');
  }

  catalogTitle(): Locator {
    return this.page.locator('#dulceriatitle, .dulceriatitle').first();
  }

  cartLine(product: RegExp): Locator {
    return this.page.locator('.cartcolnombreitem').filter({ hasText: product }).first();
  }

  async selectComplexAndEnterCatalog(complexLabelOrCode?: string) {
    const select = this.complexSelect();
    await select.waitFor({ state: 'visible', timeout: 45_000 });

    if (complexLabelOrCode) {
      const byValue = select.locator(`option[value="${complexLabelOrCode}"]`);
      if (await byValue.count()) {
        await select.selectOption(complexLabelOrCode);
      } else {
        const opt = select.locator('option', {
          hasText: new RegExp(complexLabelOrCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        });
        if (await opt.count()) {
          const value = await opt.first().getAttribute('value');
          if (value && value !== '-1') await select.selectOption(value);
          else await select.selectOption({ label: (await opt.first().innerText()).trim() });
        } else {
          await select.selectOption({ index: 1 });
        }
      }
    } else {
      await select.selectOption({ index: 1 });
    }

    await this.enterCatalogButton().click();
    await this.page.waitForURL(/concesiones\.php/i, { timeout: 45_000 });
    await this.catalogTitle().waitFor({ state: 'visible', timeout: 30_000 });
  }

  categoryTab(name: string): Locator {
    return this.page.locator('.textocat', { hasText: new RegExp(`^${name}$`, 'i') });
  }

  async openCategory(name: string) {
    const tab = this.categoryTab(name);
    await tab.waitFor({ state: 'visible', timeout: 20_000 });
    await tab.click();
    await this.page.waitForTimeout(800);
  }

  productName(name: string | RegExp): Locator {
    const re =
      typeof name === 'string'
        ? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i')
        : name;
    return this.page.locator('[id^="nombreitem"]').filter({ hasText: re }).first();
  }

  /** Increment product qty (+ triggers site updownConcession). */
  async addProductQty(productName: string | RegExp, times = 1) {
    const nameEl = this.productName(productName);
    await nameEl.waitFor({ state: 'visible', timeout: 45_000 });
    const id = await nameEl.getAttribute('id'); // nombreitem481
    const num = id?.replace(/\D/g, '');
    const plus = num
      ? this.page.locator(`#plusbtn${num}`)
      : nameEl.locator(
          'xpath=ancestor::div[contains(@class,"fixheight") or contains(@class,"card")][1]//button[contains(@class,"cart-qty-plus")]',
        );
    for (let i = 0; i < times; i++) {
      await plus.click();
      await this.page.waitForTimeout(300);
    }
  }

  /**
   * "Acepto los Términos…" checkbox in MI COMPRA sidebar.
   * Prefer role+name; #flexCheckDefault as fallback (site markup).
   */
  termsCheckbox(): Locator {
    return this.page
      .getByRole('checkbox', { name: /t[eé]rminos|condiciones/i })
      .or(this.page.locator('#flexCheckDefault'))
      .first();
  }

  /** Avoid locator.check(): the input is often outside the viewport. */
  async acceptTerms() {
    const terms = this.termsCheckbox();
    await terms.waitFor({ state: 'attached', timeout: 15_000 });

    const label = this.page
      .locator('label[for="flexCheckDefault"]')
      .or(this.page.locator('label').filter({ hasText: /acepto los t[eé]rminos/i }))
      .first();
    if (await label.count()) {
      await label.click({ force: true });
    }

    const checked = await terms.evaluate((el: HTMLInputElement) => {
      if (!el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('click', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return el.checked;
    });
    if (!checked) throw new Error('Could not check Terms and Conditions');
  }

  async clearTerms() {
    const terms = this.termsCheckbox();
    await terms.waitFor({ state: 'attached', timeout: 15_000 });

    const label = this.page
      .locator('label[for="flexCheckDefault"]')
      .or(this.page.locator('label').filter({ hasText: /acepto los t[eé]rminos/i }))
      .first();
    const wasChecked = await terms.evaluate((el: HTMLInputElement) => el.checked);
    if (wasChecked && (await label.count())) {
      await label.click({ force: true });
    }

    const cleared = await terms.evaluate((el: HTMLInputElement) => {
      if (el.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('click', { bubbles: true }));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return !el.checked;
    });
    if (!cleared) throw new Error('Could not uncheck Terms and Conditions');
  }

  async expectTermsChecked(checked: boolean) {
    const terms = this.termsCheckbox();
    await terms.waitFor({ state: 'attached', timeout: 15_000 });
    const actual = await terms.evaluate((el: HTMLInputElement) => el.checked);
    if (actual !== checked) {
      throw new Error(`Terms: expected checked=${checked}, actual=${actual}`);
    }
  }

  continueButton(): Locator {
    // On concesiones.php this control is an <a>, not a <button>
    return this.page
      .getByRole('link', { name: /^CONTINUAR$/i })
      .or(this.page.getByRole('button', { name: /continuar|continue/i }))
      .filter({ visible: true })
      .first();
  }

  payButton(): Locator {
    return this.page
      .getByRole('button', { name: /^pagar$/i })
      .or(this.page.locator('button, input[type="submit"]').filter({ hasText: /^pagar$/i }))
      .first();
  }

  async openPurchaseHistory() {
    await this.page.getByRole('link', { name: /mis compras/i }).first().click();
  }
}
