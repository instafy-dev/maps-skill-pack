// The uw commands still running on a site. A network command run on a site's folder (uw.mjs: a command with a
// network time limit) leaves a small file in the site's state folder while it runs (running/<pid>.json: the command,
// when it started, until when it may run) and removes it when it ends. `uw plan` and `uw validate` name the ones still
// running: a command tool that stops waiting answers with a session and no exit code, and a turn that missed that
// planned its days and replied while its place lookups were still running, so their places never reached the map.
// A file whose process is gone (killed with its turn) or whose time is up is not counted, and is removed.
// The steps a command runs as uw commands of their own (`uw handoff --apply`) share its run (UW_RUN_ID): they never
// name it, or each other, as still running.
import fs from 'node:fs';
import path from 'node:path';
import { stateDirOf, stateDirsOf } from './state-dir.mjs';

const DIR = 'running';
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// where the system lists a process's command line (Linux), a pid another program took over is not a uw command
const stillUw = (pid) => {
  try { return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('uw.mjs'); } catch { return true; }
};
const quote = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `"${String(a).replace(/(["\\$`])/g, '\\$1')}"`);

/** Is this command a step `uw handoff --apply` runs itself (it starts each with UW_HANDOFF_STEP=1), not the turn's
 *  own? Its places carry the research lanes' pages, which the handoff's own source check judges, and its report sends
 *  the turn to fill the days still short of places: `uw add-point`'s reading of a place's page and `uw plan`'s
 *  refusal of days short of places are for the turn's own commands. */
export const handoffStep = (env = process.env) => env.UW_HANDOFF_STEP === '1';

/** The command as one short line, `uw <cmd>` and its arguments (`args` without the site's folder: "on this site"). */
export function commandLabel(cmd, args = [], max = 110) {
  let line = `uw ${cmd}`;
  for (const a of args.filter((x) => x !== '--json')) {
    const next = `${line} ${quote(a)}`;
    if (next.length > max) return `${line} …`;
    line = next;
  }
  return line;
}

/** What a lookup looks up, so the same one is never started twice while it runs: `uw add-point` of a place under its
 *  id in a layer ("add-point sights:petrin"), or by its query when it has no id; null for any other command. A lookup
 *  that was slow was started again under its id while the first still ran (its own line said "never start it again"),
 *  and both ended "not found yet". `args`: the command's arguments as given. Pure. */
export function lookupKey(cmd, args = []) {
  if (cmd !== 'add-point') return null;
  const val = (flag) => {
    for (let i = 0; i < args.length; i++) {
      const a = String(args[i]);
      if (a === `--${flag}`) return args[i + 1] != null ? String(args[i + 1]) : null;
      if (a.startsWith(`--${flag}=`)) return a.slice(flag.length + 3);
    }
    return null;
  };
  const layer = val('layer') || '';
  const id = val('id');
  if (id) return `add-point ${layer}:${id}`;
  const what = val('query') ?? val('osm') ?? val('at');
  return what ? `add-point ${layer}?${String(what).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()}` : null;
}

/** Mark this process as running `uw <cmd> <args>` on the site in `dir` until it exits (at the latest `untilMs`), with
 *  what it looks up (`key`: lookupKey's). Returns a function that removes the mark (it is removed on exit too). */
export function markRunning(dir, { cmd, args = [], untilMs, env = process.env, pid = process.pid, key = null }) {
  if (!env.UW_RUN_ID) env.UW_RUN_ID = String(pid);
  const file = path.join(stateDirOf(dir, env), DIR, `${pid}.json`);
  const entry = { pid, run: env.UW_RUN_ID, cmd, label: commandLabel(cmd, args), started_at: new Date().toISOString(), until: new Date(untilMs).toISOString(), ...(key ? { key } : {}) };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(entry));
  } catch { return () => {}; }
  let done = false;
  const unmark = () => { if (done) return; done = true; try { fs.unlinkSync(file); } catch { /* gone already */ } };
  process.once('exit', unmark);
  return unmark;
}

/** The network commands still running on the site in `dir`, oldest first, other than this process's own run:
 *  [{ pid, cmd, label, started_at, running_s }]. The files of commands that are gone are removed. */
export function stillRunning(dir, { env = process.env, now = Date.now(), pid = process.pid } = {}) {
  const out = [];
  for (const state of stateDirsOf(dir, env)) {
    const folder = path.join(state, DIR);
    let names = [];
    try { names = fs.readdirSync(folder).filter((n) => /^\d+\.json$/.test(n)); } catch { continue; }
    for (const name of names) {
      const file = path.join(folder, name);
      let e = null;
      try { e = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* being written */ }
      if (!e || !(e.pid > 0) || e.pid === pid || (env.UW_RUN_ID && e.run === env.UW_RUN_ID)) continue;
      if (!alive(e.pid) || !stillUw(e.pid) || !(Date.parse(e.until) > now)) {
        try { fs.unlinkSync(file); } catch { /* removed by its own process */ }
        continue;
      }
      out.push({ pid: e.pid, cmd: e.cmd, label: e.label, started_at: e.started_at, running_s: Math.max(0, Math.round((now - Date.parse(e.started_at)) / 1000)), ...(e.key ? { key: e.key } : {}) });
    }
  }
  return out.sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
}

/** The same lookup (`key`: lookupKey's) still running on the site in `dir`, by another run: its entry
 *  (stillRunning's), or null. */
export function sameLookupRunning(dir, key, opts = {}) {
  if (!key) return null;
  return stillRunning(dir, opts).find((r) => r.key === key) || null;
}

/** `uw add-point --layer sights --query "…" (35 s so far); uw stay … (4 s so far)` */
export const runningList = (list) => list.map((r) => `${r.label} (${r.running_s} s so far)`).join('; ');
