// Store for the page inside Claude: reads and writes Todoist through the
// viewer's own Todoist connector. The page never sees a token.
(function (T) {
  'use strict';
  const SERVER = 'Todoist';
  const NAMES = { work: 'Work', personal: 'Personal' };

  // What to tell the person for each way a connector call can fail.
  const MESSAGES = {
    needs_reauth: 'Todoist needs reconnecting. In Claude, open Settings, Connectors, and reconnect Todoist.',
    server_not_connected: 'Todoist isn’t connected. In Claude, open Settings, Connectors, and add Todoist.',
    selection_required: 'Choose which Todoist account this page should use, then refresh.',
    not_in_manifest: 'This page isn’t allowed to use Todoist. Allow Todoist for it, then refresh.',
    blocked_by_policy: 'That Todoist action isn’t available here.',
    approval_required: 'Todoist needs your approval. Tap refresh and allow it when Claude asks.',
    server_unavailable: 'Todoist didn’t answer. Try again in a moment.',
    response_too_large: 'That list is too long to load here.',
  };
  const explain = (e) => {
    const out = new Error((e && MESSAGES[e.code]) || (e && e.code === 'tool_error' && e.message) || 'Couldn’t reach Todoist. Try again in a moment.');
    out.code = e && e.code; out.retryable = !!(e && e.retryable); out.retryAfterMs = e && e.retryAfterMs;
    return out;
  };

  // A task as the connector sends it: { id, content, description (only when set), dueDate, recurring, priority: "p1".."p4", sectionId }.
  // dueDate is "YYYY-MM-DD", or "YYYY-MM-DDTHH:MM:SS" in the person's own time.
  const normalize = (t) => {
    const due = typeof t.dueDate === 'string' ? t.dueDate : '';
    const p = /^p([1-4])$/.exec(String(t.priority || ''));
    return {
      id: String(t.id),
      content: String(t.content || '').trim() || 'Untitled',
      notes: typeof t.description === 'string' ? t.description : '',
      priority: p ? Number(p[1]) : 4,
      date: /^\d{4}-\d\d-\d\d/.test(due) ? due.slice(0, 10) : null,
      time: /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(due) ? due.slice(11, 16) : null,
      recurring: !!t.recurring,
      dueString: typeof t.recurring === 'string' ? t.recurring : '',
      sectionId: t.sectionId ? String(t.sectionId) : null,
    };
  };

  // The due date in words, which is how the connector takes it.
  const dueWords = (due) => {
    if (due.repeat && due.repeat !== 'none') return T.todoist.repeatString(due.repeat, due.date || T.today(), due.time);
    if (!due.date) return 'remove';
    return due.date + (due.time ? ' at ' + due.time : '');
  };

  T.createClaudeStore = function () {
    let mcp = null, projects = null;

    async function connect() {
      if (mcp) return mcp;
      const use = window.claude && window.claude.use;
      mcp = use ? await window.claude.use('mcp') : null;
      if (!mcp) throw new Error('Open this page in Claude, signed in, with Todoist connected.');
      return mcp;
    }

    // The tool's answer as an object, wherever the connector put it.
    const payloadOf = (result) => {
      if (result && result.payload && typeof result.payload === 'object') return result.payload;
      if (result && result.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent;
      for (const block of (result && result.content) || []) {
        if (block.type === 'text') { try { const v = JSON.parse(block.text); if (v && typeof v === 'object') return v; } catch { /* not JSON: try the next block */ } }
      }
      throw new Error('Todoist sent an answer this page can’t read.');
    };

    // Reads may be repeated once when the failure says so; writes never are.
    async function call(tool, input, isRead) {
      const m = await connect();
      for (let attempt = 0; ; attempt++) {
        try { return payloadOf(await m.callTool(SERVER, tool, input, { cache: false })); }
        catch (e) {
          if (!(e && e.code)) throw e;
          if (isRead && e.retryable && attempt === 0) { await new Promise((r) => setTimeout(r, Math.min(e.retryAfterMs || 800, 5000))); continue; }
          throw explain(e);
        }
      }
    }
    const firstOf = (r, key) => {
      if (r.failures && r.failures.length) throw new Error(String(r.failures[0].error || r.failures[0].reason || 'Todoist refused that change.'));
      return Array.isArray(r[key]) ? r[key][0] : null;
    };

    async function init() {
      if (projects) return;
      const r = await call('find-projects', { limit: 200 }, true);
      if (!Array.isArray(r.projects)) throw new Error('Todoist sent an answer this page can’t read.');
      const ids = {};
      for (const key of Object.keys(NAMES)) {
        const hit = r.projects.find((p) => String(p.name).trim().toLowerCase() === NAMES[key].toLowerCase());
        if (!hit) throw new Error('Add a project named “' + NAMES[key] + '” in Todoist, then refresh.');
        ids[key] = String(hit.id);
      }
      projects = ids;
    }

    return {
      kind: 'claude',
      canReopen: true,
      needsSetup: () => false,
      init,
      async load(list) {
        await init();
        const tasks = []; let cursor;
        for (let page = 0; page < 5; page++) {
          const r = await call('find-tasks', { projectId: projects[list], limit: 100, ...(cursor ? { cursor } : {}) }, true);
          if (!Array.isArray(r.tasks)) throw new Error('Todoist sent an answer this page can’t read.');
          tasks.push(...r.tasks);
          cursor = r.hasMore ? r.nextCursor || r.cursor : null;
          if (!cursor) break;
        }
        const s = await call('find-sections', { projectId: projects[list] }, true);
        const sections = Array.isArray(s.sections) ? s.sections : [];
        // If the task list doesn't say which sub-list each task is in, ask each sub-list for its tasks.
        if (sections.length && tasks.length && !tasks.some((t) => 'sectionId' in t)) {
          const where = new Map();
          for (const sec of sections.slice(0, 12)) {
            const r = await call('find-tasks', { sectionId: String(sec.id), limit: 100 }, true);
            for (const t of Array.isArray(r.tasks) ? r.tasks : []) where.set(String(t.id), String(sec.id));
          }
          for (const t of tasks) t.sectionId = where.get(String(t.id)) || null;
        }
        return {
          tasks: tasks.filter((t) => !t.checked && !t.completedAt).map(normalize),
          sections: sections.map((x) => ({ id: String(x.id), name: String(x.name) })),
        };
      },
      async addTask(list, f) {
        await init();
        const words = f.due ? dueWords(f.due) : 'remove';
        const r = await call('add-tasks', { tasks: [{
          content: f.content, projectId: projects[list], priority: 'p' + (f.priority || 4),
          ...(f.notes ? { description: f.notes } : {}),
          ...(f.sectionId ? { sectionId: f.sectionId } : {}), ...(words !== 'remove' ? { dueString: words } : {}),
        }] });
        const made = firstOf(r, 'tasks');
        if (!made) throw new Error('Todoist didn’t confirm the new task. Refresh to check.');
        return normalize({ sectionId: f.sectionId, ...made });
      },
      async updateTask(list, id, patch) {
        await init();
        const change = { id };
        if (patch.content !== undefined) change.content = patch.content;
        // An empty description clears the notes.
        if (patch.notes !== undefined) change.description = patch.notes;
        if (patch.priority !== undefined) change.priority = 'p' + patch.priority;
        // Never send the project or sub-list back unless it changes: the connector treats them as a move.
        if (patch.sectionId !== undefined) { if (patch.sectionId) change.sectionId = patch.sectionId; else change.projectId = projects[list]; }
        if (patch.due) { change.dueString = dueWords(patch.due); if (patch.due.wasRecurring) change.replaceRecurrence = true; }
        firstOf(await call('update-tasks', { tasks: [change] }), 'tasks');
      },
      async completeTask(id) { firstOf(await call('complete-tasks', { ids: [id] }), 'completed'); },
      async reopenTask(id) { firstOf(await call('uncomplete-tasks', { ids: [id] }), 'uncompleted'); },
      async deleteTask(id) { await call('delete-object', { type: 'task', id }); },
      async addSection(list, name) {
        await init();
        const s = firstOf(await call('add-sections', { sections: [{ name, projectId: projects[list] }] }), 'sections');
        if (!s) throw new Error('Todoist didn’t confirm the new sub-list. Refresh to check.');
        return { id: String(s.id), name: String(s.name) };
      },
    };
  };
})(window.Twofold);
