import {
  state,
  showOnlyScreen,
  getBotConfig,
  calculateBalancedHp,
  bumpMatchSession,
  clearActiveTimers
} from '../core/gameState.js';
import { getVocabList } from '../vocabulary/vocabManager.js';
import { playSfx, syncMusicPlayback, exitMatchToHome } from '../ui/uiController.js';

let roundDurationMs = 10000;
let lastTargetWord = '';
let vocabQueue = [];

function getCombatEls() {
  return {
    roundBadge: document.getElementById('round-badge'),
    timerText: document.getElementById('timer-text'),
    timerBar: document.getElementById('timer-bar'),
    playerDisplayName: document.getElementById('player-display-name'),
    botName: document.getElementById('bot-name'),
    playerHpText: document.getElementById('player-hp-text'),
    playerHpBar: document.getElementById('player-hp-bar'),
    playerManaText: document.getElementById('player-mana-text'),
    playerManaBar: document.getElementById('player-mana-bar'),
    playerCombo: document.getElementById('player-combo'),
    botHpText: document.getElementById('bot-hp-text'),
    botHpBar: document.getElementById('bot-hp-bar'),
    botManaText: document.getElementById('bot-mana-text'),
    botManaBar: document.getElementById('bot-mana-bar'),
    botCombo: document.getElementById('bot-combo'),
    wordReading: document.getElementById('word-reading'),
    wordMain: document.getElementById('word-main'),
    optionsGrid: document.getElementById('options-grid'),
    battleLog: document.getElementById('battle-log'),
    playerDmgPopup: document.getElementById('player-dmg-popup'),
    botDmgPopup: document.getElementById('bot-dmg-popup')
  };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function detectSpeechLang(text) {
  const s = String(text || '');
  if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(s)) return 'ja-JP';
  return 'en-US';
}

export function speakVocab(text) {
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  if (state.audio.voiceMuted || Number(state.audio.voiceVolume) <= 0) return;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text));
    utterance.lang = detectSpeechLang(text);
    utterance.volume = Math.max(0, Math.min(1, Number(state.audio.voiceVolume) || 1));
    utterance.rate = utterance.lang === 'ja-JP' ? 0.92 : 0.98;
    window.speechSynthesis.speak(utterance);
  } catch {}
}

function showDamagePopup(target, text, type = 'hit') {
  const els = getCombatEls();
  const popup = target === 'player' ? els.playerDmgPopup : els.botDmgPopup;
  if (!popup) return;

  popup.textContent = text;
  popup.className = 'dmg-popup';
  if (type === 'crit') popup.classList.add('dmg-crit');
  else if (type === 'heal') popup.classList.add('dmg-heal');
  else if (type === 'miss') popup.classList.add('dmg-miss');

  popup.classList.remove('hidden');
  void popup.offsetWidth;
  popup.classList.add('show');

  clearTimeout(popup._hideTimer);
  popup._hideTimer = setTimeout(() => {
    popup.classList.remove('show');
    popup.classList.add('hidden');
  }, 850);
}

function updateCombatBars() {
  const els = getCombatEls();
  const pHpPct = Math.max(0, Math.min(100, (state.player.hp / Math.max(1, state.player.maxHp)) * 100));
  const bHpPct = Math.max(0, Math.min(100, (state.bot.hp / Math.max(1, state.bot.maxHp)) * 100));
  const pManaPct = Math.max(0, Math.min(100, state.player.mana));
  const bManaPct = Math.max(0, Math.min(100, state.bot.mana));

  if (els.playerHpText) {
    els.playerHpText.textContent = `${Math.max(0, Math.ceil(state.player.hp))}/${state.player.maxHp}`;
  }
  if (els.playerHpBar) els.playerHpBar.style.width = `${pHpPct}%`;
  if (els.playerManaText) els.playerManaText.textContent = `${Math.floor(pManaPct)}%`;
  if (els.playerManaBar) els.playerManaBar.style.width = `${pManaPct}%`;

  if (els.botHpText) {
    els.botHpText.textContent = `${Math.max(0, Math.ceil(state.bot.hp))}/${state.bot.maxHp}`;
  }
  if (els.botHpBar) els.botHpBar.style.width = `${bHpPct}%`;
  if (els.botManaText) els.botManaText.textContent = `${Math.floor(bManaPct)}%`;
  if (els.botManaBar) els.botManaBar.style.width = `${bManaPct}%`;

  if (els.playerCombo) {
    if (state.player.combo >= 2) {
      els.playerCombo.textContent = `${state.player.combo} COMBO`;
      els.playerCombo.classList.remove('hidden');
    } else {
      els.playerCombo.classList.add('hidden');
    }
  }

  if (els.botCombo) {
    if (state.bot.combo >= 2) {
      els.botCombo.textContent = `${state.bot.combo} COMBO`;
      els.botCombo.classList.remove('hidden');
    } else {
      els.botCombo.classList.add('hidden');
    }
  }
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function refillVocabQueue(pool) {
  vocabQueue = shuffleArray(Array.isArray(pool) ? pool : []);
}

function takeNextTargetFromPool(pool) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  if (vocabQueue.length === 0) {
    return null;
  }
  const target = vocabQueue.shift();
  lastTargetWord = target ? target.word : '';
  return target;
}

function buildQuestionFromPool(pool) {
  const target = takeNextTargetFromPool(pool);
  if (!target) return null;
  const distractors = shuffleArray(pool.filter((item) => item !== target)).slice(0, 3);
  const optionItems = shuffleArray([target, ...distractors]);
  const correctIndex = optionItems.findIndex((item) => item === target);

  return {
    target,
    options: optionItems.map((item) => item.meaning),
    correctIndex
  };
}

function applyDamage(attacker, rawDamage, isUlt = false) {
  const dmg = Math.max(10, Math.round(rawDamage));
  if (attacker === 'player') {
    state.bot.hp = Math.max(0, state.bot.hp - dmg);
    showDamagePopup('bot', isUlt ? `ULT -${dmg}!` : `-${dmg}`, isUlt ? 'crit' : 'hit');
  } else {
    state.player.hp = Math.max(0, state.player.hp - dmg);
    showDamagePopup('player', isUlt ? `ULT -${dmg}!` : `-${dmg}`, isUlt ? 'crit' : 'hit');
  }
  updateCombatBars();
}

function finalizeMatchByRemainingHp() {
  if (state.player.hp > state.bot.hp) {
    finishCombat('WIN');
  } else if (state.bot.hp > state.player.hp) {
    finishCombat('LOSE');
  } else {
    finishCombat('DRAW');
  }
}

export function checkBattleEnd() {
  const totalRounds = Math.max(1, Number(state.computedMaxRounds) || state.activeStudyList.length || 1);
  const finishedAllWords =
    state.round >= totalRounds && state.roundResolved && vocabQueue.length === 0;

  if (!finishedAllWords) {
    return false;
  }

  finalizeMatchByRemainingHp();
  return true;
}

export function scheduleNextRound(sessionId, delayMs = 1350) {
  if (state.nextRoundTimeout !== null) {
    clearTimeout(state.nextRoundTimeout);
    state.nextRoundTimeout = null;
  }
  const totalRounds = Math.max(1, Number(state.computedMaxRounds) || state.activeStudyList.length || 1);

  state.nextRoundTimeout = setTimeout(() => {
    if (!state.matchActive || sessionId !== state.matchSessionId) return;
    if (state.round >= totalRounds || vocabQueue.length === 0) {
      checkBattleEnd();
      return;
    }
    state.round += 1;
    startRound(sessionId);
  }, delayMs);
}

function triggerBotAttackIfReady() {
  const botCfg = getBotConfig();
  if (state.bot.mana >= 100) {
    state.bot.mana = 0;
    const ultDmg = Math.max(25, Math.round(botCfg.baseDamage * 1.1));
    applyDamage('bot', ultDmg, true);
    playSfx('ult');
    const els = getCombatEls();
    if (els.battleLog) {
      els.battleLog.textContent = `${botCfg.name} tung Tuyệt Kỹ gây ${ultDmg} sát thương!`;
    }
  }
}

function recordWrongWord(wordObj) {
  if (!wordObj) return;
  const alreadyLogged = state.wrongWords.some((w) => w.word === wordObj.word && w.meaning === wordObj.meaning);
  if (!alreadyLogged) {
    state.wrongWords.push(wordObj);
  }
}

export function handlePlayerOptionClick(idx) {
  const sessionId = state.matchSessionId;
  if (!state.matchActive || state.roundResolved || !state.currentQuestion) return;
  state.roundResolved = true;
  clearActiveTimers();

  const els = getCombatEls();
  const btns = els.optionsGrid ? Array.from(els.optionsGrid.querySelectorAll('.option-btn')) : [];
  btns.forEach((btn) => {
    btn.disabled = true;
  });

  const isCorrect = idx === state.currentQuestion.correctIndex;
  if (btns[state.currentQuestion.correctIndex]) {
    btns[state.currentQuestion.correctIndex].classList.add('correct');
  }

  if (isCorrect) {
    playSfx('correct');
    state.player.combo += 1;
    state.bot.combo = 0;
    const elapsed = performance.now() - state.roundStartTime;
    const speedBonus = Math.max(0.85, 1.12 - (elapsed / Math.max(1, roundDurationMs)) * 0.22);
    const comboMult = 1 + Math.min(0.25, (state.player.combo - 1) * 0.04);
    const dmg = Math.round(50 * speedBonus * comboMult);

    state.player.mana = Math.min(100, state.player.mana + 20);
    applyDamage('player', dmg, false);

    let ultText = '';
    if (state.player.mana >= 100) {
      state.player.mana = 0;
      const ultDmg = Math.max(25, Math.round(dmg * 0.65));
      applyDamage('player', ultDmg, true);
      playSfx('ult');
      ultText = ` + TUYỆT KỸ ${ultDmg} sát thương!`;
    }

    if (els.battleLog) {
      els.battleLog.textContent = `Chính xác! Bạn gây ${dmg} sát thương${ultText}`;
    }
  } else {
    playSfx('wrong');
    if (btns[idx]) btns[idx].classList.add('wrong');
    state.player.combo = 0;
    state.bot.combo += 1;
    recordWrongWord(state.currentQuestion.target);

    const botCfg = getBotConfig();
    state.bot.mana = Math.min(100, state.bot.mana + 25);
    applyDamage('bot', botCfg.baseDamage, false);
    triggerBotAttackIfReady();

    if (els.battleLog) {
      els.battleLog.textContent = `Sai rồi! "${state.currentQuestion.target.word}" = "${state.currentQuestion.target.meaning}". ${botCfg.name} phản công!`;
    }
  }

  updateCombatBars();
  scheduleNextRound(sessionId, 1400);
}

export function handleRoundTimeout(sessionId) {
  if (!state.matchActive || sessionId !== state.matchSessionId) return;
  if (state.roundResolved || !state.currentQuestion) return;
  state.roundResolved = true;
  clearActiveTimers();
  playSfx('wrong');

  const els = getCombatEls();
  const btns = els.optionsGrid ? Array.from(els.optionsGrid.querySelectorAll('.option-btn')) : [];
  btns.forEach((btn) => {
    btn.disabled = true;
  });
  if (btns[state.currentQuestion.correctIndex]) {
    btns[state.currentQuestion.correctIndex].classList.add('correct');
  }

  state.player.combo = 0;
  state.bot.combo += 1;
  recordWrongWord(state.currentQuestion.target);

  const botCfg = getBotConfig();
  state.bot.mana = Math.min(100, state.bot.mana + 25);
  applyDamage('bot', botCfg.baseDamage, false);
  triggerBotAttackIfReady();

  if (els.battleLog) {
    els.battleLog.textContent = `Hết giờ! Đáp án đúng là "${state.currentQuestion.target.meaning}".`;
  }

  updateCombatBars();
  scheduleNextRound(sessionId, 1400);
}

function startRound(sessionId = state.matchSessionId) {
  if (!state.matchActive || sessionId !== state.matchSessionId) return;
  clearActiveTimers();
  state.roundResolved = false;

  const els = getCombatEls();
  const pool =
    Array.isArray(state.activeStudyList) && state.activeStudyList.length >= 4
      ? state.activeStudyList
      : state.selectedVocab.length >= 4
      ? state.selectedVocab
      : state.vocabList;

  state.currentQuestion = buildQuestionFromPool(pool);
  if (!state.currentQuestion) {
    state.roundResolved = true;
    checkBattleEnd();
    return;
  }

  if (els.roundBadge) {
    els.roundBadge.textContent = `HIỆP ${state.round}/${state.computedMaxRounds}`;
  }
  if (els.wordMain) els.wordMain.textContent = state.currentQuestion.target.word;
  if (els.wordReading) els.wordReading.textContent = state.currentQuestion.target.reading || '';

  speakVocab(state.currentQuestion.target.reading || state.currentQuestion.target.word);

  const labels = ['A', 'B', 'C', 'D'];
  if (els.optionsGrid) {
    const btns = Array.from(els.optionsGrid.querySelectorAll('.option-btn'));
    btns.forEach((btn, idx) => {
      btn.disabled = false;
      btn.className = 'option-btn';
      btn.textContent = `${labels[idx]}. ${state.currentQuestion.options[idx] ?? ''}`;
    });
  }

  roundDurationMs = Math.max(3, Number(state.roundDuration) || 10) * 1000;
  state.roundStartTime = performance.now();

  if (els.timerText) els.timerText.textContent = `${(roundDurationMs / 1000).toFixed(1)}s`;
  if (els.timerBar) els.timerBar.style.width = '100%';

  state.timerInterval = setInterval(() => {
    if (!state.matchActive || sessionId !== state.matchSessionId) {
      clearActiveTimers();
      return;
    }
    const elapsed = performance.now() - state.roundStartTime;
    const remainingMs = Math.max(0, roundDurationMs - elapsed);
    const pct = (remainingMs / roundDurationMs) * 100;

    if (els.timerText) els.timerText.textContent = `${(remainingMs / 1000).toFixed(1)}s`;
    if (els.timerBar) els.timerBar.style.width = `${pct}%`;

    if (remainingMs <= 0) {
      handleRoundTimeout(sessionId);
    }
  }, 60);

  const botCfg = getBotConfig();
  const botDelay = Math.min(roundDurationMs - 800, Math.max(1200, botCfg.reactionMs));
  state.botTimeout = setTimeout(() => {
    if (!state.matchActive || sessionId !== state.matchSessionId) return;
    if (state.roundResolved || !state.currentQuestion) return;
    if (Math.random() < botCfg.accuracy) {
      state.bot.combo += 1;
      state.bot.mana = Math.min(100, state.bot.mana + 20);
      applyDamage('bot', Math.round(botCfg.baseDamage * 0.65), false);
      triggerBotAttackIfReady();
      if (els.battleLog && !state.roundResolved) {
        els.battleLog.textContent = `${botCfg.name} trả lời nhanh và gây sát thương!`;
      }
    }
  }, botDelay);
}

export function startCombatMatch() {
  const fullList = getVocabList();
  const selectedPool = Array.isArray(fullList)
    ? fullList.filter((item) => item && item.selected)
    : [];

  if (Array.isArray(fullList) && fullList.length > 0) {
    state.vocabList = fullList;
  }
  state.selectedVocab = selectedPool;

  const els = getCombatEls();
  if (selectedPool.length < 4) {
    const guideMsg = `Bạn đang chọn ${selectedPool.length}/4 từ vựng. Hãy chọn ít nhất 4 từ để bắt đầu trận đấu!`;
    const warningEl = document.getElementById('vocab-warning');
    if (warningEl) {
      warningEl.classList.remove('hidden');
      const span = warningEl.querySelector('span');
      if (span) span.textContent = guideMsg;
    }
    const previewEl = document.getElementById('hp-preview-text');
    if (previewEl) previewEl.textContent = guideMsg;
    if (els.battleLog) els.battleLog.textContent = guideMsg;
    return;
  }

  state.activeStudyList = [...selectedPool];
  refillVocabQueue(state.activeStudyList);

  const botCfg = getBotConfig();
  const baseHp =
    state.hpMode === 'AUTO'
      ? calculateBalancedHp(selectedPool.length)
      : Number(state.hpMode) || 1000;

  state.computedMaxHp = baseHp;
  state.player = { hp: baseHp, maxHp: baseHp, mana: 0, combo: 0 };
  state.bot = { hp: baseHp, maxHp: baseHp, mana: 0, combo: 0 };
  state.round = 1;
  state.computedMaxRounds = selectedPool.length;
  state.wrongWords = [];
  state.matchActive = true;
  lastTargetWord = '';

  const sessionId = bumpMatchSession();

  if (els.playerDisplayName) els.playerDisplayName.textContent = state.playerName || 'Bạn (Player)';
  if (els.botName) els.botName.textContent = botCfg.name;
  if (els.battleLog) {
    els.battleLog.textContent = `Trận đấu bắt đầu! Ôn đủ ${selectedPool.length} từ đã chọn để phân định thắng thua!`;
  }

  updateCombatBars();
  showOnlyScreen('combat-screen');
  state.matchActive = true;
  syncMusicPlayback();
  startRound(sessionId);
}

export function startPveMatch() {
  return startCombatMatch();
}

export function finishCombat(outcome, customReason = '') {
  state.matchActive = false;
  bumpMatchSession();
  clearActiveTimers();

  const titleEl = document.getElementById('result-title');
  const descEl = document.getElementById('result-desc');
  const wrongBox = document.getElementById('wrong-words-box');
  const wrongList = document.getElementById('wrong-words-list');
  const opponentLabel = state.gameMode === 'PVP' ? (state.pvp.opponentName || 'Đối thủ') : getBotConfig().name;

  if (outcome === 'WIN') {
    playSfx('win');
    if (titleEl) titleEl.textContent = '🏆 CHIẾN THẮNG RỰC RỠ!';
    if (descEl) {
      descEl.textContent =
        customReason ||
        `Bạn đã hoàn thành ${state.computedMaxRounds} từ và còn nhiều HP hơn ${opponentLabel}!`;
    }
  } else if (outcome === 'DRAW') {
    if (titleEl) titleEl.textContent = '🤝 HOÀ NHAU KỊCH TÍNH!';
    if (descEl) {
      descEl.textContent =
        customReason ||
        `Sau ${state.computedMaxRounds} từ đã chọn, hai bên có HP còn lại bằng nhau.`;
    }
  } else {
    playSfx('lose');
    if (titleEl) titleEl.textContent = '💥 BẠN ĐÃ THUA TRẬN!';
    if (descEl) {
      descEl.textContent =
        customReason ||
        `Sau ${state.computedMaxRounds} từ đã chọn, ${opponentLabel} có HP còn lại cao hơn. Hãy ôn lại các từ sai nhé!`;
    }
  }

  if (wrongBox && wrongList) {
    wrongList.innerHTML = '';
    if (state.wrongWords.length > 0) {
      wrongBox.classList.remove('hidden');
      state.wrongWords.forEach((item) => {
        const li = document.createElement('li');
        const readingPart = item.reading ? ` (${escapeHtml(item.reading)})` : '';
        li.innerHTML = `<strong>${escapeHtml(item.word)}</strong>${readingPart} — <span>${escapeHtml(item.meaning)}</span>`;
        wrongList.appendChild(li);
      });
    } else {
      wrongBox.classList.add('hidden');
    }
  }

  showOnlyScreen('gameover-screen');
  syncMusicPlayback();
}

export function endGame(outcome, customReason = '') {
  return finishCombat(outcome, customReason);
}

export function initCombatEvents() {
  const els = getCombatEls();

  document.getElementById('speak-btn')?.addEventListener('click', () => {
    if (!state.currentQuestion?.target) return;
    speakVocab(state.currentQuestion.target.reading || state.currentQuestion.target.word);
  });

  if (els.optionsGrid) {
    els.optionsGrid.querySelectorAll('.option-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.index);
        handlePlayerOptionClick(idx);
      });
    });
  }

  document.getElementById('restart-btn')?.addEventListener('click', exitMatchToHome);
  document.getElementById('home-btn')?.addEventListener('click', exitMatchToHome);
}
