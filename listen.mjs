// The listening mode, notes that become tags, and the link to a phone. Used by try.mjs.
import { connect } from 'node:tls';
import { createHash, randomBytes } from 'node:crypto';
import { execSync } from 'node:child_process';

/** Enough of a phone to pair, listen and type. */
function phone(url, host = '127.0.0.1') {
  const q = new URL(url).searchParams, got = [];
  return new Promise((done, fail) => {
    const s = connect({ host, port: Number(q.get('p')), rejectUnauthorized: false, minVersion: 'TLSv1.3' }, () => {
      const known = createHash('sha256').update(s.getPeerCertificate(true).raw).digest('base64url') === q.get('f');
      const send = o => { const b = Buffer.from(JSON.stringify(o)), m = randomBytes(4), n = b.length, head = n < 126 ? [0x81, 0x80 | n] : [0x81, 0xfe, n >> 8, n & 255]; s.write(Buffer.concat([Buffer.from(head), m, b.map((x, i) => x ^ m[i & 3])])); };
      let buf = Buffer.alloc(0), open = false;
      s.on('data', d => {
        buf = Buffer.concat([buf, d]);
        if (!open) { const e = buf.indexOf('\r\n\r\n'); if (e < 0) return; open = buf.toString('latin1', 0, 12) === 'HTTP/1.1 101'; buf = buf.subarray(e + 4); if (!open) return fail(new Error('turned away')); done({ known, got, send, close: () => s.destroy(), secret: q.get('s') }); }
        for (;;) { if (buf.length < 2) return; let n = buf[1] & 127, at = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } if (buf.length < at + n) return; if ((buf[0] & 15) === 1) got.push(JSON.parse(buf.toString('utf8', at, at + n))); buf = buf.subarray(at + n); }
      });
      s.write(`GET /remote HTTP/1.1\r\nHost: tag\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n\r\n`);
    });
    s.on('error', fail); setTimeout(() => fail(new Error('no answer')), 15000);
  });
}

export async function tryListening({ page, check, say, wait, engine, list, shots = 'shots' }) {
  const until = async (f, n = 40) => { for (let i = 0; i < n; i++) { const x = await f(); if (x) return x; await wait(500); } return null; };
  await page.locator('.item', { hasText: 'All tracks' }).click(); await wait(500);
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  const w = await until(() => page.context().pages().find(p => p.url().includes('/listen/')));
  check('the listening mode opens', Boolean(w)); if (!w) return;
  w.setDefaultTimeout(15000); w.on('pageerror', e => check('no errors in the listening mode', false, e.message));
  const now = () => w.evaluate(() => ({ title: document.querySelector('#title').textContent, time: document.querySelector('#time').textContent, artist: document.querySelector('#artist').textContent, look: document.querySelector('#lookName').textContent, no: !document.querySelector('#no').hidden, comment: document.querySelector('#says').textContent }));
  await wait(5000); const a = await now(); await wait(3000); const b = await now(); say('listening', JSON.stringify([a, b]));
  check('it plays', a.time !== b.time && a.title === b.title);
  // does the picture draw, and does it move
  const seen = async name => { const png = await w.screenshot({ path: `${shots}/${name}.png` }); return png.toString('base64'); };
  const drawn = async name => { const one = await seen(name); await wait(1500); const two = await seen(name); return w.evaluate(async pics => {
    const data = []; for (const p of pics) { const i = new Image(); i.src = `data:image/png;base64,${p}`; await i.decode(); const c = new OffscreenCanvas(240, 150), g = c.getContext('2d'); g.drawImage(i, 0, i.height * .15, i.width, i.height * .45, 0, 0, 240, 150); data.push(g.getImageData(0, 0, 240, 150).data); }
    let lit = 0, moved = 0; for (let i = 0; i < data[0].length; i += 4) { if (data[0][i] + data[0][i + 1] + data[0][i + 2] > 60) lit++; if (Math.abs(data[0][i] - data[1][i]) + Math.abs(data[0][i + 1] - data[1][i + 1]) + Math.abs(data[0][i + 2] - data[1][i + 2]) > 12) moved++; }
    return { lit: lit / 36000, moved: moved / 36000 };
  }, [one, two]); };
  say('graphics', await w.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), x = g?.getExtension('WEBGL_debug_renderer_info'); return g ? `${g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)} float ${Boolean(g.getExtension('EXT_color_buffer_float'))}` : 'no webgl2'; }));
  await w.mouse.move(300, 300); await w.locator('#bLook').click(); const looks = (await w.locator('#looks button').allTextContents()).filter(x => x !== 'Mix');
  for (const l of looks) { if (!(await w.locator('#lookBox').isVisible())) { await w.mouse.move(310, 310); await w.locator('#bLook').click(); } await w.locator('#looks button', { hasText: l }).click(); await wait(3500); const d = await drawn(`9-look-${l}`), n = await now(); check(`${l} draws or says why not`, n.no || (d.lit > .002 && d.moved > .001), JSON.stringify({ ...d, no: n.no })); if (n.no) break; }
  // a note becomes tags
  await w.mouse.move(330, 330); await w.locator('#bPrev').click(); await wait(1500); const n = await now(); // from the start of a track, so it doesn't end in between
  const t = (await list()).find(x => (x.Title || 'No title') === n.title) ?? null; say('track', n.title, t?.TrackID); check('the track is found', Boolean(t));
  await w.locator('#text').fill('dark and hypnotic, not vocal'); await wait(700); await seen('9-note');
  const tags = await w.locator('#tags button').allTextContents(); check('words become tags', tags.join() === 'Dark,Hypnotic', tags.join());
  await w.locator('#done').click(); await w.waitForFunction(() => document.querySelector('#saved').classList.contains('on'), null, { timeout: 60000 });
  const card = await w.locator('#saved').innerText(); await seen('9-saved'); check('the note is saved as tags', /Saved to/.test(card) && /Dark, Hypnotic/.test(card), card.replaceAll('\n', ' / '));
  if (t) { const r = await engine(['notes', 'show', '--', t.TrackID]), s = JSON.parse(r.out)[t.TrackID]; check('the tags are in the file', s.saved && s.comment.includes('Dark, Hypnotic'), JSON.stringify(s)); }
  check('it goes on with the next track', await until(async () => (await now()).title !== n.title));
  // a phone
  await page.locator('.button', { hasText: 'Settings' }).first().click(); await wait(1200);
  const show = page.locator('.phone-setting').getByRole('button', { name: 'Show code' }); await show.scrollIntoViewIfNeeded(); await show.click();
  const code = await until(async () => (await page.evaluate(() => window.tag.phone())).code); await wait(600); await page.screenshot({ path: `${shots}/9-phone.png` });
  check('Settings, Phone shows a code', Boolean(code) && await page.locator('.phone-code svg, .phone-code canvas, .phone-code img').count() === 1, await page.locator('.phone-code').innerText().then(x => x.replaceAll('\n', ' / ')));
  if (!code) return;
  const q = new URL(code.url).searchParams; say('addresses', q.get('h').split(',').length, 'port', q.get('p'));
  const p = await phone(code.url); check('the certificate is the one in the code', p.known);
  p.send({ t: 'pair', secret: p.secret, device: 'test', name: 'Test phone' });
  check('a phone can pair', await until(() => p.got.some(m => m.t === 'paired')));
  check('it hears what plays', await until(() => p.got.some(m => m.t === 'state' && m.track)), JSON.stringify(p.got.find(m => m.t === 'state'))?.slice(0, 200));
  check('it gets the sound', await until(() => p.got.some(m => m.t === 'sound')));
  p.send({ t: 'draft', text: 'warm and deep' }); check('its words show here', await until(() => w.evaluate(() => document.querySelector('#text').value === 'warm and deep')));
  p.send({ t: 'draft', text: '' }); await wait(500);
  p.send({ t: 'transport', do: 'toggle' }); await wait(1000); const c = await now(); await wait(2500); check('it can pause', (await now()).time === c.time);
  if (process.env.FIREWALL) {
    const ps = x => { try { return execSync(`powershell -NoProfile -Command "${x}"`, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim(); } catch (e) { return `error ${e.stderr || e.message}`.slice(0, 600); } };
    say('firewall', ps("Get-NetFirewallProfile | Format-Table Name, Enabled, DefaultInboundAction, NotifyOnListen -Auto | Out-String"));
    say('rules', ps("Get-NetFirewallApplicationFilter | Where-Object Program -like '*djtagtool*' | ForEach-Object { $r = $_ | Get-NetFirewallRule; $r.DisplayName + ' ' + $r.Action + ' ' + $r.Direction + ' ' + $r.Enabled + ' ' + $r.Profile }") || 'none for Tag!');
    const image = `mcr.microsoft.com/windows/nanoserver:ltsc${process.env.FIREWALL}`, host = "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object InterfaceAlias -like '*nat*').IPAddress";
    const reach = () => { try { return execSync(`docker run --rm ${image} curl.exe -sk -m 12 -o NUL -w %{http_code} https://${ps(host)}:${q.get('p')}/`, { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) { return `not reached: ${e.stdout} ${e.stderr}`.slice(0, 300); } };
    try { execSync(`docker pull -q ${image}`, { stdio: 'ignore', timeout: 400000 }); } catch (e) { say('no container', e.message.slice(0, 200)); }
    say('from another machine, firewall as it is:', reach());
    ps('Set-NetFirewallProfile -All -Enabled True -DefaultInboundAction Block'); say('from another machine, firewall on:', reach());
    ps("New-NetFirewallRule -DisplayName TagTest -Direction Inbound -Action Allow -Program (Join-Path $env:LOCALAPPDATA 'Programs\\djtagtool\\Tag.exe')"); say('and after Allow:', reach());
  }
  p.close(); await wait(1200); await page.locator('.phone-setting').getByRole('button', { name: 'Remove' }).click(); await wait(800);
  check('a removed phone is gone', (await page.evaluate(() => window.tag.phone())).devices.length === 0); await page.keyboard.press('Escape'); await wait(500);
  await w.mouse.move(320, 320); await w.locator('#bClose').click(); check('it closes', await until(() => w.isClosed()));
}
