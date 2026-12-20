// The whole interface. One call starts it: Twofold.boot(store).
// A store is any object with load / addTask / updateTask / completeTask / ...
// (see store-rest.js, store-claude.js, store-mock.js).
(function (T) {
  'use strict';

  const LISTS = { work: 'Work', personal: 'Personal' };
  const VIEWS = [['today', 'Today'], ['upcoming', 'Upcoming'], ['all', 'All']];
  const REPEATS = [['none', 'Never'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year']];
  const PRIORITIES = [[1, 'High'], [2, 'Medium'], [3, 'Low'], [4, 'None']];
  const PREF_KEY = 'twofold.view';

  const ICONS = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    close: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    repeat: '<path d="M17 3l3 3-3 3M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 01-3 3H4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    refresh: '<path d="M20 5v5h-5M4 19v-5h5M19 10a7.5 7.5 0 00-13.5-2.5M5 14a7.5 7.5 0 0013.5 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    flag: '<path d="M6 21V4h11l-2 4 2 4H6" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  const icon = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'icon');
    s.innerHTML = ICONS[name]; // fixed strings above, never data
    return s;
  };

  // h('li', { class: 'row', onclick }, child, ...) builds one element. Text always goes in as text.
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (typeof v === 'boolean') el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
    return el;
  };

  // Replace an element's children, skipping the empty ones.
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

  const prefs = {
    read() { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } },
    write(v) { try { localStorage.setItem(PREF_KEY, JSON.stringify(v)); } catch { /* not kept; fine */ } },
  };

  T.boot = function (store) {
    const blank = () => ({ tasks: [], sections: [], loaded: false, at: 0, error: '' });
    const S = { list: 'work', view: 'today', data: { work: blank(), personal: blank() }, setup: false, sheet: null };
    const root = document.getElementById('app');
    let toastTimer = 0;

    // ---- Shell, built once ------------------------------------------------
    const nameButtons = {}, viewButtons = {};
    const summary = h('p', { class: 'summary', id: 'summary' });
    const listEl = h('main', { class: 'scroll', id: 'list' });
    const toastEl = h('div', { class: 'toast', role: 'status', hidden: true });
    const sheetHost = h('div', { class: 'sheet-host', hidden: true });
    const addBtn = h('button', { class: 'fab', id: 'add-task', type: 'button', onclick: () => openSheet('add') }, icon('plus'), h('span', { text: 'Add task' }));

    root.append(
      h('header', { class: 'top' },
        h('div', { class: 'names', role: 'tablist', 'aria-label': 'List' },
          Object.entries(LISTS).map(([key, label]) => (nameButtons[key] = h('button', {
            class: 'name name-' + key, type: 'button', role: 'tab', id: 'tab-' + key, text: label, onclick: () => setList(key),
          }))),
          h('button', { class: 'icon-btn', id: 'refresh', type: 'button', 'aria-label': 'Refresh', onclick: () => loadList(S.list, false) }, icon('refresh'))),
        summary,
        h('nav', { class: 'views', 'aria-label': 'View' },
          VIEWS.map(([key, label]) => (viewButtons[key] = h('button', { class: 'view', type: 'button', id: 'view-' + key, text: label, onclick: () => setView(key) }))))),
      listEl, addBtn, toastEl, sheetHost);

    // ---- State changes ------------------------------------------------------
    function setList(key) {
      if (!LISTS[key]) return;
      S.list = key; prefs.write({ list: S.list, view: S.view });
      draw();
      if (!S.setup && !S.data[key].loaded) loadList(key, false);
    }
    function setView(key) { S.view = key; prefs.write({ list: S.list, view: S.view }); draw(); listEl.scrollTop = 0; }

    async function loadList(list, quiet) {
      const d = S.data[list];
      if (!quiet) { d.error = ''; root.classList.add('is-loading'); }
      try {
        const got = await store.load(list);
        d.tasks = got.tasks; d.sections = got.sections; d.loaded = true; d.at = Date.now(); d.error = '';
      } catch (e) {
        if (e.auth && store.needsSetup) { if (store.disconnect) store.disconnect(); S.setup = true; S.setupError = e.message; }
        else if (!quiet || !d.loaded) d.error = e.message || 'Something went wrong.';
      }
      root.classList.remove('is-loading');
      draw();
    }

    function toast(text, action) {
      clearTimeout(toastTimer);
      fill(toastEl, h('span', { text }), action ? h('button', { type: 'button', class: 'toast-action', text: action.label, onclick: () => { toastEl.hidden = true; action.run(); } }) : null);
      toastEl.hidden = false;
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, action ? 6000 : 3200);
    }

    // ---- Drawing ----------------------------------------------------------------
    const byOrder = (a, b) => a.priority - b.priority || (a.time || '99').localeCompare(b.time || '99') || a.content.localeCompare(b.content);
    const byDate = (a, b) => (a.date || '9').localeCompare(b.date || '9') || byOrder(a, b);

    function groupsFor(d) {
      const now = T.today();
      if (S.view === 'today') {
        const late = d.tasks.filter((t) => t.date && t.date < now).sort(byDate);
        const due = d.tasks.filter((t) => t.date === now).sort(byOrder);
        return [late.length && { title: 'Late', tone: 'late', tasks: late }, due.length && { title: 'Today', tasks: due }].filter(Boolean);
      }
      if (S.view === 'upcoming') {
        const later = d.tasks.filter((t) => t.date && t.date > now).sort(byDate), out = [];
        for (const t of later) {
          const title = T.dayLabel(t.date), last = out[out.length - 1];
          if (last && last.title === title) last.tasks.push(t); else out.push({ title, tasks: [t] });
        }
        return out;
      }
      const loose = d.tasks.filter((t) => !t.sectionId || !d.sections.some((s) => s.id === t.sectionId)).sort(byDate);
      return [
        (loose.length || !d.sections.length) && { title: d.sections.length ? 'No sub-list' : '', tasks: loose },
        ...d.sections.map((s) => ({ title: s.name, tasks: d.tasks.filter((t) => t.sectionId === s.id).sort(byDate), keep: true })),
      ].filter(Boolean);
    }

    function metaFor(t, d) {
      const now = T.today(), parts = [];
      if (t.date) {
        const n = T.dayDiff(t.date, now);
        if (n < 0) parts.push(h('span', { class: 'late', text: n === -1 ? 'Yesterday' : -n + ' days late' }));
        else if (S.view === 'all') parts.push(h('span', { text: T.dayLabel(t.date) }));
        if (t.time) parts.push(h('span', { text: T.timeLabel(t.time) }));
      } else if (S.view === 'all') parts.push(h('span', { text: 'No date' }));
      if (t.recurring) parts.push(h('span', { class: 'repeats', title: t.dueString }, icon('repeat'), h('span', { text: 'Repeats' })));
      if (t.priority < 4) parts.push(h('span', { class: 'flag flag-' + t.priority }, icon('flag'), h('span', { text: PRIORITIES[t.priority - 1][1] })));
      const section = S.view !== 'all' && d.sections.find((s) => s.id === t.sectionId);
      if (section) parts.push(h('span', { class: 'in-section', text: section.name }));
      return parts.length ? h('span', { class: 'row-meta' }, parts) : null;
    }

    const rowFor = (t, d) => h('li', { class: 'row', dataset: { id: t.id } },
      h('button', { class: 'tick tick-' + t.priority, type: 'button', 'aria-label': 'Complete: ' + t.content, onclick: () => complete(t) }, icon('check')),
      h('button', { class: 'row-body', type: 'button', onclick: () => openSheet('edit', t) }, h('span', { class: 'row-title', text: t.content }), notesFor(t), metaFor(t, d)));

    // The first line of a task's notes, as a hint that there is more inside.
    function notesFor(t) {
      const first = (t.notes || '').split('\n').map((x) => x.trim()).find(Boolean);
      return first ? h('span', { class: 'row-notes', text: first }) : null;
    }

    function emptyFor(d) {
      const now = T.today(), open = d.tasks.length;
      if (S.view === 'today') {
        const next = d.tasks.filter((t) => t.date && t.date > now).sort(byDate)[0];
        return ['Clear for today', next ? 'Next up: ' + next.content + ', ' + T.dayLabel(next.date).toLowerCase() + '.' : open ? 'Nothing else has a date.' : 'Add the first ' + LISTS[S.list].toLowerCase() + ' task.'];
      }
      if (S.view === 'upcoming') return ['Nothing scheduled ahead', 'Tasks with a date after today show here.'];
      return ['No tasks yet', 'Add the first ' + LISTS[S.list].toLowerCase() + ' task.'];
    }

    function drawSetup() {
      const input = h('input', { id: 'todoist-token', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Paste your API token', 'aria-label': 'Todoist API token' });
      const note = h('p', { class: 'form-error', role: 'alert', text: S.setupError || '', hidden: !S.setupError });
      const go = h('button', { class: 'primary', type: 'submit', text: 'Connect' });
      return h('form', { class: 'setup', onsubmit: async (e) => {
        e.preventDefault();
        if (!input.value.trim()) { note.textContent = 'Paste the token first.'; note.hidden = false; return; }
        go.disabled = true; go.textContent = 'Connecting…';
        try { await store.connect(input.value); S.setup = false; S.setupError = ''; draw(); loadList(S.list, false); }
        catch (err) { note.textContent = err.message; note.hidden = false; go.disabled = false; go.textContent = 'Connect'; }
      } },
        h('h2', { text: 'Connect your tasks' }),
        h('p', { text: 'Your tasks are kept in your Todoist account, so this app, the Claude page and your widgets all show the same lists.' }),
        h('ol', {},
          h('li', { text: 'Open Todoist, then Settings, Integrations, Developer.' }),
          h('li', { text: 'Copy the API token.' }),
          h('li', { text: 'Paste it here. It stays on this device.' })),
        input, note, go);
    }

    function drawList() {
      const d = S.data[S.list];
      if (S.setup) return [drawSetup()];
      if (!d.loaded && d.error) return [h('div', { class: 'state' }, h('h2', { text: 'Couldn’t load ' + LISTS[S.list] }), h('p', { text: d.error }), h('button', { class: 'primary', type: 'button', text: 'Try again', onclick: () => loadList(S.list, false) }))];
      if (!d.loaded) return [h('div', { class: 'state', 'aria-busy': 'true' }, h('p', { text: 'Loading your ' + LISTS[S.list].toLowerCase() + ' tasks…' }))];
      const groups = groupsFor(d), out = [];
      if (!groups.some((g) => g.tasks.length || g.keep)) { const [big, small] = emptyFor(d); out.push(h('div', { class: 'state' }, h('h2', { text: big }), h('p', { text: small }))); }
      else for (const g of groups) {
        out.push(h('section', { class: 'group' + (g.tone ? ' group-' + g.tone : '') },
          g.title ? h('h2', { class: 'group-title' }, h('span', { text: g.title }), h('span', { class: 'count', text: String(g.tasks.length) })) : null,
          g.tasks.length ? h('ul', { class: 'rows' }, g.tasks.map((t) => rowFor(t, d))) : h('p', { class: 'group-empty', text: 'Nothing here yet.' })));
      }
      if (S.view === 'all') out.push(newSectionControl());
      if (store.disconnect) out.push(h('button', { class: 'quiet-link', type: 'button', text: 'Disconnect this device', onclick: () => { store.disconnect(); S.data.work = blank(); S.data.personal = blank(); S.setup = true; S.setupError = ''; draw(); } }));
      return out;
    }

    function newSectionControl() {
      const wrap = h('div', { class: 'new-section' });
      const closed = () => wrap.replaceChildren(h('button', { class: 'quiet-button', type: 'button', onclick: open }, icon('plus'), h('span', { text: 'New sub-list' })));
      const open = () => {
        const input = h('input', { id: 'new-section-name', type: 'text', maxlength: '60', placeholder: 'Sub-list name', 'aria-label': 'Sub-list name', autocomplete: 'off' });
        const form = h('form', { class: 'inline-form', onsubmit: async (e) => {
          e.preventDefault(); const name = input.value.trim(); if (!name) return closed();
          const list = S.list; input.disabled = true;
          try { const s = await store.addSection(list, name); S.data[list].sections.push(s); draw(); }
          catch (err) { toast(err.message); closed(); }
        } }, input, h('button', { class: 'primary small', type: 'submit', text: 'Add' }), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cancel', onclick: closed }, icon('close')));
        wrap.replaceChildren(form); input.focus();
      };
      closed(); return wrap;
    }

    function draw() {
      const d = S.data[S.list], now = T.today(), date = new Date();
      root.dataset.list = S.list;
      document.documentElement.dataset.list = S.list;
      for (const [key, b] of Object.entries(nameButtons)) { b.classList.toggle('is-active', key === S.list); b.setAttribute('aria-selected', String(key === S.list)); }
      for (const [key, b] of Object.entries(viewButtons)) { b.classList.toggle('is-active', key === S.view); b.setAttribute('aria-pressed', String(key === S.view)); }
      const late = d.tasks.filter((t) => t.date && t.date < now).length, due = d.tasks.filter((t) => t.date === now).length;
      const day = date.toLocaleDateString([], { weekday: 'long' }) + ' ' + date.toLocaleDateString([], { day: 'numeric', month: 'short' });
      fill(summary, h('span', { text: day }),
        S.setup || !d.loaded ? null : h('span', { class: 'dot', text: '·' }),
        S.setup || !d.loaded ? null : late ? h('span', { class: 'late', text: late + ' late' }) : null,
        S.setup || !d.loaded || !late ? null : h('span', { class: 'dot', text: '·' }),
        S.setup || !d.loaded ? null : h('span', { text: due ? due + ' due today' : 'nothing due today' }));
      addBtn.hidden = S.setup;
      listEl.replaceChildren(...drawList());
    }

    // ---- Completing -----------------------------------------------------------
    async function complete(t) {
      const list = S.list, d = S.data[list];
      const li = listEl.querySelector('.row[data-id="' + CSS.escape(t.id) + '"]');
      if (li) li.classList.add('is-done');
      d.tasks = d.tasks.filter((x) => x.id !== t.id);
      setTimeout(draw, 340);
      try {
        await store.completeTask(t.id);
        if (t.recurring) { await loadList(list, true); toast('Done. It will come back on its next date.'); }
        else toast('Completed', store.canReopen ? { label: 'Undo', run: async () => { try { await store.reopenTask(t.id); } catch (e) { toast(e.message); } loadList(list, true); } } : null);
      } catch (e) { await loadList(list, true); toast(e.message || 'Couldn’t complete that task.'); }
    }

    // Notes keep their inner line breaks; spaces at either end go.
    const tidy = (x) => String(x || '').trim();

    // ---- Add and edit sheet -----------------------------------------------------
    function openSheet(mode, task, saved) {
      const d = () => S.data[draft.list];
      const draft = saved || (mode === 'edit'
        ? { list: S.list, content: task.content, notes: task.notes || '', date: task.date || '', time: task.time || '', repeat: task.recurring ? 'keep' : 'none', priority: task.priority, sectionId: task.sectionId || '' }
        : { list: S.list, content: '', notes: '', date: S.view === 'today' ? T.today() : '', time: '', repeat: 'none', priority: 4, sectionId: '' });
      const original = mode === 'edit' ? { ...draft, ...(saved ? saved.original : {}) } : null;
      S.sheet = { mode, id: task && task.id, draft, original };

      const content = h('input', { id: 'task-content', type: 'text', maxlength: '300', placeholder: 'What needs doing?', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Task', value: draft.content, oninput: () => { draft.content = content.value; error.hidden = true; } });
      const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
      // Notes grow with their text, up to a point; Todoist keeps them as the task's description.
      const notes = h('textarea', { id: 'task-notes', rows: '1', maxlength: '16000', placeholder: 'Notes: details, links, anything else', 'aria-label': 'Notes', oninput: () => { draft.notes = notes.value; grow(); } });
      notes.value = draft.notes || '';
      const grow = () => { notes.style.height = 'auto'; notes.style.height = Math.min(notes.scrollHeight + 2, 220) + 'px'; };
      const title = h('h2', { id: 'sheet-title' });
      const date = h('input', { id: 'task-date', type: 'date', 'aria-label': 'Due date', value: draft.date, onchange: () => { draft.date = date.value; sync(); } });
      const time = h('input', { id: 'task-time', type: 'time', 'aria-label': 'Due time', value: draft.time, onchange: () => { draft.time = time.value; } });
      const quick = [['', 'No date'], [T.today(), 'Today'], [T.addDays(T.today(), 1), 'Tomorrow'], [T.addDays(T.today(), 7), 'Next week']].map(([value, label]) =>
        h('button', { class: 'chip', type: 'button', text: label, dataset: { value }, onclick: () => { draft.date = value; date.value = value; if (!value) { draft.time = ''; time.value = ''; } sync(); } }));
      const repeat = h('select', { id: 'task-repeat', 'aria-label': 'Repeat', onchange: () => { draft.repeat = repeat.value; if (draft.repeat !== 'none' && draft.repeat !== 'keep' && !draft.date) { draft.date = T.today(); date.value = draft.date; } sync(); } },
        mode === 'edit' && task.recurring ? h('option', { value: 'keep', text: 'Keeps repeating (' + (task.dueString || 'as set') + ')' }) : null,
        REPEATS.map(([value, label]) => h('option', { value, text: label })));
      repeat.value = draft.repeat;
      const repeatHint = h('p', { class: 'hint', text: 'To change its date, choose a new repeat first.' });
      const section = h('select', { id: 'task-section', 'aria-label': 'Sub-list', onchange: () => { draft.sectionId = section.value; } });
      const listPick = mode === 'add' ? h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'List' }, Object.entries(LISTS).map(([key, label]) =>
        h('label', { class: 'seg seg-' + key }, h('input', { type: 'radio', name: 'task-list', id: 'task-list-' + key, value: key, checked: draft.list === key, onchange: () => { draft.list = key; draft.sectionId = ''; sync(); if (!S.data[key].loaded) loadList(key, true).then(sync); } }), h('span', { text: label })))) : null;
      const priority = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Priority' }, PRIORITIES.map(([value, label]) =>
        h('label', { class: 'seg seg-p' + value }, h('input', { type: 'radio', name: 'task-priority', id: 'task-priority-' + value, value: String(value), checked: draft.priority === value, onchange: () => { draft.priority = value; } }), h('span', { text: label }))));
      const save = h('button', { class: 'primary', type: 'submit', text: mode === 'add' ? 'Add task' : 'Save changes' });
      let armed = false;
      const remove = mode === 'edit' ? h('button', { class: 'danger', type: 'button', text: 'Delete', onclick: async () => {
        if (!armed) { armed = true; remove.textContent = 'Tap again to delete'; return; }
        const list = S.list; closeSheet();
        S.data[list].tasks = S.data[list].tasks.filter((x) => x.id !== task.id); draw();
        try { await store.deleteTask(task.id); toast('Deleted'); } catch (e) { toast(e.message); loadList(list, true); }
      } }) : null;

      function sync() {
        const keeps = draft.repeat === 'keep';
        title.textContent = mode === 'add' ? 'New ' + LISTS[draft.list].toLowerCase() + ' task' : 'Edit task';
        sheetHost.dataset.list = draft.list;
        for (const b of quick) { b.classList.toggle('is-active', b.dataset.value === draft.date); b.disabled = keeps; }
        date.disabled = keeps; time.disabled = keeps || !draft.date;
        repeatHint.hidden = !keeps;
        section.replaceChildren(h('option', { value: '', text: 'No sub-list' }), ...d().sections.map((s) => h('option', { value: s.id, text: s.name })));
        section.value = d().sections.some((s) => s.id === draft.sectionId) ? draft.sectionId : '';
      }

      const form = h('form', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title', onsubmit: async (e) => {
        e.preventDefault();
        const text = content.value.trim();
        if (!text) { error.textContent = 'Give the task a name.'; error.hidden = false; content.focus(); return; }
        save.disabled = true; save.textContent = 'Saving…';
        const due = { date: draft.date || null, time: draft.date ? draft.time || null : null, repeat: draft.repeat };
        try {
          if (mode === 'add') {
            const list = draft.list;
            const made = await store.addTask(list, { content: text, notes: tidy(draft.notes), priority: draft.priority, sectionId: draft.sectionId || null, due });
            if (S.data[list].loaded) S.data[list].tasks.push(made);
            closeSheet(); draw();
            toast(list === S.list ? 'Added' : 'Added to ' + LISTS[list]);
          } else {
            const patch = {};
            if (text !== original.content) patch.content = text;
            if (tidy(draft.notes) !== tidy(original.notes)) patch.notes = tidy(draft.notes);
            if (draft.priority !== original.priority) patch.priority = draft.priority;
            if ((draft.sectionId || '') !== (original.sectionId || '')) patch.sectionId = draft.sectionId || null;
            if (draft.repeat !== 'keep' && (draft.date !== original.date || draft.time !== original.time || draft.repeat !== original.repeat)) patch.due = { ...due, wasRecurring: task.recurring };
            const list = S.list;
            if (Object.keys(patch).length) await store.updateTask(list, task.id, patch);
            closeSheet();
            if (Object.keys(patch).length) { await loadList(list, true); toast('Saved'); }
          }
        } catch (err) { error.textContent = err.message || 'Couldn’t save. Try again.'; error.hidden = false; save.disabled = false; save.textContent = mode === 'add' ? 'Add task' : 'Save changes'; }
      } },
        h('div', { class: 'sheet-head' }, title, h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: closeSheet }, icon('close'))),
        content, error,
        notes,
        listPick ? h('div', { class: 'field' }, h('span', { class: 'label', text: 'List' }), listPick) : null,
        h('div', { class: 'field' }, h('span', { class: 'label', text: 'Due' }), h('div', { class: 'chips' }, quick), h('div', { class: 'pair' }, date, time)),
        h('div', { class: 'field' }, h('span', { class: 'label', text: 'Priority' }), priority),
        h('div', { class: 'field' },
          h('div', { class: 'halves' },
            h('div', { class: 'field' }, h('label', { class: 'label', for: 'task-repeat', text: 'Repeat' }), repeat),
            h('div', { class: 'field' }, h('label', { class: 'label', for: 'task-section', text: 'Sub-list' }), section)),
          repeatHint),
        h('div', { class: 'sheet-actions' }, remove, save));

      sync();
      sheetHost.replaceChildren(h('div', { class: 'backdrop', onclick: closeSheet }), form);
      sheetHost.hidden = false;
      grow();
      if (mode === 'add') content.focus();
    }
    function closeSheet() { S.sheet = null; sheetHost.hidden = true; sheetHost.replaceChildren(); }
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.sheet) closeSheet(); });

    // ---- Links from outside: #work, #personal, #add-work, #add-personal -----------
    function route() {
      const name = location.hash.slice(1);
      const add = name.startsWith('add-'), key = add ? name.slice(4) : name;
      if (!LISTS[key]) return;
      setList(key);
      if (add && !S.setup) { openSheet('add'); try { history.replaceState(null, '', '#' + key); } catch { /* the hash stays; harmless */ } }
    }
    window.addEventListener('hashchange', route);

    // Come back to the app after a while: fetch what changed elsewhere.
    document.addEventListener('visibilitychange', () => {
      const d = S.data[S.list];
      if (document.visibilityState === 'visible' && !S.setup && d.loaded && Date.now() - d.at > 60000 && !S.sheet) loadList(S.list, true);
    });

    // A copy of the visible list for the host's "export" button.
    window.addEventListener('claude:export', (e) => {
      const d = S.data[S.list];
      e.detail.setRows('#list', d.tasks.slice().sort(byDate).map((t) => ({
        Task: t.content, List: LISTS[S.list], Due: t.date ? t.date + (t.time ? ' ' + t.time : '') : '', Repeats: t.recurring ? t.dueString || 'yes' : '',
        Priority: PRIORITIES[t.priority - 1][1], 'Sub-list': (d.sections.find((s) => s.id === t.sectionId) || {}).name || '', Notes: t.notes || '',
      })));
    });

    // ---- Start ------------------------------------------------------------------
    function start(saved) {
      const p = { ...prefs.read(), ...(saved || {}) };
      if (LISTS[p.list]) S.list = p.list;
      if (VIEWS.some(([k]) => k === p.view)) S.view = p.view;
      S.setup = !!(store.needsSetup && store.needsSetup());
      draw();
      route();
      if (S.setup) return;
      loadList(S.list, false).then(() => {
        const sheet = saved && saved.sheet;
        if (sheet && !S.sheet) {
          const task = sheet.mode === 'edit' ? S.data[S.list].tasks.find((t) => t.id === sheet.id) : null;
          if (sheet.mode === 'add' || task) openSheet(sheet.mode, task, { ...sheet.draft, original: sheet.original });
        }
        const other = S.list === 'work' ? 'personal' : 'work';
        if (!S.data[other].loaded) loadList(other, true);
      });
    }
    // Inside Claude a new version reloads the page: hand over where the person was, and any unsaved task.
    const hot = window.claude && window.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ list: S.list, view: S.view, sheet: S.sheet && { mode: S.sheet.mode, id: S.sheet.id, draft: S.sheet.draft, original: S.sheet.original } }));
    if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  };
})(window.Twofold);
