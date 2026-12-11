// Activity feed: records events (90 days), pushes them to everyone, and derives events from saves on the server
// (new project, project saved, line changed / commented / locked, master data changed).
import type { Config } from "./config.js";
import type { Store, EventRow, Doc } from "./store.js";
import type { User } from "./auth.js";

export class Events {
  private last = new Map<string, number>();
  constructor(private cfg: Config, private store: Store, private push: (e: EventRow) => void) {
    const purge = () => this.store.purgeEvents(new Date(Date.now() - cfg.eventsKeepDays * 864e5).toISOString()).catch(() => {});
    purge(); setInterval(purge, 6 * 3600e3).unref();
  }
  private throttled(key: string, ms: number) { const t = this.last.get(key) || 0, n = Date.now(); if (n - t < ms) return true; this.last.set(key, n); if (this.last.size > 5000) this.last.clear(); return false; }

  async record(user: { id: string; name: string }, e: Partial<EventRow> & { type: string; text: string }) {
    const ev: EventRow = { at: new Date().toISOString(), type: e.type, actorId: user.id, actorName: user.name, projectNo: e.projectNo != null && !isNaN(+e.projectNo) ? +e.projectNo : null, projectName: String(e.projectName || "").slice(0, 200), text: String(e.text).slice(0, 400), quiet: !!e.quiet };
    ev.id = await this.store.addEvent(ev);
    this.push(ev);
    return ev;
  }

  // events the app reports itself (consolidated, proposal, exported). Who/when always come from the token.
  async fromClient(user: User, body: any) {
    const allowed = ["consolidated", "proposal", "exported"];
    if (!allowed.includes(body?.type)) throw Object.assign(new Error("Unknown event type"), { status: 400 });
    return this.record(user, { type: body.type, text: String(body.text || body.type), projectNo: body.projectNo, projectName: body.projectName });
  }

  async afterWrite(user: User, col: string, id: string, prev: Doc | null, next: Doc | null) {
    try {
      if (col === "projects") return await this.projectEvents(user, prev?.data, next?.data);
      if (this.cfg.masterCollections.includes(col) && !this.throttled(`m:${user.id}:${col}`, 60e3)) {
        const what = col === "rules" ? "the team rules" : col === "datasheets" ? "the datasheet library" : "the platform settings";
        await this.record(user, { type: "master_changed", text: `${next ? "updated" : "removed an entry from"} ${what}` });
      }
    } catch (e) { console.warn("event", e); }
  }

  private async projectEvents(user: User, a: any, b: any) {
    if (!b) return;                                                     // deletes (renumbering) are not announced
    if (b.renumberedFrom != null && (!a || a.renumberedFrom !== b.renumberedFrom)) return;
    const no = b.no ?? null, name = b.name || "", label = `project #${no ?? "?"}${name ? " " + name : ""}`;
    if (!a) {
      const burst = this.throttled(`new:${user.id}`, 10e3);           // a restore of many projects: record all, announce one
      await this.record(user, { type: "project_created", text: `saved new ${label}`, projectNo: no, projectName: name, quiet: burst });
      return;
    }
    const A = a.result?.items || [], B = b.result?.items || [];
    const changed: string[] = [], comment: string[] = [], locked: string[] = [], unlocked: string[] = [];
    for (let i = 0; i < Math.max(A.length, B.length); i++) {
      const x = A[i], y = B[i]; if (!x || !y) continue;
      const ref = String(y.sn ?? x.sn ?? i + 1);
      if (x.model !== y.model || String(x.model_no) !== String(y.model_no) || String(x.qty) !== String(y.qty)) changed.push(ref);
      if ((y.cmText || "") !== (x.cmText || "") && y.cmText || (y.issues || []).length > (x.issues || []).length) comment.push(ref);
      if (!!x.locked !== !!y.locked) (y.locked ? locked : unlocked).push(ref);
    }
    const refs = (l: string[]) => l.slice(0, 6).join(", ") + (l.length > 6 ? ` +${l.length - 6}` : "");
    let any = false;
    if (changed.length && !this.throttled(`chg:${user.id}:${no}:${refs(changed)}`, 120e3)) { any = true; await this.record(user, { type: "line_changed", text: `changed line${changed.length > 1 ? "s" : ""} ${refs(changed)} in ${label}`, projectNo: no, projectName: name }); }
    if (comment.length && !this.throttled(`cm:${user.id}:${no}:${refs(comment)}`, 180e3)) { any = true;
      const it = B.find((y: any) => String(y.sn) === comment[0]); const t = String(it?.cmText || (it?.issues || []).slice(-1)[0]?.text || "").slice(0, 80);
      await this.record(user, { type: "line_comment", text: `commented on line ${refs(comment)} in ${label}${t ? `: “${t}”` : ""}`, projectNo: no, projectName: name }); }
    if (locked.length) { any = true; await this.record(user, { type: "line_lock", text: `locked line${locked.length > 1 ? "s" : ""} ${refs(locked)} in ${label}`, projectNo: no, projectName: name }); }
    if (unlocked.length) { any = true; await this.record(user, { type: "line_lock", text: `unlocked line${unlocked.length > 1 ? "s" : ""} ${refs(unlocked)} in ${label}`, projectNo: no, projectName: name }); }
    if (!any && !this.throttled(`save:${user.id}:${no}`, 600e3)) await this.record(user, { type: "project_saved", text: `saved ${label}`, projectNo: no, projectName: name });
  }
}
