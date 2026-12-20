// Store with made-up tasks, kept in memory. Used by dev.html to try the app
// without a Todoist account. Nothing here is saved.
(function (T) {
  'use strict';
  T.createMockStore = function (options) {
    const delay = (options && options.delay) || 120;
    const wait = () => new Promise((r) => setTimeout(r, delay));
    const day = (n) => T.addDays(T.today(), n);
    let next = 100;
    const task = (list, content, o = {}) => ({
      id: String(next++), list, content, notes: o.n || '', priority: o.p || 4, date: o.d === undefined ? null : day(o.d), time: o.t || null,
      recurring: !!o.every, dueString: o.every || '', every: o.days || 0, sectionId: o.s || null,
    });
    const sections = {
      work: [{ id: 's1', name: 'Q1 launch' }, { id: 's2', name: 'Admin' }],
      personal: [{ id: 's3', name: 'Home' }, { id: 's4', name: 'Errands' }],
    };
    let tasks = [
      task('work', 'Send revised budget to finance', { p: 1, d: -1, s: 's2', n: 'Use the v3 numbers from Thursday.\nCopy Priya.' }),
      task('work', 'Review launch checklist with design', { p: 2, d: 0, t: '14:00', s: 's1' }),
      task('work', 'Weekly status update', { d: 0, every: 'every Friday', days: 7 }),
      task('work', 'Book room for planning offsite', { p: 3, d: 2, s: 's2' }),
      task('work', 'Draft announcement post', { d: 5, s: 's1' }),
      task('work', 'Read the onboarding doc for the new tracker'),
      task('personal', 'Renew passport', { p: 1, d: 0, s: 's4' }),
      task('personal', 'Water the plants', { d: 0, every: 'every 3 days', days: 3, s: 's3' }),
      task('personal', 'Call the dentist', { p: 2, d: 1, t: '09:30', s: 's4' }),
      task('personal', 'Fix the squeaky door', { d: 6, s: 's3' }),
      task('personal', 'Plan a weekend hike'),
    ];
    const done = new Map();
    const pub = ({ list, every, ...t }) => ({ ...t });
    const applyDue = (t, due) => {
      if (!due) return;
      const repeats = due.repeat && due.repeat !== 'none';
      t.date = due.date || (repeats ? T.today() : null);
      t.time = t.date ? due.time || null : null;
      t.recurring = repeats;
      t.dueString = repeats ? T.todoist.repeatString(due.repeat, t.date, t.time) : '';
      t.every = { daily: 1, weekdays: 1, weekly: 7, monthly: 30, yearly: 365 }[due.repeat] || 0;
    };
    return {
      kind: 'mock',
      canReopen: true,
      needsSetup: () => false,
      async init() { await wait(); },
      async load(list) {
        await wait();
        return { tasks: tasks.filter((t) => t.list === list).map(pub), sections: sections[list].map((s) => ({ ...s })) };
      },
      async addTask(list, f) {
        await wait();
        const t = task(list, f.content, { p: f.priority, s: f.sectionId, n: f.notes });
        applyDue(t, f.due); tasks.push(t); return pub(t);
      },
      async updateTask(list, id, patch) {
        await wait();
        const t = tasks.find((x) => x.id === id); if (!t) throw new Error('That task is gone.');
        if (patch.content !== undefined) t.content = patch.content;
        if (patch.notes !== undefined) t.notes = patch.notes;
        if (patch.priority !== undefined) t.priority = patch.priority;
        if (patch.sectionId !== undefined) t.sectionId = patch.sectionId;
        applyDue(t, patch.due);
      },
      async completeTask(id) {
        await wait();
        const t = tasks.find((x) => x.id === id); if (!t) return;
        if (t.recurring) { t.date = T.addDays(T.dayDiff(t.date, T.today()) < 0 ? T.today() : t.date, t.every || 1); return; }
        done.set(id, t); tasks = tasks.filter((x) => x.id !== id);
      },
      async reopenTask(id) { await wait(); const t = done.get(id); if (t) { tasks.push(t); done.delete(id); } },
      async deleteTask(id) { await wait(); tasks = tasks.filter((x) => x.id !== id); },
      async addSection(list, name) { await wait(); const s = { id: 's' + next++, name }; sections[list].push(s); return { ...s }; },
    };
  };
})(window.Twofold);
