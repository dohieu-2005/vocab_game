import { state, showOnlyScreen, setSelectedMode } from '../core/gameState.js';
import { playSfx, syncMusicPlayback } from '../ui/uiController.js';
import { getVocabList } from '../vocabulary/vocabManager.js';
import { JPD113_PICTURE_PROMPTS, DEFAULT_SPEAKING_PROMPTS } from './speakingData.js';
import { evaluateSpeakingAnswer } from './speakingScorer.js';
import { resolveImageDisplaySrc } from './speakingStorage.js';
import { importSpeakingDocx, loadImportedSpeakingBanks } from './speakingDocxImporter.js';

const MAX_LISTEN_DURATION_MS = 45000;
const FINALIZE_SETTLE_MS = 240;

const spState = {
  source: 'jpd113_pictures',
  prompts: [...JPD113_PICTURE_PROMPTS],
  currentIndex: 0,
  isListening: false,
  isManualStop: false,
  sessionId: 0,
  listenTimeoutId: null,
  settleTimeoutId: null,
  recognition: null,
  committedTranscript: '',
  interimTranscript: '',
  lastTranscript: '',
  importedMode: false,
  importedBanks: [],
  advanceTimeoutId: null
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
    docxFile: document.getElementById('sp-docx-file'),
    importBtn: document.getElementById('sp-btn-import-docx'),
    importCourseSelect: document.getElementById('sp-import-course-select'),
    importLessonSelect: document.getElementById('sp-import-lesson-select'),
    importLevelSelect: document.getElementById('sp-import-level-select'),
    startImportedBtn: document.getElementById('sp-btn-start-imported'),
    importStatus: document.getElementById('sp-import-status'),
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
  if (!item || (!item.image && !item.imageSpec) || !els.lightboxModal || !els.lightboxImg) return;
  if (item.imageSpec) {
    resolveImageDisplaySrc(item.imageSpec).then((src) => {
      if (src && els.lightboxImg && !els.lightboxModal.classList.contains('hidden')) {
        els.lightboxImg.src = src;
      }
    });
  } else {
    els.lightboxImg.src = item.image;
  }
  els.lightboxImg.alt = item.imageAlt || item.level || 'Ảnh bài tập phóng to';
  if (els.lightboxTitle) {
    els.lightboxTitle.textContent = `🖼️ ${item.pictureTitle || item.level || 'Chi tiết tranh bài tập JPD113'}`;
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

function clearSettleTimeout() {
  if (spState.settleTimeoutId !== null) {
    clearTimeout(spState.settleTimeoutId);
    spState.settleTimeoutId = null;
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
      return '⚠️ Chưa cấp quyền micro. Hãy mở quyền Micro cho trang web trong cài đặt trình duyệt rồi thử lại.';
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
  clearSettleTimeout();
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

  if (spState.importedMode && item?.semanticEvaluation) {
    const result = evaluateSpeakingAnswer(item, finalSpeech);
    if (els.scoreBox) {
      els.scoreBox.className = `battle-log dr-feedback-box ${result.isPass ? 'is-correct' : 'is-wrong'}`;
      if (result.isPass) {
        els.scoreBox.textContent = '✅ Trả lời đúng đủ các ý! Đang chuyển sang câu tiếp theo…';
      } else {
        const missingText = result.missingConcepts.length
          ? ` (Thiếu: ${result.missingConcepts.join(', ')})`
          : '';
        els.scoreBox.textContent = `❌ Chưa đạt hoặc còn thiếu ý${missingText}. Giữ nguyên câu để thử lại.${item.sample ? ` Câu mẫu: ${item.sample}` : ''}`;
      }
      playSfx(result.isPass ? 'correct' : 'wrong');
    }
    if (els.statusText) {
      els.statusText.textContent = result.isPass
        ? 'Đã đủ ý bắt buộc — tự chuyển câu tiếp theo.'
        : 'Chưa đủ ý bắt buộc — giữ nguyên câu hiện tại để bạn thử lại.';
      els.statusText.style.color = result.isPass ? '#86efac' : '#fbbf24';
    }
    if (result.isPass) {
      clearTimeout(spState.advanceTimeoutId);
      spState.advanceTimeoutId = setTimeout(() => {
        spState.advanceTimeoutId = null;
        spState.currentIndex += 1;
        renderPrompt();
      }, 950);
    }
    return;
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

function schedulePostStopEvaluation(sessionAtStop) {
  clearSettleTimeout();
  spState.settleTimeoutId = setTimeout(() => {
    spState.settleTimeoutId = null;
    if (spState.sessionId !== sessionAtStop || spState.isListening) return;
    evaluateCurrentSpeech();
  }, FINALIZE_SETTLE_MS);
}

function stopRecognition({ silent = false } = {}) {
  clearListenTimeout();
  clearSettleTimeout();
  const sessionAtStop = spState.sessionId;
  spState.isListening = false;
  spState.isManualStop = !silent;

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

  const wasRecognizing = Boolean(spState.recognition);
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

  if (!silent && wasRecognizing) {
    schedulePostStopEvaluation(sessionAtStop);
  } else if (!silent && !wasRecognizing) {
    evaluateCurrentSpeech();
  }
}

function renderPrompt() {
  closeLightbox();
  const els = getEls();
  clearTimeout(spState.advanceTimeoutId);
  spState.advanceTimeoutId = null;

  if (spState.importedMode && spState.currentIndex >= spState.prompts.length) {
    if (els.progressBadge) els.progressBadge.textContent = 'HOÀN THÀNH';
    if (els.levelBadge) els.levelBadge.textContent = 'Đã hoàn thành các tranh của mục đã chọn';
    if (els.targetPhrase) els.targetPhrase.textContent = '🎉 Bạn đã hoàn thành toàn bộ câu hỏi của các tranh này!';
    if (els.targetReading) els.targetReading.textContent = '';
    if (els.targetMeaning) els.targetMeaning.textContent = 'Có thể chọn Bài hoặc Cấp độ khác để tiếp tục luyện.';
    if (els.recordBtn) els.recordBtn.disabled = true;
    if (els.listenBtn) els.listenBtn.classList.add('hidden');
    if (els.transcriptBox) els.transcriptBox.textContent = 'Đã hoàn thành.';
    if (els.scoreBox) {
      els.scoreBox.className = 'battle-log dr-feedback-box is-correct';
      els.scoreBox.textContent = '✅ Hoàn thành lượt luyện.';
    }
    return;
  }

  const item = getCurrentPrompt();
  if (!item) return;

  const hasImage = Boolean(item.image || item.imageSpec);
  const hasPhrase = Boolean(item.phrase && item.phrase.trim());

  if (els.progressBadge) {
    els.progressBadge.textContent = spState.importedMode
      ? `BÀI ${item.lesson} • CẤP ${item.level} • TRANH ${item.pictureNumber}/${item.pictureTotal} • CÂU ${item.questionNumber}/${item.questionTotal}`
      : `CÂU ${spState.currentIndex + 1} / ${spState.prompts.length}`;
  }
  if (els.levelBadge) els.levelBadge.textContent = item.pictureTitle || item.level;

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
      if (item.imageSpec) {
        els.targetImage.removeAttribute('src');
        resolveImageDisplaySrc(item.imageSpec).then((src) => {
          if (src && getCurrentPrompt() === item) els.targetImage.src = src;
          else if (!src && getCurrentPrompt() === item && els.imageError) {
            els.imageError.textContent = '⚠️ Không mở được ảnh đã nhập trong DOCX.';
            els.imageError.classList.remove('hidden');
          }
        });
      } else {
        els.targetImage.src = item.image;
      }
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
    els.customPromptBox.classList.toggle('hidden', !hasImage || spState.importedMode);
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
    els.targetReading.textContent = item.reading ? `Đọc: ${item.reading}` : '';
    els.targetReading.classList.toggle('hidden', !item.reading);
  }
  if (els.targetMeaning) {
    const details = [];
    if (item.meaning) details.push(`Nghĩa: ${item.meaning}`);
    if (spState.importedMode && item.sample) details.push(`Mẫu: ${item.sample}`);
    const infoText = details.join(' • ');
    els.targetMeaning.textContent = infoText;
    els.targetMeaning.classList.toggle('hidden', !infoText);
  }
  if (els.recordBtn) els.recordBtn.disabled = false;
  if (els.prevBtn) els.prevBtn.classList.toggle('hidden', spState.importedMode);
  if (els.nextBtn) els.nextBtn.classList.toggle('hidden', spState.importedMode);

  if (els.statusText) {
    els.statusText.textContent = spState.importedMode
      ? 'Nghe câu hỏi rồi bấm Bắt đầu nói. Trả lời đủ các ý bắt buộc sẽ tự chuyển sang câu tiếp theo.'
      : 'Bấm "Nghe câu hỏi" để nghe mẫu, sau đó bấm "Bắt đầu nói" để luyện đọc hoặc trả lời.';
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
        '⚠️ Trình duyệt hiện tại không hỗ trợ nhận diện giọng nói. Hãy mở bằng Google Chrome hoặc Microsoft Edge có hỗ trợ Web Speech API.';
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

      if (!spState.isListening && spState.isManualStop) {
        schedulePostStopEvaluation(activeSessionId);
      }
    };

    recognition.onerror = (event) => {
      if (spState.sessionId !== activeSessionId) return;

      if (event.error === 'no-speech' && !spState.isManualStop) {
        return;
      }

      clearListenTimeout();
      clearSettleTimeout();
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
      if (spState.isManualStop) {
        schedulePostStopEvaluation(activeSessionId);
      }
    };

    try {
      recognition.start();
    } catch {
      clearListenTimeout();
      clearSettleTimeout();
      spState.isListening = false;
      spState.recognition = null;
      if (els.recordBtn) els.recordBtn.textContent = '🎙️ Bắt đầu nói';
      if (els.statusText) {
        els.statusText.textContent = '⚠️ Không thể khởi động micro. Vui lòng kiểm tra quyền Micro và thử lại.';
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
  spState.importedMode = false;
  if (els.prevBtn) els.prevBtn.classList.remove('hidden');
  if (els.nextBtn) els.nextBtn.classList.remove('hidden');
  if (els.recordBtn) els.recordBtn.disabled = false;
  spState.prompts = getPromptsBySource(spState.source);
  renderPrompt();
  showOnlyScreen('speaking-screen');
  syncMusicPlayback();
}

export function returnFromSpeakingToMenu() {
  stopRecognition({ silent: true });
  spState.importedMode = false;
  closeLightbox();
  state.gameMode = 'PVE';
  showOnlyScreen('mode-screen');
  syncMusicPlayback();
}

function setImportStatus(message, status = '') {
  const statusEl = getEls().importStatus;
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.classList.toggle('is-error', status === 'error');
  statusEl.classList.toggle('is-success', status === 'success');
}

function updateImportedLessonAndLevelOptions() {
  const els = getEls();
  const course = spState.importedBanks.find((item) => item.id === els.importCourseSelect?.value);
  if (!course || !els.importLessonSelect || !els.importLevelSelect) {
    if (els.importLessonSelect) {
      els.importLessonSelect.innerHTML = '<option value="">Chọn bộ câu hỏi trước</option>';
      els.importLessonSelect.disabled = true;
    }
    if (els.importLevelSelect) {
      els.importLevelSelect.innerHTML = '<option value="all">Tất cả cấp</option>';
      els.importLevelSelect.disabled = true;
    }
    if (els.startImportedBtn) els.startImportedBtn.disabled = true;
    return;
  }

  els.importLessonSelect.innerHTML = '';
  course.lessons.forEach((lesson) => {
    const option = document.createElement('option');
    option.value = lesson.id;
    option.textContent = lesson.title;
    els.importLessonSelect.append(option);
  });
  els.importLessonSelect.disabled = course.lessons.length === 0;
  updateImportedLevels(course);
}

function updateImportedLevels(course) {
  const els = getEls();
  if (!els.importLevelSelect || !els.importLessonSelect) return;
  const lesson = course.lessons.find((item) => item.id === els.importLessonSelect.value);
  const levels = [...new Set((lesson?.pictureSets || []).flatMap((pic) =>
    (pic.questions || []).map((question) => String(question.level))
  ))].sort((a, b) => Number(a) - Number(b));
  els.importLevelSelect.innerHTML = '';
  const allOption = document.createElement('option');
  allOption.value = 'all';
  allOption.textContent = 'Tất cả cấp';
  els.importLevelSelect.append(allOption);
  levels.forEach((level) => {
    const option = document.createElement('option');
    option.value = level;
    option.textContent = `Cấp ${level}`;
    els.importLevelSelect.append(option);
  });
  els.importLevelSelect.disabled = levels.length === 0;
  if (els.startImportedBtn) els.startImportedBtn.disabled = levels.length === 0;
}

async function refreshImportedBankOptions(selectedId = '') {
  const els = getEls();
  if (!els.importCourseSelect) return;
  try {
    spState.importedBanks = await loadImportedSpeakingBanks();
  } catch {
    spState.importedBanks = [];
  }
  els.importCourseSelect.innerHTML = '';
  if (!spState.importedBanks.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Chưa có bộ nhập';
    els.importCourseSelect.append(option);
    updateImportedLessonAndLevelOptions();
    return;
  }
  spState.importedBanks.forEach((course) => {
    const option = document.createElement('option');
    option.value = course.id;
    option.textContent = course.name;
    els.importCourseSelect.append(option);
  });
  if (selectedId && spState.importedBanks.some((course) => course.id === selectedId)) {
    els.importCourseSelect.value = selectedId;
  }
  updateImportedLessonAndLevelOptions();
}

function startImportedPractice() {
  const els = getEls();
  const course = spState.importedBanks.find((item) => item.id === els.importCourseSelect?.value);
  const lesson = course?.lessons.find((item) => item.id === els.importLessonSelect?.value);
  const selectedLevel = els.importLevelSelect?.value || 'all';
  if (!course || !lesson) {
    setImportStatus('Chọn bộ câu hỏi và bài học trước khi bắt đầu.', 'error');
    return;
  }

  const pictures = (lesson.pictureSets || []).map((picture) => ({
    ...picture,
    questions: (picture.questions || []).filter((question) =>
      selectedLevel === 'all' || String(question.level) === selectedLevel
    )
  })).filter((picture) => picture.questions.length);
  const pictureTotal = pictures.length;
  const prompts = [];
  pictures.forEach((picture, pictureIndex) => {
    picture.questions.forEach((question, questionIndex) => {
      prompts.push({
        ...question,
        imageSpec: picture.image,
        imageAlt: picture.title,
        pictureTitle: `${lesson.title} • Cấp ${question.level} • ${picture.title}`,
        lesson: lesson.title.replace(/^Bài\s*/i, ''),
        pictureNumber: pictureIndex + 1,
        pictureTotal,
        questionNumber: questionIndex + 1,
        questionTotal: picture.questions.length,
        isImportedQuestion: true
      });
    });
  });

  if (!prompts.length) {
    setImportStatus('Bài/cấp độ đã chọn chưa có câu hỏi.', 'error');
    return;
  }
  stopRecognition({ silent: true });
  spState.importedMode = true;
  spState.prompts = prompts;
  spState.currentIndex = 0;
  if (els.sourceSelect) els.sourceSelect.value = 'jpd113_pictures';
  if (els.recordBtn) els.recordBtn.disabled = false;
  renderPrompt();
  setImportStatus(`Đang luyện ${lesson.title}, ${selectedLevel === 'all' ? 'tất cả cấp' : `cấp ${selectedLevel}`}: ${prompts.length} câu qua ${pictureTotal} tranh.`, 'success');
}

async function handleDocxImport() {
  const els = getEls();
  const file = els.docxFile?.files?.[0];
  if (!file) {
    setImportStatus('Chọn file DOCX trước khi nhập.', 'error');
    return;
  }
  if (els.importBtn) els.importBtn.disabled = true;
  setImportStatus('Đang đọc câu hỏi và ảnh trong DOCX…');
  try {
    const result = await importSpeakingDocx(file);
    await refreshImportedBankOptions(result.course.id);
    setImportStatus(`Đã nhập ${result.questionCount} câu và ${result.pictureCount} ảnh. Chọn Bài, Cấp độ rồi bấm Bắt đầu luyện.`, 'success');
  } catch (error) {
    setImportStatus(error.message || 'Không nhập được DOCX.', 'error');
  } finally {
    if (els.importBtn) els.importBtn.disabled = false;
  }
}

export function initSpeakingEvents() {
  if (initialized) return;
  initialized = true;

  const els = getEls();

  refreshImportedBankOptions();

  document.getElementById('select-speaking-btn')?.addEventListener('click', openSpeakingMode);
  els.backBtn?.addEventListener('click', returnFromSpeakingToMenu);
  els.importBtn?.addEventListener('click', handleDocxImport);
  els.importCourseSelect?.addEventListener('change', updateImportedLessonAndLevelOptions);
  els.importLessonSelect?.addEventListener('change', () => {
    const course = spState.importedBanks.find((item) => item.id === els.importCourseSelect?.value);
    if (course) updateImportedLevels(course);
  });
  els.startImportedBtn?.addEventListener('click', startImportedPractice);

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
    spState.importedMode = false;
    spState.source = e.target.value;
    spState.prompts = getPromptsBySource(spState.source);
    spState.currentIndex = 0;
    renderPrompt();
  });

  els.listenBtn?.addEventListener('click', () => {
    const item = getCurrentPrompt();
    if (item && item.phrase) speakSample(item.reading || item.phrase, item.lang);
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
