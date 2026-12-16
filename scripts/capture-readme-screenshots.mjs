#!/usr/bin/env node
/**
 * Automated HiDPI (1440x900 @2x) Marketing Screenshot Capture for BizApps Community.
 * Authenticates via local dev auth as Claire Dubois (claire.dubois@morecheese.org, CD)
 * and captures 7 crisp PNGs under docs/images/readme/ with zero console errors.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const OUT_DIR = join(REPO_ROOT, 'docs', 'images', 'readme');
const WORK_DIR = '/tmp/pw-pod2-work';
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(WORK_DIR, { recursive: true });

const BASE_URL = process.env.MJ_EXPLORER_URL ?? 'http://localhost:4207';
const SESSION = process.env.PW_SESSION ?? 'pod2-pw';
const PW_BIN = process.env.PLAYWRIGHT_CLI_BIN ??
  (existsSync('/Users/amith/.nvm/versions/node/v20.20.1/bin/playwright-cli')
    ? '/Users/amith/.nvm/versions/node/v20.20.1/bin/playwright-cli'
    : 'playwright-cli');

const args = process.argv.slice(2);
const SKIP_CHAT_LLM = args.includes('--skip-chat');
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const onlySet = onlyArg ? new Set(onlyArg.split(',').map((n) => Number(n.trim()))) : null;
const shouldRun = (num) => !onlySet || onlySet.has(num);

function pw(...cmdArgs) {
  return execFileSync(PW_BIN, [`-s=${SESSION}`, ...cmdArgs], {
    cwd: WORK_DIR,
    encoding: 'utf8',
    timeout: 180_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function assertZeroConsoleErrors(label) {
  const out = pw('console', 'error');
  const lines = out.split(/\r?\n/).filter((l) => /\[ERROR\]|Error:/i.test(l) && !/favicon\.ico/i.test(l));
  if (lines.length > 0) {
    throw new Error(`[${label}] Browser console errors detected:\n${lines.join('\n')}`);
  }
}

const shots = [];
function recordShot(filename, caption) {
  const fullPath = join(OUT_DIR, filename);
  const kb = Math.round(statSync(fullPath).size / 1024);
  shots.push({ filename, caption, kb });
  console.log(`  ✔ ${filename} (${kb} KB) — ${caption}`);
}

async function main() {
  console.log(`\n=== BizApps Community README Screenshot Capture (${BASE_URL}) ===`);
  console.log(`Output: ${OUT_DIR}\n`);

  try { pw('close'); } catch { /* ignore */ }

  try {
    pw('open', `${BASE_URL}/app/community`);
    pw('resize', '1440', '900');

    // Initial login & Community Hub hydrate
    pw('run-code', `async page => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForFunction(() => {
        const t = document.body.innerText || '';
        return t.length > 150 && !t.includes('Loading workspace');
      }, undefined, { timeout: 60000 });
      await page.waitForTimeout(4500);
    }`);

    // 1. Knowledge Stream / Feed (Hero)
    if (shouldRun(1)) {
      pw('run-code', `async page => {
        const feedTab = page.locator('[role="tab"]:has-text("Feed"), button:has-text("Feed")').first();
        if (await feedTab.isVisible().catch(() => false)) {
          await feedTab.click().catch(() => {});
          await page.waitForTimeout(2500);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '01-community-knowledge-stream.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('01-community-knowledge-stream');
      recordShot('01-community-knowledge-stream.png', 'Knowledge Stream — ICF Cheesemakers Forum Feed, Spaces, Topic Tags & Ask-First Rail');
    }

    // 2. Thread Detail Drawer with Living Thread Synthesis
    if (shouldRun(2)) {
      pw('run-code', `async page => {
        const post = page.getByText('Preventing Winter Rind Cracking', { exact: false }).first();
        if (await post.isVisible().catch(() => false)) {
          await post.click().catch(() => {});
          await page.waitForTimeout(3000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '02-community-thread-synthesis.png')}', scale: 'device', type: 'png' });
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(800);
      }`);
      assertZeroConsoleErrors('02-community-thread-synthesis');
      recordShot('02-community-thread-synthesis.png', 'Thread Detail & Living Synthesis — Cave-Aging Consensus Summary & Peer Replies');
    }

    // 3. Q&A Canon Workbench (Epistemic Grading)
    if (shouldRun(3)) {
      pw('run-code', `async page => {
        const qaTab = page.locator('[role="tab"]:has-text("Q&A"), button:has-text("Q&A")').first();
        if (await qaTab.isVisible().catch(() => false)) {
          await qaTab.click().catch(() => {});
          await page.waitForTimeout(3000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '03-community-qa-canon.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('03-community-qa-canon');
      recordShot('03-community-qa-canon.png', 'Q&A Canon Workbench — Starter-Culture Canon Verified Answers & AI Epistemic Confidence');
    }

    // 4. Quadratic Ideation Wallet (2027 World Cheese Congress)
    if (shouldRun(4)) {
      pw('run-code', `async page => {
        const ideasTab = page.locator('[role="tab"]:has-text("Ideas"), button:has-text("Ideas")').first();
        if (await ideasTab.isVisible().catch(() => false)) {
          await ideasTab.click().catch(() => {});
          await page.waitForTimeout(3000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '04-community-quadratic-ideation.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('04-community-quadratic-ideation');
      recordShot('04-community-quadratic-ideation.png', 'Quadratic Ideation Wallet — 2027 World Cheese Congress 100-Point Voice Credit Allocations');
    }

    // 5. Playbooks & Interactive Mini-Apps
    if (shouldRun(5)) {
      pw('run-code', `async page => {
        const playbooksTab = page.locator('[role="tab"]:has-text("Playbooks"), button:has-text("Playbooks")').first();
        if (await playbooksTab.isVisible().catch(() => false)) {
          await playbooksTab.click().catch(() => {});
          await page.waitForTimeout(3000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '05-community-playbooks-interactive.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('05-community-playbooks-interactive');
      recordShot('05-community-playbooks-interactive.png', 'Playbooks & Interactive Experiences — Living Cold-Chain SOPs & Sensory Calibration Quiz');
    }

    // 6. Personalized Digest Drawer
    if (shouldRun(6)) {
      pw('run-code', `async page => {
        const feedTab = page.locator('[role="tab"]:has-text("Feed"), button:has-text("Feed")').first();
        if (await feedTab.isVisible().catch(() => false)) {
          await feedTab.click().catch(() => {});
          await page.waitForTimeout(1500);
        }
        const digestBtn = page.locator('button:has-text("Personalized Digest"), button:has-text("Digest")').first();
        if (await digestBtn.isVisible().catch(() => false)) {
          await digestBtn.click().catch(() => {});
          await page.waitForTimeout(3000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '06-community-personalized-digest.png')}', scale: 'device', type: 'png' });
        await page.keyboard.press('Escape').catch(() => {});
      }`);
      assertZeroConsoleErrors('06-community-personalized-digest');
      recordShot('06-community-personalized-digest.png', 'Personalized Digest Drawer — Embedding-Ranked ICF Brief & Reply-by-Email Preview');
    }

    // 7. Chief of Staff AI Community Briefing (/app/chat)
    if (shouldRun(7) && !SKIP_CHAT_LLM) {
      pw('goto', `${BASE_URL}/app/chat`);
      pw('run-code', `async page => {
        await page.waitForTimeout(4500);
        const newBtn = page.locator('button[title*="New"], button:has-text("New Conversation"), button:has-text("New Chat"), [aria-label*="New conversation"]').first();
        if (await newBtn.isVisible().catch(() => false)) {
          await newBtn.click().catch(() => {});
          await page.waitForTimeout(1500);
        }
        const prompt = '@Sage Using your Community skill directly (do not transfer to Collaboration Space Agent), give me a concise executive briefing in markdown bullets of our International Cheese Federation (ICF) Community forums, our Canon Verified starter-culture Q&A guidance (incubation temperature and acidity target), and our top 3 Quadratic Ideation proposals for the 2027 World Cheese Congress. Do not modify any records.';
        const input = page.locator('textarea, [contenteditable="true"]').first();
        await input.waitFor({ state: 'visible', timeout: 20000 });
        await input.click();
        await input.fill(prompt);
        await page.waitForTimeout(400);
        await input.press('Control+Enter').catch(() => {});
        await page.waitForTimeout(400);
        const rem = await input.inputValue().catch(() => '');
        if (rem.length > 10) await input.press('Enter').catch(() => {});
        await page.waitForTimeout(15000);
        await page.waitForFunction(() => {
          const text = document.body.innerText || '';
          const hasSpinner = document.querySelectorAll('.fa-spin, .fa-spinner').length > 0;
          const working =
            hasSpinner ||
            text.includes('The agent is working') ||
            text.includes('Analyzing results') ||
            text.includes('thinking through') ||
            text.includes('Executing');
          const hasGroundedFacts = /Cheesemakers Forum|Cave Science/i.test(text) && /LoRaWAN|Cryobank|43\.5/i.test(text);
          return !working && hasGroundedFacts;
        }, undefined, { timeout: 120000 }).catch(() => {});
        await page.waitForTimeout(3000);
        await page.screenshot({ path: '${join(OUT_DIR, '07-chief-of-staff-ai-community.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('07-chief-of-staff-ai-community');
      recordShot('07-chief-of-staff-ai-community.png', 'Chief of Staff AI Community Copilot — Grounded ICF Spaces, Canon Q&A & Congress Ideation Briefing');
    }

    console.log(`\nCaptured ${shots.length} screenshots cleanly (0 console errors).\n`);
  } finally {
    try { pw('close'); } catch { /* ignore */ }
  }
}

main().catch((err) => {
  console.error('[Screenshots] FATAL:', err);
  process.exit(1);
});
