// Checks the installable web app against a stand-in for Todoist's API:
// the requests it sends, and how it copes with a bad token.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].replace(/\/$/, '/index.html')));
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); res.end(b); } });
}).listen(8124);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 14'] });
  const page = await ctx.newPage();
  const out = [], calls = [], errors = [];
  const log = (ok, name, extra) => out.push((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  page.on('pageerror', (e) => errors.push(e.message));

  // The stand-in: one existing project (Personal), tasks in pages of 2 to exercise the cursor.
  const today = new Date(), ymd = (d) => d.toISOString().slice(0, 10);
  let next = 500;
  const db = {
    projects: [{ id: 'p-inbox', name: 'Inbox' }, { id: 'p-pers', name: 'personal' }],
    sections: [{ id: 's-home', name: 'Home', project_id: 'p-pers' }],
    tasks: [
      { id: 't1', project_id: 'p-pers', section_id: 's-home', content: 'Water plants', description: 'Only the ferns\nNot the cactus', priority: 1, checked: false, due: { date: ymd(today), string: 'every 3 days', is_recurring: true } },
      { id: 't2', project_id: 'p-pers', section_id: null, content: 'Renew passport', priority: 4, checked: false, due: { date: ymd(today), string: 'today', is_recurring: false } },
      { id: 't3', project_id: 'p-pers', section_id: null, content: 'Plan hike', priority: 1, checked: false, due: null },
    ],
  };
  await page.route('https://api.todoist.com/**', async (route) => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    const pathname = url.pathname.replace('/api/v1', '');
    calls.push({ method, path: pathname, query: Object.fromEntries(url.searchParams), body, auth: req.headers().authorization });
    const json = (data, status = 200) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(data) });
    if (req.headers().authorization !== 'Bearer good-token') return json({ error: 'Forbidden' }, 401);
    const paged = (rows) => { const at = Number(url.searchParams.get('cursor') || 0); return json({ results: rows.slice(at, at + 2), next_cursor: at + 2 < rows.length ? String(at + 2) : null }); };
    if (method === 'GET' && pathname === '/projects') return paged(db.projects);
    if (method === 'POST' && pathname === '/projects') { const p = { id: 'p-' + next++, name: body.name }; db.projects.push(p); return json(p); }
    if (method === 'GET' && pathname === '/tasks') return paged(db.tasks.filter((t) => t.project_id === url.searchParams.get('project_id') && !t.checked));
    if (method === 'GET' && pathname === '/sections') return paged(db.sections.filter((s) => s.project_id === url.searchParams.get('project_id')));
    if (method === 'POST' && pathname === '/sections') { const s = { id: 's-' + next++, ...body }; db.sections.push(s); return json(s); }
    if (method === 'POST' && pathname === '/tasks') {
      const t = { id: 't' + next++, project_id: body.project_id, section_id: body.section_id || null, content: body.content, description: body.description || '', priority: body.priority || 1, checked: false,
        due: body.due_string ? { date: ymd(today), string: body.due_string, is_recurring: /every/.test(body.due_string) } : body.due_datetime ? { date: body.due_datetime, string: 'x', is_recurring: false } : body.due_date ? { date: body.due_date, string: 'x', is_recurring: false } : null };
      db.tasks.push(t); return json(t);
    }
    const m = pathname.match(/^\/tasks\/([^/]+)(?:\/(close|reopen|move))?$/);
    if (m) {
      const t = db.tasks.find((x) => x.id === m[1]); if (!t) return json({ error: 'gone' }, 404);
      if (method === 'DELETE') { db.tasks = db.tasks.filter((x) => x !== t); return route.fulfill({ status: 204, headers: cors }); }
      if (m[2] === 'close') { t.checked = true; return route.fulfill({ status: 204, headers: cors }); }
      if (m[2] === 'reopen') { t.checked = false; return route.fulfill({ status: 204, headers: cors }); }
      if (m[2] === 'move') { t.section_id = body.section_id || null; return json(t); }
      if (body.description !== undefined) t.description = body.description;
      Object.assign(t, body.content ? { content: body.content } : {}, body.priority ? { priority: body.priority } : {});
      if (body.due_string === 'no date') t.due = null;
      return json(t);
    }
    return json({ error: 'not found' }, 404);
  });

  await page.goto('http://localhost:8124/index.html');
  await page.waitForSelector('#todoist-token');
  log(true, 'first open asks for the token');
  await page.fill('#todoist-token', 'wrong'); await page.click('.setup .primary');
  await page.waitForSelector('.form-error:visible');
  log((await page.locator('.form-error').innerText()).includes('didn’t accept'), 'a wrong token is refused with a plain message');
  log(await page.evaluate(() => localStorage.getItem('twofold.todoist.token')) === null, 'a wrong token is not saved');
  await page.fill('#todoist-token', '  good-token '); await page.click('.setup .primary');
  await page.waitForSelector('#tab-work.is-active');
  await page.waitForFunction(() => !document.querySelector('[aria-busy]') && !document.querySelector('.setup'));
  log(db.projects.some((p) => p.name === 'Work') && db.projects.filter((p) => /personal/i.test(p.name)).length === 1, 'creates the missing Work project and reuses the existing Personal one', db.projects.map((p) => p.name).join(','));
  await page.click('#tab-personal'); await page.waitForSelector('.row');
  log(await page.locator('.row').count() === 2, 'Personal Today shows the 2 dated tasks, read across pages', String(await page.locator('.row').count()));
  const text = await page.locator('#list').innerText();
  log(text.includes('Repeats') && text.includes('Home'), 'recurring mark and sub-list name show', JSON.stringify(text));
  log(text.includes('Renew passport\nHigh') && !/Water plants\n(High|Medium|Low)/.test(text), 'Todoist priority 4 shows as High, priority 1 as none');

  // Add: timed, high priority, in a sub-list.
  log(text.includes('Only the ferns') && !text.includes('Not the cactus'), 'a task’s notes show their first line under the title', JSON.stringify(text));
  await page.click('#add-task'); await page.fill('#task-content', 'Call dentist'); await page.fill('#task-notes', '  Ask about the cleaning\nBring the insurance card  ');
  await page.click('.chip:has-text("Tomorrow")'); await page.fill('#task-time', '09:30'); await page.click('label.seg-p1');
  await page.selectOption('#task-section', { label: 'Home' });
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
  let c = calls.filter((x) => x.method === 'POST' && x.path === '/tasks').pop();
  log(c.body.project_id === 'p-pers' && c.body.priority === 4 && c.body.section_id === 's-home' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/.test(c.body.due_datetime || '') && !c.body.due_date, 'add sends project, priority 4 (urgent), sub-list and a due time', JSON.stringify(c.body));
  log(c.body.description === 'Ask about the cleaning\nBring the insurance card', 'add sends the notes as the description, trimmed, line breaks kept', JSON.stringify(c.body.description));
  // Add: repeating weekly, to the other list.
  await page.click('#add-task'); await page.fill('#task-content', 'Team sync'); await page.click('label.seg-work');
  await page.selectOption('#task-repeat', 'weekly');
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
  c = calls.filter((x) => x.method === 'POST' && x.path === '/tasks').pop();
  const workId = db.projects.find((p) => p.name === 'Work').id;
  log(c.body.project_id === workId && /^every (Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day$/.test(c.body.due_string) && c.body.due_lang === 'en' && !c.body.due_date, 'a weekly task goes to Work with a repeat rule in words', JSON.stringify(c.body));
  // Complete.
  await page.click('#view-today');
  await page.click('.row:has-text("Renew passport") .tick'); await page.waitForTimeout(600);
  log(calls.some((x) => x.method === 'POST' && x.path === '/tasks/t2/close'), 'ticking closes the task in Todoist');
  await page.click('.toast-action'); await page.waitForTimeout(600);
  log(calls.some((x) => x.path === '/tasks/t2/reopen') && (await page.locator('#list').innerText()).includes('Renew passport'), 'undo reopens it');
  // Edit notes alone: only the description goes.
  await page.click('.row:has-text("Water plants") .row-body');
  log((await page.inputValue('#task-notes')) === 'Only the ferns\nNot the cactus', 'the edit sheet shows the whole note');
  await page.fill('#task-notes', '');
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' }); await page.waitForTimeout(300);
  let nb = calls.filter((x) => x.method === 'POST' && x.path === '/tasks/t1').pop();
  log(nb && nb.body.description === '' && Object.keys(nb.body).length === 1, 'clearing notes sends only an empty description', JSON.stringify(nb && nb.body));
  log(!(await page.locator('#list').innerText()).includes('Only the ferns'), 'and the note is gone from the list');
  // Edit: rename, clear date, move to sub-list.
  await page.click('.row:has-text("Renew passport") .row-body');
  await page.fill('#task-content', 'Renew passport online'); await page.click('.chip:has-text("No date")'); await page.selectOption('#task-section', { label: 'Home' });
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' }); await page.waitForTimeout(300);
  const upd = calls.find((x) => x.method === 'POST' && x.path === '/tasks/t2'), mv = calls.find((x) => x.path === '/tasks/t2/move');
  log(upd && upd.body.content === 'Renew passport online' && upd.body.due_string === 'no date' && upd.body.priority === undefined, 'edit sends only what changed, and clears the date in words', JSON.stringify(upd && upd.body));
  log(mv && mv.body.section_id === 's-home', 'changing sub-list is sent as a move', JSON.stringify(mv && mv.body));
  log(calls.every((x) => x.auth === 'Bearer good-token' || x.auth === 'Bearer wrong'), 'every call carries the token as a Bearer header');
  // Token stays on the device and survives a reload.
  await page.reload(); await page.waitForSelector('.row, .state');
  log(await page.locator('#todoist-token').count() === 0, 'after a reload the app opens straight to the tasks');
  // Token revoked later.
  await page.evaluate(() => localStorage.setItem('twofold.todoist.token', 'revoked')); await page.reload();
  await page.waitForSelector('#todoist-token');
  log(await page.evaluate(() => localStorage.getItem('twofold.todoist.token')) === null, 'a token Todoist no longer accepts sends you back to the connect screen');
  // Service worker and manifest.
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  log(sw, 'offline support is registered');
  log(errors.length === 0, 'no page errors', errors.join(' ; '));
  console.log(out.join('\n'));
  await browser.close(); server.close();
  process.exit(out.some((l) => l.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
