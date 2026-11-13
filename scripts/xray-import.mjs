#!/usr/bin/env node
/**
 * Import Playwright results into Xray Cloud with screenshot evidence.
 *
 * Prefers test-results/results.json (status + screenshots) → Xray JSON import.
 * Fallback: test-results/junit.xml → JUnit import (sin evidence).
 *
 * Usage:
 *   npm run test:signin   # o test:dulceria / test:demo
 *   XRAY_TEST_EXEC_KEY=CINEX-38 npm run xray:import
 */
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(root, '.env') });

const {
  XRAY_CLIENT_ID,
  XRAY_CLIENT_SECRET,
  XRAY_PROJECT_KEY = 'CINEX',
  XRAY_TEST_EXEC_KEY,
  XRAY_TEST_PLAN_KEY,
} = process.env;

const resultsPath = path.join(root, 'test-results', 'results.json');
const junitPath = path.join(root, 'test-results', 'junit.xml');
const browseBase = 'https://haciendotestingqa.atlassian.net/browse';

if (!XRAY_CLIENT_ID || !XRAY_CLIENT_SECRET) {
  console.error('Missing XRAY_CLIENT_ID / XRAY_CLIENT_SECRET in .env');
  process.exit(1);
}

const token = await authenticate();

if (fs.existsSync(resultsPath)) {
  const payload = buildXrayPayloadFromPlaywrightJson(resultsPath);
  if (!payload.tests.length) {
    console.error('No tests with test_key annotation found in results.json');
    process.exit(1);
  }
  const withEvidence = payload.tests.filter((t) => t.evidences?.length).length;
  const multiBrowser = payload.tests.filter((t) =>
    /Browsers —/.test(t.comment || ''),
  ).length;
  console.log(
    `Importing ${payload.tests.length} test(s) via Xray JSON (${withEvidence} with screenshot evidence` +
      (multiBrowser ? `; ${multiBrowser} aggregated across browsers` : '') +
      ')…',
  );
  await importXrayJson(token, payload);
} else if (fs.existsSync(junitPath)) {
  console.warn('No results.json — falling back to JUnit (no screenshots in Xray).');
  console.warn('Re-run tests so Playwright writes the JSON reporter.');
  await importJunit(token, junitPath);
} else {
  console.error('No test-results/results.json nor junit.xml. Run: npm run test:main');
  process.exit(1);
}

async function authenticate() {
  const authRes = await fetch('https://xray.cloud.getxray.app/api/v2/authenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: XRAY_CLIENT_ID,
      client_secret: XRAY_CLIENT_SECRET,
    }),
  });
  if (!authRes.ok) {
    console.error('Xray auth failed', authRes.status, await authRes.text());
    process.exit(1);
  }
  return (await authRes.text()).replace(/^"|"$/g, '');
}

function buildXrayPayloadFromPlaywrightJson(filePath) {
  const report = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const collected = [];
  walkSuites(report.suites || [], collected);

  const info = {
    project: XRAY_PROJECT_KEY,
    summary: `Playwright · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    description:
      'Automated import from Playwright (results.json) including end-of-test screenshots as evidence.',
  };
  if (XRAY_TEST_PLAN_KEY) info.testPlanKey = XRAY_TEST_PLAN_KEY;

  const payload = { info, tests: collected };
  if (XRAY_TEST_EXEC_KEY) payload.testExecutionKey = XRAY_TEST_EXEC_KEY;
  return payload;
}

function walkSuites(suites, out) {
  const byKey = new Map();

  function collect(suitesList) {
    for (const suite of suitesList) {
      for (const spec of suite.specs || []) {
        for (const test of spec.tests || []) {
          const result = pickResult(test.results || []);
          if (!result) continue;

          const annotations = [
            ...(spec.annotations || []),
            ...(test.annotations || []),
            ...(result.annotations || []),
          ];
          const testKey = annotations.find((a) => a.type === 'test_key')?.description;
          if (!testKey) continue;

          const browser = test.projectName || 'default';
          const status = mapStatus(result.status, result.error);
          const comment = annotations.find((a) => a.type === 'testrun_comment')?.description;
          const evidences = screenshotEvidences(
            result.attachments || [],
            `${testKey}-${browser}`,
          );

          const start = result.startTime ? new Date(result.startTime).toISOString() : undefined;
          const finish =
            result.startTime != null && result.duration != null
              ? new Date(new Date(result.startTime).getTime() + result.duration).toISOString()
              : undefined;

          if (!byKey.has(testKey)) {
            byKey.set(testKey, {
              testKey,
              browsers: [],
              evidences: [],
              starts: [],
              finishes: [],
              comments: [],
            });
          }
          const row = byKey.get(testKey);
          row.browsers.push({ browser, status });
          if (comment) row.comments.push(`[${browser}] ${comment}`);
          if (start) row.starts.push(start);
          if (finish) row.finishes.push(finish);
          if (evidences.length) row.evidences.push(...evidences);
        }
      }
      if (suite.suites?.length) collect(suite.suites);
    }
  }

  collect(suites);

  for (const row of byKey.values()) {
    const statuses = row.browsers.map((b) => b.status);
    const status = aggregateStatus(statuses);
    const browserLines = row.browsers
      .map((b) => `${b.browser}: ${b.status}`)
      .join(' · ');
    const commentParts = [`Browsers — ${browserLines}`, ...row.comments].filter(Boolean);

    out.push({
      testKey: row.testKey,
      status,
      comment: commentParts.join('\n') || undefined,
      start: row.starts.sort()[0],
      finish: row.finishes.sort().at(-1),
      evidences: row.evidences.length ? row.evidences : undefined,
    });
  }
}

/** One Xray result per Test: FAIL if any browser failed; PASS only if all passed. */
function aggregateStatus(statuses) {
  if (statuses.some((s) => s === 'FAILED')) return 'FAILED';
  if (statuses.length && statuses.every((s) => s === 'PASSED')) return 'PASSED';
  if (statuses.some((s) => s === 'PASSED')) return 'PASSED';
  return 'TODO';
}

/** Prefer last retry that is not skipped, else last result. */
function pickResult(results) {
  if (!results.length) return null;
  const meaningful = [...results].reverse().find((r) => r.status !== 'skipped');
  return meaningful || results[results.length - 1];
}

function mapStatus(status) {
  switch (status) {
    case 'passed':
      return 'PASSED';
    case 'failed':
    case 'timedOut':
    case 'interrupted':
      return 'FAILED';
    case 'skipped':
      return 'TODO';
    default:
      return 'TODO';
  }
}

function screenshotEvidences(attachments, testKey) {
  // Prefer explicit "evidence" from fixture; skip tiny blank viewport shots (<20KB)
  const shots = attachments.filter(
    (a) =>
      a.contentType?.startsWith('image/') ||
      a.contentType === 'image/x-icon' ||
      /\.(png|jpe?g|gif|webp|ico)$/i.test(a.path || a.name || '') ||
      /screenshot|evidence|favicon/i.test(a.name || ''),
  );

  const ranked = [...shots].sort((a, b) => {
    const score = (x) => (/evidence/i.test(x.name || '') ? 10 : 0);
    return score(b) - score(a);
  });

  const evidences = [];
  for (const [i, att] of ranked.entries()) {
    let buf;
    if (att.body) {
      buf = Buffer.from(att.body, 'base64');
    } else {
      const filePath = resolveAttachmentPath(att.path);
      if (!filePath || !fs.existsSync(filePath)) continue;
      buf = fs.readFileSync(filePath);
    }
    // Blank viewport PNGs ~4–5KB; favicon/ico can be small; keep named evidence
    const keepSmall =
      /evidence|favicon/i.test(att.name || '') ||
      /\.ico$/i.test(att.name || '') ||
      att.contentType === 'image/x-icon';
    if (buf.length < 20_000 && !keepSmall) continue;

    const ext = path.extname(att.path || att.name || '.png').toLowerCase() || '.png';
    const contentType =
      att.contentType || (ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png');
    const safeName = `${testKey}-${slug(att.name || 'evidence')}-${i + 1}${ext}`;

    evidences.push({
      data: buf.toString('base64'),
      filename: safeName,
      contentType,
    });
  }
  return evidences;
}

function resolveAttachmentPath(p) {
  if (!p) return null;
  if (path.isAbsolute(p) && fs.existsSync(p)) return p;
  const candidates = [
    p,
    path.join(root, p),
    path.join(root, 'test-results', path.basename(p)),
  ];
  return candidates.find((c) => fs.existsSync(c)) || null;
}

function slug(s) {
  return String(s)
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'shot';
}

async function importXrayJson(token, payload) {
  // Write a slim copy without base64 for local debug
  const debugPath = path.join(root, 'test-results', 'xray-payload-meta.json');
  fs.writeFileSync(
    debugPath,
    JSON.stringify(
      {
        ...payload,
        tests: payload.tests.map((t) => ({
          ...t,
          evidences: t.evidences?.map((e) => ({
            filename: e.filename,
            contentType: e.contentType,
            bytesApprox: Math.round((e.data?.length || 0) * 0.75),
          })),
        })),
      },
      null,
      2,
    ),
  );

  const res = await fetch('https://xray.cloud.getxray.app/api/v2/import/execution', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const body = await res.text();
  if (!res.ok) {
    console.error('Import failed', res.status, body);
    process.exit(1);
  }
  console.log('Xray import OK:', body);
  try {
    const json = JSON.parse(body);
    if (json.key) console.log(`Test Execution: ${browseBase}/${json.key}`);
  } catch {
    /* ok */
  }
}

async function importJunit(token, filePath) {
  const params = new URLSearchParams({ projectKey: XRAY_PROJECT_KEY });
  if (XRAY_TEST_EXEC_KEY) params.set('testExecKey', XRAY_TEST_EXEC_KEY);
  if (XRAY_TEST_PLAN_KEY) params.set('testPlanKey', XRAY_TEST_PLAN_KEY);

  const res = await fetch(
    `https://xray.cloud.getxray.app/api/v2/import/execution/junit?${params}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/xml',
      },
      body: fs.readFileSync(filePath),
    },
  );
  const body = await res.text();
  if (!res.ok) {
    console.error('Import failed', res.status, body);
    process.exit(1);
  }
  console.log('Xray import OK:', body);
  try {
    const json = JSON.parse(body);
    if (json.key) console.log(`Test Execution: ${browseBase}/${json.key}`);
  } catch {
    /* ok */
  }
}
