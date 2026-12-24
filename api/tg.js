// Book Store — የTelegram ሰርቨር (Vercel)
// Owner Panel ባይከፈትም ማሳወቂያዎች ወዲያው እንዲላኩ ያደርጋል፦
//   • POST (ከTelegram፣ webhook)  → /start (ማገናኛ) እና /stop ትዕዛዞችን ይመልሳል
//   • POST (ከድረ-ገጹ)             → tgOutbox ውስጥ ያሉትን ማሳወቂያዎች ይልካል
//   • GET  (Vercel Cron / ፍተሻ)    → የቀሩ ካሉ ይልካል፣ ሁኔታውን ይመልሳል
// Environment Variable፦ FIREBASE_DB_SECRET (Firebase → Project settings → Service accounts → Database secrets)
// Bot Tokenኑ ከOwner Panel → Telegram Bot ይቀመጣል (secrets/tg)።
const DB = "https://book-store-a705b-default-rtdb.firebaseio.com";
const SECRET = process.env.FIREBASE_DB_SECRET || "";

const url = (p, q = "") => `${DB}/${p}.json?auth=${encodeURIComponent(SECRET)}${q}`;
async function get(p, q) { const r = await fetch(url(p, q)); if (!r.ok) throw new Error("db " + r.status); return r.json(); }
async function put(p, v) { const r = await fetch(url(p), { method: "PUT", body: JSON.stringify(v) }); if (!r.ok) throw new Error("db " + r.status); }
async function del(p) { await fetch(url(p), { method: "DELETE" }); }
// አንድን ማሳወቂያ ሁለት ጊዜ እንዳይላክ፦ ETag ተጠቅሞ "የያዘው" ብቻ ይልከዋል
async function claim(p) {
  const r = await fetch(url(p), { headers: { "X-Firebase-ETag": "true" } }); if (!r.ok) return null;
  const tag = r.headers.get("etag"), v = await r.json(); if (v == null) return null;
  const d = await fetch(url(p), { method: "DELETE", headers: { "if-match": tag } });
  return d.ok ? v : null;
}

const num = n => Number(n || 0).toLocaleString("en-US");
const birr = n => Number(n) > 0 ? num(n) + " ብር" : "ነጻ";

async function tg(token, method, params = {}) {
  const fd = new FormData();
  for (const k in params) { const v = params[k]; if (v instanceof Blob) fd.append(k, v, "photo.jpg"); else fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v)); }
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", body: fd });
  const d = await r.json().catch(() => ({})); if (!d.ok) { const e = new Error(d.description || "Telegram error"); e.code = d.error_code; throw e; } return d.result;
}
const dataBlob = s => { const m = /^data:([^;]+);base64,(.+)$/.exec(String(s || "")); return m ? new Blob([Buffer.from(m[2], "base64")], { type: m[1] }) : null; };

function ctx(token, set) {
  const site = /^https:/.test(set.siteUrl || "") ? String(set.siteUrl).replace(/\/+$/, "") : "";
  const link = h => site ? { inline_keyboard: [[{ text: "📖 Book Store", url: site + "/" + (h || "") }]] } : null;
  async function send(chat, text, kb) { try { const p = { chat_id: chat, text: text.slice(0, 3900), disable_web_page_preview: true }; if (kb) p.reply_markup = kb; await tg(token, "sendMessage", p); return true; } catch (e) { return false; } }
  async function owner(text, photo) {
    const owners = (await get("tgOwners")) || {};
    for (const id of Object.keys(owners)) {
      const b = photo ? dataBlob(photo) : null;
      if (b) { try { const p = { chat_id: id, photo: b, caption: text.slice(0, 1000) }; if (site) p.reply_markup = { inline_keyboard: [[{ text: "⚙️ Owner Panel", url: site + "/owner.html" }]] }; await tg(token, "sendPhoto", p); continue; } catch (e) {} }
      await send(id, text);
    }
  }
  async function user(uid, am, en, h) { if (!uid) return; const c = await get("tgUsers/" + uid).catch(() => null); if (c && c.chat) await send(c.chat, c.lang === "en" ? en : am, link(h)); }
  return { send, owner, user, link };
}

async function event(it, T) {
  const who = await get("users/" + it.by).catch(() => null), name = (who && who.name) || "—";
  if (it.kind === "signup") { const p = await get("private/" + it.by).catch(() => null); await T.owner(`👤 አዲስ ተጠቃሚ ተመዘገበ\n${name}${p && p.login ? " · " + p.login : ""}`); }
  else if (it.kind === "kyc") { const v = await get("verifications/" + it.by); if (v) await T.owner(`🪪 አዲስ የሻጭ ማረጋገጫ ጥያቄ\n👤 ${v.fullName}\n📞 ${v.phone}${v.telegram ? "\n✈️ @" + v.telegram : ""}\n\n→ Owner Panel → የሻጭ ማረጋገጫ`, v.idPhoto || null); }
  else if (it.kind === "buy") {
    const [b, p] = await Promise.all([get("books/" + it.book), get("purchases/" + it.by + "_" + it.book)]); if (!b || !p) return;
    await T.owner(`🛒 አዲስ ክፍያ ተልኳል\n👤 ${name}\n📕 ${b.title}\n💰 ${num(p.price)} ብር\n🧾 Transaction: ${p.txn || "—"}${p.receipt ? "\n📸 ደረሰኝ ተያይዟል" : ""}\n\n→ Owner Panel → ክፍያዎች ላይ ያረጋግጡ`, p.receipt || null);
  } else if (it.kind === "book") {
    const b = await get("books/" + it.book); if (!b) return;
    await T.owner(`📚 አዲስ መጽሐፍ ታትሟል\n«${b.title}» — ${name}\n💰 ${birr(b.price)}`);
    const fl = (await get("follows", `&orderBy=%22to%22&equalTo=${encodeURIComponent(JSON.stringify(it.by))}`).catch(() => null)) || {};
    for (const f of Object.values(fl)) await T.user(f.from, `📚 ${name} አዲስ መጽሐፍ አወጡ!\n«${b.title}» — ${birr(b.price)}`, `📚 ${name} just published a new book!\n«${b.title}» — ${Number(b.price) > 0 ? num(b.price) + " ETB" : "Free"}`, "#/b/" + it.book);
  } else if (it.kind === "withdraw") {
    await T.owner(`💸 አዲስ የወጪ ጥያቄ\n👤 ${name}\n💰 ${num(it.amount)} ብር\n\n→ Owner Panel → ለሻጮች ክፍያ`);
  } else if (it.kind === "follow") {
    if (await get("follows/" + it.by + "_" + it.to)) await T.user(it.to, `👤 ${name} እርስዎን መከተል ጀመሩ`, `👤 ${name} started following you`, "#/u/" + it.by);
  }
}

async function flush(T) {
  const ids = Object.keys((await get("tgOutbox", "&shallow=true")) || {}).sort();
  let n = 0;
  for (const id of ids.slice(0, 40)) { const it = await claim("tgOutbox/" + id); if (!it) continue; try { await event(it, T); n++; } catch (e) {} }
  return n;
}

async function update(u, T) {
  const m = u.message; if (!m || !m.chat || m.chat.type !== "private") return;
  const chat = String(m.chat.id), tx = String(m.text || "").trim(), f = m.from || {}, nm = [f.first_name, f.last_name].filter(Boolean).join(" "), un = f.username || "";
  if (/^\/start/i.test(tx)) {
    const code = (tx.split(/\s+/)[1] || "").replace(/[^A-Za-z0-9_]/g, "");
    if (code.startsWith("own_")) {
      if (code === await get("secrets/tgOwnerCode")) { await put("tgOwners/" + chat, { name: nm, user: un, ts: Date.now() }); await del("secrets/tgOwnerCode"); await T.send(chat, "✅ Owner ተገናኝቷል!\n\nአዲስ ክፍያ፣ የሻጭ ማረጋገጫ፣ አዲስ ተጠቃሚና አዲስ መጽሐፍ ማሳወቂያዎች ወደዚህ ይላካሉ። 🔔"); }
      else await T.send(chat, "⚠️ ሊንኩ ጊዜው አልፎበታል። ከOwner Panel → Telegram Bot እንደገና ይጫኑ።");
    } else if (code) {
      const lk = await get("tgLink/" + code);
      if (lk && lk.uid && Date.now() - (+lk.ts || 0) < 72 * 3600e3) {
        await put("tgUsers/" + lk.uid, { chat, name: nm, user: un, lang: lk.lang || "am", ts: Date.now() }); await del("tgLink/" + code);
        await T.send(chat, lk.lang === "en" ? `✅ Connected${lk.name ? ", " + lk.name : ""}!\n\nYou'll get Book Store notifications here — payments, sales and new books from authors you follow. 🔔\n\nSend /stop to unsubscribe.` : `✅ ተገናኝቷል${lk.name ? "፣ " + lk.name : ""}!\n\nከዚህ በኋላ የBook Store ማሳወቂያዎች (ክፍያ፣ ሽያጭ፣ የሚከተሏቸው ደራሲዎች አዲስ መጽሐፍ) ወደዚህ ይላካሉ። 🔔\n\nለማቋረጥ /stop ይላኩ።`, T.link(""));
      } else await T.send(chat, "⚠️ ሊንኩ ጊዜው አልፎበታል። በBook Store → ፕሮፋይል → «Telegram ማሳወቂያ» → «አገናኝ» እንደገና ይጫኑ።\n\n⚠️ Link expired — tap “Connect” again on your Book Store profile.");
    } else await T.send(chat, "👋 እንኳን ወደ Book Store በደህና መጡ!\n\nማሳወቂያ ለማግኘት በድረ-ገጹ ላይ → ፕሮፋይል → «Telegram ማሳወቂያ» → «አገናኝ» ይጫኑ።", T.link(""));
  } else if (/^\/stop/i.test(tx)) {
    const all = (await get("tgUsers")) || {}; for (const [k, c] of Object.entries(all)) if (c && String(c.chat) === chat) await del("tgUsers/" + k);
    await T.send(chat, "🔕 ማሳወቂያ ተቋርጧል። / Notifications stopped.");
  } else await T.send(chat, "🔔 ይህ ቦት ማሳወቂያ ብቻ ነው የሚልከው። / This bot only sends notifications.");
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!SECRET) return res.status(200).json({ ok: false, server: true, db: false, error: "FIREBASE_DB_SECRET የለም" });
  let sec;
  try { sec = (await get("secrets")) || {}; } catch (e) { return res.status(200).json({ ok: false, server: true, db: false, error: "Database secret ትክክል አይደለም" }); }
  const token = sec.tg && sec.tg.token;
  if (!token) return res.status(200).json({ ok: false, server: true, db: true, token: false });
  const set = (await get("settings").catch(() => null)) || {};
  const T = ctx(token, set);

  const hook = req.headers["x-telegram-bot-api-secret-token"];
  if (req.method === "POST" && hook !== undefined) {
    if (!sec.tgHook || hook !== sec.tgHook) return res.status(401).json({ ok: false });
    let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    try { await update(body || {}, T); } catch (e) {}
    try { await flush(T); } catch (e) {}
    return res.status(200).json({ ok: true });
  }
  let sent = 0; try { sent = await flush(T); } catch (e) {}
  return res.status(200).json({ ok: true, server: true, db: true, token: true, hook: !!sec.tgHook, sent });
};
