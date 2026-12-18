// Several named whiteboards, one file each in %APPDATA%\Claude4Study\boards:
//   <id>.json  { id, name, created, updated, board }
//   <id>.png   small preview for the board list
//   meta.json  { current: <id> }
const fs = require("fs");
const path = require("path");

const stamp = (t = Date.now()) =>
  new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

class BoardStore {
  constructor(dir, { trash }) {
    this.dir = dir;
    this.trash = trash;
    fs.mkdirSync(dir, { recursive: true });
    this.meta = this.#read(path.join(dir, "meta.json")) ?? {};
    this.#migrate();
    if (!this.meta.current || !fs.existsSync(this.file(this.meta.current))) {
      const newest = this.list()[0];
      this.setCurrent(newest ? newest.id : this.create().id);
    }
  }
  file(id) { return path.join(this.dir, `${id}.json`); }
  thumbFile(id) { return path.join(this.dir, `${id}.png`); }
  get currentId() { return this.meta.current; }

  #read(f) {
    try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; }
  }
  #write(f, data) {
    fs.writeFileSync(f + ".tmp", JSON.stringify(data));
    fs.renameSync(f + ".tmp", f);
  }
  #newId() {
    let id;
    do id = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`; while (fs.existsSync(this.file(id)));
    return id;
  }

  // Older versions kept current.json plus archived board-<date>.json files.
  #migrate() {
    const old = fs.readdirSync(this.dir).filter((f) => f === "current.json" || /^board-.*\.json$/.test(f));
    for (const f of old) {
      const full = path.join(this.dir, f);
      const data = this.#read(full);
      const t = fs.statSync(full).mtimeMs;
      const id = this.#newId();
      this.#write(this.file(id), { id, name: `Board from ${stamp(t)}`, created: t, updated: t, board: data?.board ?? null });
      if (f === "current.json") this.setCurrent(id);
      fs.rmSync(full, { force: true });
    }
  }

  list() {
    return fs.readdirSync(this.dir)
      .filter((f) => f.endsWith(".json") && f !== "meta.json")
      .map((f) => this.#read(path.join(this.dir, f)))
      .filter((d) => d?.id)
      .map((d) => {
        let thumb = null;
        try { thumb = "data:image/png;base64," + fs.readFileSync(this.thumbFile(d.id)).toString("base64"); } catch {}
        return { id: d.id, name: d.name, created: d.created, updated: d.updated, items: d.board?.items?.length ?? 0, thumb };
      })
      .sort((a, b) => b.updated - a.updated);
  }
  load(id) {
    const d = this.#read(this.file(id));
    if (!d) throw new Error(`No board with id ${id}`);
    return { meta: { id: d.id, name: d.name, created: d.created, updated: d.updated }, board: d.board };
  }
  save(id, board) {
    const d = this.#read(this.file(id));
    if (!d) return;
    this.#write(this.file(id), { ...d, board, updated: Date.now() });
  }
  create(name) {
    const id = this.#newId(), t = Date.now();
    this.#write(this.file(id), { id, name: name?.trim() || `Board from ${stamp(t)}`, created: t, updated: t, board: null });
    return { id };
  }
  rename(id, name) {
    const d = this.#read(this.file(id));
    if (!d) throw new Error(`No board with id ${id}`);
    this.#write(this.file(id), { ...d, name: String(name).trim() || d.name });
  }
  async remove(id) {
    for (const f of [this.file(id), this.thumbFile(id)]) if (fs.existsSync(f)) await this.trash(f);
  }
  setCurrent(id) {
    this.meta.current = id;
    this.#write(path.join(this.dir, "meta.json"), this.meta);
  }
  saveThumbnail(id, b64) {
    if (b64) fs.writeFileSync(this.thumbFile(id), Buffer.from(b64, "base64"));
    else fs.rmSync(this.thumbFile(id), { force: true });
  }
  // An id, or a (part of a) name.
  find(key) {
    const list = this.list();
    const k = String(key).toLowerCase();
    return list.find((b) => b.id === key) ?? list.find((b) => b.name.toLowerCase() === k) ?? list.find((b) => b.name.toLowerCase().includes(k));
  }
}

module.exports = { BoardStore };
