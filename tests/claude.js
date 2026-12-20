// Checks the Claude-page version against a stand-in for the Todoist connector,
// using the answer shapes the real connector sent.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); res.end(b); } });
}).listen(8125);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 14'] });
  const page = await ctx.newPage();
  const out = [], errors = [];
  const log = (ok, name, extra) => out.push((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const db = {
      projects: [{ id: 'inbox1', name: 'Inbox' }, { id: 'W1', name: 'Work' }, { id: 'P1', name: 'Personal' }],
      sections: [{ id: 'S1', name: 'Q1 launch', projectId: 'W1' }],
      tasks: [
        { id: 'a1', content: 'Try ticking me off', dueDate: day(0), priority: 'p1', projectId: 'W1' },
        { id: 'a2', content: 'Weekly review', dueDate: day(5), recurring: 'every Friday', priority: 'p4', projectId: 'W1' },
        { id: 'a3', content: 'Add your first real work task', description: 'Room 4B\nBring the deck', dueDate: day(1) + 'T10:00:00', priority: 'p3', projectId: 'W1' },
        { id: 'a4', content: 'Launch plan', dueDate: day(-2), priority: 'p2', projectId: 'W1', _section: 'S1' },
        { id: 'b1', content: 'Water the plants', dueDate: day(0), recurring: 'every 3 days', priority: 'p2', projectId: 'P1' },
      ],
    };
    const calls = []; window.__calls = calls; window.__db = db;
    // Like the real connector: tasks carry no sectionId; a section is read by asking with sectionId.
    const view = (t) => { const { _section, done, ...rest } = t; return rest; };
    const tools = {
      'find-projects': () => ({ projects: db.projects, hasMore: false }),
      'find-sections': (i) => ({ sections: db.sections.filter((s) => s.projectId === i.projectId) }),
      'find-tasks': (i) => ({ tasks: db.tasks.filter((t) => !t.done && (i.projectId ? t.projectId === i.projectId : t._section === i.sectionId)).map(view), hasMore: false }),
      'add-tasks': (i) => { const t = i.tasks[0], m = /^(\d{4}-\d\d-\d\d)(?: at (\d\d:\d\d))?$/.exec(t.dueString || ''); const made = { id: 'n' + calls.length, content: t.content, ...(t.description ? { description: t.description } : {}), priority: t.priority, projectId: t.projectId, _section: t.sectionId, ...(m ? { dueDate: m[1] + (m[2] ? 'T' + m[2] + ':00' : '') } : t.dueString ? { dueDate: day(0), recurring: t.dueString } : {}) }; db.tasks.push(made); return { tasks: [view(made)], failures: [], successCount: 1 }; },
      'complete-tasks': (i) => { db.tasks.find((t) => t.id === i.ids[0]).done = true; return { completed: i.ids, failures: [] }; },
      'uncomplete-tasks': (i) => { db.tasks.find((t) => t.id === i.ids[0]).done = false; return { uncompleted: i.ids, failures: [] }; },
      'update-tasks': (i) => { const c = i.tasks[0], t = db.tasks.find((x) => x.id === c.id); if (t.recurring && c.dueString && !c.replaceRecurrence) return { tasks: [], failures: [{ item: c.id, error: 'replaceRecurrence needed' }] }; if (c.content) t.content = c.content; if ('description' in c) { if (c.description) t.description = c.description; else delete t.description; } if (c.dueString === 'remove') delete t.dueDate; if (c.sectionId) t._section = c.sectionId; if (c.projectId) t._section = undefined; return { tasks: [view(t)], failures: [] }; },
      'delete-object': (i) => { db.tasks = db.tasks.filter((t) => t.id !== i.id); return { deleted: true }; },
      'add-sections': (i) => { const s = { id: 'S' + calls.length, name: i.sections[0].name, projectId: i.sections[0].projectId }; db.sections.push(s); return { sections: [s], failures: [] }; },
    };
    const mcp = {
      async callTool(server, tool, input) {
        calls.push({ server, tool, input });
        await new Promise((r) => setTimeout(r, 30));
        if (server !== 'Todoist' || !tools[tool]) throw Object.assign(new Error('no'), { code: 'not_in_manifest' });
        const data = tools[tool](input);
        return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
      },
    };
    window.claude = { use: async (name) => (name === 'mcp' ? mcp : null) };
  });

  await page.goto('http://localhost:8125/claude-page.html');
  await page.waitForSelector('.row');
  let text = await page.locator('#list').innerText();
  log(text.includes('Try ticking me off') && text.includes('Launch plan') && !text.includes('Weekly review'), 'Work Today shows today and late tasks only', JSON.stringify(text).slice(0, 160));
  log(text.includes('High') && text.includes('Q1 launch'), 'priority p1 shows as High, and the sub-list is found by asking the section');
  await page.click('#view-upcoming'); text = await page.locator('#list').innerText();
  log(text.includes('10:00') && text.includes('Repeats'), 'Upcoming shows the 10:00 time and the repeat', JSON.stringify(text).slice(0, 200));
  log(text.includes('Room 4B') && !text.includes('Bring the deck'), 'the connector’s description shows as a one-line note');
  await page.click('#view-today');
  await page.click('.row:has-text("Try ticking me off") .tick'); await page.waitForTimeout(500);
  let c = await page.evaluate(() => window.__calls.filter((x) => x.tool === 'complete-tasks').pop());
  log(c && c.input.ids[0] === 'a1', 'ticking calls complete-tasks with the task id');
  await page.click('.toast-action'); await page.waitForTimeout(500);
  log(await page.evaluate(() => window.__calls.some((x) => x.tool === 'uncomplete-tasks')), 'undo calls uncomplete-tasks');
  // Add with a time, in the Personal list, from Work.
  await page.click('#add-task'); await page.fill('#task-content', 'Call the dentist'); await page.click('label.seg-personal'); await page.fill('#task-notes', 'Ask for an evening slot');
  await page.click('.chip:has-text("Tomorrow")'); await page.fill('#task-time', '09:30'); await page.click('label.seg-p2');
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
  c = await page.evaluate(() => window.__calls.filter((x) => x.tool === 'add-tasks').pop());
  log(c.input.tasks[0].projectId === 'P1' && /^\d{4}-\d\d-\d\d at 09:30$/.test(c.input.tasks[0].dueString) && c.input.tasks[0].priority === 'p2', 'add sends Personal, the date and time in words, and p2', JSON.stringify(c.input));
  log(c.input.tasks[0].description === 'Ask for an evening slot', 'add sends the notes as description');
  // Edit a repeating task's repeat: must say replaceRecurrence.
  await page.click('#view-all');
  await page.click('.row:has-text("Weekly review") .row-body');
  await page.selectOption('#task-repeat', 'daily');
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
  c = await page.evaluate(() => window.__calls.filter((x) => x.tool === 'update-tasks').pop());
  log(c && c.input.tasks[0].replaceRecurrence === true && /^every day/.test(c.input.tasks[0].dueString) && !('projectId' in c.input.tasks[0]), 'changing a repeat sends replaceRecurrence and no project', JSON.stringify(c && c.input));
  // Changing notes sends the description only.
  await page.click('.row:has-text("Add your first real work task") .row-body');
  log((await page.inputValue('#task-notes')) === 'Room 4B\nBring the deck', 'the edit sheet shows the whole note');
  await page.fill('#task-notes', 'Room 5A');
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
  c = await page.evaluate(() => window.__calls.filter((x) => x.tool === 'update-tasks').pop());
  log(c && c.input.tasks[0].description === 'Room 5A' && Object.keys(c.input.tasks[0]).length === 2, 'changing notes sends only the description', JSON.stringify(c && c.input));
  // Moving to a sub-list sends sectionId only.
  await page.click('.row:has-text("Add your first real work task") .row-body');
  await page.selectOption('#task-section', { label: 'Q1 launch' });
  await page.click('.sheet .primary'); await page.waitForSelector('.sheet-host', { state: 'hidden' });
  c = await page.evaluate(() => window.__calls.filter((x) => x.tool === 'update-tasks').pop());
  log(c && c.input.tasks[0].sectionId === 'S1' && Object.keys(c.input.tasks[0]).length === 2, 'moving to a sub-list sends only the sub-list', JSON.stringify(c && c.input));
  // Connector missing.
  await page.evaluate(() => { window.__fail = true; });
  log(errors.length === 0, 'no page errors', errors.join(' ; '));
  await page.screenshot({ path: path.join(__dirname, 'shots', 'claude-all.png') });
  // A page opened outside Claude.
  const p2 = await ctx.newPage();
  await p2.addInitScript(() => { delete window.claude; });
  await p2.goto('http://localhost:8125/claude-page.html');
  await p2.waitForSelector('.state h2');
  log((await p2.locator('.state').innerText()).includes('Open this page in Claude'), 'outside Claude it says where to open it');
  console.log(out.join('\n'));
  await browser.close(); server.close();
  process.exit(out.some((l) => l.startsWith('FAIL')) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
