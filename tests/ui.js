const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end('nope'); } else { res.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); res.end(b); } });
}).listen(8123);
(async () => {
  const browser = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {});
  const out = [];
  const log = (ok, name, extra) => { out.push((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); };
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ ...devices['iPhone 14'], colorScheme: scheme, ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto('http://localhost:8123/dev.html');
    await page.waitForSelector('.row');
    await page.waitForTimeout(600);
    const shot = (n) => page.screenshot({ path: path.join(__dirname, 'shots', `${scheme}-${n}.png`) });
    await shot('1-work-today');
    if (scheme === 'light') {
      log(await page.locator('.row').count() === 3, 'work today shows 3 rows', String(await page.locator('.row').count()));
      log((await page.locator('#summary').innerText()).includes('1 late'), 'summary says 1 late', await page.locator('#summary').innerText());
      const first = await page.locator('#list').innerText();
      log(first.includes('Use the v3 numbers from Thursday.') && !first.includes('Copy Priya'), 'a note shows its first line under the title');
      // add a task with date, time, repeat, priority, section
      await page.click('#add-task');
      await page.fill('#task-content', 'Prepare board slides');
      await page.fill('#task-notes', 'Agenda: wins, risks, asks\nPull numbers from the dashboard\nKeep it to 10 slides\nSend to Sam first');
      await page.click('.chip:has-text("Tomorrow")');
      await page.fill('#task-time', '10:15');
      await page.selectOption('#task-repeat', 'weekly');
      await page.click('label.seg-p1');
      await page.selectOption('#task-section', { label: 'Q1 launch' });
      await shot('2-add-sheet');
      await page.click('.sheet .primary');
      await page.waitForSelector('.sheet-host', { state: 'hidden' });
      await page.click('#view-upcoming');
      const up = await page.locator('#list').innerText();
      log(up.includes('Prepare board slides') && up.includes('Repeats') && up.includes('High'), 'added task appears in Upcoming with repeat and priority', up.replace(/\n/g, ' | ').slice(0, 200));
      log(up.includes('Agenda: wins, risks, asks') && !up.includes('Send to Sam'), 'its note shows one line in the list');
      await page.click('.row:has-text("Prepare board slides") .row-body');
      log((await page.inputValue('#task-notes')).endsWith('Send to Sam first'), 'the edit sheet shows the whole note');
      await shot('2b-edit-with-notes');
      await page.fill('#task-notes', '');
      await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' }); await page.waitForTimeout(300);
      log(!(await page.locator('#list').innerText()).includes('Agenda: wins'), 'clearing the note removes it');
      await shot('3-upcoming');
      await page.click('#view-all');
      await shot('4-all');
      log((await page.locator('.group-title').allInnerTexts()).join().toUpperCase().includes('Q1 LAUNCH'), 'All view groups by sub-list');
      // new sub-list
      await page.click('.quiet-button'); await page.fill('#new-section-name', 'Hiring'); await page.click('.inline-form .primary');
      await page.waitForFunction(() => document.querySelector('#list').innerText.toUpperCase().includes('HIRING'));
      log(true, 'new sub-list added');
      // complete a task and undo
      await page.click('#view-today');
      const before = await page.locator('.row').count();
      await page.click('.row:has-text("Review launch checklist") .tick');
      await page.waitForTimeout(700);
      log(await page.locator('.row').count() === before - 1, 'ticking removes the row');
      await page.click('.toast-action'); await page.waitForTimeout(500);
      log(await page.locator('.row').count() === before, 'undo brings it back');
      // recurring completes forward
      await page.click('.row:has-text("Weekly status update") .tick'); await page.waitForTimeout(700);
      log(!(await page.locator('#list').innerText()).includes('Weekly status update'), 'recurring task leaves Today');
      // edit: change priority + clear date
      await page.click('.row:has-text("Send revised budget") .row-body');
      await page.click('.chip:has-text("No date")');
      await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' }); await page.waitForTimeout(400);
      log(!(await page.locator('#list').innerText()).includes('Send revised budget'), 'clearing the date removes it from Today');
      // separation: personal has no work tasks
      await page.click('#tab-personal'); await page.waitForTimeout(500);
      const personal = await page.locator('#list').innerText();
      log(personal.includes('Renew passport') && !personal.includes('launch'), 'Personal shows only personal tasks');
      await shot('5-personal-today');
      // add to the other list from here
      await page.click('#add-task'); await page.fill('#task-content', 'Expense report'); await page.click('label.seg-work'); 
      await shot('6-add-to-work-from-personal');
      await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
      log(!(await page.locator('#list').innerText()).includes('Expense report'), 'task added to Work does not show in Personal');
      await page.click('#tab-work'); await page.waitForTimeout(300);
      log((await page.locator('#list').innerText()).includes('Expense report'), 'and it does show in Work');
      // empty validation + delete
      await page.click('#add-task'); await page.click('.sheet .primary');
      log(await page.locator('.form-error:visible').count() === 1, 'empty task name is refused');
      await page.keyboard.press('Escape');
      await page.click('.row:has-text("Expense report") .row-body'); await page.click('.danger'); await page.click('.danger'); await page.waitForTimeout(400);
      log(!(await page.locator('#list').innerText()).includes('Expense report'), 'delete needs two taps and removes the task');
      // hash route
      await page.goto('http://localhost:8123/dev.html#add-personal'); await page.waitForSelector('.sheet');
      log((await page.locator('#sheet-title').innerText()).toLowerCase().includes('personal'), 'link #add-personal opens the add sheet for Personal');
      // no sideways scroll
      log(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    } else {
      await page.click('#tab-personal'); await page.waitForTimeout(500); await shot('2-personal-today');
      await page.click('.row >> nth=0 >> .row-body'); await page.waitForTimeout(300); await shot('3-edit-sheet');
    }
    log(errors.length === 0, scheme + ': no page errors', errors.join(' ; '));
    await ctx.close();
  }
  console.log(out.join('\n'));
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
