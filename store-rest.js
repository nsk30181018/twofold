// Store for the installable web app: talks to Todoist's web API directly.
// The API token is typed in on this device and kept only in its localStorage.
(function (T) {
  'use strict';
  const BASE = 'https://api.todoist.com/api/v1';
  const TOKEN_KEY = 'twofold.todoist.token';
  const NAMES = { work: 'Work', personal: 'Personal' };

  const local = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: kept for this visit only */ } },
    remove(k) { try { localStorage.removeItem(k); } catch { /* nothing to remove */ } },
  };

  T.createRestStore = function () {
    let token = local.get(TOKEN_KEY) || '';
    let projects = null; // { work: id, personal: id }

    async function api(method, path, body, query) {
      const url = new URL(BASE + path);
      for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, v);
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch {
        const e = new Error('Can’t reach Todoist. Check your connection and try again.');
        e.offline = true; throw e;
      }
      if (res.status === 401 || res.status === 403) {
        const e = new Error('Todoist didn’t accept that token. Paste it again.');
        e.auth = true; throw e;
      }
      if (!res.ok) throw new Error('Todoist answered with an error (' + res.status + '). Try again in a moment.');
      if (res.status === 204) return null;
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    }

    // Lists come in pages; follow the cursor to the end.
    async function all(path, query) {
      const out = []; let cursor = null;
      do {
        const r = await api('GET', path, null, { ...query, limit: 200, cursor });
        const page = Array.isArray(r) ? r : (r && r.results) || [];
        out.push(...page);
        cursor = (r && r.next_cursor) || null;
      } while (cursor);
      return out;
    }

    async function init() {
      if (!token) { const e = new Error('No token yet.'); e.auth = true; throw e; }
      if (projects) return;
      const found = await all('/projects');
      const ids = {};
      for (const key of Object.keys(NAMES)) {
        const hit = found.find((p) => String(p.name).trim().toLowerCase() === NAMES[key].toLowerCase());
        ids[key] = String((hit || await api('POST', '/projects', { name: NAMES[key] })).id);
      }
      projects = ids;
    }

    return {
      kind: 'rest',
      canReopen: true,
      needsSetup: () => !token,
      async connect(value) {
        token = String(value || '').trim(); projects = null;
        try { await init(); } catch (e) { token = ''; throw e; }
        local.set(TOKEN_KEY, token);
      },
      disconnect() { token = ''; projects = null; local.remove(TOKEN_KEY); },
      init,
      async load(list) {
        await init();
        const [tasks, sections] = await Promise.all([
          all('/tasks', { project_id: projects[list] }),
          all('/sections', { project_id: projects[list] }),
        ]);
        return {
          tasks: tasks.filter((t) => !t.checked && !t.is_deleted).map(T.todoist.normalize),
          sections: sections.filter((s) => !s.is_deleted && !s.is_archived).map((s) => ({ id: String(s.id), name: String(s.name) })),
        };
      },
      async addTask(list, f) {
        await init();
        const t = await api('POST', '/tasks', {
          content: f.content, project_id: projects[list], priority: T.todoist.toApiPriority(f.priority),
          ...(f.notes ? { description: f.notes } : {}),
          ...(f.sectionId ? { section_id: f.sectionId } : {}), ...T.todoist.dueFields(f.due, false),
        });
        return T.todoist.normalize(t);
      },
      async updateTask(list, id, patch) {
        await init();
        const body = {};
        if (patch.content !== undefined) body.content = patch.content;
        if (patch.notes !== undefined) body.description = patch.notes;
        if (patch.priority !== undefined) body.priority = T.todoist.toApiPriority(patch.priority);
        Object.assign(body, T.todoist.dueFields(patch.due, true));
        if (Object.keys(body).length) await api('POST', '/tasks/' + encodeURIComponent(id), body);
        // A task changes sub-list by a move, not by an update.
        if (patch.sectionId !== undefined) {
          await api('POST', '/tasks/' + encodeURIComponent(id) + '/move',
            patch.sectionId ? { section_id: patch.sectionId } : { project_id: projects[list] });
        }
      },
      completeTask: (id) => api('POST', '/tasks/' + encodeURIComponent(id) + '/close'),
      reopenTask: (id) => api('POST', '/tasks/' + encodeURIComponent(id) + '/reopen'),
      deleteTask: (id) => api('DELETE', '/tasks/' + encodeURIComponent(id)),
      async addSection(list, name) {
        await init();
        const s = await api('POST', '/sections', { name, project_id: projects[list] });
        return { id: String(s.id), name: String(s.name) };
      },
    };
  };
})(window.Twofold);
