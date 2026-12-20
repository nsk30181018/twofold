// Twofold: today's Personal tasks from Todoist, with Done on each and a quick add.
{ const call = connector.call, json = t => { try { const x = typeof t === "string" ? JSON.parse(t) : t; return typeof x === "object" ? x : null; } catch {} }, inner = d => (d && Object.keys(d).join() === "result" ? json(d.result) : null); connector.call = async (tool, input) => { const r = await call(tool, input), d = inner(r.data) ?? json(r.text) ?? (r.text[0] === "{" ? json("[" + r.text.replace(/\}\s*\n\{/g, "},{") + "]") : null) ?? r.data; return { text: r.text, data: d?.result === null && Object.keys(d).length === 1 ? null : inner(d) ?? d }; }; }

const LIST = "Personal", QUERY = "#Personal & (today | overdue)";
const PALETTE = { ground: { light: "#17603D", dark: "#0F4029" }, well: { light: "#104D30", dark: "#08301D" }, ink: { light: "#FFFFFF", dark: "#FFFFFF" }, gray: { light: "#FFFFFFC7", dark: "#FFFFFFB8" }, accent: { light: "#FFD45E", dark: "#FFD45E" }, muted: { light: "#FFFFFFBF", dark: "#FFFFFF9E" } };

const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, pill, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    quiet: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);

const { ground, well, gray, muted, accent, t, pill, second, hero, tile, round, main, quiet, box, root } = system(PALETTE);
const EVERY = 30, LATE = (EVERY - 1) * 60000, KEEP = 30, LEFT = { maxWidth: "infinity", frameAlign: "leading" }, P = { privacy: true };
const str = v => (typeof v === "string" ? v.trim() : "");
// Another shape throws: an empty list would say "All clear".
const rowsOf = ({ data: d }) => { if (!d || typeof d !== "object" || !Array.isArray(d.tasks)) throw new Error("find-tasks gave another shape");
  return d.tasks.filter(x => x && x.id && !x.checked).map(x => ({ id: String(x.id), name: str(x.content) || "Untitled", due: str(x.dueDate), p: /^p[1-4]$/.test(x.priority) ? +String(x.priority)[1] : 4, again: !!x.recurring })); };
const link = id => "https://app.todoist.com/app/task/" + encodeURIComponent(id);
// Quick add opens the list's own project in Todoist; with no project known yet, Todoist's Today.
const addLink = s => (s.project ? "https://app.todoist.com/app/project/" + encodeURIComponent(s.project) : "https://app.todoist.com/app/today");

widget = {
  layout: 2,
  initialState: { tasks: [], rest: [], more: false, at: 0, armed: null, project: "" }, refreshMinutes: EVERY,
  leftOut: { small: ["refresh"] },
  async load(ctx) {
    const r = await connector.call("find-tasks", { filter: QUERY, limit: 60 }), all = rowsOf(r);
    ctx.state.tasks = all.slice(0, KEEP); ctx.state.rest = all.slice(KEEP).map(x => ({ due: x.due, p: x.p }));
    ctx.state.more = all.length > KEEP || !!r.data.hasMore; ctx.state.at = ctx.now;
    if (!ctx.state.project) { try { const p = await connector.call("find-projects", { searchText: LIST }), hit = Array.isArray(p.data?.projects) ? p.data.projects.find(x => x && String(x.name).trim().toLowerCase() === LIST.toLowerCase()) : null; if (hit?.id) ctx.state.project = String(hit.id); } catch {} }
  },
  timeline(ctx) { return [ctx.state.armed?.until, ctx.loadError && ctx.state.at + LATE + 1000, new Date(ctx.now).setHours(24, 0, 1)].filter(x => x > ctx.now).sort((x, y) => x - y).map(at => ({ at, state: { armed: null } })); },
  actions: {
    async refresh(ctx) { await widget.load(ctx); },
    // The first call can send nothing and throw with confirm: true.
    async done(ctx, a) { const s = ctx.state;
      if (!s.tasks.some(x => x.id === a.id)) return;
      try { await connector.call("complete-tasks", { ids: [a.id] }); } catch (e) { if (!e.confirm) throw e; s.armed = { id: a.id, until: ctx.now + 20000 }; return; }
      if (s.more) await widget.load(ctx).catch(() => {});   // it went through: a failed load must not undo it
      s.tasks = s.tasks.filter(x => x.id !== a.id); s.armed = null;
    },
  },
  lockScreen: {
    circular: ctx => { const n = openCount(ctx.state); return VStack({ spacing: 0 }, Icon("list-checks", { font: 15, label: LIST + " tasks" }), Text(n, { font: 20, weight: "bold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const s = ctx.state, n = openCount(s), first = s.tasks[0];
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text(LIST, { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(s.tasks.length ? count(n, "task") + " today" : s.at ? "All clear" : "Not loaded", { font: 15, lineLimit: 1 }),
        first ? Text(first.name, { font: 15, color: "secondary", lineLimit: 1, privacy: true }) : null); },
    inline: ctx => Text(LIST + ": " + (ctx.state.tasks.length ? openCount(ctx.state) + " to do" : "all clear")),
  },
  extraWide: ctx => widget.render(ctx),
  render(ctx) {
    const f = ctx.family, s = ctx.state, small = f === "small", medium1 = f === "medium", xl = f === "extraLarge", wide = f === "extraWide", big = f === "large" || xl, today = dayOf(ctx.now, ctx.timeZone);
    const left = x => dayOf(x.due, ctx.timeZone) - today;
    // Days late first, then today, then anything weeks late.
    const rank = x => { const n = left(x); return isNaN(n) ? 3 : n < -13 ? 2 : n < 0 ? 0 : 1; };
    const list = s.tasks.slice().sort((x, y) => rank(x) - rank(y) || x.due.localeCompare(y.due) || x.p - y.p);
    const two = medium1 && list.every(x => x.name.length < 34), medium = medium1 && !two;
    const again = o => round("arrow-clockwise", "Refresh", "refresh", {}, { frameAlign: "trailing", ...o });
    const addPill = o => Link(addLink(s), pill("Add task", ground, { icon: "plus", height: 36, padding: { horizontal: 14 }, background: { light: "#FFFFFF", dark: "#FFFFFF" }, ...o }));
    if (!list.length) { const [word, note, icon] = s.more || (ctx.loadError && ctx.now - s.at > LATE) ? ["No tasks now", "Not loaded", "cloud-slash"] : !s.at ? ["Opening", "One moment", "list-checks"] : ["All clear", LIST + " today", "check-circle"];
      return VStack({ ...root, align: "leading", spacing: 2 },
        HStack({ align: "top", maxWidth: "infinity", spacing: 4 }, tile(icon), Spacer(), medium1 ? Link(addLink(s), Icon("plus", { label: "Add a personal task in Todoist", font: 17, weight: "semibold", color: gray, width: 32, height: 32 })) : null, small ? null : again()),
        Spacer(), hero(note, word, small ? 17 : 28), big || wide ? addPill({ margin: { top: 12, leading: -4 } }) : null); }
    const time = x => { if (x.due.length < 16) return ""; const [y, m, d] = x.due.slice(0, 10).split("-").map(Number), [hh, mm] = x.due.slice(11, 16).split(":").map(Number);
      return formatOf(ctx.locale, { hour: "numeric", minute: "2-digit", hourCycle: ctx.units?.hours === 24 ? "h23" : "h12", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d, hh, mm)); };
    const when = x => { const n = left(x); return isNaN(n) ? "No date" : n < 0 ? (small ? "Late" : count(-n, "day") + " late") : time(x) || "Today"; };
    const meta = x => [when(x), !small && x.p === 1 ? "High" : null, !small && x.again ? "Repeats" : null].filter(Boolean).join(" · ");
    const size = medium ? 15 : 13, due = (x, o) => second(meta(x), size, { ...P, color: left(x) < 0 ? accent : gray, ...o });
    const key = x => { const on = s.armed?.id === x.id && s.armed.until > ctx.now; const word = on ? "Tap again" : "Done";
      // From large on a Toggle: a Button on each row runs the iPhone out of memory.
      if (!small && !medium1) return Toggle({ isOn: false, style: "check", action: "done", args: { id: x.id }, font: 17, width: 108, height: 44, frameAlign: "trailing", padding: { trailing: 4 } }, t(word, size, "semibold"));
      return (on || medium ? main : quiet)(word, "done", { id: x.id }, { width: medium ? 88 : 80, height: medium ? 36 : 32, padding: 0, font: size }); };
    const title = (x, o) => t(x.name, size, "semibold", { ...P, lineLimit: 2, textAlign: "leading", ...LEFT, ...o });
    const words = (x, height) => Link(link(x.id), VStack({ align: "leading", spacing: medium ? 6 : 4, height, ...LEFT }, title(x), due(x, LEFT)));
    // Room for the rows: the widget less its margins (16 a side), the List's head (32) and what stands above the List.
    const above = xl ? 92 + 52 : 0, rows = (wide ? ctx.height - 40 : ctx.height - 32) - 32 - above;
    const per = small || medium ? 1 : two ? 2 : Math.max(1, Math.min(list.length, Math.floor(rows / 64))), h = Math.floor(rows / per);
    const row = x => small ? VStack({ align: "leading", spacing: 0, height: h, ...LEFT }, title(x, { lineLimit: 3, padding: { trailing: 4 } }), Spacer({ minLength: 0 }), HStack({ spacing: 2 }, due(x, LEFT), key(x)))
      : HStack({ spacing: 12, align: medium ? "bottom" : "center", height: h }, words(x, h), key(x));
    const total = list.length + s.rest.length, n = total + (s.more && !s.rest.length ? "+" : "");
    const head = small ? (LIST.length > 5 ? LIST : LIST + " · " + n) : xl || wide ? count(n, "task") + " today" : LIST + " · " + n + " today";
    const pages = List({ id: "tasks", spacing: 0, padding: { leading: 4 } }, Header({ height: 32, padding: { trailing: small ? 0 : 36 } }, t(head, small || medium1 ? 15 : 17, "semibold", { contentTransition: "numericText", accentable: !(xl || wide), ...LEFT })), list.map(row));
    const all = ZStack({ align: "topTrailing", ...FULL }, pages, small ? null : wide ? again() : again({ width: 36, padding: { trailing: 4 } }));
    const pool = [...list, ...s.rest], late = pool.filter(x => left(x) < 0).length, now = pool.filter(x => left(x) === 0).length, high = pool.filter(x => x.p === 1).length;
    const split = (height, vertical) => [["Late", late], ["Today", now], ["High", high]].map(([word, k], i) => box({ height, cornerRadius: "concentric", ...LEFT }, hero(word, k, 28, !i && k ? { color: accent } : {}), vertical ? Spacer({ minLength: 0 }) : null));
    // The tab: the list's name, large, with quick add beside it.
    const tab = HStack({ height: 40, spacing: 8, padding: { leading: 4 } }, t(LIST, 34, "bold", { accentable: true, ...LEFT }), addPill());
    if (wide) return HStack({ ...root, spacing: 32, align: "top" },
      VStack({ align: "leading", spacing: 16, maxWidth: "infinity", maxHeight: "infinity" }, tab, HStack({ spacing: 8 }, split(80)), Spacer()),
      VStack({ maxWidth: "infinity", maxHeight: "infinity" }, all));
    return VStack({ ...root, padding: 0, spacing: 12 }, xl ? tab : null, xl ? HStack({ spacing: 8, padding: { horizontal: 4 } }, split(80)) : null, all);
  },
};
const openCount = s => s.tasks.length + s.rest.length + (s.more && !s.rest.length ? "+" : "");
