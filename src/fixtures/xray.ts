import fs from 'fs';
import path from 'path';
import { test as base, type Locator, type Page, type TestInfo } from '@playwright/test';
import mapping from '../mapping/main-tests.json';

type MainId = keyof typeof mapping;

const EVIDENCE_DIR = path.resolve(__dirname, '../../test-results/evidence');
/** Blank Cinex viewport/header PNGs are ~0.5–5KB; real UI is typically >>15KB */
const MIN_EVIDENCE_BYTES = 15_000;

/** Annotate the Playwright result so Xray import maps to the existing Test issue. */
export function linkXray(testInfo: TestInfo, scenarioId: MainId) {
  const key = mapping[scenarioId];
  testInfo.annotations.push({ type: 'test_key', description: key });
  testInfo.annotations.push({ type: 'test_summary', description: scenarioId });
}

type EvidenceOpts = {
  label?: string;
  /** Cap clip height from the locator top. */
  maxHeight?: number;
  /** Expand clip width to the full viewport. */
  fullWidth?: boolean;
};

/**
 * Evidence focused on what was asserted (clip around locator).
 * Retries briefly if Cinex still paints a blank white frame.
 */
export async function attachEvidence(
  target: Page | Locator,
  testInfo: TestInfo,
  opts: EvidenceOpts | string = {},
) {
  const options: EvidenceOpts = typeof opts === 'string' ? { label: opts } : opts;
  const label = options.label || 'evidence';
  const body = await captureWithRetry(target, options);
  await testInfo.attach(label, { body, contentType: 'image/png' });

  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const key =
    testInfo.annotations.find((a) => a.type === 'test_key')?.description || 'NOKEY';
  const summary =
    testInfo.annotations.find((a) => a.type === 'test_summary')?.description ||
    testInfo.title;
  const safe = String(summary)
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  fs.writeFileSync(path.join(EVIDENCE_DIR, `${key}-${safe}.png`), body);
}

/** Attach raw bytes (favicon .ico, etc.) to report + evidence folder + Xray import. */
export async function attachEvidenceFile(
  testInfo: TestInfo,
  body: Buffer,
  filename: string,
  contentType: string,
  label = 'evidence',
) {
  await testInfo.attach(label, { body, contentType });
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const key =
    testInfo.annotations.find((a) => a.type === 'test_key')?.description || 'NOKEY';
  const summary =
    testInfo.annotations.find((a) => a.type === 'test_summary')?.description ||
    testInfo.title;
  const safe = String(summary)
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  const ext = path.extname(filename) || '.bin';
  fs.writeFileSync(path.join(EVIDENCE_DIR, `${key}-${safe}${ext}`), body);
}

async function captureWithRetry(target: Page | Locator, opts: EvidenceOpts): Promise<Buffer> {
  let last: Buffer = Buffer.alloc(0);
  for (let attempt = 0; attempt < 5; attempt++) {
    last = await captureOnce(target, opts);
    if (last.length >= MIN_EVIDENCE_BYTES) return last;
    const page = 'page' in target && typeof (target as Locator).page === 'function'
      ? (target as Locator).page()
      : (target as Page);
    await page.waitForTimeout(500);
  }
  return last;
}

async function captureOnce(target: Page | Locator, opts: EvidenceOpts): Promise<Buffer> {
  const isLocator = typeof (target as Locator).boundingBox === 'function' && !('goto' in target);

  if (!isLocator) {
    return (target as Page).screenshot({ type: 'png' });
  }

  const locator = target as Locator;
  const page = locator.page();
  await locator.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);

  const box = await locator.boundingBox();
  if (!box || box.width < 2 || box.height < 2) {
    return page.screenshot({ type: 'png' });
  }

  const viewport = page.viewportSize() || { width: 1280, height: 720 };
  const pad = 4;
  const x = opts.fullWidth ? 0 : Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const rawW = opts.fullWidth ? viewport.width : Math.ceil(box.width + pad * 2);
  // maxHeight = grow downward from locator top (not shrink a tall ancestor)
  const rawH = opts.maxHeight ?? Math.ceil(box.height + pad * 2);
  const width = Math.max(1, Math.min(rawW, viewport.width - x));
  const height = Math.max(1, Math.min(rawH, viewport.height - y));

  return page.screenshot({
    type: 'png',
    clip: { x, y, width, height },
  });
}

/** Fallback viewport capture only if the test never attached evidence. */
export const test = base.extend({
  context: async ({ context }, use) => {
    // Chromium honors use.permissions; Firefox/WebKit need an explicit grant
    await context.grantPermissions(['geolocation']).catch(() => undefined);
    await context.setGeolocation({ latitude: 10.4806, longitude: -66.9036 }).catch(() => undefined);
    await use(context);
  },
  page: async ({ page }, use, testInfo) => {
    await use(page);
    const hasEvidence = testInfo.attachments.some((a) => /evidence/i.test(a.name));
    if (!hasEvidence && !page.isClosed()) {
      try {
        await attachEvidence(page, testInfo, 'evidence-fallback');
      } catch {
        /* page closed */
      }
    }
  },
});

export { expect } from '@playwright/test';
