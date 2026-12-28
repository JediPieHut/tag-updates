// Starts the installed app and goes through it with made-up music.
import { chromium } from 'playwright-core';
import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
execSync(`mkdir "\\\\?\\${deep}"`, { shell: 'cmd.exe' });
const music = [['Närkä - Erste.wav', 126, 220], ['O\'Neil & Sons - 100% Sub.wav', 134, 110], ['日本 - 夜.wav', 140, 330], ['Gone - Soon.wav', 128, 262]].map(([name, bpm, tone]) => { const p = join(name.startsWith('日') ? deep : join(process.env.USERPROFILE, 'Music'), name); wav(p, bpm, tone); return p; });
say('music', music.map(p => p.length));

const exe = join(process.env.LOCALAPPDATA, 'Programs', 'djtagtool', 'Tag.exe');
const app = spawn(exe, ['--remote-debugging-port=9333'], { env: { ...process.env, TAG_PEOPLE_URL: 'http://127.0.0.1:9' } });
for (const s of [app.stdout, app.stderr]) s.on('data', d => { d = String(d); if (!/DevTools|gpu|GLES|viz/i.test(d)) say('app:', d.slice(0, 400)); });
let browser; for (let i = 0; i < 60 && !browser; i++) { await wait(1000); browser = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null); }
if (!browser) { say('FAIL no window'); process.exit(1); }
let page; for (let i = 0; i < 40 && !page; i++) { page = browser.contexts()[0].pages()[0]; await wait(250); }
page.setDefaultTimeout(15000);
page.on('pageerror', e => { check('no errors on the page', false, e.message); });
const shot = async name => page.screenshot({ path: `shots/${name}.png` });
const engine = args => page.evaluate(a => window.tag.capture(a), args);
try {
  await page.waitForSelector('.sidebar', { timeout: 40000 }); await wait(5000); await shot('1-start');
  say('window', await page.title(), JSON.stringify(await page.evaluate(() => window.tag.info().then(i => [i.version, i.platform, i.updates]))));
  for (let i = 0; i < 4; i++) { const skip = page.getByRole('button', { name: /later|skip|without|look around/i }); if (!await skip.count()) break; say('press', await skip.first().innerText()); await skip.first().click(); await wait(1000); }
  await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'given'; document.body.append(i); });
  const cdp = await page.context().newCDPSession(page), { root } = await cdp.send('DOM.getDocument'), { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#given' });
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: music });
  await page.evaluate(() => { const i = document.querySelector('#given'), d = new DataTransfer(); for (const f of i.files) d.items.add(f); i.remove(); document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); });
  await page.waitForSelector('.row[role=row]', { timeout: 60000 }); await wait(3000);
  check('four tracks in the list', await page.locator('.row[role=row]').count() === 4); await shot('2-added');
  const go = page.getByRole('button', { name: /^Analyse/ }); if (await go.count()) await go.first().click();
  let ready = null; for (let i = 0; i < 400; i++) { await wait(1000); ready = await page.evaluate(() => document.body.innerText.match(/4 of 4 tracks analysed/)?.[0]); if (ready) break; }
  check('analysed', Boolean(ready)); await wait(2000); await shot('3-analysed');
  const list = async () => JSON.parse((await engine(['tracks', 'list', '--json'])).out).tracks, all = await list();
  for (const t of all) say(t.Title, '|', t.main, t.sub, t.stars, t.key, t.bpm, t.state);
  await page.locator('.row[role=row]').first().click(); await wait(800); await page.keyboard.press('Space'); await wait(3500); await shot('4-playing');
  const sound = await page.evaluate(() => [...document.querySelectorAll('audio')].map(a => [a.currentTime, a.paused, a.error?.message])); say('player', JSON.stringify(sound)); await page.keyboard.press('Space');
  const args = ['tracks', 'save', '--to', 'files', '--field', 'comment-subgenre', '--field', 'key', '--likely', '--guesses'];
  const saved = await engine([...args, '--json']); check('tags saved', saved.code === 0, (saved.out + saved.error).slice(-400));
  for (const p of ['File quality', 'Duplicates', 'Missing details', 'Export']) { await page.locator('.item', { hasText: p }).first().click(); await wait(2500); await shot(`5-${p.replace(' ', '-').toLowerCase()}`); }
  const gone = music[3], thrown = await page.evaluate(p => window.tag.throwAwayFile(p).then(r => ({ r }), e => ({ error: e.message })), gone);
  check('moved to the Recycle Bin', !existsSync(gone), JSON.stringify(thrown).slice(0, 300));
  const back = await page.evaluate(f => window.tag.bringBack([f]).then(r => ({ r }), e => ({ error: e.message })), { path: gone, trash: thrown.r ?? null });
  check('back from the Recycle Bin', existsSync(gone), JSON.stringify(back));
  await page.locator('.button', { hasText: 'Settings' }).first().click(); await wait(1500); await shot('6-settings');
  await page.locator('.button', { hasText: 'Check now' }).click(); await wait(6000); await shot('7-updates'); say('update', JSON.stringify(await page.evaluate(() => window.tag.info().then(i => i.update))));
  execSync(`powershell -c "Add-Type -A System.Windows.Forms,System.Drawing; $b=New-Object Drawing.Bitmap([Windows.Forms.Screen]::PrimaryScreen.Bounds.Width,[Windows.Forms.Screen]::PrimaryScreen.Bounds.Height); [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size); $b.Save('shots/8-screen.png')"`);
} catch (e) { check('all steps', false, e.message); await shot('failed').catch(() => {}); }
app.kill();
say(wrong.length ? `Wrong: ${wrong.join('; ')}` : 'All fine');
process.exit(wrong.length ? 1 : 0);
