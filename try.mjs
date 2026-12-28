// node try.mjs new: goes through the installed app with made-up music.
// node try.mjs update <version>: updates the installed app to files/, and looks whether the library and settings are still there.
import { chromium } from 'playwright-core';
import { spawn, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tryListening } from './listen.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms)), t0 = Date.now(), say = (...x) => console.log(`${Math.round((Date.now() - t0) / 1000)} s`, ...x);
const wrong = [], check = (what, ok, more = '') => { say(ok ? 'OK  ' : 'FAIL', what, more); if (!ok) wrong.push(what); };
mkdirSync('shots', { recursive: true });

/** A beat with a tone over it, as a WAV file. */
function wav(path, bpm, tone, seconds = 100) {
  const rate = 44100, n = rate * seconds, b = Buffer.alloc(44 + n * 2), beat = 60 / bpm;
  b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate, k = t % beat, h = (t + beat / 2) % beat, on = t > 25 && t < 80;
    const kick = Math.sin(2 * Math.PI * (50 * k + 12 * (1 - Math.exp(-k * 30)))) * Math.exp(-k * 9), hat = (Math.random() - 0.5) * Math.exp(-h * 60);
    b.writeInt16LE(Math.round(9000 * ((on ? 1.6 * kick : 0) + 0.6 * hat + 0.4 * Math.sin(2 * Math.PI * tone * t) * Math.exp(-(t % (beat * 1.5)) * 5))), 44 + i * 2);
  }
  writeFileSync(path, b);
}
const deep = join(process.env.USERPROFILE, 'Music', 'Große Kiste', ...Array(4).fill('a folder with quite a long name so that the path gets long'));
if (process.argv[2] !== 'update') execSync(`mkdir "\\\\?\\${deep}"`, { shell: 'cmd.exe' });
const music = [['Närkä - Erste.wav', 126, 220], ['O\'Neil & Sons - 100% Sub.wav', 134, 110], ['日本 - 夜.wav', 140, 330], ['Gone - Soon.wav', 128, 262]].map(([name, bpm, tone]) => { const p = join(name.startsWith('日') ? deep : join(process.env.USERPROFILE, 'Music'), name); if (process.argv[2] !== 'update') wav(p, bpm, tone); return p; });
say('music', music.map(p => p.length));

const exe = join(process.env.LOCALAPPDATA, 'Programs', 'djtagtool', 'Tag.exe');
let page, app, port = 9333;
const shot = async name => page.screenshot({ path: `shots/${name}.png` });
const engine = args => page.evaluate(a => window.tag.capture(a), args);
const info = () => page.evaluate(() => window.tag.info().then(i => [i.version, i.platform, i.updates, i.counted]));
const list = async () => { const r = await engine(['tracks', 'list', '--json']); return JSON.parse(r.out).tracks; };

async function start(name) {
  app = spawn(exe, [`--remote-debugging-port=${++port}`], { env: { ...process.env, TAG_PEOPLE_URL: 'http://127.0.0.1:9' } });
  for (const s of [app.stdout, app.stderr]) s.on('data', d => { d = String(d); if (d.trim() && !/DevTools|gpu|GLES|viz/i.test(d)) say('app:', d.slice(0, 400)); });
  let browser; for (let i = 0; i < 60 && !browser; i++) { await wait(1000); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null); }
  if (!browser) { say('FAIL no window'); process.exit(1); }
  for (let i = 0; i < 40; i++) { page = browser.contexts()[0].pages()[0]; if (page) break; await wait(250); }
  page.setDefaultTimeout(15000);
  await page.emulateMedia({ colorScheme: null }); // the driver would keep it light
  page.on('pageerror', e => { check('no errors on the page', false, e.message); });
  await page.waitForSelector('.sidebar', { timeout: 40000 }); await wait(4000); await shot(`${name}-start`);
  say('window', JSON.stringify(await info()));
}
/** Answers what is asked at the start, always with no. Two questions are never open at once. */
async function questions(name) {
  const seen = [];
  for (let quiet = 0; quiet < 6;) {
    const open = await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].map(d => d.innerText));
    if (open.length > 1) check('one question at a time', false, open.map(x => x.slice(0, 40)).join(' + '));
    const no = page.locator('dialog[open]').getByRole('button', { name: /^(Skip|No, thanks|Close|Done|OK|Not now)$/ });
    if (open.length && await no.count()) { quiet = 0; seen.push(open.at(-1).split('\n')[0]); await shot(`${name}-question-${seen.length}`); await no.first().click(); }
    else { const skip = page.locator('.welcome-foot button').getByText(/later|skip|without|look around/i); if (!open.length && await skip.count()) { quiet = 0; seen.push('welcome'); await skip.first().click(); } else quiet++; }
    await wait(700);
  }
  say('questions:', JSON.stringify(seen));
  return seen;
}
const finish = () => { app.kill(); say(wrong.length ? `Wrong: ${wrong.join('; ')}` : 'All fine'); process.exit(wrong.length ? 1 : 0); };

const [what, version] = process.argv.slice(2);
if (what === 'update') {
  // a feed of its own instead of the public one
  const file = `Tag-${version}-windows.exe`, data = readFileSync(`files/${file}`), sha = createHash('sha512').update(data).digest('base64');
  const feed = `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: ${sha}\n    size: ${data.length}\npath: ${file}\nsha512: ${sha}\nreleaseDate: '2026-12-28T00:00:00.000Z'\n`;
  createServer((q, r) => { const name = decodeURIComponent(q.url.split('?')[0].slice(1)); if (name === 'latest.yml') return r.end(feed); if (name !== file) { r.statusCode = 404; return r.end(); } r.setHeader('content-length', data.length); r.end(data); }).listen(8930, '127.0.0.1');
  const where = join(process.env.LOCALAPPDATA, 'Programs', 'djtagtool', 'resources', 'app-update.yml');
  writeFileSync(where, readFileSync(where, 'utf8').replace(/^url: .*$/m, 'url: http://127.0.0.1:8930/'));
  await start('u1'); await questions('u1');
  const before = await list(); check('a library before', before.length === 4);
  await page.locator('.button', { hasText: 'Settings' }).first().click(); await wait(1000); await page.locator('dialog .button, dialog button', { hasText: /^Dark$/ }).first().click(); await wait(800);
  await page.locator('.button', { hasText: 'Check now' }).click(); await wait(5000); await shot('u2-found');
  await page.locator('dialog .button.main', { hasText: 'Update' }).first().click();
  let gone = false; for (let i = 0; i < 180 && !gone; i++) { await wait(1000); gone = await page.evaluate(() => 1).then(() => false, () => true); }
  check('closes for the update', gone);
  // the installer opens it again when everything is in place
  const running = () => execSync('tasklist /fi "imagename eq Tag.exe" /nh').toString().split('Tag.exe').length - 1;
  await wait(5000); let again = 0; for (let i = 0; i < 300 && !again; i++) { await wait(1000); again = running(); }
  check('opens again by itself', again > 0); await wait(15000);
  try { execSync('taskkill /f /im Tag.exe', { stdio: 'ignore' }); } catch { /* it isn't open */ } await wait(3000);
  try {
    await start('u3'); check('the new version', (await info())[0] === version); await questions('u3'); await shot('u4-after');
    const after = await list(); check('the library is still there', after.length === 4 && after.every((t, i) => t.sub === before[i].sub && t.state === before[i].state && t.TrackID === before[i].TrackID));
    check('the settings are still there', await page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).every(x => x < 90)));
  } catch (e) { check('all steps', false, e.message); await shot('failed').catch(() => {}); }
  finish();
}
await start('1');
try {
  await questions('1');
  await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'given'; document.body.append(i); });
  const cdp = await page.context().newCDPSession(page), { root } = await cdp.send('DOM.getDocument'), { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#given' });
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: music });
  await page.evaluate(() => { const i = document.querySelector('#given'), d = new DataTransfer(); for (const f of i.files) d.items.add(f); i.remove(); document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); });
  const stay = page.locator('dialog[open]').getByText('Leave it where it is'); await stay.waitFor({ timeout: 6000 }).then(() => stay.click(), () => {}); // since 1.4.0
  await page.waitForSelector('.row[role=row]', { timeout: 60000 }); await wait(3000);
  check('four tracks in the list', await page.locator('.row[role=row]').count() === 4); await shot('2-added');
  const go = page.getByRole('button', { name: /^Analyse/ }); if (await go.count()) await go.first().click();
  let ready = null; for (let i = 0; i < 400; i++) { await wait(1000); ready = await page.evaluate(() => document.body.innerText.match(/4 of 4 tracks analysed/)?.[0]); if (ready) break; }
  check('analysed', Boolean(ready)); await wait(2000); await shot('3-analysed');
  const all = await list();
  for (const t of all) say(t.Title, '|', t.main, t.sub, t.stars, t.key, t.bpm, t.state);
  await page.locator('.row[role=row]').first().click(); await wait(800); await page.keyboard.press('Space'); await wait(3500); await shot('4-playing');
  const sound = await page.evaluate(() => [...document.querySelectorAll('audio')].map(a => [a.currentTime, a.paused, a.error?.message])); say('player', JSON.stringify(sound)); await page.keyboard.press('Space');
  if (await page.locator('.item', { hasText: 'To check' }).count()) { const issues = await engine(['issues', 'list', '--json']); say('issues', issues.code, (issues.out + issues.error).slice(0, 200)); if (what === 'new' && process.env.ISSUES) check('issues list', issues.code === 0 && JSON.parse(issues.out).missing === 0); }
  const args = ['tracks', 'save', '--to', 'files', '--field', 'comment-subgenre', '--field', 'key', '--likely', '--guesses'];
  const saved = await engine([...args, '--json']); check('tags saved', saved.code === 0, (saved.out + saved.error).slice(-400));
  for (const p of ['Playlist folders', 'File quality', 'Duplicates', 'Missing files', 'Clean up names', 'Missing details', 'Convert files', 'Export']) { if (!(await page.locator('.item', { hasText: p }).count())) continue; await page.locator('.item', { hasText: p }).first().click(); await wait(2500); await shot(`5-${p.replace(' ', '-').toLowerCase()}`); }
  if (await page.locator('.item', { hasText: 'Make a playlist' }).count()) {
    await page.locator('.item', { hasText: 'All tracks' }).click(); await wait(500); await page.locator('.item', { hasText: 'Make a playlist' }).click(); await wait(800);
    const guesses = page.getByText(/still to check/).last(); if (await guesses.count()) await guesses.click();
    await page.locator('dialog input.field:not([type=search])').first().fill('Närkä: Set?'); await wait(300); await page.getByRole('button', { name: 'Keep in Tag!' }).click(); await wait(1500);
    check('a playlist stays in Tag!', await page.locator('.item', { hasText: 'Närkä: Set?' }).count() === 1); await shot('5-playlist');
    const sharing = await engine(['sharing', 'state', '--json']); check('nothing is shared', !JSON.parse(sharing.out).on, sharing.out.slice(0, 200));
    check('artwork can be read', (await page.evaluate(p => window.tag.cover(p).then(x => x === null ? 'none' : 'some', e => e.message), music[0])) === 'none');
  }
  if (await page.locator('.item', { hasText: /Renamed files|Missing files/ }).count()) { // since 1.3.0, renamed in 1.4.0
    await page.locator('.item', { hasText: 'File quality' }).click(); await wait(1500); const every = page.getByRole('button', { name: /^All files/ }); if (await every.count()) await every.first().click(); await wait(800);
    if (await page.locator('.box.list .row[role=row]').count()) { await page.locator('.row[role=row]').first().click();
    let drawn = ''; for (let i = 0; i < 40 && !drawn; i++) { await wait(500); drawn = await page.evaluate(() => document.querySelector('.spectrum-view')?.getAttribute('aria-label') ?? ''); }
    check('a spectrogram', drawn.startsWith('Spectrogram'), drawn); await wait(500); await shot('5-spectrogram'); }
    else { const drawing = await engine(['quality', 'picture', (await list())[0].TrackID, '--json']); check('a spectrogram, without a file to show it for', drawing.code === 0 && drawing.out.length > 5000, `${drawing.out.length} ${drawing.error}`); } // since 1.4.0 the list only has files with a problem
    // the DJ library knows this file under another name, and it is playing right now
    const now = music[3], was = now.replace('Gone - Soon', 'Gone – Söön'), xml = join(process.env.USERPROFILE, 'lib.xml');
    writeFileSync(xml, `<?xml version="1.0" encoding="UTF-8"?><DJ_PLAYLISTS Version="1.0.0"><COLLECTION Entries="1"><TRACK TrackID="1" Name="Soon" Artist="Gone" TotalTime="100" Location="file://localhost/${encodeURI(was.replaceAll('\\', '/'))}"/></COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="0"/></PLAYLISTS></DJ_PLAYLISTS>`);
    await page.locator('.item', { hasText: 'All tracks' }).click(); await wait(500); await page.locator('.row[role=row]', { hasText: 'Soon' }).click(); await wait(500); await page.keyboard.press('Space'); await wait(2500);
    const found = await engine(['renamed', 'list', '--library', xml, '--json']), file = JSON.parse(found.out).files[0]; check('a renamed file is found', file?.found === now && file.sure, JSON.stringify(file));
    const fixed = await engine(['renamed', 'fix', '--library', xml, '--json', '--', '1', now]); check('it gets its name back while it plays', existsSync(was) && !existsSync(now), fixed.out + fixed.error);
    const undone = await engine(['renamed', 'undo', '--json']); check('and that can be undone', existsSync(now) && !existsSync(was), undone.out + undone.error);
    await page.keyboard.press('Space');
  }
  const gone = music[3], thrown = await page.evaluate(p => window.tag.throwAwayFile(p).then(r => ({ r }), e => ({ error: e.message })), gone);
  check('moved to the Recycle Bin', !existsSync(gone), JSON.stringify(thrown).slice(0, 300));
  const back = await page.evaluate(f => window.tag.bringBack([f]).then(r => ({ r }), e => ({ error: e.message })), { path: gone, trash: thrown.r ?? null });
  check('back from the Recycle Bin', existsSync(gone), JSON.stringify(back));
  if (await page.getByRole('button', { name: 'Listen', exact: true }).count()) await tryListening({ page, check, say, wait, engine, list }); // since 1.5.0
  await page.locator('.button', { hasText: 'Settings' }).first().click(); await wait(1500); await shot('6-settings');
  await page.locator('.button', { hasText: 'Check now' }).click(); await wait(6000); await shot('7-updates'); say('update', JSON.stringify(await page.evaluate(() => window.tag.info().then(i => i.update))));
  execSync(`powershell -c "Add-Type -A System.Windows.Forms,System.Drawing; $b=New-Object Drawing.Bitmap([Windows.Forms.Screen]::PrimaryScreen.Bounds.Width,[Windows.Forms.Screen]::PrimaryScreen.Bounds.Height); [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save('shots/8-screen.png')"`);
} catch (e) { check('all steps', false, e.message); await shot('failed').catch(() => {}); }
finish();
