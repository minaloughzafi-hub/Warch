// Usage:
//   node prepare-android.js web    -> builds ./www (index, text, font, icon)
//   node prepare-android.js patch  -> patches ./android after `npx cap add android`
//
// The Warsh text and font come from the King Fahd Glorious Quran Printing
// Complex (KFGQPC), via the public mirror thetruetruth/quran-data-kfgqpc.
// They are downloaded while building and are not stored in this repository.
// To use your own verified text instead, put a file named quran-warsh.json
// next to this script (see README note in index.html "حول").

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const WWW = path.join(ROOT, "www");
const ANDROID = path.join(ROOT, "android");
const REPO = "thetruetruth/quran-data-kfgqpc";
const log = (...a) => console.log("[prepare]", ...a);

async function get(url, binary) {
  const headers = { "User-Agent": "mushaf-warsh-build" };
  if (url.startsWith("https://api.github.com") && process.env.GITHUB_TOKEN) {
    headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
  }
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers });
      if (!r.ok) throw new Error(r.status + " " + url);
      return binary ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) {
      err = e;
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
  throw err;
}

// ---------- text ----------
function findArray(o) {
  if (Array.isArray(o)) return o;
  if (o && typeof o === "object") {
    for (const k of Object.keys(o)) {
      const r = findArray(o[k]);
      if (r && r.length > 1000) return r;
    }
  }
  return null;
}

// remove a trailing verse-end sign / verse number if the source includes one
function clean(t) {
  return String(t)
    .replace(/[\s\u06DD\uFD3E\uFD3F0-9\u0660-\u0669\u06F0-\u06F9]+$/, "")
    .trim();
}

// -> [[sura, aya, text, juz], ...] or null if the data does not look complete
function normalize(raw) {
  if (raw && Array.isArray(raw.v) && Array.isArray(raw.v[0])) {
    return raw.v.length >= 6000 ? raw.v : null; // already in compact form
  }
  const arr = findArray(raw);
  if (!arr) return null;
  const out = [];
  for (const it of arr) {
    const s = +(it.sura_no ?? it.sura ?? it.surah ?? it.chapter ?? it.sura_id);
    const a = +(it.aya_no ?? it.aya ?? it.ayah ?? it.verse ?? it.aya_id);
    const t = it.aya_text ?? it.text ?? it.ayah_text ?? it.verse_text;
    const j = +(it.jozz ?? it.juz ?? it.part ?? 0) || 0;
    if (!(s >= 1 && s <= 114 && a >= 1) || typeof t !== "string" || !t.trim()) continue;
    out.push([s, a, clean(t), j]);
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const suras = new Set(out.map((x) => x[0]));
  return out.length >= 6000 && suras.size === 114 ? out : null;
}

async function loadText() {
  const local = path.join(ROOT, "quran-warsh.json");
  if (fs.existsSync(local)) {
    const n = normalize(JSON.parse(fs.readFileSync(local, "utf8")));
    if (n) {
      log("using local quran-warsh.json,", n.length, "ayat");
      return n;
    }
    log("local quran-warsh.json is not in a recognised format, ignoring it");
  }

  let candidates = [];
  try {
    const tree = JSON.parse(
      await get(`https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`)
    );
    candidates = tree.tree
      .filter((f) => f.type === "blob" && /^warsh\/.*\.json$/i.test(f.path))
      .map((f) => f.path)
      .sort((a, b) => /data/i.test(b) - /data/i.test(a));
  } catch (e) {
    log("could not list the repository:", e.message);
  }
  if (!candidates.length) candidates = ["warsh/data/warshData_v2-1.json"];
  log("candidate files:", candidates.join(", "));

  for (const p of candidates) {
    for (const base of [
      `https://cdn.jsdelivr.net/gh/${REPO}@main/`,
      `https://raw.githubusercontent.com/${REPO}/main/`,
    ]) {
      try {
        const n = normalize(JSON.parse(await get(base + p)));
        if (n) {
          log("text loaded from", base + p, "-", n.length, "ayat");
          return n;
        }
      } catch (e) {
        log("skip", base + p, "-", e.message);
      }
    }
  }
  throw new Error(
    "Could not get the Warsh text. Put a verified quran-warsh.json next to prepare-android.js " +
      '(array of {"sura_no","aya_no","aya_text","jozz"}) and run the build again.'
  );
}

// ---------- font ----------
async function loadFont() {
  for (const base of [
    `https://cdn.jsdelivr.net/gh/${REPO}@main/`,
    `https://raw.githubusercontent.com/${REPO}/main/`,
  ]) {
    try {
      const buf = await get(base + "warsh/font/warsh.10.woff2", true);
      if (buf.length > 10000) return buf;
    } catch (e) {
      log("skip font", base, "-", e.message);
    }
  }
  throw new Error("Could not download the Warsh font (warsh.10.woff2).");
}

// ---------- www ----------
async function buildWeb() {
  fs.rmSync(WWW, { recursive: true, force: true });
  fs.mkdirSync(path.join(WWW, "fonts"), { recursive: true });

  for (const f of ["index.html", "manifest.json", "icon.png"]) {
    fs.copyFileSync(path.join(ROOT, f), path.join(WWW, f));
  }
  fs.writeFileSync(path.join(WWW, "fonts", "warsh.woff2"), await loadFont());
  const text = await loadText();
  fs.writeFileSync(path.join(WWW, "quran-warsh.json"), JSON.stringify({ v: text }));
  log("www ready");
}

// ---------- android ----------
// keep the screen on while the app is open
function patchMainActivity() {
  const find = (d) =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? find(path.join(d, e.name)) : e.name === "MainActivity.java" ? [path.join(d, e.name)] : []
    );
  const file = find(path.join(ANDROID, "app/src/main/java"))[0];
  if (!file) throw new Error("MainActivity.java not found");
  let x = fs.readFileSync(file, "utf8");
  if (x.includes("FLAG_KEEP_SCREEN_ON")) return;
  x = x.replace(
    /(public class MainActivity extends BridgeActivity\s*\{)/,
    "$1\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n" +
      "        super.onCreate(savedInstanceState);\n" +
      "        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);\n    }\n"
  );
  if (!x.includes("FLAG_KEEP_SCREEN_ON")) throw new Error("Could not patch MainActivity.java");
  fs.writeFileSync(file, x);
}

function patchAndroid() {
  if (!fs.existsSync(ANDROID)) throw new Error("android/ not found, run `npx cap add android` first.");
  const styles = path.join(ANDROID, "app/src/main/res/values/styles.xml");
  if (fs.existsSync(styles)) {
    let x = fs.readFileSync(styles, "utf8");
    if (!x.includes("windowOptOutEdgeToEdgeEnforcement")) {
      // keep the web view below the status bar on Android 15+ and use the app colour
      x = x.replace(
        /(<style name="AppTheme\.NoActionBar"[^>]*>)/,
        '$1\n        <item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>' +
          '\n        <item name="android:statusBarColor">#1D5C49</item>' +
          '\n        <item name="android:navigationBarColor">#1D5C49</item>'
      );
      fs.writeFileSync(styles, x);
    }
  }
  patchMainActivity();
  log("android patched");
}

const mode = process.argv[2] || "web";
(mode === "patch" ? Promise.resolve().then(patchAndroid) : buildWeb()).catch((e) => {
  console.error("[prepare] FAILED:", e.message);
  process.exit(1);
});
