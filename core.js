// Shared helpers: dates, and the mapping between this app's tasks and Todoist's.
// Loaded first by every page. Everything hangs off window.Twofold.
window.Twofold = window.Twofold || {};
(function (T) {
  'use strict';

  const pad = (n) => String(n).padStart(2, '0');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // Dates are local calendar days, written YYYY-MM-DD.
  T.ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  T.hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
  T.today = () => T.ymd(new Date());
  T.fromYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  T.addDays = (s, n) => { const d = T.fromYmd(s); d.setDate(d.getDate() + n); return T.ymd(d); };
  T.dayDiff = (a, b) => Math.round((T.fromYmd(a) - T.fromYmd(b)) / 86400000);

  T.dayLabel = (s) => {
    const n = T.dayDiff(s, T.today()), d = T.fromYmd(s);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    if (n > 1 && n < 7) return DAYS[d.getDay()];
    const year = d.getFullYear() === new Date().getFullYear() ? '' : ' ' + d.getFullYear();
    return DAYS[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + year;
  };
  T.timeLabel = (hm) => {
    if (!hm) return '';
    const [h, m] = hm.split(':').map(Number);
    return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };

  // ---- Todoist mapping -------------------------------------------------
  // In this app priority 1 is the highest and 4 means none. Todoist's API
  // counts the other way (4 is urgent), so both directions are 5 - n.
  const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

  T.todoist = {
    // A task as Todoist sends it (snake_case from the web API, camelCase from
    // some clients) becomes { id, content, notes, priority, date, time, recurring, dueString, sectionId }.
    normalize(t) {
      const due = t.due || null;
      let date = null, time = null;
      if (due) {
        const stamp = due.datetime || (due.date && due.date.includes('T') ? due.date : null);
        if (stamp) {
          // A stamp with a zone is an instant; without one it is already local time.
          const zoned = /Z$|[+-]\d\d:?\d\d$/.test(stamp);
          const d = new Date(zoned ? stamp : stamp.slice(0, 19));
          if (!isNaN(d)) { date = T.ymd(d); time = T.hm(d); }
        }
        if (!date && due.date) date = due.date.slice(0, 10);
      }
      const api = Number(t.priority) || 1;
      return {
        id: String(t.id),
        content: String(t.content || '').trim() || 'Untitled',
        notes: typeof t.description === 'string' ? t.description : '',
        priority: 5 - Math.min(4, Math.max(1, api)),
        date, time,
        recurring: !!(due && (due.is_recurring ?? due.isRecurring)),
        dueString: (due && due.string) || '',
        sectionId: (t.section_id ?? t.sectionId) ? String(t.section_id ?? t.sectionId) : null,
      };
    },

    // The words Todoist understands for a repeat rule.
    repeatString(repeat, date, time) {
      const d = T.fromYmd(date), ahead = T.dayDiff(date, T.today());
      const at = time ? ' at ' + time : '';
      const start = ' starting ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
      // Leave "starting" out where the rule's first natural day is already the chosen one.
      if (repeat === 'daily') return 'every day' + at + (ahead === 0 ? '' : start);
      if (repeat === 'weekdays') return 'every weekday' + at + (ahead === 0 ? '' : start);
      if (repeat === 'weekly') return 'every ' + DAYS[d.getDay()] + at + (ahead >= 0 && ahead < 7 ? '' : start);
      if (repeat === 'monthly') return 'every ' + ordinal(d.getDate()) + at + (ahead >= 0 && ahead < 28 ? '' : start);
      if (repeat === 'yearly') return 'every ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + at;
      return '';
    },

    // The due fields to send for { date, time, repeat }. An update with no
    // date must say so in words, since leaving the field out keeps the old date.
    dueFields(due, isUpdate) {
      if (!due) return {};
      if (due.repeat && due.repeat !== 'none') {
        return { due_string: this.repeatString(due.repeat, due.date || T.today(), due.time), due_lang: 'en' };
      }
      if (!due.date) return isUpdate ? { due_string: 'no date' } : {};
      if (due.time) return { due_datetime: new Date(due.date + 'T' + due.time + ':00').toISOString() };
      return { due_date: due.date };
    },

    toApiPriority: (p) => 5 - Math.min(4, Math.max(1, Number(p) || 4)),
  };
})(window.Twofold);
