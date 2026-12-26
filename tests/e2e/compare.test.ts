/// <reference lib="dom" />
// Browser tests for comparing two translations (S22): BSB Romans and Philemon imported live from AO Lab, beside the
// synthetic ESV fixture, which has only verses 1 and 3 of Philemon. Needs `npm run build` first.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { chromium } from 'playwright';
import type { Browser, BrowserContext, Page } from 'playwright';
import { createAoLabSource } from '../../src/server/content/aolab.ts';
import { createEsvFileSource } from '../../src/server/content/esv-files.ts';
import { importText, runImport } from '../../src/server/content/import.ts';
import type { Harness } from '../support/harness.ts';
import { writeEsvFixture } from '../support/esv-fixture.ts';
import { clearMailbox, ownerEmail, signIn, startHarness } from '../support/harness.ts';

const aoLabUrl = process.env.AOLAB_BASE_URL ?? 'https://bible.helloao.org';
let h: Harness;
let browser: Browser;
let baseUrl: string;
let dir: string;
let groupId: string;
let olive: { cookie: string; userId: string };
let mark: { cookie: string; userId: string };
let contexts: BrowserContext[] = [];

before(async () => {
  assert.ok(existsSync('dist/client/sw.js'), 'run `npm run build` before the browser tests');
  dir = await mkdtemp(join(tmpdir(), 'compare-browser-'));
  h = await startHarness({ STATIC_DIR: 'dist/client' });
  await h.app.listen({ port: 0, host: '127.0.0.1' });
  baseUrl = `http://127.0.0.1:${(h.app.server.address() as AddressInfo).port}`;
  await clearMailbox();
  h.clock.set(new Date());
  h.clock.run();
  assert.equal((await runImport({ db: h.db, clock: h.clock, source: createAoLabSource({ baseUrl: aoLabUrl }) }, { translationId: 'BSB', books: ['ROM', 'PHM'] })).status, 'succeeded');
  await writeEsvFixture(dir);
  assert.equal((await importText({ db: h.db, clock: h.clock, text: createEsvFileSource(dir) }, { translationId: 'ESV' })).status, 'succeeded');
  olive = await signIn(h, ownerEmail);
  groupId = (await h.app.inject({ method: 'GET', url: '/api/groups', cookies: { bs_session: olive.cookie } })).json()[0].id;
  const link = (await h.app.inject({ method: 'POST', url: `/api/groups/${groupId}/invitations`, cookies: { bs_session: olive.cookie } })).json().link as string;
  mark = await signIn(h, 'mark@example.test', new URL(link).pathname.replace('/join/', ''));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await h?.close();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await h.db.query('DELETE FROM sync_operations; DELETE FROM solo_positions');
  await h.db.query(`UPDATE study_sessions SET status = 'ended', play_status = 'ended', ended_at = now() WHERE status = 'active'`);
});
afterEach(async () => {
  for (const context of contexts) await context.close();
  contexts = [];
});

async function open(who: { cookie: string }, width = 390, height = 844): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  contexts.push(context);
  await context.addCookies([{ name: 'bs_session', value: who.cookie, url: baseUrl }]);
  const page = await context.newPage();
  await page.goto(baseUrl);
  await page.locator('.verse').first().waitFor();
  return page;
}

// Leaves the app before the account changes, so what the first account still had to save goes out as that account.
async function signInAs(page: Page, who: { cookie: string }): Promise<void> {
  await page.goto('about:blank');
  await page.context().addCookies([{ name: 'bs_session', value: who.cookie, url: baseUrl }]);
  await page.goto(baseUrl);
}

const compare = (page: Page) => page.getByLabel('Compare with');
const rows = (page: Page) => page.locator('.verse.compared');

async function philemon(page: Page): Promise<void> {
  await page.getByLabel('Book', { exact: true }).selectOption('PHM');
  await page.getByTestId('reference').getByText('Philemon 1', { exact: true }).waitFor();
  await savedAt({ book_id: 'PHM' });
}

// The reader saves its place two seconds after moving; a reload before that comes back to the earlier one.
async function savedAt(expected: { book_id?: string; verse?: number; translation_id?: string }): Promise<void> {
  const columns = Object.keys(expected).join(', ');
  for (let i = 0; i < 100; i++) {
    const { rows } = await h.db.query(`SELECT ${columns} FROM solo_positions WHERE user_id = $1`, [olive.userId]);
    if (rows.length && Object.entries(expected).every(([k, v]) => rows[0][k] === v)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`the reader's place was not saved as ${JSON.stringify(expected)}`);
}

// The two texts of verse 1: whether they sit side by side or one under the other.
async function arrangement(page: Page): Promise<'columns' | 'stacked'> {
  const [first, second] = await page.locator('#v-1 .compare-text').evaluateAll((cells) => cells.map((c) => c.getBoundingClientRect().toJSON() as DOMRect));
  if (second.left >= first.right) return 'columns';
  assert.ok(second.top >= first.bottom, `the texts overlap: ${JSON.stringify([first, second])}`);
  return 'stacked';
}

async function startStudy(page: Page): Promise<void> {
  await page.locator('.home-bar').getByRole('button', { name: 'Study', exact: true }).click();
  await page.getByRole('button', { name: /^(Start|Join|Resume) study/ }).click();
  await page.getByTestId('study-reference').waitFor();
}

describe('comparing two translations (S22)', () => {
  test('S22.1 the reader pairs both texts, keeps the choice over a reload for that account only, and turns off', async () => {
    const page = await open(olive);
    await philemon(page);
    assert.equal(await compare(page).inputValue(), '');
    await compare(page).selectOption('ESV');
    await page.locator('#v-1 .compare-second').getByText('First fixture line.', { exact: false }).waitFor();
    assert.equal(await rows(page).count(), 25);
    assert.match((await page.locator('#v-1 .compare-text').first().textContent()) ?? '', /Paul/);

    await page.reload();
    await rows(page).first().waitFor();
    assert.equal(await compare(page).inputValue(), 'ESV');

    // Another account on the same device has not chosen anything.
    await signInAs(page, mark);
    await page.locator('.verse').first().waitFor();
    assert.equal(await compare(page).inputValue(), '');
    assert.equal(await rows(page).count(), 0);

    await signInAs(page, olive);
    await rows(page).first().waitFor();
    await compare(page).selectOption('');
    await page.locator('.verse.compared').first().waitFor({ state: 'detached' });
    assert.equal(await page.locator('.compare-second').count(), 0);
  });

  test('S22.3 two columns from 700 px; stacked at 320 and 360 px with 200 % text, with no sideways scroll', async () => {
    const page = await open(olive, 700, 800);
    await philemon(page);
    await compare(page).selectOption('ESV');
    await rows(page).first().waitFor();
    assert.equal(await arrangement(page), 'columns');
    if (process.env.E2E_SCREENSHOTS) await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/compare-wide.png` });
    await page.setViewportSize({ width: 699, height: 800 });
    assert.equal(await arrangement(page), 'stacked');
    for (const width of [320, 360]) {
      for (const size of ['100%', '200%']) {
        await page.setViewportSize({ width, height: 640 });
        await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        assert.equal(await arrangement(page), 'stacked');
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, `${width} px at ${size} scrolls sideways`);
      }
    }
    if (process.env.E2E_SCREENSHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/compare-phone.png` });
    }
  });

  test('S22.4 and S22.5 a missing verse keeps its row and says so, a jump marks the whole row, and both notices show', async () => {
    const page = await open(olive);
    await philemon(page);
    await compare(page).selectOption('ESV');
    await rows(page).first().waitFor();
    assert.equal(await page.locator('#v-2 .compare-second .compare-gap').textContent(), 'Not in ESV.');
    await page.getByLabel('Reference').fill('Philemon 1:20');
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#v-20.marked') !== null);
    assert.equal(await page.locator('.verse.marked').count(), 1);
    assert.equal(await page.locator('.passage .copyright').count(), 2);

    // A reload with the jump's verse saved scrolls to it after both texts are in.
    await savedAt({ verse: 20 });
    await page.reload();
    await page.waitForFunction(() => {
      const box = document.querySelector('#v-20.compared')?.getBoundingClientRect();
      return box !== undefined && box.top >= document.querySelector('.reader-bar')!.getBoundingClientRect().bottom && box.bottom <= window.innerHeight;
    });
  });

  test('S22.1, S22.2 and S22.5 in a study: the choice is personal, sends no command, and a tap marks the row for everyone', async () => {
    const first = await open(olive);
    const sent: string[] = [];
    first.on('websocket', (ws) => ws.on('framesent', (frame) => sent.push(String(frame.payload))));
    await first.reload();
    await startStudy(first);
    await first.getByLabel('Study passage').fill('Philemon 1');
    await first.getByRole('button', { name: 'Set', exact: true }).click();
    await first.getByTestId('study-reference').getByText('Philemon 1', { exact: true }).waitFor();
    // CSB shared puts the study in manual mode; this member reads ESV for themselves.
    await first.getByLabel('Shared translation').selectOption('CSB');
    await first.getByLabel('Your display translation').selectOption('ESV');
    await first.getByText('tap a verse to mark it').waitFor();
    const second = await open(mark);
    await startStudy(second);
    await second.locator('#v-3').waitFor();

    const commands = () => sent.filter((f) => f.includes('"command"')).length;
    const before = commands();
    const revision = async () => (await h.db.query(`SELECT revision FROM study_sessions WHERE status = 'active'`)).rows[0].revision as number;
    const at = await revision();
    await compare(first).selectOption('BSB');
    await rows(first).first().waitFor();
    assert.equal(await rows(first).count(), 25);
    // The member's own translation is the first one here, so its missing verses are the gaps.
    assert.equal(await first.locator('#v-2 .compare-text .compare-gap').textContent(), 'Not in ESV.');
    assert.equal(await first.locator('.passage .copyright').count(), 2);
    assert.equal(commands(), before);
    assert.equal(await revision(), at);
    assert.equal(await rows(second).count(), 0);
    assert.equal(await compare(second).inputValue(), '');

    await first.locator('#v-3').click();
    await first.locator('#v-3.playing').waitFor();
    await second.locator('#v-3.playing').waitFor();
  });

  test('S22.6 offline, two downloaded chapters compare; with only the first, it shows alone and says why', async () => {
    const profile = join(dir, 'profile');
    const persistent = async (offline: boolean) => {
      const context = await chromium.launchPersistentContext(profile, { offline });
      if (!offline) await context.addCookies([{ name: 'bs_session', value: olive.cookie, url: baseUrl }]);
      contexts.push(context);
      const page = context.pages()[0];
      await page.goto(baseUrl);
      await page.locator('.verse').first().waitFor();
      return page;
    };
    const download = async (page: Page) => {
      await page.getByRole('button', { name: 'Download for offline' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByText('Text only').click();
      await dialog.getByRole('button', { name: 'Download', exact: true }).click();
      await page.getByText('Downloaded — readable offline.').waitFor();
    };

    const online = await persistent(false);
    await philemon(online);
    await download(online);
    await online.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await online.reload();
    await online.locator('#v-3').waitFor();
    await compare(online).selectOption('ESV');
    await rows(online).first().waitFor();
    await online.context().close();

    const alone = await persistent(true);
    await alone.getByText('ESV is not shown: this chapter is not downloaded in it, so it needs a connection.').waitFor();
    assert.equal(await rows(alone).count(), 0);
    assert.equal(await alone.locator('.verse').count(), 25);
    await alone.context().close();

    const again = await persistent(false);
    await again.getByTestId('reference').getByText('Philemon 1', { exact: true }).waitFor();
    await again.getByLabel('Translation', { exact: true }).selectOption('ESV');
    await again.locator('.verse').first().waitFor();
    await again.waitForFunction(() => document.querySelectorAll('.verse').length === 2);
    await download(again);
    await again.getByLabel('Translation', { exact: true }).selectOption('BSB');
    await again.waitForFunction(() => document.querySelectorAll('.verse').length > 2);
    await savedAt({ translation_id: 'BSB' });
    await again.context().close();

    const both = await persistent(true);
    await rows(both).first().waitFor();
    assert.equal(await rows(both).count(), 25);
    await both.locator('#v-1 .compare-second').getByText('First fixture line.', { exact: false }).waitFor();
    assert.equal(await both.locator('.passage .copyright').count(), 2);
  });
});
