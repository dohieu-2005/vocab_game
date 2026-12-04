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

export function speak(text, lang) {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    window.speechSynthesis.speak(u);
  }
}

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
  if (wordReading) wordReading.textContent = qData.target.reading || '';
  if (wordMain) wordMain.textContent = qData.target.word;

  const optionBtns = document.querySelectorAll('.option-btn');
  optionBtns.forEach((btn, idx) => {
    btn.textContent = `${['A', 'B', 'C', 'D'][idx]}. ${qData.options[idx]}`;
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
    if (state.currentQuestion) {
      speak(state.currentQuestion.target.reading || state.currentQuestion.target.word, state.currentQuestion.target.lang);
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