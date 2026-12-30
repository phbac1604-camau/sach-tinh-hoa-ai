/* ============================================================================
   Trợ Lý Dịch & Nghe Sách Tinh Hoa AI — Dual-Mode Frontend Controller
   - Local FastAPI mode: /api/* (Edge Neural TTS / gTTS, PDF/DOCX/EPUB, ZIP)
   - Static GitHub Pages mode: window.StaticBookBackend (Web Speech API, localStorage)
   Strict Silent Start • Karaoke Sync • Media Session • Sleep Timer Fade-Out
   ============================================================================ */

(() => {
  "use strict";

  const PREFS_KEY = "tusach_tinh_hoa_prefs_v1";
  const AI_KEYS_STORAGE = "tusach_backup_ai_keys_v1";
  const $ = (id) => document.getElementById(id);

  const staticApi = window.StaticBookBackend;

  const state = {
    staticMode: false,
    books: [],
    currentBook: null,
    currentChapter: null,
    currentSegment: null,
    loadedAudioKey: "",
    timings: [],
    durationSec: 0,
    activeSentenceIdx: 0,
    isPlaying: false,
    isLoadingAudio: false,
    lyricsVisible: window.innerWidth > 768,
    summaryAudioUrl: "",
    summaryTextCurrent: "",
    playingSummary: false,
    lastProgressSavedAt: 0,
    selectedFiles: [],
    addTabMode: "upload",
    activeJobTimer: null,
    sleepTimerId: null,
    sleepEndTimestamp: 0,
    sleepFading: false,
    unfinishedCheckpoint: null,
    prefs: {
      nightMode: false,
      bilingual: false,
      fontSize: "1.28rem",
      voiceId: "nu_bac",
      speed: "1.0",
      playMode: "continuous",
    },
  };

  const mainAudio = $("mainAudio");
  const summaryAudio = $("summaryAudio");
  mainAudio.autoplay = false;
  summaryAudio.autoplay = false;

  // ===== Utilities =====
  function showToast(msg, durationMs = 3400) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = "toast-notification";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, durationMs);
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function openModal(id) {
    $(id)?.classList.remove("hidden");
  }

  function closeModal(id) {
    $(id)?.classList.add("hidden");
  }

  function getBackupKeys() {
    try {
      const raw = localStorage.getItem(AI_KEYS_STORAGE);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) Object.assign(state.prefs, JSON.parse(raw));
    } catch {
      // ignore
    }
    applyPrefs();
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
    } catch {
      // ignore
    }
  }

  function applyPrefs() {
    document.body.classList.toggle("theme-night", !!state.prefs.nightMode);
    $("themeToggleBtn").textContent = state.prefs.nightMode ? "☀️ Nền sáng ấm" : "🌙 Nền tối dịu mắt";
    document.documentElement.style.setProperty("--reader-font-size", state.prefs.fontSize || "1.28rem");
    document.querySelectorAll(".font-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.size === state.prefs.fontSize);
    });
    $("bilingualSwitch").checked = !!state.prefs.bilingual;
    $("voiceSelect").value = state.prefs.voiceId || "nu_bac";
    $("speedSelect").value = state.prefs.speed || "1.0";
    $("playModeSelect").value = state.prefs.playMode || "continuous";
    mainAudio.playbackRate = parseFloat(state.prefs.speed || "1.0") || 1.0;
    if (state.staticMode && staticApi) {
      staticApi.tts.setSpeed(state.prefs.speed);
      staticApi.tts.setVoice(state.prefs.voiceId);
    }
    updateLyricsVisibilityUI();
  }

  function updateLyricsVisibilityUI() {
    const flow = $("sentencesFlowContainer");
    const vinyl = $("vinylDiscStage");
    const btn = $("lyricsToggleBtn");
    if (state.lyricsVisible) {
      flow.classList.remove("hidden");
      vinyl.classList.add("hidden");
      btn.textContent = "💿 Ẩn lời (Chỉ nghe)";
    } else {
      flow.classList.add("hidden");
      vinyl.classList.remove("hidden");
      btn.textContent = "📖 Hiện lời";
    }
  }

  function setStatusBanner(msg) {
    $("playerStateBanner").textContent = msg;
  }

  function isCurrentlyPlaying() {
    if (state.staticMode) return state.isPlaying && staticApi?.tts.active;
    return state.isPlaying && !mainAudio.paused;
  }

  function updatePlayButtonsUI() {
    const playing = isCurrentlyPlaying();
    $("mainPlayBtn").textContent = state.isLoadingAudio
      ? "⏳ Đang tải..."
      : playing
      ? "⏸ Tạm dừng"
      : "▶ Nghe";
    $("mobilePlayBtn").textContent = playing ? "⏸" : "▶ Nghe";
    $("vinylDiscEl").classList.toggle("spinning", playing);
    renderTocPlayingState();
  }

  function renderTocPlayingState() {
    const activeId = state.currentSegment?.segment_id || "";
    const playing = isCurrentlyPlaying();
    document.querySelectorAll(".segment-row").forEach((row) => {
      const isActive = row.dataset.segId === activeId;
      row.classList.toggle("active", isActive);
      row.classList.toggle("playing", isActive && playing);
    });
  }

  function configureModeUI() {
    if (state.staticMode) {
      $("brandSubtitle").textContent =
        "Chế độ Web Trực Tuyến (GitHub Pages) • Giọng đọc trình duyệt & Lưu tự động trong máy của bạn";
      $("voiceEngineBadge").textContent = `🎙️ ${staticApi ? staticApi.tts.getEngineLabel(state.prefs.voiceId) : "Giọng trình duyệt"}`;
      $("uploadSupportHint").textContent =
        "Trên bản web GitHub Pages: hỗ trợ tệp .txt / .md. (Để xử lý PDF/Word/EPUB/OCR ảnh, hãy chạy bản máy tính qua start.bat)";
      $("pickFolderBtn").classList.add("hidden");
      $("tabGdrive").classList.add("hidden");
      $("localSyncFolderSection").classList.add("hidden");
      $("saveSyncFolderBtn").classList.add("hidden");
      $("downloadBackupBtn").textContent = "📦 Tải bản sao lưu toàn bộ (.json)";
      $("qrNoteText").innerHTML =
        "💡 Quét mã bằng camera điện thoại để mở trực tiếp <strong>Tủ Sách Tinh Hoa</strong> ở mọi nơi (không cần chung Wi-Fi).";
      $("openVaultBtn").textContent = "💾 Lưu trữ Trình duyệt";
    } else {
      $("downloadBackupBtn").textContent = "📦 Tải bản sao lưu toàn bộ (.zip)";
    }
  }

  // ===== API Helper (Local mode only) =====
  async function apiJson(url, options = {}) {
    const resp = await fetch(url, options);
    const text = await resp.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { detail: text };
    }
    if (!resp.ok) {
      throw new Error(data.detail || data.message || `Lỗi máy chủ (${resp.status})`);
    }
    return data;
  }

  // ===== Initialization =====
  async function init() {
    loadPrefs();
    bindEvents();

    const host = window.location.hostname || "";
    const forceStatic = host.endsWith(".github.io") || window.location.protocol === "file:";

    if (forceStatic) {
      state.staticMode = true;
      configureModeUI();
      await loadBooksList(true);
      return;
    }

    try {
      const resp = await fetch("/api/system-status");
      const ct = resp.headers.get("content-type") || "";
      if (!resp.ok || !ct.includes("application/json")) {
        throw new Error("No local backend");
      }
      const status = await resp.json();
      state.staticMode = false;
      configureModeUI();
      updateSystemStatusUI(status);
    } catch {
      state.staticMode = true;
      configureModeUI();
    }
    await loadBooksList(true);
  }

  function updateSystemStatusUI(status) {
    const syncText = status.sync_active
      ? `Đã đồng bộ thư mục (${status.sync_folder})`
      : "Đang lưu an toàn 100% tại Kho_Sach_Tinh_Hoa_AI trên máy tính";
    $("brandSubtitle").textContent = `${status.engine_layer || "Lớp 1: Edge Neural TTS"} • ${syncText}`;
    $("syncFolderInput").value = status.sync_folder || "";

    const cps = status.unfinished_checkpoints || [];
    if (cps.length > 0) {
      const cp = cps[0];
      state.unfinishedCheckpoint = cp;
      $("resumeCheckpointText").textContent =
        `📌 Phát hiện cuốn “${cp.title}” đang làm dở (${cp.done_units}/${cp.total_units} chương).`;
      $("resumeCheckpointBanner").classList.remove("hidden");
    } else {
      state.unfinishedCheckpoint = null;
      $("resumeCheckpointBanner").classList.add("hidden");
    }
  }

  async function loadBooksList(autoSelectFirst = false, preferredBookId = "") {
    try {
      if (state.staticMode) {
        state.books = staticApi.listBooks();
      } else {
        const data = await apiJson("/api/books");
        state.books = data.books || [];
      }
      renderBookSelect();

      if (state.books.length === 0) {
        $("emptyHeroBox").classList.remove("hidden");
        $("readerMainContent").classList.add("hidden");
        $("tocContainer").innerHTML = "";
        updateFavCount(0);
        return;
      }

      $("emptyHeroBox").classList.add("hidden");
      $("readerMainContent").classList.remove("hidden");

      const urlBook = new URLSearchParams(window.location.search).get("book") || "";
      const targetId = preferredBookId || urlBook || (autoSelectFirst ? state.books[0].book_id : "");
      if (targetId && state.books.some((b) => b.book_id === targetId)) {
        await selectBook(targetId);
      } else if (autoSelectFirst) {
        await selectBook(state.books[0].book_id);
      }
    } catch (err) {
      showToast(`Không tải được kho sách: ${err.message}`);
    }
  }

  function renderBookSelect() {
    const sel = $("bookSelect");
    const prev = state.currentBook?.book_id || sel.value;
    sel.innerHTML = "";
    if (state.books.length === 0) {
      sel.innerHTML = `<option value="">-- Kho Sách Tinh Hoa (0) --</option>`;
      return;
    }
    const ph = document.createElement("option");
    ph.value = "";
    ph.textContent = `-- Chọn cuốn sách trong Kho Tinh Hoa (${state.books.length}) --`;
    ph.disabled = true;
    sel.appendChild(ph);

    state.books.forEach((b) => {
      const opt = document.createElement("option");
      opt.value = b.book_id;
      opt.textContent = `${b.title} (${b.completed_segments}/${b.total_segments} phần đã nghe)`;
      sel.appendChild(opt);
    });
    if (prev && state.books.some((b) => b.book_id === prev)) {
      sel.value = prev;
    }
  }

  function updateBookOptionProgress() {
    if (!state.currentBook) return;
    const segMap = state.currentBook.progress?.segments || {};
    const doneCount = Object.values(segMap).filter((v) => v && v.status === "done").length;
    const total = (state.currentBook.chapters || []).reduce((acc, ch) => acc + (ch.segments || []).length, 0);
    const meta = state.books.find((b) => b.book_id === state.currentBook.book_id);
    if (meta) {
      meta.completed_segments = doneCount;
      meta.total_segments = total;
    }
    renderBookSelect();
    $("bookSelect").value = state.currentBook.book_id;
  }

  async function selectBook(bookId) {
    stopPlayback(false);
    try {
      const book = state.staticMode
        ? staticApi.getBook(bookId)
        : (await apiJson(`/api/books/${encodeURIComponent(bookId)}`)).book;
      if (!book) throw new Error("Không tìm thấy cuốn sách.");

      state.currentBook = book;
      $("bookSelect").value = bookId;
      $("oneMinuteSummaryBox").classList.add("hidden");
      $("tocSearchInput").value = "";
      updateFavCount((book.favorites || []).length);
      renderToc("");

      const lastSegId = book.progress?.last_segment_id || "";
      let foundCh = null;
      let foundSeg = null;
      for (const ch of book.chapters || []) {
        for (const seg of ch.segments || []) {
          if (seg.segment_id === lastSegId) {
            foundCh = ch;
            foundSeg = seg;
            break;
          }
        }
        if (foundSeg) break;
      }
      if (!foundSeg && book.chapters?.[0]?.segments?.[0]) {
        foundCh = book.chapters[0];
        foundSeg = foundCh.segments[0];
      }
      if (foundCh && foundSeg) selectSegment(foundCh, foundSeg, false);
      setStatusBanner("🔇 Đang ở chế độ Im Lặng — Chỉ cất tiếng khi bạn chủ động bấm nút Nghe.");
    } catch (err) {
      showToast(`Lỗi mở sách: ${err.message}`);
    }
  }

  function updateFavCount(count) {
    $("openFavoritesBtn").textContent = `💛 Sổ Tay Tâm Đắc (${count})`;
  }

  // ===== TOC Rendering & Search =====
  function renderToc(query) {
    const container = $("tocContainer");
    container.innerHTML = "";
    if (!state.currentBook) return;
    const q = (query || "").trim().toLowerCase();
    const segProgress = state.currentBook.progress?.segments || {};

    let matchCount = 0;
    for (const ch of state.currentBook.chapters || []) {
      const chMatches = !q || (ch.title || "").toLowerCase().includes(q);
      const visibleSegs = (ch.segments || []).filter((seg) => {
        if (chMatches) return true;
        if ((seg.title || "").toLowerCase().includes(q) || (seg.short_label || "").toLowerCase().includes(q)) return true;
        if ((seg.sentences_vi || []).some((s) => s.toLowerCase().includes(q))) return true;
        if ((seg.sentences_orig || []).some((s) => s.toLowerCase().includes(q))) return true;
        return false;
      });
      if (visibleSegs.length === 0) continue;

      const group = document.createElement("div");
      group.className = "chapter-group";

      const heading = document.createElement("div");
      heading.className = "chapter-heading";
      heading.textContent = ch.title;
      group.appendChild(heading);

      visibleSegs.forEach((seg, idx) => {
        matchCount++;
        const p = segProgress[seg.segment_id] || {};
        const st = p.status || "unheard";
        const statusLabel = st === "done" ? "Đã nghe xong" : st === "in_progress" ? "Đang nghe dở" : "Chưa nghe";

        const row = document.createElement("div");
        row.className = "segment-row";
        row.dataset.segId = seg.segment_id;

        const playBtn = document.createElement("button");
        playBtn.className = "seg-quick-play";
        playBtn.type = "button";
        playBtn.textContent = "▶";
        playBtn.title = "Nghe phần này";
        playBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          selectSegment(ch, seg, true);
        });

        const info = document.createElement("div");
        info.className = "seg-info";
        info.textContent = `${idx + 1}. ${seg.short_label || seg.title} (~${seg.est_minutes || 2}p)`;

        const eq = document.createElement("div");
        eq.className = "eq-bars";
        eq.innerHTML = "<span></span><span></span><span></span>";

        const pill = document.createElement("span");
        pill.className = `status-pill status-${st}`;
        pill.textContent = statusLabel;

        row.appendChild(playBtn);
        row.appendChild(info);
        row.appendChild(eq);
        row.appendChild(pill);
        row.addEventListener("click", () => selectSegment(ch, seg, false));
        group.appendChild(row);
      });

      container.appendChild(group);
    }

    if (matchCount === 0) {
      container.innerHTML = `<div style="text-align:center;color:var(--text-muted);font-size:0.86rem;padding:20px;">Không tìm thấy đoạn nào khớp với “${query}”.</div>`;
    }
    renderTocPlayingState();
  }

  // ===== Reader & Segment Selection =====
  function selectSegment(chapter, segment, autoStartPlay = false) {
    if (state.currentBook && state.currentSegment && state.currentSegment.segment_id !== segment.segment_id) {
      if (!state.staticMode && mainAudio.currentTime > 1 && state.loadedAudioKey.includes(state.currentSegment.segment_id)) {
        persistProgress(state.currentSegment.segment_id, mainAudio.currentTime, null, state.durationSec);
      }
    }

    stopSummaryAudio();
    if (state.staticMode) {
      staticApi.tts.stop();
    } else {
      mainAudio.pause();
    }
    state.isPlaying = false;
    state.currentChapter = chapter;
    state.currentSegment = segment;
    state.activeSentenceIdx = state.staticMode ? Math.min(Math.floor(getSavedPosition(segment.segment_id)), Math.max(0, (segment.sentences_vi || []).length - 1)) : 0;

    if (!state.staticMode) {
      const desiredKey = `${state.currentBook.book_id}:${segment.segment_id}:${state.prefs.voiceId}`;
      if (state.loadedAudioKey !== desiredKey) {
        state.timings = [];
        state.durationSec = 0;
        state.loadedAudioKey = "";
        $("timelineRange").value = "0";
        const savedPos = getSavedPosition(segment.segment_id);
        $("timeCounterLabel").textContent = `${formatTime(savedPos)} / 00:00`;
      }
    } else {
      const total = Math.max(1, (segment.sentences_vi || []).length);
      $("timelineRange").max = String(Math.max(0, total - 1));
      $("timelineRange").value = String(state.activeSentenceIdx);
      $("timeCounterLabel").textContent = `Câu ${state.activeSentenceIdx + 1} / ${total}`;
    }

    $("currentSegmentTitle").textContent = segment.title || `${chapter.title} — ${segment.short_label}`;
    const sCount = (segment.sentences_vi || []).length;
    $("currentSegmentMeta").textContent =
      `${state.currentBook.title} • ${sCount} câu văn tinh hoa • Bấm vào bất kỳ câu nào để nghe từ câu đó`;
    $("nowPlayingLabel").textContent = segment.title || segment.short_label;

    renderSentences();
    renderTocPlayingState();
    updatePlayButtonsUI();
    updateMediaSession();

    const savedPos = getSavedPosition(segment.segment_id);
    if (!state.staticMode && savedPos > 5 && !autoStartPlay) {
      setStatusBanner(`📌 Đã lưu vị trí nghe dở tại ${formatTime(savedPos)} — bấm Nghe sẽ tự lùi lại 5 giây cho liền mạch.`);
    } else if (!autoStartPlay) {
      setStatusBanner("🔇 Đang ở chế độ Im Lặng — Chỉ cất tiếng khi bạn chủ động bấm nút Nghe.");
    }

    if (autoStartPlay) {
      startPlaybackFrom(state.staticMode ? state.activeSentenceIdx : null);
    }
  }

  function getSavedPosition(segmentId) {
    const info = state.currentBook?.progress?.segments?.[segmentId];
    return info ? Number(info.position_sec || 0) : 0;
  }

  function renderSentences() {
    const container = $("sentencesFlowContainer");
    container.innerHTML = "";
    const seg = state.currentSegment;
    if (!seg) return;
    const viList = seg.sentences_vi || [];
    const origList = seg.sentences_orig || [];
    const showBi = !!state.prefs.bilingual;

    viList.forEach((sVi, idx) => {
      const card = document.createElement("div");
      card.className = "sentence-card";
      card.dataset.idx = String(idx);
      if (idx === state.activeSentenceIdx) card.classList.add("karaoke-active");

      if (showBi && origList[idx]) {
        const origEl = document.createElement("span");
        origEl.className = "sentence-orig";
        origEl.textContent = origList[idx];
        card.appendChild(origEl);
      }

      const viEl = document.createElement("span");
      viEl.className = "sentence-vi";
      viEl.textContent = sVi;
      card.appendChild(viEl);

      card.addEventListener("click", () => {
        highlightSentence(idx, false);
        startPlaybackFrom(idx);
      });
      container.appendChild(card);
    });

    $("vinylCaption").textContent = viList[state.activeSentenceIdx] || "Bấm nút Nghe để thưởng thức cuốn sách bằng tai.";
  }

  function highlightSentence(idx, autoScroll = true) {
    state.activeSentenceIdx = idx;
    const cards = $("sentencesFlowContainer").querySelectorAll(".sentence-card");
    cards.forEach((c) => {
      const isMatch = Number(c.dataset.idx) === idx;
      c.classList.toggle("karaoke-active", isMatch);
      if (isMatch && autoScroll && state.lyricsVisible) {
        const rect = c.getBoundingClientRect();
        if (rect.top < 110 || rect.bottom > window.innerHeight - 150) {
          c.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    });
    const text = state.currentSegment?.sentences_vi?.[idx];
    if (text) $("vinylCaption").textContent = text;
  }

  // ===== Audio Synthesis & Playback =====
  async function ensureSegmentAudioLoaded(forceVoiceReload = false) {
    if (state.staticMode) return true;
    if (!state.currentBook || !state.currentSegment) return false;
    const voiceId = state.prefs.voiceId || "nu_bac";
    const key = `${state.currentBook.book_id}:${state.currentSegment.segment_id}:${voiceId}`;
    if (!forceVoiceReload && state.loadedAudioKey === key && mainAudio.src) return true;

    state.isLoadingAudio = true;
    updatePlayButtonsUI();
    setStatusBanner("⏳ Đang chuẩn bị giọng đọc tiếng Việt mượt mà...");

    try {
      const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/segment-audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segment_id: state.currentSegment.segment_id,
          voice_id: voiceId,
        }),
      });
      state.loadedAudioKey = key;
      state.timings = res.timings || [];
      state.durationSec = Number(res.duration_sec || 0);
      mainAudio.src = res.audio_url;
      mainAudio.playbackRate = parseFloat(state.prefs.speed || "1.0") || 1.0;
      mainAudio.volume = 1.0;
      $("voiceEngineBadge").textContent = `🎙️ ${res.voice_engine || "Giọng chuẩn Tiếng Việt"}`;
      $("timelineRange").max = String(Math.max(1, state.durationSec));
      return true;
    } catch (err) {
      showToast(`Lỗi tạo giọng đọc: ${err.message}`, 4500);
      setStatusBanner(`⚠️ Không tạo được giọng đọc: ${err.message}`);
      return false;
    } finally {
      state.isLoadingAudio = false;
      updatePlayButtonsUI();
    }
  }

  async function startPlaybackFrom(sentenceIdx = null) {
    stopSummaryAudio();

    if (state.staticMode) {
      if (!state.currentSegment) return;
      const sents = state.currentSegment.sentences_vi || [];
      const idx = sentenceIdx !== null ? sentenceIdx : state.activeSentenceIdx || 0;
      try {
        state.isPlaying = true;
        $("voiceEngineBadge").textContent = `🎙️ ${staticApi.tts.getEngineLabel(state.prefs.voiceId)}`;
        staticApi.tts.start(
          sents,
          idx,
          { voiceId: state.prefs.voiceId, speed: state.prefs.speed },
          {
            onSentenceChange: (curIdx, total) => {
              highlightSentence(curIdx, true);
              $("timelineRange").max = String(Math.max(0, total - 1));
              $("timelineRange").value = String(curIdx);
              $("timeCounterLabel").textContent = `Câu ${curIdx + 1} / ${total}`;
              persistProgress(state.currentSegment.segment_id, curIdx, "in_progress", total);
            },
            onEnd: async () => {
              state.isPlaying = false;
              updatePlayButtonsUI();
              await persistProgress(state.currentSegment.segment_id, sents.length, "done", sents.length);
              if (state.prefs.playMode === "continuous") {
                const next = getAdjacentSegment(1);
                if (next) {
                  showToast(`⏭️ Tự động chuyển sang: ${next.seg.title || next.seg.short_label}`);
                  selectSegment(next.ch, next.seg, true);
                  return;
                }
              }
              setStatusBanner("✅ Đã nghe xong phần này!");
            },
            onError: (msg) => {
              state.isPlaying = false;
              updatePlayButtonsUI();
              showToast(msg);
            },
          }
        );
        setStatusBanner("🎧 Đang phát bằng giọng đọc trình duyệt — Chạm vào bất kỳ câu nào để chuyển nhanh.");
        updatePlayButtonsUI();
        updateMediaSession();
      } catch (err) {
        state.isPlaying = false;
        updatePlayButtonsUI();
        showToast(err.message);
      }
      return;
    }

    const wasLoaded = state.loadedAudioKey === `${state.currentBook?.book_id}:${state.currentSegment?.segment_id}:${state.prefs.voiceId}`;
    const ok = await ensureSegmentAudioLoaded(false);
    if (!ok) return;

    let seekTo = null;
    if (sentenceIdx !== null && state.timings[sentenceIdx]) {
      seekTo = Math.max(0, state.timings[sentenceIdx].start);
    } else if (!wasLoaded) {
      const savedPos = getSavedPosition(state.currentSegment.segment_id);
      const st = state.currentBook?.progress?.segments?.[state.currentSegment.segment_id]?.status;
      if (st !== "done" && savedPos > 5 && savedPos < (state.durationSec || 99999) - 2) {
        seekTo = Math.max(0, savedPos - 5);
        showToast(`↩️ Đã tự lùi lại 5 giây (từ ${formatTime(seekTo)}) để bạn dễ nhớ mạch đọc.`);
      }
    }

    const doPlay = async () => {
      try {
        if (seekTo !== null && Number.isFinite(seekTo)) mainAudio.currentTime = seekTo;
        mainAudio.volume = 1.0;
        await mainAudio.play();
        state.isPlaying = true;
        setStatusBanner("🎧 Đang phát giọng đọc tiếng Việt — Chạm vào bất kỳ câu nào để chuyển nhanh.");
        updatePlayButtonsUI();
        updateMediaSession();
      } catch (err) {
        showToast(`Trình duyệt chưa cho phép phát tự động: ${err.message}`);
        state.isPlaying = false;
        updatePlayButtonsUI();
      }
    };

    if (mainAudio.readyState >= 1) {
      await doPlay();
    } else {
      mainAudio.addEventListener("loadedmetadata", () => doPlay(), { once: true });
      mainAudio.load();
    }
  }

  function pausePlayback() {
    if (state.staticMode) {
      staticApi.tts.pause();
      state.isPlaying = false;
      updatePlayButtonsUI();
      if (state.currentSegment) {
        setStatusBanner(`⏸ Đã tạm dừng ở câu ${state.activeSentenceIdx + 1} và lưu vị trí nghe.`);
        persistProgress(state.currentSegment.segment_id, state.activeSentenceIdx, "in_progress", (state.currentSegment.sentences_vi || []).length);
      }
      return;
    }
    mainAudio.pause();
    state.isPlaying = false;
    updatePlayButtonsUI();
    if (state.currentSegment) {
      const pos = mainAudio.currentTime || 0;
      setStatusBanner(`⏸ Đã tạm dừng tại ${formatTime(pos)} và lưu vị trí nghe.`);
      persistProgress(state.currentSegment.segment_id, pos, "in_progress", state.durationSec);
    }
  }

  function stopPlayback(showBanner = true) {
    if (state.staticMode) {
      staticApi.tts.stop();
      state.isPlaying = false;
      state.sleepFading = false;
      updatePlayButtonsUI();
      if (showBanner && state.currentSegment) {
        setStatusBanner(`🔇 Đã dừng ngay lập tức và lưu vị trí tại câu ${state.activeSentenceIdx + 1}.`);
        persistProgress(state.currentSegment.segment_id, state.activeSentenceIdx, state.activeSentenceIdx > 0 ? "in_progress" : null, (state.currentSegment.sentences_vi || []).length);
      }
      return;
    }
    const pos = mainAudio.currentTime || 0;
    mainAudio.pause();
    state.isPlaying = false;
    state.sleepFading = false;
    mainAudio.volume = 1.0;
    updatePlayButtonsUI();
    if (showBanner && state.currentSegment) {
      setStatusBanner(`🔇 Đã dừng ngay lập tức và lưu vị trí tại ${formatTime(pos)}.`);
      persistProgress(state.currentSegment.segment_id, pos, pos > 1 ? "in_progress" : null, state.durationSec);
    }
  }

  function stopSummaryAudio() {
    if (!summaryAudio.paused) summaryAudio.pause();
    if (state.staticMode && state.playingSummary) staticApi.tts.stop();
    state.playingSummary = false;
    $("playSummaryBtn").textContent = "▶ Nghe bản tóm tắt";
  }

  function getAdjacentSegment(direction) {
    if (!state.currentBook || !state.currentSegment) return null;
    const flat = [];
    for (const ch of state.currentBook.chapters || []) {
      for (const seg of ch.segments || []) flat.push({ ch, seg });
    }
    const idx = flat.findIndex((item) => item.seg.segment_id === state.currentSegment.segment_id);
    return idx === -1 ? null : flat[idx + direction] || null;
  }

  async function persistProgress(segmentId, positionSec, status, durationSec) {
    if (!state.currentBook || !segmentId) return;
    if (state.staticMode) {
      state.currentBook.progress = staticApi.updateProgress(
        state.currentBook.book_id,
        segmentId,
        positionSec,
        status,
        durationSec
      );
      state.lastProgressSavedAt = Date.now();
      updateBookOptionProgress();
      renderToc($("tocSearchInput").value);
      return;
    }
    try {
      const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/progress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segment_id: segmentId,
          position_sec: positionSec,
          duration_sec: durationSec || null,
          status: status || null,
        }),
      });
      state.currentBook.progress = res.progress;
      state.lastProgressSavedAt = Date.now();
      updateBookOptionProgress();
      renderToc($("tocSearchInput").value);
    } catch {
      // silent retry
    }
  }

  // Audio events (Local mode)
  mainAudio.addEventListener("timeupdate", () => {
    if (state.staticMode) return;
    const t = mainAudio.currentTime || 0;
    const dur = Number.isFinite(mainAudio.duration) && mainAudio.duration > 0 ? mainAudio.duration : state.durationSec;
    if (dur > 0) {
      $("timelineRange").max = String(dur);
      $("timelineRange").value = String(Math.min(t, dur));
      $("timeCounterLabel").textContent = `${formatTime(t)} / ${formatTime(dur)}`;
    }
    if (state.timings.length > 0) {
      let matchIdx = state.activeSentenceIdx;
      for (let i = 0; i < state.timings.length; i++) {
        const tm = state.timings[i];
        if (t >= tm.start && t <= tm.end + 0.15) {
          matchIdx = tm.index;
          break;
        }
      }
      if (matchIdx !== state.activeSentenceIdx) highlightSentence(matchIdx, true);
    }
    if (state.isPlaying && state.currentSegment && Date.now() - state.lastProgressSavedAt > 5000) {
      persistProgress(state.currentSegment.segment_id, t, "in_progress", dur);
    }
  });

  mainAudio.addEventListener("ended", async () => {
    if (state.staticMode) return;
    state.isPlaying = false;
    updatePlayButtonsUI();
    if (!state.currentSegment) return;
    await persistProgress(state.currentSegment.segment_id, state.durationSec, "done", state.durationSec);
    if (state.prefs.playMode === "continuous") {
      const next = getAdjacentSegment(1);
      if (next) {
        showToast(`⏭️ Tự động chuyển sang: ${next.seg.title || next.seg.short_label}`);
        selectSegment(next.ch, next.seg, true);
        return;
      }
    }
    setStatusBanner("✅ Đã nghe xong phần này!");
  });

  // ===== Media Session API =====
  function updateMediaSession() {
    if (!("mediaSession" in navigator) || !state.currentBook || !state.currentSegment) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: state.currentSegment.title || state.currentSegment.short_label,
        artist: state.currentBook.author || "Sách Tinh Hoa AI",
        album: state.currentBook.title,
      });
      navigator.mediaSession.setActionHandler("play", () => startPlaybackFrom(null));
      navigator.mediaSession.setActionHandler("pause", () => pausePlayback());
      navigator.mediaSession.setActionHandler("seekbackward", () => $("rewind15Btn").click());
      navigator.mediaSession.setActionHandler("seekforward", () => $("forward15Btn").click());
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        const prev = getAdjacentSegment(-1);
        if (prev) selectSegment(prev.ch, prev.seg, true);
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        const next = getAdjacentSegment(1);
        if (next) selectSegment(next.ch, next.seg, true);
      });
    } catch {
      // ignore
    }
  }

  // ===== Sleep Timer =====
  function startSleepTimerUntil(endTimestamp, label) {
    clearSleepTimer(false);
    state.sleepEndTimestamp = endTimestamp;
    state.sleepFading = false;
    $("sleepTimerBtn").classList.add("sleep-active-badge");
    $("cancelSleepBtn").classList.remove("hidden");

    const tick = () => {
      const remainingMs = state.sleepEndTimestamp - Date.now();
      if (remainingMs <= 0) {
        clearSleepTimer(false);
        stopPlayback(true);
        showToast("😴 Đã đến giờ hẹn ngủ — Tủ sách đã tắt êm dịu và lưu vị trí nghe.");
        return;
      }
      const remSec = Math.ceil(remainingMs / 1000);
      $("sleepTimerBtn").textContent = `😴 Tắt sau ${formatTime(remSec)}`;
      if (remainingMs <= 10_000) {
        state.sleepFading = true;
        const ratio = Math.max(0.02, remainingMs / 10_000);
        if (state.staticMode) staticApi.tts.setVolume(ratio);
        else if (!mainAudio.paused) mainAudio.volume = ratio;
      }
    };
    tick();
    state.sleepTimerId = setInterval(tick, 400);
    showToast(`😴 Đã bật hẹn giờ tắt ngủ (${label}).`);
    closeModal("sleepModal");
  }

  function clearSleepTimer(showMsg = true) {
    if (state.sleepTimerId) {
      clearInterval(state.sleepTimerId);
      state.sleepTimerId = null;
    }
    state.sleepEndTimestamp = 0;
    state.sleepFading = false;
    mainAudio.volume = 1.0;
    if (state.staticMode) staticApi.tts.setVolume(1.0);
    $("sleepTimerBtn").textContent = "😴 Hẹn giờ tắt ngủ";
    $("sleepTimerBtn").classList.remove("sleep-active-badge");
    $("cancelSleepBtn").classList.add("hidden");
    if (showMsg) showToast("Đã tắt hẹn giờ ngủ.");
  }

  // ===== 1-Minute Summary =====
  async function handleGenerateSummary() {
    if (!state.currentBook || !state.currentChapter) return;
    $("summaryBtn").disabled = true;
    $("summaryBtn").textContent = "⏳ Đang tóm tắt...";
    try {
      if (state.staticMode) {
        const res = await staticApi.generateSummary(state.currentBook, state.currentChapter, getBackupKeys());
        state.summaryTextCurrent = res.summary_text;
        state.summaryAudioUrl = "";
        $("summaryCalloutTitle").textContent = `✨ Tinh túy 1 phút (${res.chapter_title}) • ${res.engine}`;
        $("summaryCalloutText").textContent = res.summary_text;
        $("playSummaryBtn").classList.toggle("hidden", !staticApi.tts.isSupported());
        $("oneMinuteSummaryBox").classList.remove("hidden");
        showToast("✨ Đã sẵn sàng bản tóm tắt tinh túy 1 phút!");
      } else {
        const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/summary-1min`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chapter_id: state.currentChapter.chapter_id,
            voice_id: state.prefs.voiceId,
            custom_keys: getBackupKeys(),
          }),
        });
        state.summaryTextCurrent = res.summary_text;
        state.summaryAudioUrl = res.audio_url || "";
        $("summaryCalloutTitle").textContent = `✨ Tinh túy 1 phút (${res.chapter_title}) • ${res.engine}`;
        $("summaryCalloutText").textContent = res.summary_text;
        $("playSummaryBtn").classList.toggle("hidden", !state.summaryAudioUrl);
        $("oneMinuteSummaryBox").classList.remove("hidden");
        showToast("✨ Đã sẵn sàng bản tóm tắt tinh túy 1 phút!");
      }
    } catch (err) {
      showToast(`Lỗi tạo tóm tắt: ${err.message}`);
    } finally {
      $("summaryBtn").disabled = false;
      $("summaryBtn").textContent = "✨ Nghe tóm tắt 1 phút";
    }
  }

  // ===== Favorites =====
  async function handleSaveFavorite() {
    if (!state.currentBook || !state.currentSegment) return;
    const idx = state.activeSentenceIdx || 0;
    const textVi = state.currentSegment.sentences_vi?.[idx] || "";
    const textOrig = state.currentSegment.sentences_orig?.[idx] || "";
    if (!textVi) return;
    try {
      const payload = {
        chapter_id: state.currentChapter?.chapter_id || "",
        chapter_title: state.currentChapter?.title || "",
        segment_id: state.currentSegment.segment_id,
        segment_title: state.currentSegment.title || state.currentSegment.short_label,
        sentence_index: idx,
        text_vi: textVi,
        text_orig: textOrig,
      };
      if (state.staticMode) {
        const favs = staticApi.addFavorite(state.currentBook.book_id, payload);
        state.currentBook.favorites = favs;
        updateFavCount(favs.length);
      } else {
        const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/favorites`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        state.currentBook.favorites = res.favorites;
        updateFavCount(res.count);
      }
      showToast("💛 Đã lưu câu tâm đắc vào Sổ Tay!");
    } catch (err) {
      showToast(`Lỗi lưu câu tâm đắc: ${err.message}`);
    }
  }

  function renderFavoritesModal() {
    const container = $("favoritesListContainer");
    const favs = state.currentBook?.favorites || [];
    container.innerHTML = "";
    if (favs.length === 0) {
      container.innerHTML = `<div class="fav-empty">Chưa có câu tâm đắc nào. Khi đang nghe câu nào chạm đến trái tim, bạn chỉ cần chạm nút “💛 Lưu câu tâm đắc” nhé!</div>`;
      return;
    }
    favs.forEach((fav) => {
      const item = document.createElement("div");
      item.className = "fav-item";

      const meta = document.createElement("div");
      meta.className = "fav-item-meta";
      meta.innerHTML = `<span>${fav.segment_title || fav.chapter_title || "Trích dẫn"}</span>`;
      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "6px";

      const jumpBtn = document.createElement("button");
      jumpBtn.className = "btn btn-sm";
      jumpBtn.type = "button";
      jumpBtn.textContent = "↗ Đến câu";
      jumpBtn.addEventListener("click", () => {
        for (const ch of state.currentBook.chapters || []) {
          const seg = (ch.segments || []).find((s) => s.segment_id === fav.segment_id);
          if (seg) {
            closeModal("favoritesModal");
            selectSegment(ch, seg, false);
            highlightSentence(fav.sentence_index || 0, true);
            break;
          }
        }
      });

      const delBtn = document.createElement("button");
      delBtn.className = "btn btn-sm btn-danger";
      delBtn.type = "button";
      delBtn.textContent = "Xóa";
      delBtn.addEventListener("click", async () => {
        try {
          if (state.staticMode) {
            const list = staticApi.deleteFavorite(state.currentBook.book_id, fav.fav_id);
            state.currentBook.favorites = list;
            updateFavCount(list.length);
          } else {
            const res = await apiJson(
              `/api/books/${encodeURIComponent(state.currentBook.book_id)}/favorites/${encodeURIComponent(fav.fav_id)}`,
              { method: "DELETE" }
            );
            state.currentBook.favorites = res.favorites;
            updateFavCount(res.count);
          }
          renderFavoritesModal();
        } catch (err) {
          showToast(`Lỗi xóa: ${err.message}`);
        }
      });

      actions.appendChild(jumpBtn);
      actions.appendChild(delBtn);
      meta.appendChild(actions);
      item.appendChild(meta);

      if (fav.text_orig) {
        const o = document.createElement("div");
        o.className = "fav-item-orig";
        o.textContent = fav.text_orig;
        item.appendChild(o);
      }

      const v = document.createElement("div");
      v.className = "fav-item-vi";
      v.textContent = `“${fav.text_vi}”`;
      item.appendChild(v);
      container.appendChild(item);
    });
  }

  // ===== Upload & Job Polling =====
  function updateSelectedFilesLabel() {
    if (state.selectedFiles.length === 0) {
      $("selectedFilesLabel").textContent = "Chưa chọn tệp nào";
    } else if (state.selectedFiles.length === 1) {
      $("selectedFilesLabel").textContent = `Đã chọn: ${state.selectedFiles[0].name}`;
    } else {
      $("selectedFilesLabel").textContent = `Đã chọn ${state.selectedFiles.length} tệp ảnh trang sách`;
    }
  }

  function pollJob(jobId) {
    if (state.activeJobTimer) clearInterval(state.activeJobTimer);
    $("processingProgressBox").classList.remove("hidden");
    $("startProcessBookBtn").disabled = true;

    state.activeJobTimer = setInterval(async () => {
      try {
        const res = await apiJson(`/api/jobs/${encodeURIComponent(jobId)}`);
        const job = res.job;
        $("processingMsg").textContent = job.message || "Đang xử lý...";
        $("processingPct").textContent = `${job.progress_pct || 0}%`;
        $("processingFill").style.width = `${job.progress_pct || 0}%`;

        if (job.status === "completed") {
          clearInterval(state.activeJobTimer);
          state.activeJobTimer = null;
          $("startProcessBookBtn").disabled = false;
          showToast(job.message || "Hoàn tất thêm sách mới!");
          state.selectedFiles = [];
          updateSelectedFilesLabel();
          $("newBookTitleInput").value = "";
          $("gdriveUrlInput").value = "";
          const status = await apiJson("/api/system-status");
          updateSystemStatusUI(status);
          await loadBooksList(false, job.book_id);
          setTimeout(() => closeModal("addBookModal"), 600);
        } else if (job.status === "failed") {
          clearInterval(state.activeJobTimer);
          state.activeJobTimer = null;
          $("startProcessBookBtn").disabled = false;
          showToast(`Lỗi xử lý sách: ${job.message}`, 5500);
        }
      } catch (err) {
        clearInterval(state.activeJobTimer);
        state.activeJobTimer = null;
        $("startProcessBookBtn").disabled = false;
        showToast(`Mất kết nối theo dõi tiến trình: ${err.message}`);
      }
    }, 900);
  }

  // ===== Event Bindings =====
  function bindEvents() {
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    $("openAddBookBtn").addEventListener("click", () => openModal("addBookModal"));
    $("emptyAddBtn").addEventListener("click", () => openModal("addBookModal"));

    $("openQrBtn").addEventListener("click", async () => {
      try {
        if (state.staticMode) {
          const base = `${window.location.origin}${window.location.pathname}`;
          const target = state.currentBook ? `${base}?book=${encodeURIComponent(state.currentBook.book_id)}` : base;
          $("qrImage").src = staticApi.getQrUrl(target);
          $("qrLinkText").textContent = target;
          $("qrLinkText").href = target;
          openModal("qrModal");
        } else {
          const q = state.currentBook ? `?book_id=${encodeURIComponent(state.currentBook.book_id)}` : "";
          const res = await apiJson(`/api/mobile-qr${q}`);
          $("qrImage").src = res.qr_data_url;
          $("qrLinkText").textContent = res.url;
          $("qrLinkText").href = res.url;
          openModal("qrModal");
        }
      } catch (err) {
        showToast(`Lỗi tạo mã QR: ${err.message}`);
      }
    });

    $("copyQrLinkBtn").addEventListener("click", async () => {
      const url = $("qrLinkText").textContent;
      try {
        await navigator.clipboard.writeText(url);
        showToast("📋 Đã sao chép đường dẫn!");
      } catch {
        showToast(url);
      }
    });

    $("giftPackageBtn").addEventListener("click", async () => {
      if (!state.currentBook) {
        showToast("Vui lòng chọn một cuốn sách trước.");
        return;
      }
      if (state.staticMode) {
        const res = staticApi.downloadGiftHtml(state.currentBook);
        $("giftModalBody").innerHTML =
          `Đã tạo và tải xuống tệp <strong>${res.filename}</strong>.<br/><br/>` +
          `Bạn bè có thể mở trực tiếp bằng bất kỳ trình duyệt nào (điện thoại hoặc máy tính), không cần cài đặt hay kết nối máy chủ.<br/><br/>` +
          `✅ Đã loại bỏ 100% API Key và thông tin cá nhân.`;
        $("giftDownloadLink").classList.add("hidden");
        openModal("giftModal");
        return;
      }
      $("giftDownloadLink").classList.remove("hidden");
      showToast("🎁 Đang đóng gói sách di động & làm sạch 100% thông tin cá nhân...");
      try {
        const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/gift-package`, {
          method: "POST",
        });
        const kb = Math.round((res.size_bytes || 0) / 1024);
        $("giftModalBody").innerHTML =
          `Đã tạo thành công tệp quà tặng <strong>${res.filename}</strong> (${kb} KB).<br/><br/>` +
          `Bao gồm: <strong>Nghe_Sach_Di_Dong.html</strong>, bản <strong>Word (.docx)</strong>, bản <strong>PDF</strong>` +
          (res.audio_count > 0 ? ` và <strong>${res.audio_count} tệp MP3</strong> đã tải sẵn.` : `.`) +
          `<br/><br/>✅ Đã loại bỏ 100% API Key, đường dẫn cá nhân và tiến độ riêng.`;
        $("giftDownloadLink").href = res.download_url;
        openModal("giftModal");
      } catch (err) {
        showToast(`Lỗi đóng gói: ${err.message}`);
      }
    });

    $("openVaultBtn").addEventListener("click", async () => {
      if (state.staticMode) {
        showToast("💾 Dữ liệu sách, tiến độ và Sổ Tay đang được lưu an toàn trong localStorage của trình duyệt này.");
        return;
      }
      try {
        const res = await apiJson("/api/open-vault-folder", { method: "POST" });
        showToast(res.ok ? `📂 Đã mở thư mục: ${res.path}` : `Thư mục lưu sách: ${res.path}`);
      } catch (err) {
        showToast(`Không mở được thư mục: ${err.message}`);
      }
    });

    $("openSyncBtn").addEventListener("click", () => openModal("syncModal"));
    $("downloadBackupBtn").addEventListener("click", () => {
      if (state.staticMode) {
        staticApi.exportBackupJson();
        showToast("📦 Đã tải xuống bản sao lưu tủ sách (.json).");
      } else {
        window.location.href = "/api/backup-all";
      }
    });

    $("saveSyncFolderBtn").addEventListener("click", async () => {
      const folder = $("syncFolderInput").value.trim();
      try {
        await apiJson("/api/sync/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sync_folder: folder }),
        });
        const status = await apiJson("/api/system-status");
        updateSystemStatusUI(status);
        showToast(folder ? "☁️ Đã bật tự động sao chép đồng bộ!" : "Đã tắt đồng bộ thư mục ngoài.");
        closeModal("syncModal");
      } catch (err) {
        showToast(err.message);
      }
    });

    $("openAiKeysBtn").addEventListener("click", () => {
      const keys = getBackupKeys();
      $("keyGemini").value = keys.gemini_key || "";
      $("keyDeepseek").value = keys.deepseek_key || "";
      $("keyOpenai").value = keys.openai_key || "";
      $("keyCustomEndpoint").value = keys.custom_endpoint || "";
      $("keyCustomToken").value = keys.custom_key || "";
      openModal("aiKeysModal");
    });

    $("saveAiKeysBtn").addEventListener("click", () => {
      const payload = {
        gemini_key: $("keyGemini").value.trim(),
        deepseek_key: $("keyDeepseek").value.trim(),
        openai_key: $("keyOpenai").value.trim(),
        custom_endpoint: $("keyCustomEndpoint").value.trim(),
        custom_key: $("keyCustomToken").value.trim(),
      };
      localStorage.setItem(AI_KEYS_STORAGE, JSON.stringify(payload));
      showToast("💾 Đã lưu khóa AI dự phòng an toàn trên trình duyệt.");
      closeModal("aiKeysModal");
    });

    $("clearAiKeysBtn").addEventListener("click", () => {
      localStorage.removeItem(AI_KEYS_STORAGE);
      ["keyGemini", "keyDeepseek", "keyOpenai", "keyCustomEndpoint", "keyCustomToken"].forEach((id) => ($(id).value = ""));
      showToast("Đã xóa sạch khóa AI khỏi trình duyệt.");
    });

    $("bookSelect").addEventListener("change", (e) => {
      if (e.target.value) selectBook(e.target.value);
    });

    $("deleteBookBtn").addEventListener("click", async () => {
      if (!state.currentBook) return;
      const ok = window.confirm(`Bạn có chắc muốn xóa cuốn “${state.currentBook.title}” khỏi Kho Sách không?`);
      if (!ok) return;
      try {
        if (state.staticMode) {
          staticApi.deleteBook(state.currentBook.book_id);
        } else {
          await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}`, { method: "DELETE" });
        }
        showToast("Đã xóa cuốn sách khỏi Kho Sách.");
        state.currentBook = null;
        await loadBooksList(true);
      } catch (err) {
        showToast(`Lỗi xóa sách: ${err.message}`);
      }
    });

    $("tocSearchInput").addEventListener("input", (e) => renderToc(e.target.value));

    $("resumeCheckpointBtn").addEventListener("click", async () => {
      if (!state.unfinishedCheckpoint || state.staticMode) return;
      openModal("addBookModal");
      try {
        const res = await apiJson("/api/books/resume-checkpoint", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            job_id: state.unfinishedCheckpoint.job_id,
            custom_keys: getBackupKeys(),
          }),
        });
        pollJob(res.job_id);
      } catch (err) {
        showToast(err.message);
      }
    });

    const triggerDownload = (kind) => {
      if (!state.currentBook) return;
      if (state.staticMode) {
        try {
          if (kind === "word") staticApi.exportWord(state.currentBook, false);
          else if (kind === "bilingual") staticApi.exportWord(state.currentBook, true);
          else if (kind === "favorites_docx") staticApi.exportFavoritesDoc(state.currentBook, state.currentBook.favorites || []);
          else if (kind === "pdf") staticApi.exportPdfPrint(state.currentBook);
        } catch (err) {
          showToast(err.message);
        }
        return;
      }
      window.location.href = `/api/books/${encodeURIComponent(state.currentBook.book_id)}/download-doc/${kind}`;
    };
    $("dlWordBtn").addEventListener("click", () => triggerDownload("word"));
    $("dlPdfBtn").addEventListener("click", () => triggerDownload("pdf"));
    $("dlBilingualBtn").addEventListener("click", () => triggerDownload("bilingual"));
    $("downloadFavoritesDocxBtn").addEventListener("click", () => triggerDownload("favorites_docx"));

    $("openFavoritesBtn").addEventListener("click", () => {
      renderFavoritesModal();
      openModal("favoritesModal");
    });

    document.querySelectorAll(".font-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.prefs.fontSize = btn.dataset.size;
        savePrefs();
        applyPrefs();
      });
    });

    $("themeToggleBtn").addEventListener("click", () => {
      state.prefs.nightMode = !state.prefs.nightMode;
      savePrefs();
      applyPrefs();
    });

    $("lyricsToggleBtn").addEventListener("click", () => {
      state.lyricsVisible = !state.lyricsVisible;
      updateLyricsVisibilityUI();
    });
    $("vinylShowTextBtn").addEventListener("click", () => {
      state.lyricsVisible = true;
      updateLyricsVisibilityUI();
    });

    $("bilingualSwitch").addEventListener("change", (e) => {
      state.prefs.bilingual = e.target.checked;
      savePrefs();
      renderSentences();
    });

    $("summaryBtn").addEventListener("click", handleGenerateSummary);
    $("closeSummaryBtn").addEventListener("click", () => {
      stopSummaryAudio();
      $("oneMinuteSummaryBox").classList.add("hidden");
    });
    $("playSummaryBtn").addEventListener("click", async () => {
      if (state.playingSummary) {
        stopSummaryAudio();
        return;
      }
      if (state.staticMode) {
        if (!state.summaryTextCurrent) return;
        stopPlayback(false);
        state.playingSummary = true;
        $("playSummaryBtn").textContent = "⏸ Tạm dừng tóm tắt";
        staticApi.tts.speakSummary(
          state.summaryTextCurrent,
          { voiceId: state.prefs.voiceId, speed: state.prefs.speed },
          () => stopSummaryAudio()
        );
        return;
      }
      if (!state.summaryAudioUrl) return;
      stopPlayback(false);
      summaryAudio.src = state.summaryAudioUrl;
      summaryAudio.playbackRate = parseFloat(state.prefs.speed || "1.0") || 1.0;
      try {
        await summaryAudio.play();
        state.playingSummary = true;
        $("playSummaryBtn").textContent = "⏸ Tạm dừng tóm tắt";
      } catch (err) {
        showToast(`Lỗi phát tóm tắt: ${err.message}`);
      }
    });
    summaryAudio.addEventListener("ended", () => stopSummaryAudio());

    $("saveFavoriteBtn").addEventListener("click", handleSaveFavorite);

    $("mainPlayBtn").addEventListener("click", () => {
      if (isCurrentlyPlaying()) pausePlayback();
      else startPlaybackFrom(state.staticMode ? state.activeSentenceIdx : null);
    });
    $("mobilePlayBtn").addEventListener("click", () => $("mainPlayBtn").click());
    $("stopBtn").addEventListener("click", () => stopPlayback(true));

    $("rewind15Btn").addEventListener("click", () => {
      if (state.staticMode) {
        const nextIdx = Math.max(0, state.activeSentenceIdx - 1);
        highlightSentence(nextIdx, true);
        if (state.isPlaying) startPlaybackFrom(nextIdx);
        return;
      }
      mainAudio.currentTime = Math.max(0, (mainAudio.currentTime || 0) - 15);
    });
    $("forward15Btn").addEventListener("click", () => {
      if (state.staticMode) {
        const total = (state.currentSegment?.sentences_vi || []).length;
        const nextIdx = Math.min(Math.max(0, total - 1), state.activeSentenceIdx + 1);
        highlightSentence(nextIdx, true);
        if (state.isPlaying) startPlaybackFrom(nextIdx);
        return;
      }
      const dur = mainAudio.duration || state.durationSec || 0;
      mainAudio.currentTime = Math.min(dur, (mainAudio.currentTime || 0) + 15);
    });

    $("timelineRange").addEventListener("input", (e) => {
      const val = parseFloat(e.target.value) || 0;
      if (state.staticMode) {
        const total = (state.currentSegment?.sentences_vi || []).length;
        const idx = Math.max(0, Math.min(Math.round(val), Math.max(0, total - 1)));
        highlightSentence(idx, true);
        $("timeCounterLabel").textContent = `Câu ${idx + 1} / ${total}`;
        if (state.isPlaying) startPlaybackFrom(idx);
        return;
      }
      if (mainAudio.src) mainAudio.currentTime = val;
      $("timeCounterLabel").textContent = `${formatTime(val)} / ${formatTime(state.durationSec)}`;
    });

    $("voiceSelect").addEventListener("change", async (e) => {
      state.prefs.voiceId = e.target.value;
      savePrefs();
      if (state.staticMode) {
        staticApi.tts.setVoice(e.target.value);
        $("voiceEngineBadge").textContent = `🎙️ ${staticApi.tts.getEngineLabel(e.target.value)}`;
        if (isCurrentlyPlaying()) startPlaybackFrom(state.activeSentenceIdx);
        return;
      }
      if (state.isPlaying && !mainAudio.paused) {
        const curPos = mainAudio.currentTime || 0;
        const ok = await ensureSegmentAudioLoaded(true);
        if (ok) {
          mainAudio.currentTime = Math.min(curPos, state.durationSec || curPos);
          await mainAudio.play();
          state.isPlaying = true;
          updatePlayButtonsUI();
        }
      } else {
        state.loadedAudioKey = "";
      }
    });

    $("speedSelect").addEventListener("change", (e) => {
      state.prefs.speed = e.target.value;
      mainAudio.playbackRate = parseFloat(e.target.value) || 1.0;
      summaryAudio.playbackRate = parseFloat(e.target.value) || 1.0;
      if (state.staticMode) {
        staticApi.tts.setSpeed(e.target.value);
        if (isCurrentlyPlaying()) startPlaybackFrom(state.activeSentenceIdx);
      }
      savePrefs();
    });

    $("playModeSelect").addEventListener("change", (e) => {
      state.prefs.playMode = e.target.value;
      savePrefs();
    });

    $("sleepTimerBtn").addEventListener("click", () => openModal("sleepModal"));
    $("mobileSleepBtn").addEventListener("click", () => openModal("sleepModal"));
    document.querySelectorAll(".sleep-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mins = Number(btn.dataset.mins || 15);
        startSleepTimerUntil(Date.now() + mins * 60_000, `${mins} phút`);
      });
    });
    $("enableClockSleepBtn").addEventListener("click", () => {
      const toVal = $("sleepToTime").value || "22:15";
      const [hh, mm] = toVal.split(":").map(Number);
      const target = new Date();
      target.setHours(hh, mm, 0, 0);
      if (target.getTime() <= Date.now()) target.setDate(target.getDate() + 1);
      startSleepTimerUntil(target.getTime(), `tắt lúc ${toVal}`);
    });
    $("cancelSleepBtn").addEventListener("click", () => clearSleepTimer(true));

    $("mobileExpandDockBtn").addEventListener("click", () => {
      const dock = $("playerDock");
      const open = dock.classList.toggle("mobile-dock-open");
      $("mobileExpandDockBtn").textContent = open ? "🎛️ ▼" : "🎛️ ▲";
    });

    $("tabUploadFile").addEventListener("click", () => {
      state.addTabMode = "upload";
      $("tabUploadFile").classList.add("active");
      $("tabGdrive").classList.remove("active");
      $("uploadTabPanel").classList.remove("hidden");
      $("gdriveTabPanel").classList.add("hidden");
    });
    $("tabGdrive").addEventListener("click", () => {
      state.addTabMode = "gdrive";
      $("tabGdrive").classList.add("active");
      $("tabUploadFile").classList.remove("active");
      $("gdriveTabPanel").classList.remove("hidden");
      $("uploadTabPanel").classList.add("hidden");
    });

    const dz = $("dropzoneArea");
    dz.addEventListener("click", () => $("bookFileInput").click());
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      state.selectedFiles = Array.from(e.dataTransfer.files || []);
      updateSelectedFilesLabel();
    });

    $("bookFileInput").addEventListener("change", (e) => {
      state.selectedFiles = Array.from(e.target.files || []);
      updateSelectedFilesLabel();
    });
    $("pickFolderBtn").addEventListener("click", () => $("bookFolderInput").click());
    $("bookFolderInput").addEventListener("change", (e) => {
      state.selectedFiles = Array.from(e.target.files || []);
      updateSelectedFilesLabel();
    });

    $("startProcessBookBtn").addEventListener("click", async () => {
      const title = $("newBookTitleInput").value.trim();
      const segMin = Number($("newBookSegMin").value || 5);
      const incBi = $("newBookBilingualCheck").checked;
      const customKeys = getBackupKeys();

      if (state.staticMode) {
        try {
          const book = await staticApi.importTextFiles(state.selectedFiles, title, segMin);
          state.selectedFiles = [];
          updateSelectedFilesLabel();
          $("newBookTitleInput").value = "";
          showToast(`✅ Đã thêm cuốn “${book.title}” vào trình duyệt!`);
          await loadBooksList(false, book.book_id);
          closeModal("addBookModal");
        } catch (err) {
          showToast(err.message, 5500);
        }
        return;
      }

      if (state.addTabMode === "gdrive") {
        const driveUrl = $("gdriveUrlInput").value.trim();
        if (!driveUrl) {
          showToast("Vui lòng dán liên kết Google Drive.");
          return;
        }
        try {
          const res = await apiJson("/api/books/from-gdrive", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              drive_url: driveUrl,
              title,
              segment_minutes: segMin,
              include_bilingual: incBi,
              custom_keys: customKeys,
            }),
          });
          pollJob(res.job_id);
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      if (state.selectedFiles.length === 0) {
        showToast("Vui lòng chọn tệp sách (.pdf, .docx, .epub, .txt) hoặc ảnh trang sách.");
        return;
      }
      const fd = new FormData();
      state.selectedFiles.forEach((f) => fd.append("files", f));
      fd.append("title", title);
      fd.append("segment_minutes", String(segMin));
      fd.append("include_bilingual", incBi ? "true" : "false");
      fd.append("custom_keys", JSON.stringify(customKeys));

      try {
        const res = await apiJson("/api/books/upload", { method: "POST", body: fd });
        pollJob(res.job_id);
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
