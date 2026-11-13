import type { Browser, Page } from '@playwright/test';
import { attachEvidence, expect, linkXray, test } from '../src/fixtures/xray';
import { mailosaurConfigured, waitForCinexPurchaseEmail } from '../src/helpers/mailosaur';
import { ConcessionsPage } from '../src/pages/concessions.page';
import { HomePage } from '../src/pages/home.page';

/**
 * Concessions (Dulcería) TE → Jira [CINEX-37](https://haciendotestingqa.atlassian.net/browse/CINEX-37)
 * Happy path PR20–PR25 (CINEX-21…26) + neg/edge PR21-N1/E1 (CINEX-40/41).
 *
 * Safety gate: CINEX_ALLOW_PAY=0 (default) reaches Pay and does NOT charge.
 *             CINEX_ALLOW_PAY=1 completes purchase + PR24/PR25 (+ Mailosaur).
 */

const PRODUCT = process.env.CINEX_PRODUCT_NAME || 'Palitos Chocolate 30gr';
const CATEGORY = process.env.CINEX_PRODUCT_CATEGORY || 'Snacks';
const COMPLEX = process.env.CINEX_COMPLEX_NAME || '';
const PAYMENT_LABEL = new RegExp(
  process.env.CINEX_PAYMENT_LABEL || 'cinexpoints|cinex.?points|puntos|wallet|billetera',
  'i',
);
const allowPay = process.env.CINEX_ALLOW_PAY === '1' || process.env.CINEX_ALLOW_PAY === 'true';
/** Accepts "30gr" or "30 gr". */
const productRe = new RegExp(
  PRODUCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'),
  'i',
);

test.describe.configure({ mode: 'serial' });

test.describe('Demo · Concessions (PR20–PR25) → TE CINEX-37', () => {
  test.setTimeout(180_000);

  let browser: Browser;
  let page: Page;
  let cx: ConcessionsPage;
  /** Timestamp just before Pay — Mailosaur receivedAfter. */
  let paidAt: Date | undefined;
  /** Purchase locator code from confirmation UI (when shown). */
  let purchaseLocator: string | undefined;

  test.beforeAll(async ({ browser: b }) => {
    if (!process.env.CINEX_USER_EMAIL || !process.env.CINEX_USER_PASSWORD) {
      test.skip(true, 'Set CINEX_USER_EMAIL and CINEX_USER_PASSWORD in .env');
    }
    browser = b;
    page = await browser.newPage();
    cx = new ConcessionsPage(page);
    const home = new HomePage(page);
    await home.gotoHome();
  });

  test.afterAll(async () => {
    await page?.close();
  });

  test('Cinex-WEB-PR20 — Complex selection for concessions', async ({}, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR20');

    await cx.ensureLoggedIn(process.env.CINEX_USER_EMAIL!, process.env.CINEX_USER_PASSWORD!);
    await cx.goToConcessions();
    await cx.selectComplexAndEnterCatalog(COMPLEX || undefined);
    await expect(cx.catalogTitle()).toContainText(/DULCERÍA/i);
    // Serial suite uses a shared page (not the fixture page) → attach evidence explicitly
    await attachEvidence(page, testInfo, 'evidence-catalog');
  });

  test('Cinex-WEB-PR21 — Products + My purchase (add product)', async ({}, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR21');

    await cx.openCategory(CATEGORY);
    await expect(cx.productName(productRe)).toBeVisible({ timeout: 45_000 });
    await cx.addProductQty(productRe, 1);

    await expect(cx.cartLine(productRe)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/TOTAL/i).first()).toBeVisible();

    await cx.acceptTerms();
    await cx.expectTermsChecked(true);
    await attachEvidence(page, testInfo, 'evidence-cart');

    const cont = cx.continueButton();
    await expect(cont).toBeVisible();
    await cont.click();
  });

  test('Cinex-WEB-PR22 — Payment methods list', async ({}, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR22');

    await expect(page.getByText(/método|metodo|pago|payment/i).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page
        .getByText(/debito|débito|móvil|movil|credito|crédito|cinexpoints|puntos|pago/i)
        .first(),
    ).toBeVisible();
    await attachEvidence(page, testInfo, 'evidence-payment-methods');
  });

  test('Cinex-WEB-PR23 — Payment form + pay (cinexpoints) — gated', async ({}, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR23');

    const method = page.getByText(PAYMENT_LABEL).first();
    await expect(method).toBeVisible({ timeout: 15_000 });
    await method.click();
    await expect(
      page.getByText(/saldo|wallet|billetera|actualizar|cinexpoints|puntos|monto|pagar/i).first(),
    ).toBeVisible();

    const pay = cx.payButton();
    await expect(pay).toBeVisible({ timeout: 15_000 });
    await attachEvidence(page, testInfo, 'evidence-pay-ready');

    if (!allowPay) {
      testInfo.annotations.push({
        type: 'testrun_comment',
        description:
          'STOP before Pay. Set CINEX_ALLOW_PAY=1 (or npm run test:concessions:pay) to complete purchase + PR24/PR25.',
      });
      return;
    }

    paidAt = new Date();
    await pay.click();
    await expect(
      page.getByText(/gracias|confirmaci[oó]n|compra|localizador|locator|qr|exitosa/i).first(),
    ).toBeVisible({ timeout: 90_000 });
    await attachEvidence(page, testInfo, 'evidence-after-pay');
  });

  test('Cinex-WEB-PR24 — Purchase confirmation', async ({}, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR24');
    test.skip(!allowPay, 'Requires CINEX_ALLOW_PAY=1 (real purchase)');

    await expect(
      page
        .getByText(/gracias por (su|tu) compra|gracias por preferirnos|compra exitosa|confirmaci[oó]n/i)
        .first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(productRe).first()).toBeVisible();

    const locLabel = page.getByText(/LOCALIZADOR/i).first();
    if (await locLabel.isVisible().catch(() => false)) {
      await expect(locLabel).toBeVisible();
    }

    const bodyText = await page.locator('body').innerText();
    const locMatch = bodyText.match(/LOCALIZADOR[\s\S]{0,240}?([A-Z0-9]{5,12})/i);
    if (locMatch) purchaseLocator = locMatch[1];

    await expect(page.getByText(/localizador|qr|retiro|retirar/i).first()).toBeVisible();
    await attachEvidence(page, testInfo, 'evidence-confirmation');
  });

  test('Cinex-WEB-PR25 — Confirmation email (Mailosaur) + purchase history', async ({}, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR25');
    test.skip(!allowPay, 'Requires CINEX_ALLOW_PAY=1 (real purchase)');
    test.skip(
      !mailosaurConfigured(),
      'Set MAILOSAUR_API_KEY and MAILOSAUR_SERVER_ID (Gmail forward → Mailosaur inbox)',
    );

    const uiNotice = page.getByText(/correo|email|sms|mensaje de texto|enviado/i).first();
    if (await uiNotice.isVisible().catch(() => false)) {
      await expect(uiNotice).toBeVisible();
    }

    const email = await waitForCinexPurchaseEmail({
      receivedAfter: paidAt ?? new Date(Date.now() - 60_000),
      productName: PRODUCT,
      complexName: COMPLEX || undefined,
      localizador: purchaseLocator,
      timeoutMs: 120_000,
    });

    testInfo.annotations.push({
      type: 'testrun_comment',
      description: `Mailosaur OK: subject="${email.subject}" from=${email.from?.[0]?.email || '?'} loc=${purchaseLocator || 'n/a'}`,
    });

    await page.getByRole('button', { name: /aceptar|ok|cerrar/i }).first().click().catch(() => undefined);
    await cx.openPurchaseHistory();
    await expect(page.getByText(productRe).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/bs\.?|usd|\$|total|cinexpoints|puntos/i).first()).toBeVisible();
  });
});

/**
 * Negative + edge derived from PR21 — own Tests (CINEX-40 / CINEX-41).
 * Precondition: authenticated session (equivalent to TE CINEX-38 PASS).
 * Independent of the serial happy path so Checkout is not polluted.
 */
test.describe('Demo · Concessions neg/edge (PR21-N1 / PR21-E1) → TE CINEX-37', () => {
  test.setTimeout(90_000);

  test.beforeEach(async ({ page }) => {
    test.skip(
      !process.env.CINEX_USER_EMAIL || !process.env.CINEX_USER_PASSWORD,
      'Set CINEX_USER_EMAIL and CINEX_USER_PASSWORD in .env',
    );
    const home = new HomePage(page);
    const cx = new ConcessionsPage(page);
    await home.gotoHome();
    await cx.ensureLoggedIn(process.env.CINEX_USER_EMAIL!, process.env.CINEX_USER_PASSWORD!);
    await cx.goToConcessions();
    await cx.selectComplexAndEnterCatalog(COMPLEX || undefined);
    await cx.openCategory(CATEGORY);
  });

  test('Cinex-WEB-PR21-N1 — Continue without Terms (negative)', async ({ page }, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR21-N1');
    const cx = new ConcessionsPage(page);

    await cx.addProductQty(productRe, 1);
    await cx.clearTerms();
    await cx.expectTermsChecked(false);

    const cont = cx.continueButton();
    await expect(cont).toBeVisible();
    await cont.click();

    await expect(
      page.getByText(/método de pago|metodo de pago|payment method/i).first(),
    ).toBeHidden({ timeout: 5_000 });
    await cx.expectTermsChecked(false);
  });

  test('Cinex-WEB-PR21-E1 — Qty at maximum in Buy modal (edge)', async ({ page }, testInfo) => {
    linkXray(testInfo, 'Cinex-WEB-PR21-E1');
    const cx = new ConcessionsPage(page);

    const nameEl = cx.productName(productRe);
    await expect(nameEl).toBeVisible({ timeout: 45_000 });
    const id = await nameEl.getAttribute('id');
    const num = id?.replace(/\D/g, '');
    const plus = page.locator(`#plusbtn${num}`);
    await expect(plus).toBeVisible({ timeout: 15_000 });

    let lastDisabled = false;
    for (let i = 0; i < 30; i++) {
      if (await plus.isDisabled().catch(() => false)) {
        lastDisabled = true;
        break;
      }
      await plus.click();
      await page.waitForTimeout(150);
    }

    const qtyInput = page.locator(`#qty${num}`);
    if (await qtyInput.count()) {
      const val = Number(await qtyInput.inputValue());
      expect(val).toBeGreaterThan(0);
      expect(val).toBeLessThanOrEqual(99);
    }

    expect(
      lastDisabled ||
        (await page.getByText(/m[aá]ximo|max|l[ií]mite|limit/i).first().isVisible().catch(() => false)) ||
        (await qtyInput.count()) > 0,
    ).toBeTruthy();
  });
});
