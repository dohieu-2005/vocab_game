import { state, showOnlyScreen, setSelectedMode } from '../core/gameState.js';
import { playSfx, syncMusicPlayback } from '../ui/uiController.js';
import { getVocabList } from '../vocabulary/vocabManager.js';
import { JPD113_PICTURE_PROMPTS, DEFAULT_SPEAKING_PROMPTS } from './speakingData.js';

const MAX_LISTEN_DURATION_MS = 45000;

const spState = {
  source: 'jpd113_pictures',
  prompts: [...JPD113_PICTURE_PROMPTS],
  currentIndex: 0,
  isListening: false,
  isManualStop: false,
  sessionId: 0,
  listenTimeoutId: null,
  recognition: null,
  committedTranscript: '',
  interimTranscript: '',
  lastTranscript: ''
};

let initialized = false;

function getEls() {
  return {
    speakingScreen: document.getElementById('speaking-screen'),
    sourceSelect: document.getElementById('sp-source-select'),
    progressBadge: document.getElementById('sp-progress-badge'),
    levelBadge: document.getElementById('sp-level-badge'),
    workspaceGrid: document.getElementById('sp-workspace-grid'),
    imageWrapper: document.getElementById('sp-image-wrapper'),
    targetImage: document.getElementById('sp-target-image'),
    imageError: document.getElementById('sp-image-error'),
    zoomBtn: document.getElementById('sp-btn-zoom-image'),
    lightboxModal: document.getElementById('sp-lightbox-modal'),
    lightboxTitle: document.getElementById('sp-lightbox-title'),
    lightboxBody: document.getElementById('sp-lightbox-body'),
    lightboxImg: document.getElementById('sp-lightbox-img'),
    closeLightboxBtn: document.getElementById('sp-btn-close-lightbox'),
    targetPhrase: document.getElementById('sp-target-phrase'),
    targetReading: document.getElementById('sp-target-reading'),
    targetMeaning: document.getElementById('sp-target-meaning'),
    customPromptBox: document.getElementById('sp-custom-prompt-box'),
    customPromptInput: document.getElementById('sp-custom-prompt-input'),
    applyPromptBtn: document.getElementById('sp-btn-apply-prompt'),
    listenBtn: document.getElementById('sp-btn-listen'),
    recordBtn: document.getElementById('sp-btn-record'),
    prevBtn: document.getElementById('sp-btn-prev'),
    nextBtn: document.getElementById('sp-btn-next'),
    backBtn: document.getElementById('sp-btn-back-menu'),
    statusText: document.getElementById('sp-mic-status'),
    transcriptBox: document.getElementById('sp-transcript-text'),
    scoreBox: document.getElementById('sp-score-result')
  };
}

function detectLang(text) {
  if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(String(text || ''))) return 'ja-JP';
  return 'en-US';
}

function buildVocabPrompts() {
  const list = getVocabList();
  if (!Array.isArray(list) || list.length === 0) return [];
  return list.map((item, idx) => ({
    id: `vocab_${item.id ?? idx}`,
    lang: detectLang(item.word),
    level: 'Từ vựng đã nạp',
    image: '',
    imageAlt: '',
    phrase: item.word,
    reading: item.reading || '',
    meaning: item.meaning
  }));
}

function getPromptsBySource(sourceKey) {
  if (sourceKey === 'vocab') {
    const vocabPrompts = buildVocabPrompts();
    return vocabPrompts.length > 0 ? vocabPrompts : [...DEFAULT_SPEAKING_PROMPTS];
  }
  if (sourceKey === 'sample') {
    return [...DEFAULT_SPEAKING_PROMPTS];
  }
  return JPD113_PICTURE_PROMPTS.map((item) => ({ ...item }));
}

function getCurrentPrompt() {
  if (!spState.prompts.length) {
    spState.prompts = getPromptsBySource(spState.source);
  }
  const safeIdx = Math.max(0, Math.min(spState.currentIndex, spState.prompts.length - 1));
  spState.currentIndex = safeIdx;
  return spState.prompts[safeIdx];
}

function speakSample(text, lang) {
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  if (state.audio.voiceMuted || Number(state.audio.voiceVolume) <= 0) return;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(String(text));
    utter.lang = lang || detectLang(text);
    utter.volume = Math.max(0, Math.min(1, Number(state.audio.voiceVolume) || 1));
    utter.rate = utter.lang === 'ja-JP' ? 0.9 : 0.96;
    window.speechSynthesis.speak(utter);
  } catch {}
}

function normalizeForCompare(str, lang) {
  let s = String(str || '').toLowerCase().trim();
  s = s.replace(/[.,!?。、！？「」『』（）()\-_/\\]/g, '');
  if (lang === 'ja-JP') {
    s = s.replace(/\s+/g, '');
  } else {
    s = s.replace(/\s+/g, ' ');
  }
  return s;
}

function calculateSimilarity(expected, actual, lang) {
  const a = normalizeForCompare(expected, lang);
  const b = normalizeForCompare(actual, lang);
  if (!a || !b) return 0;
  if (a === b) return 100;

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }

  const distance = dp[m][n];
  const maxLen = Math.max(m, n);
  return Math.max(0, Math.round(((maxLen - distance) / maxLen) * 100));
}

function openLightbox() {
  const els = getEls();
  const item = getCurrentPrompt();
  if (!item || !item.image || !els.lightboxModal || !els.lightboxImg) return;
  els.lightboxImg.src = item.image;
  els.lightboxImg.alt = item.imageAlt || item.level || 'Ảnh bài tập phóng to';
  if (els.lightboxTitle) {
    els.lightboxTitle.textContent = `🖼️ ${item.level || 'Chi tiết tranh bài tập JPD113'}`;
  }
  els.lightboxModal.classList.remove('hidden');
}

function closeLightbox() {
  const els = getEls();
  if (els.lightboxModal) {
    els.lightboxModal.classList.add('hidden');
  }
  if (els.lightboxImg) {
    els.lightboxImg.removeAttribute('src');
    els.lightboxImg.alt = '';
  }
}

function clearListenTimeout() {
  if (spState.listenTimeoutId !== null) {
    clearTimeout(spState.listenTimeoutId);
    spState.listenTimeoutId = null;
  }
}

function joinTranscriptParts(committed, interim, lang) {
  const c = String(committed || '').trim();
  const i = String(interim || '').trim();
  if (!c) return i;
  if (!i) return c;
  return lang === 'ja-JP' ? `${c}${i}` : `${c} ${i}`;
}

function getFriendlySpeechError(errorCode) {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return '⚠️ Chưa cấp quyền sử dụng micro. Hãy bật quyền Micro cho trang web trong cài đặt trình duyệt rồi thử lại.';
    case 'audio-capture':
      return '⚠️ Không tìm thấy thiết bị micro hoặc micro đang bị ứng dụng khác chiếm dụng.';
    case 'network':
      return '⚠️ Mất kết nối mạng tới dịch vụ nhận diện giọng nói. Hãy kiểm tra Internet và thử lại.';
    case 'no-speech':
      return '⚠️ Chưa nghe thấy giọng nói. Hãy nói gần micro hơn hoặc bấm "Bắt đầu nói" để thử lại.';
    case 'language-not-supported':
      return '⚠️ Trình duyệt hiện tại chưa hỗ trợ nhận diện ngôn ngữ này.';
    default:
      return `⚠️ Lỗi nhận diện giọng nói (${errorCode || 'không xác định'}). Vui lòng thử lại.`;
  }
}

function evaluateCurrentSpeech() {
  const els = getEls();
  const item = getCurrentPrompt();
  const finalSpeech = spState.lastTranscript.trim();

  if (!finalSpeech) {
    if (els.statusText) {
      els.statusText.textContent = '⚠️ Chưa nhận được giọng nói nào. Bấm "Bắt đầu nói" để thử lại.';
      els.statusText.style.color = '#fbbf24';
    }
    if (els.transcriptBox) {
      els.transcriptBox.textContent = 'Chưa nhận được giọng nói...';
    }
    if (els.scoreBox) {
      els.scoreBox.className = 'battle-log dr-feedback-box hidden';
      els.scoreBox.textContent = '';
    }
    return;
  }

  if (els.statusText) {
    els.statusText.textContent = '✅ Đã ghi nhận câu nói của bạn.';
    els.statusText.style.color = '#86efac';
  }

  const score = calculateSimilarity(item.phrase, finalSpeech, item.lang);
  if (els.scoreBox) {
    const passed = score >= 70;
    els.scoreBox.className = `battle-log dr-feedback-box ${passed ? 'is-correct' : 'is-wrong'}`;
    els.scoreBox.textContent = passed
      ? `✅ Độ khớp bản nhận diện: ${score}% — Khớp tốt với câu mẫu!`
      : `💡 Độ khớp bản nhận diện: ${score}% — Bạn vừa nói: "${finalSpeech}"`;
    playSfx(passed ? 'correct' : 'wrong');
  }
}

function stopRecognition({ silent = false } = {}) {
  clearListenTimeout();
  spState.isListening = false;
  spState.isManualStop = true;

  const els = getEls();
  if (els.recordBtn) {
    els.recordBtn.textContent = '🎙️ Bắt đầu nói';
  }

  if (silent) {
    spState.sessionId += 1;
    spState.committedTranscript = '';
    spState.interimTranscript = '';
    spState.lastTranscript = '';
  }

  if (spState.recognition) {
    const rec = spState.recognition;
    spState.recognition = null;
    try {
      if (silent) {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {}
  }

  if (!silent) {
    evaluateCurrentSpeech();
  }
}

function renderPrompt() {
  closeLightbox();
  const els = getEls();
  const item = getCurrentPrompt();
  if (!item) return;

  const hasImage = Boolean(item.image);
  const hasPhrase = Boolean(item.phrase && item.phrase.trim());

  if (els.progressBadge) {
    els.progressBadge.textContent = `CÂU ${spState.currentIndex + 1} / ${spState.prompts.length}`;
  }
  if (els.levelBadge) els.levelBadge.textContent = item.level;

  if (els.workspaceGrid) {
    els.workspaceGrid.classList.toggle('is-text-only', !hasImage);
  }

  if (els.imageWrapper && els.targetImage) {
    if (hasImage) {
      els.imageWrapper.classList.remove('hidden');
      els.targetImage.classList.remove('hidden');
      els.targetImage.alt = item.imageAlt || item.level || 'Ảnh bài tập luyện nói JPD113';
      if (els.imageError) {
        els.imageError.classList.add('hidden');
        els.imageError.textContent = '';
      }
      els.targetImage.onerror = () => {
        els.targetImage.classList.add('hidden');
        if (els.imageError) {
          els.imageError.textContent = `⚠️ Không tải được ảnh (${item.image}). Hãy kiểm tra thư mục vocab_game/ảnh/speaking/.`;
          els.imageError.classList.remove('hidden');
        }
      };
      els.targetImage.src = item.image;
    } else {
      els.imageWrapper.classList.add('hidden');
      els.targetImage.removeAttribute('src');
      els.targetImage.alt = '';
      if (els.imageError) {
        els.imageError.classList.add('hidden');
        els.imageError.textContent = '';
      }
    }
  }

  if (els.customPromptBox) {
    els.customPromptBox.classList.toggle('hidden', !hasImage);
  }
  if (els.customPromptInput) {
    els.customPromptInput.value = item.phrase || '';
  }

  if (els.listenBtn) {
    els.listenBtn.classList.toggle('hidden', !hasPhrase);
  }

  if (els.targetPhrase) {
    els.targetPhrase.textContent = item.phrase || '';
    els.targetPhrase.classList.toggle('hidden', !hasPhrase);
  }
  if (els.targetReading) {
    els.targetReading.textContent = item.reading || '';
    els.targetReading.classList.toggle('hidden', !item.reading);
  }
  if (els.targetMeaning) {
    els.targetMeaning.textContent = item.meaning || '';
    els.targetMeaning.classList.toggle('hidden', !item.meaning);
  }

  if (els.statusText) {
    els.statusText.textContent =
      'Bấm "Nghe câu hỏi" để nghe mẫu, sau đó bấm "Bắt đầu nói" để luyện đọc hoặc trả lời.';
    els.statusText.style.color = '#7dd3fc';
  }

  if (els.transcriptBox) els.transcriptBox.textContent = 'Chưa có dữ liệu giọng nói...';
  if (els.scoreBox) {
    els.scoreBox.className = 'battle-log dr-feedback-box hidden';
    els.scoreBox.textContent = '';
  }
}

function startRecognition() {
  const els = getEls();
  const SpeechRecognitionClass =
    typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

  if (!SpeechRecognitionClass) {
    if (els.statusText) {
      els.statusText.textContent =
        '⚠️ Trình duyệt chưa hỗ trợ SpeechRecognition. Hãy dùng Chrome / Edge trên máy tính.';
      els.statusText.style.color = '#fb7185';
    }
    return;
  }

  if (spState.isListening) {
    stopRecognition({ silent: false });
    return;
  }

  stopRecognition({ silent: true });

  const item = getCurrentPrompt();
  const activeSessionId = spState.sessionId + 1;
  spState.sessionId = activeSessionId;
  spState.isListening = true;
  spState.isManualStop = false;
  spState.committedTranscript = '';
  spState.interimTranscript = '';
  spState.lastTranscript = '';

  if (els.recordBtn) els.recordBtn.textContent = '⏹️ Dừng nghe';
  if (els.statusText) {
    els.statusText.textContent = `🔴 Đang nghe (${item.lang || 'ja-JP'})... Hãy nói câu trả lời, bấm "Dừng nghe" khi nói xong.`;
    els.statusText.style.color = '#38bdf8';
  }
  if (els.transcriptBox) {
    els.transcriptBox.textContent = 'Đang lắng nghe giọng nói của bạn...';
  }
  if (els.scoreBox) {
    els.scoreBox.className = 'battle-log dr-feedback-box hidden';
    els.scoreBox.textContent = '';
  }

  clearListenTimeout();
  spState.listenTimeoutId = setTimeout(() => {
    if (spState.sessionId !== activeSessionId || !spState.isListening) return;
    stopRecognition({ silent: false });
    if (!spState.lastTranscript && els.statusText) {
      els.statusText.textContent = '⏱️ Hết thời gian chờ (45 giây) và chưa nhận được giọng nói. Bấm "Bắt đầu nói" để thử lại.';
      els.statusText.style.color = '#fbbf24';
    }
  }, MAX_LISTEN_DURATION_MS);

  const launchInstance = () => {
    if (spState.sessionId !== activeSessionId || !spState.isListening || spState.isManualStop) {
      return;
    }

    const recognition = new SpeechRecognitionClass();
    recognition.lang = item.lang || 'ja-JP';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    spState.recognition = recognition;

    recognition.onresult = (event) => {
      if (spState.sessionId !== activeSessionId) return;

      let chunkFinal = '';
      let chunkInterim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          chunkFinal += text;
        } else {
          chunkInterim += text;
        }
      }

      if (chunkFinal.trim()) {
        spState.committedTranscript = joinTranscriptParts(
          spState.committedTranscript,
          chunkFinal,
          recognition.lang
        );
      }
      spState.interimTranscript = chunkInterim.trim();
      spState.lastTranscript = joinTranscriptParts(
        spState.committedTranscript,
        spState.interimTranscript,
        recognition.lang
      );

      if (els.transcriptBox) {
        els.transcriptBox.textContent = spState.lastTranscript || 'Đang lắng nghe giọng nói của bạn...';
      }
    };

    recognition.onerror = (event) => {
      if (spState.sessionId !== activeSessionId) return;

      // Nếu trình duyệt báo no-speech trong lúc người dùng chưa bấm dừng, tiếp tục giữ phiên nghe
      if (event.error === 'no-speech' && !spState.isManualStop) {
        return;
      }

      clearListenTimeout();
      spState.isListening = false;
      spState.isManualStop = true;
      spState.recognition = null;
      if (els.recordBtn) els.recordBtn.textContent = '🎙️ Bắt đầu nói';
      if (els.statusText) {
        els.statusText.textContent = getFriendlySpeechError(event.error);
        els.statusText.style.color = '#fb7185';
      }
    };

    recognition.onend = () => {
      if (spState.sessionId !== activeSessionId) return;

      // Nếu trình duyệt tự ngắt giữa chừng khi người học chưa bấm "Dừng nghe", tự động nối lại phiên nghe
      if (spState.isListening && !spState.isManualStop) {
        try {
          launchInstance();
          return;
        } catch {}
      }

      clearListenTimeout();
      spState.isListening = false;
      spState.recognition = null;
      if (els.recordBtn) els.recordBtn.textContent = '🎙️ Bắt đầu nói';
    };

    try {
      recognition.start();
    } catch {
      clearListenTimeout();
      spState.isListening = false;
      spState.recognition = null;
      if (els.recordBtn) els.recordBtn.textContent = '🎙️ Bắt đầu nói';
      if (els.statusText) {
        els.statusText.textContent = '⚠️ Không thể khởi động micro. Vui lòng thử lại.';
        els.statusText.style.color = '#fb7185';
      }
    }
  };

  launchInstance();
}

export function openSpeakingMode() {
  state.gameMode = 'SPEAKING';
  setSelectedMode('speaking');

  stopRecognition({ silent: true });
  closeLightbox();
  const els = getEls();
  if (els.sourceSelect) {
    spState.source = els.sourceSelect.value || 'jpd113_pictures';
  }
  spState.prompts = getPromptsBySource(spState.source);
  renderPrompt();
  showOnlyScreen('speaking-screen');
  syncMusicPlayback();
}

export function returnFromSpeakingToMenu() {
  stopRecognition({ silent: true });
  closeLightbox();
  state.gameMode = 'PVE';
  showOnlyScreen('mode-screen');
  syncMusicPlayback();
}

export function initSpeakingEvents() {
  if (initialized) return;
  initialized = true;

  const els = getEls();

  document.getElementById('select-speaking-btn')?.addEventListener('click', openSpeakingMode);
  els.backBtn?.addEventListener('click', returnFromSpeakingToMenu);

  els.zoomBtn?.addEventListener('click', openLightbox);
  els.targetImage?.addEventListener('click', openLightbox);
  els.closeLightboxBtn?.addEventListener('click', closeLightbox);
  els.lightboxModal?.addEventListener('click', (e) => {
    if (e.target === els.lightboxModal || e.target === els.lightboxBody) {
      closeLightbox();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.lightboxModal && !els.lightboxModal.classList.contains('hidden')) {
      closeLightbox();
    }
  });

  els.sourceSelect?.addEventListener('change', (e) => {
    stopRecognition({ silent: true });
    spState.source = e.target.value;
    spState.prompts = getPromptsBySource(spState.source);
    spState.currentIndex = 0;
    renderPrompt();
  });

  els.listenBtn?.addEventListener('click', () => {
    const item = getCurrentPrompt();
    if (item && item.phrase) speakSample(item.phrase, item.lang);
  });

  els.applyPromptBtn?.addEventListener('click', () => {
    stopRecognition({ silent: true });
    const item = getCurrentPrompt();
    const customText = els.customPromptInput?.value.trim();
    if (!item || !customText) return;
    item.phrase = customText;
    item.lang = detectLang(customText);
    item.reading = '';
    renderPrompt();
    speakSample(item.phrase, item.lang);
  });

  els.recordBtn?.addEventListener('click', startRecognition);

  els.prevBtn?.addEventListener('click', () => {
    stopRecognition({ silent: true });
    spState.currentIndex =
      (spState.currentIndex - 1 + spState.prompts.length) % spState.prompts.length;
    renderPrompt();
  });

  els.nextBtn?.addEventListener('click', () => {
    stopRecognition({ silent: true });
    spState.currentIndex = (spState.currentIndex + 1) % spState.prompts.length;
    renderPrompt();
  });
}
