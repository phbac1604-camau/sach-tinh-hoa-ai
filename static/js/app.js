/* ============================================================================
   Trợ Lý Dịch & Nghe Sách Tinh Hoa AI — Frontend Controller (Vanilla ES6)
   Strict Silent Start • Karaoke Sync • Media Session • Sleep Timer Fade-Out
   ============================================================================ */

(() => {
  "use strict";

  const PREFS_KEY = "tusach_tinh_hoa_prefs_v1";
  const AI_KEYS_STORAGE = "tusach_backup_ai_keys_v1";

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  // State
  const state = {
    books: [],
    currentBook: null,
    currentChapter: null,
    currentSegment: null,
    loadedAudioKey: "", // `${book_id}:${segment_id}:${voice_id}`
    timings: [],
    durationSec: 0,
    activeSentenceIdx: 0,
    isPlaying: false,
    isLoadingAudio: false,
    lyricsVisible: window.innerWidth > 768,
    summaryAudioUrl: "",
    playingSummary: false,
    lastProgressSavedAt: 0,
    selectedFiles: [],
    addTabMode: "upload", // 'upload' | 'gdrive'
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

  // Elements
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
      if (raw) {
        const parsed = JSON.parse(raw);
        Object.assign(state.prefs, parsed);
      }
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

  function updatePlayButtonsUI() {
    const playing = state.isPlaying && !mainAudio.paused;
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
    const playing = state.isPlaying && !mainAudio.paused;
    document.querySelectorAll(".segment-row").forEach((row) => {
      const isActive = row.dataset.segId === activeId;
      row.classList.toggle("active", isActive);
      row.classList.toggle("playing", isActive && playing);
    });
  }

  // ===== API calls =====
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
    try {
      const status = await apiJson("/api/system-status");
      updateSystemStatusUI(status);
    } catch (err) {
      console.warn("Status error:", err);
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
      const data = await apiJson("/api/books");
      state.books = data.books || [];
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
      const data = await apiJson(`/api/books/${encodeURIComponent(bookId)}`);
      state.currentBook = data.book;
      $("bookSelect").value = bookId;
      $("oneMinuteSummaryBox").classList.add("hidden");
      $("tocSearchInput").value = "";
      updateFavCount((state.currentBook.favorites || []).length);
      renderToc("");

      // Find last segment or first segment
      const lastSegId = state.currentBook.progress?.last_segment_id || "";
      let foundCh = null;
      let foundSeg = null;
      for (const ch of state.currentBook.chapters || []) {
        for (const seg of ch.segments || []) {
          if (seg.segment_id === lastSegId) {
            foundCh = ch;
            foundSeg = seg;
            break;
          }
        }
        if (foundSeg) break;
      }
      if (!foundSeg && state.currentBook.chapters?.[0]?.segments?.[0]) {
        foundCh = state.currentBook.chapters[0];
        foundSeg = foundCh.segments[0];
      }
      if (foundCh && foundSeg) {
        selectSegment(foundCh, foundSeg, false);
      }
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
    // Save current segment position before switching
    if (state.currentBook && state.currentSegment && state.currentSegment.segment_id !== segment.segment_id) {
      if (mainAudio.currentTime > 1 && state.loadedAudioKey.includes(state.currentSegment.segment_id)) {
        persistProgress(state.currentSegment.segment_id, mainAudio.currentTime, null, state.durationSec);
      }
    }

    stopSummaryAudio();
    state.currentChapter = chapter;
    state.currentSegment = segment;
    state.activeSentenceIdx = 0;

    // Reset audio if switching segment
    const desiredKey = `${state.currentBook.book_id}:${segment.segment_id}:${state.prefs.voiceId}`;
    if (state.loadedAudioKey !== desiredKey) {
      mainAudio.pause();
      state.isPlaying = false;
      state.timings = [];
      state.durationSec = 0;
      state.loadedAudioKey = "";
      $("timelineRange").value = "0";
      const savedPos = getSavedPosition(segment.segment_id);
      $("timeCounterLabel").textContent = `${formatTime(savedPos)} / 00:00`;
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
    if (savedPos > 5 && !autoStartPlay) {
      setStatusBanner(`📌 Đã lưu vị trí nghe dở tại ${formatTime(savedPos)} — bấm Nghe sẽ tự lùi lại 5 giây cho liền mạch.`);
    } else if (!autoStartPlay) {
      setStatusBanner("🔇 Đang ở chế độ Im Lặng — Chỉ cất tiếng khi bạn chủ động bấm nút Nghe.");
    }

    if (autoStartPlay) {
      startPlaybackFrom(null);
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
      if (idx === state.activeSentenceIdx) {
        card.classList.add("karaoke-active");
      }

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
    if (text) {
      $("vinylCaption").textContent = text;
    }
  }

  // ===== Audio Synthesis & Playback =====
  async function ensureSegmentAudioLoaded(forceVoiceReload = false) {
    if (!state.currentBook || !state.currentSegment) return false;
    const voiceId = state.prefs.voiceId || "nu_bac";
    const key = `${state.currentBook.book_id}:${state.currentSegment.segment_id}:${voiceId}`;
    if (!forceVoiceReload && state.loadedAudioKey === key && mainAudio.src) {
      return true;
    }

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
        if (seekTo !== null && Number.isFinite(seekTo)) {
          mainAudio.currentTime = seekTo;
        }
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
    if (!summaryAudio.paused) {
      summaryAudio.pause();
    }
    state.playingSummary = false;
    $("playSummaryBtn").textContent = "▶ Nghe bản tóm tắt";
  }

  function getAdjacentSegment(direction) {
    if (!state.currentBook || !state.currentSegment) return null;
    const flat = [];
    for (const ch of state.currentBook.chapters || []) {
      for (const seg of ch.segments || []) {
        flat.push({ ch, seg });
      }
    }
    const idx = flat.findIndex((item) => item.seg.segment_id === state.currentSegment.segment_id);
    if (idx === -1) return null;
    const nextIdx = idx + direction;
    return flat[nextIdx] || null;
  }

  async function persistProgress(segmentId, positionSec, status, durationSec) {
    if (!state.currentBook || !segmentId) return;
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
      // silent retry on next tick
    }
  }

  // Audio events
  mainAudio.addEventListener("timeupdate", () => {
    const t = mainAudio.currentTime || 0;
    const dur = Number.isFinite(mainAudio.duration) && mainAudio.duration > 0 ? mainAudio.duration : state.durationSec;
    if (dur > 0) {
      $("timelineRange").max = String(dur);
      $("timelineRange").value = String(Math.min(t, dur));
      $("timeCounterLabel").textContent = `${formatTime(t)} / ${formatTime(dur)}`;
    }

    // Highlight active sentence
    if (state.timings.length > 0) {
      let matchIdx = state.activeSentenceIdx;
      for (let i = 0; i < state.timings.length; i++) {
        const tm = state.timings[i];
        if (t >= tm.start && t <= tm.end + 0.15) {
          matchIdx = tm.index;
          break;
        }
      }
      if (matchIdx !== state.activeSentenceIdx) {
        highlightSentence(matchIdx, true);
      }
    }

    // Auto-save progress every 5 seconds
    if (state.isPlaying && state.currentSegment && Date.now() - state.lastProgressSavedAt > 5000) {
      persistProgress(state.currentSegment.segment_id, t, "in_progress", dur);
    }
  });

  mainAudio.addEventListener("ended", async () => {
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
      navigator.mediaSession.setActionHandler("seekbackward", () => {
        mainAudio.currentTime = Math.max(0, mainAudio.currentTime - 15);
      });
      navigator.mediaSession.setActionHandler("seekforward", () => {
        mainAudio.currentTime = Math.min(mainAudio.duration || state.durationSec, mainAudio.currentTime + 15);
      });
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

  // ===== Sleep Timer (with 10-second gentle fade-out) =====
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
      if (remainingMs <= 10_000 && !mainAudio.paused) {
        state.sleepFading = true;
        const ratio = Math.max(0.02, remainingMs / 10_000);
        mainAudio.volume = ratio;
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
      const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/summary-1min`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapter_id: state.currentChapter.chapter_id,
          voice_id: state.prefs.voiceId,
          custom_keys: getBackupKeys(),
        }),
      });
      $("summaryCalloutTitle").textContent = `✨ Tinh túy 1 phút (${res.chapter_title}) • ${res.engine}`;
      $("summaryCalloutText").textContent = res.summary_text;
      state.summaryAudioUrl = res.audio_url || "";
      $("playSummaryBtn").classList.toggle("hidden", !state.summaryAudioUrl);
      $("oneMinuteSummaryBox").classList.remove("hidden");
      showToast("✨ Đã sẵn sàng bản tóm tắt tinh túy 1 phút!");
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
      const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/favorites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chapter_id: state.currentChapter?.chapter_id || "",
          chapter_title: state.currentChapter?.title || "",
          segment_id: state.currentSegment.segment_id,
          segment_title: state.currentSegment.title || state.currentSegment.short_label,
          sentence_index: idx,
          text_vi: textVi,
          text_orig: textOrig,
        }),
      });
      state.currentBook.favorites = res.favorites;
      updateFavCount(res.count);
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
          const res = await apiJson(
            `/api/books/${encodeURIComponent(state.currentBook.book_id)}/favorites/${encodeURIComponent(fav.fav_id)}`,
            { method: "DELETE" }
          );
          state.currentBook.favorites = res.favorites;
          updateFavCount(res.count);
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
    // Modal close buttons & backdrop click
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Navbar actions
    $("openAddBookBtn").addEventListener("click", () => openModal("addBookModal"));
    $("emptyAddBtn").addEventListener("click", () => openModal("addBookModal"));

    $("openQrBtn").addEventListener("click", async () => {
      try {
        const q = state.currentBook ? `?book_id=${encodeURIComponent(state.currentBook.book_id)}` : "";
        const res = await apiJson(`/api/mobile-qr${q}`);
        $("qrImage").src = res.qr_data_url;
        $("qrLinkText").textContent = res.url;
        $("qrLinkText").href = res.url;
        openModal("qrModal");
      } catch (err) {
        showToast(`Lỗi tạo mã QR: ${err.message}`);
      }
    });

    $("copyQrLinkBtn").addEventListener("click", async () => {
      const url = $("qrLinkText").textContent;
      try {
        await navigator.clipboard.writeText(url);
        showToast("📋 Đã sao chép đường dẫn mở trên điện thoại!");
      } catch {
        showToast(url);
      }
    });

    $("giftPackageBtn").addEventListener("click", async () => {
      if (!state.currentBook) {
        showToast("Vui lòng chọn một cuốn sách trước.");
        return;
      }
      showToast("🎁 Đang đóng gói sách di động & làm sạch 100% thông tin cá nhân...");
      try {
        const res = await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}/gift-package`, {
          method: "POST",
        });
        const kb = Math.round((res.size_bytes || 0) / 1024);
        $("giftModalBody").innerHTML =
          `Đã tạo thành công tệp quà tặng <strong>${res.filename}</strong> (${kb} KB).<br/><br/>` +
          `Bao gồm: <strong>Nghe_Sach_Di_Dong.html</strong> (mở offline trên điện thoại/máy tính), bản <strong>Word (.docx)</strong>, bản <strong>PDF</strong>` +
          (res.audio_count > 0 ? ` và <strong>${res.audio_count} tệp MP3</strong> đã tải sẵn.` : `.`) +
          `<br/><br/>✅ Đã loại bỏ 100% API Key, đường dẫn cá nhân và tiến độ riêng.`;
        $("giftDownloadLink").href = res.download_url;
        openModal("giftModal");
      } catch (err) {
        showToast(`Lỗi đóng gói: ${err.message}`);
      }
    });

    $("openVaultBtn").addEventListener("click", async () => {
      try {
        const res = await apiJson("/api/open-vault-folder", { method: "POST" });
        showToast(res.ok ? `📂 Đã mở thư mục: ${res.path}` : `Thư mục lưu sách: ${res.path}`);
      } catch (err) {
        showToast(`Không mở được thư mục: ${err.message}`);
      }
    });

    $("openSyncBtn").addEventListener("click", () => openModal("syncModal"));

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
      $("keyGemini").value = "";
      $("keyDeepseek").value = "";
      $("keyOpenai").value = "";
      $("keyCustomEndpoint").value = "";
      $("keyCustomToken").value = "";
      showToast("Đã xóa sạch khóa AI khỏi trình duyệt.");
    });

    // Sidebar controls
    $("bookSelect").addEventListener("change", (e) => {
      if (e.target.value) selectBook(e.target.value);
    });

    $("deleteBookBtn").addEventListener("click", async () => {
      if (!state.currentBook) return;
      const ok = window.confirm(`Bạn có chắc muốn xóa cuốn “${state.currentBook.title}” khỏi Kho Sách cục bộ không?`);
      if (!ok) return;
      try {
        await apiJson(`/api/books/${encodeURIComponent(state.currentBook.book_id)}`, { method: "DELETE" });
        showToast("Đã xóa cuốn sách khỏi Kho Sách.");
        state.currentBook = null;
        await loadBooksList(true);
      } catch (err) {
        showToast(`Lỗi xóa sách: ${err.message}`);
      }
    });

    $("tocSearchInput").addEventListener("input", (e) => renderToc(e.target.value));

    $("resumeCheckpointBtn").addEventListener("click", async () => {
      if (!state.unfinishedCheckpoint) return;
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

    // Downloads
    const triggerDownload = (kind) => {
      if (!state.currentBook) return;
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

    // Reader toolbar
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
      if (!state.summaryAudioUrl) return;
      if (state.playingSummary && !summaryAudio.paused) {
        stopSummaryAudio();
        return;
      }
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

    // Player controls
    $("mainPlayBtn").addEventListener("click", () => {
      if (state.isPlaying && !mainAudio.paused) {
        pausePlayback();
      } else {
        startPlaybackFrom(null);
      }
    });
    $("mobilePlayBtn").addEventListener("click", () => $("mainPlayBtn").click());
    $("stopBtn").addEventListener("click", () => stopPlayback(true));

    $("rewind15Btn").addEventListener("click", () => {
      mainAudio.currentTime = Math.max(0, (mainAudio.currentTime || 0) - 15);
    });
    $("forward15Btn").addEventListener("click", () => {
      const dur = mainAudio.duration || state.durationSec || 0;
      mainAudio.currentTime = Math.min(dur, (mainAudio.currentTime || 0) + 15);
    });

    $("timelineRange").addEventListener("input", (e) => {
      const val = parseFloat(e.target.value) || 0;
      if (mainAudio.src) {
        mainAudio.currentTime = val;
      }
      $("timeCounterLabel").textContent = `${formatTime(val)} / ${formatTime(state.durationSec)}`;
    });

    $("voiceSelect").addEventListener("change", async (e) => {
      state.prefs.voiceId = e.target.value;
      savePrefs();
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
      savePrefs();
    });

    $("playModeSelect").addEventListener("change", (e) => {
      state.prefs.playMode = e.target.value;
      savePrefs();
    });

    // Sleep timer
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
      if (target.getTime() <= Date.now()) {
        target.setDate(target.getDate() + 1);
      }
      startSleepTimerUntil(target.getTime(), `tắt lúc ${toVal}`);
    });
    $("cancelSleepBtn").addEventListener("click", () => clearSleepTimer(true));

    // Mobile expand dock
    $("mobileExpandDockBtn").addEventListener("click", () => {
      const dock = $("playerDock");
      const open = dock.classList.toggle("mobile-dock-open");
      $("mobileExpandDockBtn").textContent = open ? "🎛️ ▼" : "🎛️ ▲";
    });

    // Add book tabs & drag-drop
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
