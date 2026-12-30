/* ============================================================================
   Static Browser Backend Adapter (GitHub Pages / Offline HTML mode)
   - Persists books, progress, favorites & summaries in localStorage
   - Uses Web Speech API (speechSynthesis) for Vietnamese karaoke reading
   - Generates client-side Word (.doc), PDF (Print), Gift HTML & JSON backups
   ============================================================================ */

(() => {
  "use strict";

  const BOOKS_KEY = "tusach_static_books_v1";
  const PROGRESS_KEY = "tusach_static_progress_v1";
  const FAVS_KEY = "tusach_static_favorites_v1";
  const SUMMARIES_KEY = "tusach_static_summaries_v1";

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota errors
    }
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function slugify(text) {
    return (text || "sach_tinh_hoa")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "sach_tinh_hoa";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 300);
  }

  // ===== Books Store =====
  function ensureSeedBooks() {
    let books = readJson(BOOKS_KEY, null);
    if (!Array.isArray(books) || books.length === 0) {
      books = Array.isArray(window.STATIC_SEED_BOOKS)
        ? JSON.parse(JSON.stringify(window.STATIC_SEED_BOOKS))
        : [];
      writeJson(BOOKS_KEY, books);
    }
    return books;
  }

  function getProgressMap() {
    return readJson(PROGRESS_KEY, {});
  }

  function getFavoritesMap() {
    return readJson(FAVS_KEY, {});
  }

  function getSummariesMap() {
    return readJson(SUMMARIES_KEY, {});
  }

  function getBookProgress(bookId) {
    const all = getProgressMap();
    return all[bookId] || { segments: {}, last_segment_id: "", last_position_sec: 0, updated_at: "" };
  }

  function countSegments(book) {
    return (book.chapters || []).reduce((acc, ch) => acc + (ch.segments || []).length, 0);
  }

  function listBooks() {
    const books = ensureSeedBooks();
    const progAll = getProgressMap();
    const favAll = getFavoritesMap();
    return books.map((b) => {
      const p = progAll[b.book_id] || { segments: {} };
      const completed = Object.values(p.segments || {}).filter((v) => v && v.status === "done").length;
      return {
        book_id: b.book_id,
        title: b.title,
        author: b.author || "",
        chapters_count: (b.chapters || []).length,
        total_segments: countSegments(b),
        completed_segments: completed,
        favorites_count: (favAll[b.book_id] || []).length,
        last_segment_id: p.last_segment_id || "",
        last_position_sec: Number(p.last_position_sec || 0),
        has_bilingual: !!b.has_bilingual,
        created_at: b.created_at || "",
      };
    });
  }

  function getBook(bookId) {
    const books = ensureSeedBooks();
    const found = books.find((b) => b.book_id === bookId);
    if (!found) return null;
    const clone = JSON.parse(JSON.stringify(found));
    clone.progress = getBookProgress(bookId);
    clone.favorites = getFavoritesMap()[bookId] || [];
    clone.summaries = getSummariesMap()[bookId] || {};
    return clone;
  }

  function deleteBook(bookId) {
    const books = ensureSeedBooks().filter((b) => b.book_id !== bookId);
    writeJson(BOOKS_KEY, books);
    const progAll = getProgressMap();
    delete progAll[bookId];
    writeJson(PROGRESS_KEY, progAll);
    const favAll = getFavoritesMap();
    delete favAll[bookId];
    writeJson(FAVS_KEY, favAll);
    return true;
  }

  function updateProgress(bookId, segmentId, positionSec, status, durationSec) {
    const all = getProgressMap();
    const p = all[bookId] || { segments: {}, last_segment_id: "", last_position_sec: 0 };
    const prev = p.segments[segmentId] || { status: "unheard" };
    const pos = Math.max(0, Number(positionSec || 0));
    let newStatus = prev.status || "unheard";
    if (status === "done") {
      newStatus = "done";
    } else if (status === "in_progress") {
      newStatus = prev.status === "done" && pos < 1 ? "done" : "in_progress";
    } else if (status === "unheard") {
      newStatus = "unheard";
    } else if (pos > 0 && prev.status !== "done") {
      newStatus = "in_progress";
    }
    p.segments[segmentId] = {
      status: newStatus,
      position_sec: pos,
      duration_sec: durationSec || prev.duration_sec || 0,
      updated_at: nowIso(),
    };
    p.last_segment_id = segmentId;
    p.last_position_sec = pos;
    p.updated_at = nowIso();
    all[bookId] = p;
    writeJson(PROGRESS_KEY, all);
    return p;
  }

  function addFavorite(bookId, item) {
    const all = getFavoritesMap();
    const list = Array.isArray(all[bookId]) ? all[bookId] : [];
    const textVi = (item.text_vi || "").trim();
    if (!list.some((x) => x.text_vi === textVi && x.segment_id === item.segment_id)) {
      list.unshift({
        fav_id: `fav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        chapter_id: item.chapter_id || "",
        chapter_title: item.chapter_title || "",
        segment_id: item.segment_id || "",
        segment_title: item.segment_title || "",
        sentence_index: Number(item.sentence_index || 0),
        text_vi: textVi,
        text_orig: (item.text_orig || "").trim(),
        created_at: nowIso(),
      });
      all[bookId] = list;
      writeJson(FAVS_KEY, all);
    }
    return list;
  }

  function deleteFavorite(bookId, favId) {
    const all = getFavoritesMap();
    const list = (all[bookId] || []).filter((f) => f.fav_id !== favId);
    all[bookId] = list;
    writeJson(FAVS_KEY, all);
    return list;
  }

  // ===== 1-Minute Summary (Offline extractive + optional Gemini REST) =====
  function extractiveSummary(bookTitle, chapterTitle, sentencesVi) {
    const clean = (sentencesVi || []).map((s) => (s || "").trim()).filter((s) => s.length > 20);
    if (clean.length === 0) {
      return `Tinh túy một phút của ${chapterTitle}: Chương này chia sẻ những ý tưởng cốt lõi trong cuốn ${bookTitle}.`;
    }
    const keywords = [
      "quan trọng", "bí quyết", "nguyên tắc", "thói quen", "thay đổi", "hệ thống",
      "mục tiêu", "thành công", "hạnh phúc", "chánh niệm", "hiện tại", "bước",
      "cốt lõi", "phát hiện", "nhận ra", "bài học", "tập trung", "kiên trì",
      "mỗi ngày", "cuộc sống", "tâm trí", "bình an", "giá trị", "tư duy", "biết ơn",
    ];
    const ranked = clean.map((s, idx) => {
      const low = s.toLowerCase();
      let score = idx === 0 ? 2.0 : idx === 1 ? 0.8 : 0;
      if (s.length >= 55 && s.length <= 210) score += 1.0;
      for (const kw of keywords) {
        if (low.includes(kw)) score += 1.5;
      }
      return { idx, s, score };
    });
    ranked.sort((a, b) => b.score - a.score);
    const chosen = [];
    let words = 0;
    for (const item of ranked) {
      const wc = item.s.split(/\s+/).length;
      if (words + wc > 145 && chosen.length >= 3) continue;
      chosen.push(item);
      words += wc;
      if (words >= 115 || chosen.length >= 5) break;
    }
    chosen.sort((a, b) => a.idx - b.idx);
    return `Tinh túy một phút của ${chapterTitle}. ${chosen.map((c) => c.s).join(" ")}`;
  }

  async function generateSummary(book, chapter, customKeys) {
    const all = getSummariesMap();
    all[book.book_id] = all[book.book_id] || {};
    const cached = all[book.book_id][chapter.chapter_id];
    if (cached && cached.text) {
      return { summary_text: cached.text, engine: cached.engine || "Bộ nhớ trình duyệt", chapter_title: chapter.title };
    }

    const sents = [];
    for (const seg of chapter.segments || []) {
      sents.push(...(seg.sentences_vi || []));
    }

    const geminiKey = (customKeys?.gemini_key || "").trim();
    if (geminiKey) {
      try {
        const prompt =
          `Viết bản "Tóm tắt tinh túy 1 phút" (120–160 từ tiếng Việt tự nhiên, không markdown) ` +
          `cho chương "${chapter.title}" của cuốn sách "${book.title}".\n\nNội dung:\n` +
          sents.slice(0, 60).join("\n").slice(0, 7000);
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          }
        );
        if (resp.ok) {
          const data = await resp.json();
          const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text?.replace(/[*#_`]+/g, "").trim();
          if (txt) {
            all[book.book_id][chapter.chapter_id] = { text: txt, engine: "AI (Gemini)" };
            writeJson(SUMMARIES_KEY, all);
            return { summary_text: txt, engine: "AI (Gemini)", chapter_title: chapter.title };
          }
        }
      } catch {
        // gracefully fall back to offline extractive summary
      }
    }

    const text = extractiveSummary(book.title, chapter.title, sents);
    all[book.book_id][chapter.chapter_id] = { text, engine: "Tóm tắt cục bộ" };
    writeJson(SUMMARIES_KEY, all);
    return { summary_text: text, engine: "Tóm tắt cục bộ", chapter_title: chapter.title };
  }

  // ===== Client-side TXT/MD Upload =====
  async function importTextFiles(files, customTitle, segmentMinutes) {
    const fileArr = Array.from(files || []);
    if (fileArr.length === 0) {
      throw new Error("Vui lòng chọn tệp văn bản (.txt hoặc .md).");
    }
    const first = fileArr[0];
    const ext = (first.name.split(".").pop() || "").toLowerCase();
    if (ext !== "txt" && ext !== "md") {
      throw new Error(
        "Trên bản GitHub Pages (chạy trực tiếp trong trình duyệt), bạn có thể thêm tệp .txt hoặc .md. " +
        "Để xử lý PDF/Word/EPUB/Ảnh OCR, hãy mở ứng dụng cục bộ trên máy tính bằng start.bat."
      );
    }
    const raw = await first.text();
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    const chapterRe = /^(chương|chuong|phần|phan|lời nói đầu|lời mở đầu|chapter|part)\b/i;

    const rawChapters = [];
    let curTitle = "Nội dung chính";
    let curLines = [];
    for (const rawLine of lines) {
      const ln = rawLine.trim();
      if (!ln) continue;
      if (ln.length <= 85 && chapterRe.test(ln)) {
        if (curLines.length > 0) rawChapters.push([curTitle, curLines.join(" ")]);
        curTitle = ln;
        curLines = [];
      } else {
        curLines.push(ln);
      }
    }
    if (curLines.length > 0) rawChapters.push([curTitle, curLines.join(" ")]);
    if (rawChapters.length === 0) {
      throw new Error("Tệp văn bản không có nội dung hợp lệ.");
    }

    const wordsPerSeg = Math.max(250, Number(segmentMinutes || 5) * 145);
    const chapters = rawChapters.map(([chTitle, chText], chIdx) => {
      const chId = `ch_${String(chIdx + 1).padStart(2, "0")}`;
      const sents = chText
        .split(/(?<=[.!?…])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      const segs = [];
      let buf = [];
      let wc = 0;
      let segIdx = 1;
      const flush = () => {
        if (buf.length === 0) return;
        segs.push({
          segment_id: `${chId}_seg_${String(segIdx).padStart(2, "0")}`,
          short_label: `Phần ${segIdx}`,
          title: `${chTitle} — Phần ${segIdx}`,
          est_minutes: Math.max(1, Math.round(wc / 145)),
          sentences_orig: [],
          sentences_vi: buf,
        });
        segIdx++;
        buf = [];
        wc = 0;
      };
      for (const s of sents) {
        buf.push(s);
        wc += s.split(/\s+/).length;
        if (wc >= wordsPerSeg) flush();
      }
      flush();
      return { chapter_id: chId, title: chTitle, segments: segs };
    });

    const title = (customTitle || "").trim() || first.name.replace(/\.(txt|md)$/i, "").replace(/_/g, " ");
    const book = {
      book_id: `local_${Date.now().toString(36)}`,
      title,
      author: "Tải lên trình duyệt",
      has_bilingual: false,
      created_at: nowIso(),
      chapters,
    };
    const books = ensureSeedBooks();
    books.unshift(book);
    writeJson(BOOKS_KEY, books);
    return book;
  }

  // ===== Client-side Exports =====
  function exportWord(book, bilingual) {
    const modeLabel = bilingual ? "Bản Song Ngữ (Gốc + Tiếng Việt)" : "Bản Tiếng Việt Tinh Hoa";
    let body = `<h1 style="text-align:center;color:#9A3412;">${escapeHtml(book.title)}</h1>`;
    body += `<p style="text-align:center;color:#5C6470;font-style:italic;">${book.author ? `Tác giả: ${escapeHtml(book.author)} • ` : ""}${modeLabel}</p><hr/>`;
    for (const ch of book.chapters || []) {
      body += `<h2 style="color:#7C2D12;">${escapeHtml(ch.title)}</h2>`;
      for (const seg of ch.segments || []) {
        body += `<h3 style="color:#B45309;">${escapeHtml(seg.title || seg.short_label)}</h3>`;
        const viList = seg.sentences_vi || [];
        const origList = seg.sentences_orig || [];
        viList.forEach((sVi, i) => {
          if (bilingual && origList[i]) {
            body += `<p style="margin:0 0 2pt;color:#5C6470;font-style:italic;font-size:10.5pt;">${escapeHtml(origList[i])}</p>`;
          }
          body += `<p style="margin:0 0 8pt;color:#1F242D;font-size:11.5pt;line-height:1.55;">${escapeHtml(sVi)}</p>`;
        });
      }
    }
    const html = `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escapeHtml(book.title)}</title></head><body style="font-family:'Segoe UI',Arial,sans-serif;">${body}</body></html>`;
    const suffix = bilingual ? "_song_ngu.doc" : ".doc";
    triggerBlobDownload(new Blob([html], { type: "application/msword;charset=utf-8" }), `${slugify(book.title)}${suffix}`);
  }

  function exportFavoritesDoc(book, favorites) {
    let body = `<h1 style="text-align:center;color:#9A3412;">Sổ Tay Tâm Đắc</h1>`;
    body += `<p style="text-align:center;color:#5C6470;font-style:italic;">Trích lọc từ cuốn: ${escapeHtml(book.title)} (${favorites.length} câu lưu giữ)</p><hr/>`;
    if (favorites.length === 0) {
      body += `<p>Chưa có câu tâm đắc nào được lưu cho cuốn sách này.</p>`;
    } else {
      favorites.forEach((f, idx) => {
        body += `<p style="color:#B45309;font-weight:bold;margin:10pt 0 2pt;">${idx + 1}. ${escapeHtml(f.segment_title || f.chapter_title || "Trích dẫn")}</p>`;
        if (f.text_orig) {
          body += `<p style="margin:0 0 2pt 16pt;color:#5C6470;font-style:italic;">${escapeHtml(f.text_orig)}</p>`;
        }
        body += `<p style="margin:0 0 8pt 16pt;color:#1F242D;font-size:11.5pt;">“${escapeHtml(f.text_vi)}”</p>`;
      });
    }
    const html = `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>Sổ Tay Tâm Đắc</title></head><body style="font-family:'Segoe UI',Arial,sans-serif;">${body}</body></html>`;
    triggerBlobDownload(new Blob([html], { type: "application/msword;charset=utf-8" }), `So_Tay_${slugify(book.title)}.doc`);
  }

  function exportPdfPrint(book) {
    const w = window.open("", "_blank");
    if (!w) {
      throw new Error("Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép pop-up để xuất PDF.");
    }
    let body = `<div style="text-align:center;border-bottom:2px solid #D97706;padding-bottom:12px;margin-bottom:20px;">`;
    body += `<h1 style="color:#9A3412;margin:0 0 6px;">${escapeHtml(book.title)}</h1>`;
    if (book.author) body += `<p style="color:#5C6470;margin:0;">Tác giả: ${escapeHtml(book.author)}</p>`;
    body += `<p style="color:#868E9B;font-size:12px;margin:4px 0 0;">Tủ Sách Tinh Hoa AI — Chọn “Lưu dưới dạng PDF” trong hộp thoại in</p></div>`;
    for (const ch of book.chapters || []) {
      body += `<h2 style="color:#7C2D12;margin-top:20px;">${escapeHtml(ch.title)}</h2>`;
      for (const seg of ch.segments || []) {
        body += `<h3 style="color:#B45309;font-size:15px;">${escapeHtml(seg.title || seg.short_label)}</h3>`;
        for (const sVi of seg.sentences_vi || []) {
          body += `<p style="line-height:1.68;font-size:14px;margin:0 0 8px;">${escapeHtml(sVi)}</p>`;
        }
      }
    }
    w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(book.title)}</title><style>body{font-family:"Segoe UI",Arial,sans-serif;max-width:760px;margin:24px auto;padding:0 18px;color:#1F242D;}@media print{body{margin:0;}}</style></head><body>${body}<script>window.onload=()=>window.print();<\/script></body></html>`);
    w.document.close();
  }

  function downloadGiftHtml(book) {
    const safeBook = {
      title: book.title,
      author: book.author || "",
      chapters: book.chapters || [],
    };
    const dataJson = JSON.stringify(safeBook).replace(/<\//g, "<\\/");
    const html = `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${escapeHtml(safeBook.title)} — Nghe Sách Di Động</title>
<style>
:root{--bg:#FAF5EC;--surface:#FFF;--soft:#F5EDE0;--text:#1F242D;--muted:#5C6470;--brand:#9A3412;--gold:#D97706;--hl:#FEF08A;--border:#E4DBC9;}
body.night{--bg:#111622;--surface:#1A2131;--soft:#232C40;--text:#EAEFF7;--muted:#A9B4C7;--brand:#F59E0B;--gold:#FBBF24;--hl:#3A2E14;--border:#2D374D;}
*{box-sizing:border-box}body{margin:0;font-family:"Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--text);padding-bottom:96px}
header{position:sticky;top:0;background:var(--surface);border-bottom:1px solid var(--border);padding:12px 16px;display:flex;justify-content:space-between;align-items:center}
h1{font-size:1rem;margin:0;color:var(--brand)}.wrap{max-width:820px;margin:16px auto;padding:0 14px}
.btn{background:var(--soft);color:var(--text);border:1px solid var(--border);padding:7px 12px;border-radius:10px;cursor:pointer;font-weight:600}
.seg{display:block;width:100%;text-align:left;margin-bottom:6px;padding:9px 12px;background:var(--surface);border:1px solid var(--border);border-radius:10px;cursor:pointer;color:var(--text);font-weight:600}
.seg.active{border-color:var(--gold);background:var(--hl)}.card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:18px;margin-top:12px}
.sent{padding:9px 12px;border-radius:10px;margin-bottom:8px;line-height:1.78;font-size:1.12rem;cursor:pointer}.sent.active{background:var(--hl);border:1px solid var(--gold)}
.orig{display:block;font-size:.9rem;color:var(--muted);font-style:italic;margin-bottom:3px}
.dock{position:fixed;left:0;right:0;bottom:0;background:var(--surface);border-top:1px solid var(--border);padding:10px 16px;display:flex;gap:10px;align-items:center;justify-content:center}
</style></head><body>
<header><h1>📖 ${escapeHtml(safeBook.title)}</h1><button class="btn" id="th">🌙 Nền tối</button></header>
<div class="wrap"><div id="toc"></div><div class="card"><h2 id="st" style="margin-top:0;color:var(--brand);font-size:1.1rem"></h2><div id="ct"></div></div></div>
<div class="dock"><button class="btn" id="pp">▶ Nghe (Giọng trình duyệt)</button><button class="btn" id="sp">⏹ Dừng</button></div>
<script>
const B=${dataJson};let cur=null,idx=0,tok=0;const synth=window.speechSynthesis;
document.getElementById('th').onclick=()=>{document.body.classList.toggle('night');document.getElementById('th').textContent=document.body.classList.contains('night')?'☀️ Nền sáng':'🌙 Nền tối';};
function stop(){tok++;if(synth)synth.cancel();document.getElementById('pp').textContent='▶ Nghe (Giọng trình duyệt)';}
function playFrom(i){stop();if(!cur||!synth)return;const my=tok;idx=i;document.getElementById('pp').textContent='⏸ Đang đọc...';
function step(){if(my!==tok||idx>=cur.sentences_vi.length){if(my===tok)stop();return;}
document.querySelectorAll('.sent').forEach((e,k)=>e.classList.toggle('active',k===idx));
const u=new SpeechSynthesisUtterance(cur.sentences_vi[idx]);u.lang='vi-VN';u.onend=()=>{if(my===tok){idx++;step();}};synth.speak(u);}step();}
function show(seg){stop();cur=seg;idx=0;document.getElementById('st').textContent=seg.title||seg.short_label;
document.querySelectorAll('.seg').forEach(b=>b.classList.toggle('active',b.dataset.id===seg.segment_id));
const ct=document.getElementById('ct');ct.innerHTML='';
(seg.sentences_vi||[]).forEach((s,i)=>{const d=document.createElement('div');d.className='sent';d.onclick=()=>playFrom(i);
if(seg.sentences_orig&&seg.sentences_orig[i]){const o=document.createElement('span');o.className='orig';o.textContent=seg.sentences_orig[i];d.appendChild(o);}
const v=document.createElement('span');v.textContent=s;d.appendChild(v);ct.appendChild(d);});}
document.getElementById('pp').onclick=()=>playFrom(idx);document.getElementById('sp').onclick=stop;
const toc=document.getElementById('toc');let first=null;
B.chapters.forEach(c=>{const h=document.createElement('div');h.style.cssText='font-weight:700;margin:12px 0 6px;color:var(--brand)';h.textContent=c.title;toc.appendChild(h);
c.segments.forEach(s=>{if(!first)first=s;const b=document.createElement('button');b.className='seg';b.dataset.id=s.segment_id;b.textContent=s.title||s.short_label;b.onclick=()=>show(s);toc.appendChild(b);});});
if(first)show(first);
<\/script></body></html>`;
    const filename = `Nghe_Sach_Di_Dong_${slugify(book.title)}.html`;
    triggerBlobDownload(new Blob([html], { type: "text/html;charset=utf-8" }), filename);
    return { filename };
  }

  function exportBackupJson() {
    const payload = {
      exported_at: nowIso(),
      books: ensureSeedBooks(),
      progress: getProgressMap(),
      favorites: getFavoritesMap(),
      summaries: getSummariesMap(),
    };
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }),
      `Sao_Luu_Tu_Sach_${stamp}.json`
    );
  }

  // ===== Web Speech API Karaoke Engine =====
  const tts = {
    sessionToken: 0,
    active: false,
    paused: false,
    sentences: [],
    currentIndex: 0,
    volume: 1.0,
    voiceId: "nu_bac",
    rate: 1.0,
    callbacks: {},
    voicesCache: [],

    isSupported() {
      return typeof window !== "undefined" && "speechSynthesis" in window;
    },

    pickVietnameseVoice(voiceId) {
      if (!this.isSupported()) return null;
      const list = window.speechSynthesis.getVoices() || [];
      if (list.length > 0) this.voicesCache = list;
      const viVoices = this.voicesCache.filter((v) => /^vi([-_]|$)/i.test(v.lang || ""));
      if (viVoices.length === 0) return null;
      if (voiceId === "nam_tram") {
        const male = viVoices.find((v) => /nam|minh|male|an\b/i.test(v.name || ""));
        if (male) return male;
      }
      if (voiceId === "nu_nam") {
        const female = viVoices.find((v) => /nu|hoai|my|linh|mai|female/i.test(v.name || ""));
        if (female) return female;
      }
      return viVoices[0];
    },

    voicePitch(voiceId) {
      if (voiceId === "nam_tram") return 0.85;
      if (voiceId === "nu_nam") return 0.96;
      return 1.02;
    },

    getEngineLabel(voiceId) {
      const v = this.pickVietnameseVoice(voiceId);
      return v ? `Giọng trình duyệt (${v.name})` : "Giọng đọc trình duyệt (vi-VN)";
    },

    start(sentences, startIdx, opts, callbacks) {
      if (!this.isSupported()) {
        throw new Error("Trình duyệt này chưa hỗ trợ đọc giọng nói (Web Speech API).");
      }
      this.stop();
      this.sentences = sentences || [];
      if (this.sentences.length === 0) return;
      this.currentIndex = Math.max(0, Math.min(startIdx || 0, this.sentences.length - 1));
      this.voiceId = opts.voiceId || "nu_bac";
      this.rate = Number(opts.speed || 1.0) || 1.0;
      this.volume = 1.0;
      this.callbacks = callbacks || {};
      this.active = true;
      this.paused = false;
      this._speakCurrent(this.sessionToken);
    },

    _speakCurrent(token) {
      if (token !== this.sessionToken || !this.active) return;
      if (this.currentIndex >= this.sentences.length) {
        this.active = false;
        this.paused = false;
        this.callbacks.onEnd?.();
        return;
      }
      const text = this.sentences[this.currentIndex];
      this.callbacks.onSentenceChange?.(this.currentIndex, this.sentences.length);

      const u = new SpeechSynthesisUtterance(text);
      const voice = this.pickVietnameseVoice(this.voiceId);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "vi-VN";
      u.rate = Math.max(0.7, Math.min(1.5, this.rate));
      u.pitch = this.voicePitch(this.voiceId);
      u.volume = Math.max(0.02, Math.min(1, this.volume));

      u.onend = () => {
        if (token !== this.sessionToken || !this.active) return;
        this.currentIndex += 1;
        this._speakCurrent(token);
      };
      u.onerror = () => {
        if (token !== this.sessionToken || !this.active) return;
        this.active = false;
        this.paused = false;
        this.callbacks.onError?.("Không thể phát giọng đọc lúc này trên trình duyệt.");
      };
      window.speechSynthesis.speak(u);
    },

    pause() {
      if (!this.isSupported() || !this.active) return;
      this.paused = true;
      this.active = false;
      this.sessionToken++;
      window.speechSynthesis.cancel();
    },

    stop() {
      this.sessionToken++;
      this.active = false;
      this.paused = false;
      if (this.isSupported()) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    },

    setSpeed(rate) {
      this.rate = Number(rate || 1.0) || 1.0;
    },

    setVoice(voiceId) {
      this.voiceId = voiceId || "nu_bac";
    },

    setVolume(vol) {
      this.volume = Math.max(0.02, Math.min(1, Number(vol || 1)));
    },

    speakSummary(text, opts, onEnd) {
      if (!this.isSupported()) return;
      this.stop();
      const token = this.sessionToken;
      const u = new SpeechSynthesisUtterance(text);
      const voice = this.pickVietnameseVoice(opts?.voiceId || "nu_bac");
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "vi-VN";
      u.rate = Number(opts?.speed || 1.0) || 1.0;
      u.pitch = this.voicePitch(opts?.voiceId || "nu_bac");
      u.onend = () => {
        if (token === this.sessionToken) onEnd?.();
      };
      window.speechSynthesis.speak(u);
    },
  };

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.getVoices();
    if (typeof window.speechSynthesis.onvoiceschanged !== "undefined") {
      window.speechSynthesis.onvoiceschanged = () => {
        tts.voicesCache = window.speechSynthesis.getVoices() || [];
      };
    }
  }

  window.StaticBookBackend = {
    listBooks,
    getBook,
    deleteBook,
    updateProgress,
    addFavorite,
    deleteFavorite,
    generateSummary,
    importTextFiles,
    exportWord,
    exportFavoritesDoc,
    exportPdfPrint,
    downloadGiftHtml,
    exportBackupJson,
    tts,
    getQrUrl(targetUrl) {
      return `https://api.qrserver.com/v1/create-qr-code/?size=230x230&data=${encodeURIComponent(targetUrl)}`;
    },
  };
})();
