import {
  state,
  clearActiveTimers,
  showOnlyScreen,
  calculateBalancedHp,
  saveVocabSnapshot
} from '../core/gameState.js';
import { getVocabList, updateHpPreview } from '../vocabulary/vocabManager.js';
import { startPveMatch } from '../combat/combatEngine.js';
import { sendPvpMessage } from '../multiplayer/pvpClient.js';

let cachedVoices = [];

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

  const normalizedCandidates = candidates.map(c => c.toLowerCase().replace('_', '-'));

  for (const cand of normalizedCandidates) {
    const exactMatches = voices.filter(v => (v.lang || '').toLowerCase().replace('_', '-') === cand);
    if (exactMatches.length) {
      const preferred = exactMatches.find(v =>
        /google|natural|neural|microsoft|kyoko|otoya|samantha|aria/i.test(v.name)
      );
      return preferred || exactMatches[0];
    }
  }

  for (const cand of normalizedCandidates) {
    const prefix = cand.split('-')[0];
    const prefixMatches = voices.filter(v => (v.lang || '').toLowerCase().startsWith(prefix));
    if (prefixMatches.length) {
      const preferred = prefixMatches.find(v => /google|natural|neural|microsoft/i.test(v.name));
      return preferred || prefixMatches[0];
    }
  }

  return null;
}

export function speak(text, lang = '') {
  const cleanText = String(text || '').trim();
  if (!cleanText || !('speechSynthesis' in window)) return;

  const config = detectSpeechConfig(cleanText, lang);
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = config.lang;
  utterance.rate = config.rate;
  utterance.pitch = config.pitch;
  utterance.volume = 1.0;

  const voice = pickBestVoice(config.candidates);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  }

  window.speechSynthesis.cancel();
  if (window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
  }

  setTimeout(() => {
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

export function goHomeScreen() {
  clearActiveTimers();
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

  const modeLabel = document.getElementById('selected-mode-label');
  if (modeLabel) modeLabel.textContent = 'PvE (Đấu với Bot)';

  showOnlyScreen('mode-screen');
}

export function handlePlayAgain() {
  clearActiveTimers();

  if (state.gameMode === 'PVP') {
    const selectedVocab = getVocabList().filter(w => w.selected);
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

export function initUiEvents() {
  const playAgainBtn = document.getElementById('play-again-btn');
  const homeBtn = document.getElementById('home-btn');
  const restartBtn = document.getElementById('restart-btn');

  if (playAgainBtn) playAgainBtn.onclick = handlePlayAgain;
  if (homeBtn) homeBtn.onclick = goHomeScreen;
  if (restartBtn) restartBtn.onclick = goHomeScreen;

  document.getElementById('select-pve-btn')?.addEventListener('click', () => {
    state.gameMode = 'PVE';
    const modeLabel = document.getElementById('selected-mode-label');
    if (modeLabel) modeLabel.textContent = 'PvE (Đấu với Bot)';
    showOnlyScreen('lobby-screen');
  });

  document.getElementById('select-pvp-btn')?.addEventListener('click', () => {
    const modeLabel = document.getElementById('selected-mode-label');
    if (modeLabel) modeLabel.textContent = 'PvP (Phòng & Mã phòng)';
    showOnlyScreen('pvp-placeholder-screen');
  });

  document.getElementById('pvp-back-btn')?.addEventListener('click', goHomeScreen);
  document.getElementById('back-to-mode-btn')?.addEventListener('click', goHomeScreen);

  document.getElementById('speak-btn')?.addEventListener('click', () => {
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

  document.querySelectorAll('.diff-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.currentDifficulty = btn.dataset.level;
      saveVocabSnapshot(getVocabList());
    });
  });
}