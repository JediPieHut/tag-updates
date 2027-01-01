// node live.mjs <version>: the installed app finds the published version by itself, updates to it and opens again.
import { chromium } from 'playwright-core';
import { execSync, spawn } from 'node:child_process';
import { join } from 'node:path';
const want = process.argv[2], exe = join(process.env.LOCALAPPDATA, 'Programs', 'djtagtool', 'Tag.exe'), wait = ms => new Promise(r => setTimeout(r, ms));
let port = 9400;
async function start() {
  spawn(exe, [`--remote-debugging-port=${++port}`], { env: { ...process.env, TAG_PEOPLE_URL: 'http://127.0.0.1:9' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await wait(1000); const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null), page = b?.contexts()[0].pages()[0]; if (page) { await page.waitForSelector('.sidebar', { state: 'attached', timeout: 40000 }); await wait(4000); return page; } }
  throw new Error('no window');
}
const info = page => page.evaluate(() => window.tag.info());
let page = await start(); console.log('before', (await info(page)).version);
for (let i = 0; i < 12; i++) { const open = await page.locator('dialog[open]').count(), no = open ? page.locator('dialog[open]').last().getByRole('button', { name: /^(Skip|No, thanks|Not now)$/ }) : page.locator('.welcome-foot button').getByText(/later|skip|without|look around/i); if (await no.count() && await no.first().isVisible()) await no.first().click(); await wait(700); }
await page.locator('.button, .sk-cap, button', { hasText: 'Settings' }).or(page.getByRole('button', { name: 'Settings', exact: true })).first().click(); await wait(1000);
await page.locator('.button', { hasText: 'Check now' }).click(); await wait(6000);
const { update } = await info(page); console.log('offered', update.version, update.error); console.log(update.notes);
if (update.version !== want) process.exit(1);
await page.locator('dialog .button.main', { hasText: 'Update' }).first().click();
let gone = false; for (let i = 0; i < 300 && !gone; i++) { await wait(1000); gone = await page.evaluate(() => 1).then(() => false, () => true); }
console.log('closed for the update', gone);
const open = () => execSync('tasklist /fi "imagename eq Tag.exe" /nh').toString().includes('Tag.exe');
await wait(5000); let again = false; for (let i = 0; i < 300 && !again; i++) { await wait(1000); again = open(); } console.log('opens again', again); await wait(15000);
try { execSync('taskkill /f /im Tag.exe', { stdio: 'ignore' }); } catch { /* it isn't open */ } await wait(3000);
page = await start(); const now = (await info(page)).version; console.log('after', now);
process.exit(gone && again && now === want ? 0 : 1);
