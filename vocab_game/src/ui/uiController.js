import {
  state,
  EVENT_THEMES,
  clearActiveTimers,
  bumpMatchSession,
  showOnlyScreen,
  calculateBalancedHp,
  saveVocabSnapshot,
  setSelectedMode
} from '../core/gameState.js';
import { getVocabList, updateHpPreview } from '../vocabulary/vocabManager.js';
import { startPveMatch } from '../combat/combatEngine.js';
import { sendPvpMessage } from '../multiplayer/pvpClient.js';

const SHARED_MUSIC_DIR = './vocab_game/nhac';

let cachedVoices = [];
let audioCtx = null;
let musicGainNode = null;
let musicTimerId = null;
let noteStep = 0;

let bgmAudioEl = null;
let bgmFileReady = false;
let bgmProbeStarted = false;
let isSpeakingWord = false;

const WINTER_MELODY = [
  523.25, 659.25, 783.99, 659.25,
  587.33, 698.46, 880.00, 698.46,
  523.25, 659.25, 783.99, 1046.50,
  783.99, 659.25, 587.33, 493.88
];

function getThemeFolder() {
  return EVENT_THEMES[state.eventTheme]?.folder || './vocab_game/ảnh/noel';
}

export function applyEventThemeAssets() {
  const folder = getThemeFolder();
  const root = document.documentElement;

  root.style.setProperty('--theme-dir', `"${folder}"`);
  root.style.setProperty('--img-bg-main', `url("${folder}/bg-main.png")`);
  root.style.setProperty('--img-card-pve', `url("${folder}/card-pve.png")`);
  root.style.setProperty('--img-card-pvp', `url("${folder}/card-pvp.png")`);
  root.style.setProperty('--img-card-grammar', `url("${folder}/card-pvp.png")`);
  root.style.setProperty('--img-card-speaking', `url("${folder}/card-pve.png")`);
  root.style.setProperty('--img-btn-primary', 'none');
  root.style.setProperty('--img-btn-primary-hover', 'none');
  root.style.setProperty('--img-btn-secondary', 'none');
  root.style.setProperty('--img-btn-secondary-hover', 'none');
  root.style.setProperty('--img-btn-diff', 'none');
  root.style.setProperty('--img-btn-diff-active', 'none');

  document.querySelectorAll('img[data-theme-img]').forEach((img) => {
    const fileName = img.getAttribute('data-theme-img');
    if (!fileName) return;
    const fallbackFile = img.getAttribute('data-fallback-img') || fileName;
    const themeSpecificArt =
      fileName === 'pve.png' ||
      fileName === 'pvp.png' ||
      fileName.startsWith('mode-');

    const imageCandidates = themeSpecificArt
      ? [
          `${folder}/${fileName}`,
          `${folder}/${fallbackFile}`,
          `./vocab_game/ảnh/noel/${fallbackFile}`,
          `./vocab_game/ảnh/${fallbackFile}`
        ]
      : [
          `./vocab_game/ảnh/${fileName}`,
          `${folder}/${fallbackFile}`,
          `./vocab_game/ảnh/${fallbackFile}`
        ];

    const uniqueCandidates = imageCandidates.filter(
      (src, index) => Boolean(src) && imageCandidates.indexOf(src) === index
    );

    let candidateIndex = 0;
    img.onerror = () => {
      candidateIndex += 1;
      if (uniqueCandidates[candidateIndex]) {
        img.src = uniqueCandidates[candidateIndex];
      } else {
        img.onerror = null;
      }
    };
    img.src = uniqueCandidates[0];
  });

  loadSharedMusicTrack();
}

function loadSharedMusicTrack() {
  if (bgmProbeStarted) return;
  bgmProbeStarted = true;

  if (!bgmAudioEl) {
    bgmAudioEl = new Audio();
    bgmAudioEl.loop = true;
    bgmAudioEl.preload = 'auto';
  }

  const candidates = [
    `${SHARED_MUSIC_DIR}/bgm.mp3`,
    `${SHARED_MUSIC_DIR}/bgm.ogg`,
    `${SHARED_MUSIC_DIR}/bgm.wav`
  ];
  let tryIndex = 0;

  const tryNextCandidate = () => {
    if (tryIndex >= candidates.length) {
      bgmFileReady = false;
      bgmAudioEl.removeAttribute('src');
      syncMusicPlayback();
      return;
    }

    const url = encodeURI(candidates[tryIndex++]);
    const probeAudio = new Audio();

    const onReady = () => {
      cleanup();
      bgmFileReady = true;
      bgmAudioEl.src = url;
      bgmAudioEl.volume = getEffectiveFileMusicVolume();
      syncMusicPlayback();
    };

    const onError = () => {
      cleanup();
      tryNextCandidate();
    };

    const cleanup = () => {
      probeAudio.removeEventListener('canplay', onReady);
      probeAudio.removeEventListener('loadedmetadata', onReady);
      probeAudio.removeEventListener('error', onError);
    };

    probeAudio.addEventListener('canplay', onReady, { once: true });
    probeAudio.addEventListener('loadedmetadata', onReady, { once: true });
    probeAudio.addEventListener('error', onError, { once: true });
    probeAudio.src = url;
    probeAudio.load();
  };

  tryNextCandidate();
}

function getEffectiveFileMusicVolume() {
  if (!state.audio.musicEnabled || state.audio.musicVolume <= 0) return 0;
  const duckFactor = isSpeakingWord ? 0.35 : 1.0;
  return Math.min(1, Math.max(0, state.audio.musicVolume * 0.65 * duckFactor));
}

function ensureAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!audioCtx) {
    audioCtx = new AudioContextClass();
    musicGainNode = audioCtx.createGain();
    musicGainNode.gain.value = getEffectiveMusicGain();
    musicGainNode.connect(audioCtx.destination);
  }

  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }

  return audioCtx;
}

function getEffectiveMusicGain() {
  if (!state.audio.musicEnabled || state.audio.musicVolume <= 0) return 0;
  const duckFactor = isSpeakingWord ? 0.35 : 1.0;
  return state.audio.musicVolume * 0.14 * duckFactor;
}

function playMelodyNote(freq) {
  const ctx = ensureAudioContext();
  if (!ctx || !musicGainNode) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const noteGain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);

  noteGain.gain.setValueAtTime(0.0001, now);
  noteGain.gain.exponentialRampToValueAtTime(0.6, now + 0.04);
  noteGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

  osc.connect(noteGain);
  noteGain.connect(musicGainNode);

  osc.start(now);
  osc.stop(now + 0.45);
}

export function syncMusicPlayback() {
  const shouldPlay = state.audio.musicEnabled && state.audio.musicVolume > 0;

  if (bgmAudioEl) {
    bgmAudioEl.volume = getEffectiveFileMusicVolume();
  }

  if (!shouldPlay) {
    if (bgmAudioEl) bgmAudioEl.pause();
    if (musicTimerId) {
      clearInterval(musicTimerId);
      musicTimerId = null;
    }
    return;
  }

  if (bgmFileReady && bgmAudioEl) {
    if (musicTimerId) {
      clearInterval(musicTimerId);
      musicTimerId = null;
    }
    bgmAudioEl.play().catch(() => {});
    return;
  }

  if (musicGainNode && audioCtx) {
    musicGainNode.gain.setTargetAtTime(getEffectiveMusicGain(), audioCtx.currentTime, 0.04);
  }

  if (!musicTimerId) {
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === 'running') {
      playMelodyNote(WINTER_MELODY[noteStep % WINTER_MELODY.length]);
      noteStep += 1;
    }
    musicTimerId = setInterval(() => {
      if (!state.audio.musicEnabled || state.audio.musicVolume <= 0 || bgmFileReady) return;
      const currentCtx = ensureAudioContext();
      if (!currentCtx || currentCtx.state !== 'running') return;
      playMelodyNote(WINTER_MELODY[noteStep % WINTER_MELODY.length]);
      noteStep += 1;
    }, 520);
  }
}

const SFX_SEQUENCES = {
  correct: { notes: [660, 880], wave: 'sine', noteMs: 95, gapMs: 35, volume: 0.11 },
  wrong: { notes: [220, 165], wave: 'triangle', noteMs: 125, gapMs: 45, volume: 0.10 },
  ult: { notes: [330, 494, 659, 988], wave: 'sawtooth', noteMs: 90, gapMs: 25, volume: 0.075 },
  win: { notes: [523, 659, 784, 1047], wave: 'sine', noteMs: 150, gapMs: 35, volume: 0.10 },
  lose: { notes: [392, 330, 262], wave: 'triangle', noteMs: 180, gapMs: 45, volume: 0.09 }
};

export function playSfx(name) {
  const effect = SFX_SEQUENCES[name];
  if (!effect || typeof window === 'undefined') return;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const startAt = ctx.currentTime + 0.015;
  const noteLength = effect.noteMs / 1000;
  const gapLength = effect.gapMs / 1000;

  effect.notes.forEach((frequency, index) => {
    const start = startAt + index * (noteLength + gapLength);
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = effect.wave;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(effect.volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + noteLength);

    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + noteLength + 0.01);
  });
}

export function syncAudioControlsUI() {
  const voicePct = Math.round(state.audio.voiceVolume * 100);
  const musicPct = Math.round(state.audio.musicVolume * 100);

  const voiceInput = document.getElementById('voice-volume-input');
  const voiceLabel = document.getElementById('voice-volume-label');
  const muteVoiceBtn = document.getElementById('mute-voice-btn');

  if (voiceInput) voiceInput.value = String(voicePct);
  if (voiceLabel) {
    voiceLabel.textContent = state.audio.voiceMuted ? 'Tắt' : `${voicePct}%`;
  }
  if (muteVoiceBtn) {
    muteVoiceBtn.textContent = state.audio.voiceMuted ? 'Bật đọc' : 'Tắt đọc';
  }

  const musicInput = document.getElementById('music-volume-input');
  const musicLabel = document.getElementById('music-volume-label');
  const toggleMusicBtn = document.getElementById('toggle-music-btn');

  if (musicInput) musicInput.value = String(musicPct);
  if (musicLabel) {
    musicLabel.textContent = !state.audio.musicEnabled || musicPct === 0 ? 'Tắt' : `${musicPct}%`;
  }
  if (toggleMusicBtn) {
    toggleMusicBtn.textContent = state.audio.musicEnabled ? 'Tắt nhạc' : 'Bật nhạc';
  }

  syncMusicPlayback();
}

function refreshSpeechVoices() {
  if (!('speechSynthesis' in window)) return [];
  cachedVoices = window.speechSynthesis.getVoices() || [];
  return cachedVoices;
}

if ('speechSynthesis' in window) {
  refreshSpeechVoices();
  if (typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', refreshSpeechVoices);
  } else {
    window.speechSynthesis.onvoiceschanged = refreshSpeechVoices;
  }
}

function detectSpeechConfig(rawText, hintLang = '') {
  const text = String(rawText || '').trim();
  const hasJapanese = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf\uff66-\uff9f]/.test(text);
  const normalizedHint = String(hintLang || '').toLowerCase();

  if (hasJapanese || normalizedHint.startsWith('ja')) {
    return {
      lang: 'ja-JP',
      candidates: ['ja-JP', 'ja_JP', 'ja'],
      rate: 0.92,
      pitch: 1.0
    };
  }

  return {
    lang: 'en-US',
    candidates: ['en-US', 'en_US', 'en-GB', 'en_GB', 'en'],
    rate: 0.98,
    pitch: 1.0
  };
}

function pickBestVoice(candidates) {
  const voices = cachedVoices.length ? cachedVoices : refreshSpeechVoices();
  if (!voices.length) return null;

  const normalizedCandidates = candidates.map((c) => c.toLowerCase().replace('_', '-'));

  for (const cand of normalizedCandidates) {
    const exactMatches = voices.filter((v) => (v.lang || '').toLowerCase().replace('_', '-') === cand);
    if (exactMatches.length) {
      const preferred = exactMatches.find((v) =>
        /google|natural|neural|microsoft|kyoko|otoya|samantha|aria/i.test(v.name)
      );
      return preferred || exactMatches[0];
    }
  }

  for (const cand of normalizedCandidates) {
    const prefix = cand.split('-')[0];
    const prefixMatches = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(prefix));
    if (prefixMatches.length) {
      const preferred = prefixMatches.find((v) => /google|natural|neural|microsoft/i.test(v.name));
      return preferred || prefixMatches[0];
    }
  }

  return null;
}

export function speak(text, lang = '') {
  if (!state.matchActive) return;
  if (state.audio.voiceMuted || state.audio.voiceVolume <= 0) return;

  const cleanText = String(text || '').trim();
  if (!cleanText || !('speechSynthesis' in window)) return;

  const sessionAtCall = state.matchSessionId;
  const config = detectSpeechConfig(cleanText, lang);
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = config.lang;
  utterance.rate = config.rate;
  utterance.pitch = config.pitch;
  utterance.volume = Math.min(1, Math.max(0, state.audio.voiceVolume));

  const voice = pickBestVoice(config.candidates);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  }

  utterance.onstart = () => {
    isSpeakingWord = true;
    syncMusicPlayback();
  };
  utterance.onend = () => {
    isSpeakingWord = false;
    syncMusicPlayback();
  };
  utterance.onerror = () => {
    isSpeakingWord = false;
    syncMusicPlayback();
  };

  window.speechSynthesis.cancel();
  if (window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
  }

  setTimeout(() => {
    if (!state.matchActive || state.matchSessionId !== sessionAtCall) return;
    window.speechSynthesis.speak(utterance);
  }, 30);
}

export const speakWord = speak;

export function updateStatsUI() {
  const playerHpText = document.getElementById('player-hp-text');
  const playerHpBar = document.getElementById('player-hp-bar');
  const playerManaText = document.getElementById('player-mana-text');
  const playerManaBar = document.getElementById('player-mana-bar');
  const pCombo = document.getElementById('player-combo');

  if (playerHpText) playerHpText.textContent = `${state.player.hp}/${state.player.maxHp}`;
  if (playerHpBar) playerHpBar.style.width = `${(state.player.hp / state.player.maxHp) * 100}%`;
  if (playerManaText) playerManaText.textContent = `${state.player.mana}%`;
  if (playerManaBar) playerManaBar.style.width = `${state.player.mana}%`;

  if (pCombo) {
    pCombo.textContent = `${state.player.combo} COMBO`;
    pCombo.classList.toggle('hidden', state.player.combo <= 0);
  }

  const botHpText = document.getElementById('bot-hp-text');
  const botHpBar = document.getElementById('bot-hp-bar');
  const botManaText = document.getElementById('bot-mana-text');
  const botManaBar = document.getElementById('bot-mana-bar');
  const bCombo = document.getElementById('bot-combo');

  if (botHpText) botHpText.textContent = `${state.bot.hp}/${state.bot.maxHp}`;
  if (botHpBar) botHpBar.style.width = `${(state.bot.hp / state.bot.maxHp) * 100}%`;
  if (botManaText) botManaText.textContent = `${state.bot.mana}%`;
  if (botManaBar) botManaBar.style.width = `${state.bot.mana}%`;

  if (bCombo) {
    bCombo.textContent = `${state.bot.combo} COMBO`;
    bCombo.classList.toggle('hidden', state.bot.combo <= 0);
  }
}

export function showPopup(targetId, text) {
  const el = document.getElementById(targetId);
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 1200);
}

export function renderQuestionBoard(qData, roundNum) {
  const roundBadge = document.getElementById('round-badge');
  const wordReading = document.getElementById('word-reading');
  const wordMain = document.getElementById('word-main');

  if (roundBadge) {
    roundBadge.textContent =
      state.computedMaxRounds > 0 ? `HIỆP ${roundNum} / ${state.computedMaxRounds}` : `HIỆP ${roundNum}`;
  }
  if (wordReading) wordReading.textContent = qData?.target?.reading || '';
  if (wordMain) wordMain.textContent = qData?.target?.word || '';

  const optionBtns = document.querySelectorAll('.option-btn');
  optionBtns.forEach((btn, idx) => {
    const text = qData?.options?.[idx] ?? '';
    btn.textContent = `${['A', 'B', 'C', 'D'][idx]}. ${text}`;
    btn.className = 'option-btn';
    btn.disabled = false;
  });
}

export function exitMatchToHome() {
  isSpeakingWord = false;
  state.matchActive = false;
  state.roundResolved = true;
  bumpMatchSession();
  clearActiveTimers();
  syncMusicPlayback();

  if (
    state.gameMode === 'PVP' &&
    state.pvp.socket &&
    state.pvp.socket.readyState === WebSocket.OPEN &&
    state.pvp.roomCode
  ) {
    state.pvp.intentionalLeave = true;
    sendPvpMessage({ type: 'LEAVE_ROOM', roomCode: state.pvp.roomCode });
  }

  state.gameMode = 'PVE';
  state.pvp.roomCode = '';
  state.pvp.role = '';

  showOnlyScreen('mode-screen');
}

export const goHomeScreen = exitMatchToHome;

export function handlePlayAgain() {
  isSpeakingWord = false;
  state.matchActive = false;
  bumpMatchSession();
  clearActiveTimers();
  syncMusicPlayback();

  if (state.gameMode === 'PVP') {
    const selectedVocab = getVocabList().filter((w) => w.selected);
    const pool = selectedVocab.length >= 4 ? selectedVocab : state.activeStudyList;
    const maxHp = state.hpMode === 'AUTO'
      ? calculateBalancedHp(pool.length)
      : parseInt(state.hpMode, 10);
    const maxRounds = state.roundMode === 'AUTO'
      ? pool.length
      : parseInt(state.roundMode, 10);

    sendPvpMessage({
      type: 'START_MATCH',
      roomCode: state.pvp.roomCode,
      vocabList: pool,
      roundDuration: state.roundDuration,
      maxHp,
      maxRounds
    });

    const logEl = document.getElementById('battle-log');
    if (logEl) logEl.textContent = 'Đang khởi tạo trận đấu lại PvP...';
    showOnlyScreen('combat-screen');
    return;
  }

  startPveMatch();
}

function showLobbyVocabGuide(message) {
  const warningEl = document.getElementById('vocab-warning');
  if (warningEl) {
    warningEl.classList.remove('hidden');
    const span = warningEl.querySelector('span');
    if (span) {
      span.textContent = message;
    } else {
      warningEl.textContent = message;
    }
  }
  const previewEl = document.getElementById('hp-preview-text');
  if (previewEl) {
    previewEl.textContent = message;
  }
}

export function initUiEvents() {
  applyEventThemeAssets();

  const unlockAudioOnce = () => {
    ensureAudioContext();
    syncMusicPlayback();
  };
  document.addEventListener('pointerdown', unlockAudioOnce, { once: true });
  document.addEventListener('keydown', unlockAudioOnce, { once: true });

  const gearBtn = document.getElementById('audio-settings-btn');
  const popover = document.getElementById('audio-settings-popover');
  const closePopoverBtn = document.getElementById('close-audio-popover-btn');

  const setPopoverOpen = (open) => {
    if (!popover || !gearBtn) return;
    popover.classList.toggle('hidden', !open);
    gearBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    gearBtn.classList.toggle('open', open);
  };

  gearBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isCurrentlyOpen = popover && !popover.classList.contains('hidden');
    setPopoverOpen(!isCurrentlyOpen);
  });

  closePopoverBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    setPopoverOpen(false);
  });

  document.addEventListener('click', (e) => {
    if (!popover || popover.classList.contains('hidden')) return;
    if (!popover.contains(e.target) && e.target !== gearBtn) {
      setPopoverOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setPopoverOpen(false);
    }
  });

  syncAudioControlsUI();

  const voiceVolumeInput = document.getElementById('voice-volume-input');
  voiceVolumeInput?.addEventListener('input', () => {
    const val = parseInt(voiceVolumeInput.value, 10) / 100;
    state.audio.voiceVolume = val;
    if (val > 0) state.audio.voiceMuted = false;
    syncAudioControlsUI();
    saveVocabSnapshot(getVocabList());
  });

  document.getElementById('mute-voice-btn')?.addEventListener('click', () => {
    state.audio.voiceMuted = !state.audio.voiceMuted;
    if (state.audio.voiceMuted) {
      isSpeakingWord = false;
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    }
    syncAudioControlsUI();
    saveVocabSnapshot(getVocabList());
  });

  const musicVolumeInput = document.getElementById('music-volume-input');
  musicVolumeInput?.addEventListener('input', () => {
    const val = parseInt(musicVolumeInput.value, 10) / 100;
    state.audio.musicVolume = val;
    if (val > 0) state.audio.musicEnabled = true;
    syncAudioControlsUI();
    saveVocabSnapshot(getVocabList());
  });

  document.getElementById('toggle-music-btn')?.addEventListener('click', () => {
    state.audio.musicEnabled = !state.audio.musicEnabled;
    if (state.audio.musicEnabled && state.audio.musicVolume <= 0) {
      state.audio.musicVolume = 0.35;
    }
    syncAudioControlsUI();
    saveVocabSnapshot(getVocabList());
  });

  const playAgainBtn = document.getElementById('play-again-btn');
  const homeBtn = document.getElementById('home-btn');
  const restartBtn = document.getElementById('restart-btn');

  if (playAgainBtn) playAgainBtn.onclick = handlePlayAgain;
  if (homeBtn) homeBtn.onclick = exitMatchToHome;
  if (restartBtn) restartBtn.onclick = exitMatchToHome;

  document.getElementById('select-pve-btn')?.addEventListener('click', () => {
    state.gameMode = 'PVE';
    setSelectedMode('vocab');
    showOnlyScreen('lobby-screen');
  });

  document.getElementById('select-pvp-btn')?.addEventListener('click', () => {
    state.gameMode = 'PVP';
    setSelectedMode('pvp');
    showOnlyScreen('pvp-placeholder-screen');
  });

  document.getElementById('select-speaking-btn')?.addEventListener('click', () => {
    state.gameMode = 'SPEAKING';
    setSelectedMode('speaking');
    showOnlyScreen('speaking-screen');
  });

  document.getElementById('sp-btn-back-menu')?.addEventListener('click', exitMatchToHome);

  document.getElementById('start-btn')?.addEventListener('click', () => {
    const fullList = getVocabList();
    const selectedVocab = Array.isArray(fullList)
      ? fullList.filter((item) => item && item.selected)
      : [];

    if (selectedVocab.length < 4) {
      showLobbyVocabGuide(
        `Cần chọn ít nhất 4 từ vựng (hiện mới chọn ${selectedVocab.length} từ). Hãy tick chọn thêm từ hoặc bấm "Chọn tất cả" / "Khôi phục mẫu".`
      );
      return;
    }

    if (state.gameMode === 'PVP') {
      const maxHp = state.hpMode === 'AUTO'
        ? calculateBalancedHp(selectedVocab.length)
        : parseInt(state.hpMode, 10);
      const maxRounds = state.roundMode === 'AUTO'
        ? selectedVocab.length
        : parseInt(state.roundMode, 10);

      sendPvpMessage({
        type: 'START_MATCH',
        roomCode: state.pvp.roomCode,
        vocabList: selectedVocab,
        roundDuration: state.roundDuration,
        maxHp,
        maxRounds
      });

      const logEl = document.getElementById('battle-log');
      if (logEl) logEl.textContent = 'Đang khởi tạo trận đấu PvP...';
      showOnlyScreen('combat-screen');
      return;
    }

    state.gameMode = 'PVE';
    startPveMatch();
  });

  document.getElementById('pvp-back-btn')?.addEventListener('click', exitMatchToHome);
  document.getElementById('back-to-mode-btn')?.addEventListener('click', exitMatchToHome);

  document.getElementById('speak-btn')?.addEventListener('click', () => {
    if (!state.matchActive) return;
    if (state.currentQuestion?.target) {
      const target = state.currentQuestion.target;
      const textToSpeak = target.reading && /[\u4e00-\u9faf]/.test(target.word)
        ? target.reading
        : target.word;
      speak(textToSpeak, target.lang);
    }
  });

  document.getElementById('hp-mode-select')?.addEventListener('change', (e) => {
    state.hpMode = e.target.value;
    updateHpPreview();
    saveVocabSnapshot(getVocabList());
  });

  document.getElementById('max-rounds-select')?.addEventListener('change', (e) => {
    state.roundMode = e.target.value;
    saveVocabSnapshot(getVocabList());
  });

  const roundTimeInput = document.getElementById('round-time-input');
  roundTimeInput?.addEventListener('input', () => {
    state.roundDuration = parseInt(roundTimeInput.value, 10);
    const label = document.getElementById('round-time-label');
    if (label) label.textContent = `${state.roundDuration} giây`;
    saveVocabSnapshot(getVocabList());
  });

  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.currentDifficulty = btn.dataset.level;
      saveVocabSnapshot(getVocabList());
    });
  });
}
