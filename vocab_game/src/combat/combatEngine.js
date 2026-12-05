import {
  state,
  BOT_LEVELS,
  clearActiveTimers,
  bumpMatchSession,
  showOnlyScreen,
  calculateBalancedHp
} from '../core/gameState.js';
import { getVocabList, getNextVocabWord, buildQuestionFromPool } from '../vocabulary/vocabManager.js';
import { updateStatsUI, showPopup, renderQuestionBoard, speak } from '../ui/uiController.js';
import { sendPvpMessage } from '../multiplayer/pvpClient.js';

function setTextSafe(id, value) {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = value;
  }
}

function triggerWordSpeech(wordItem) {
  if (!wordItem) return;
  const textToSpeak = wordItem.reading && /[\u4e00-\u9faf]/.test(wordItem.word)
    ? wordItem.reading
    : wordItem.word;
  speak(textToSpeak, wordItem.lang);
}

function addWrongWordUnique(wordItem) {
  if (!wordItem) return;
  const exists = state.wrongWords.some(w =>
    (w.id !== undefined && wordItem.id !== undefined && w.id === wordItem.id) ||
    (w.word === wordItem.word && w.meaning === wordItem.meaning)
  );
  if (!exists) {
    state.wrongWords.push(wordItem);
  }
}

function isSessionValid(sessionId) {
  return state.matchActive && state.matchSessionId === sessionId;
}

export function calcDamage(time, combo, mana) {
  const critThreshold = state.roundDuration * 0.25;
  const slowThreshold = state.roundDuration * 0.6;
  const speedMult = time <= critThreshold ? 1.5 : time > slowThreshold ? 0.8 : 1.0;
  const comboMult = 1 + Math.min(combo, 10) * 0.1;
  const isUlt = mana >= 100;
  const skillMult = isUlt ? 1.8 : 1.0;

  return {
    dmg: Math.round(100 * speedMult * comboMult * skillMult),
    isCrit: time <= critThreshold,
    isUlt
  };
}

export function startPveMatch() {
  state.activeStudyList = getVocabList().filter(w => w.selected);
  if (state.activeStudyList.length < 4) return;

  const sessionId = bumpMatchSession();
  clearActiveTimers();

  state.gameMode = 'PVE';
  state.matchActive = true;
  state.questionQueue = [...state.activeStudyList].sort(() => Math.random() - 0.5);
  state.computedMaxHp = state.hpMode === 'AUTO'
    ? calculateBalancedHp(state.activeStudyList.length)
    : parseInt(state.hpMode, 10);
  state.computedMaxRounds = state.roundMode === 'AUTO'
    ? state.activeStudyList.length
    : parseInt(state.roundMode, 10);

  state.player = { hp: state.computedMaxHp, maxHp: state.computedMaxHp, mana: 0, combo: 0 };
  state.bot = { hp: state.computedMaxHp, maxHp: state.computedMaxHp, mana: 0, combo: 0 };
  state.wrongWords = [];
  state.round = 1;

  setTextSafe('player-display-name', 'Bạn (Player)');
  setTextSafe('bot-name', BOT_LEVELS[state.currentDifficulty]?.name || 'Bot Thành Thạo');
  setTextSafe('battle-log', 'Trận đấu bắt đầu!');

  showOnlyScreen('combat-screen');
  state.matchActive = true;
  state.matchSessionId = sessionId;

  updateStatsUI();
  startRound(sessionId);
}

export function startRound(sessionId = state.matchSessionId) {
  if (!isSessionValid(sessionId)) return;
  if (!Array.isArray(state.activeStudyList) || state.activeStudyList.length === 0) return;

  state.roundResolved = false;
  const target = getNextVocabWord();
  state.currentQuestion = buildQuestionFromPool(target, state.activeStudyList);

  renderQuestionBoard(state.currentQuestion, state.round);
  triggerWordSpeech(state.currentQuestion?.target);

  state.roundStartTime = Date.now();
  if (state.timerInterval !== null) clearInterval(state.timerInterval);

  state.timerInterval = setInterval(() => {
    if (!isSessionValid(sessionId)) {
      clearActiveTimers();
      return;
    }

    const elapsed = (Date.now() - state.roundStartTime) / 1000;
    const left = Math.max(0, state.roundDuration - elapsed);

    setTextSafe('timer-text', `${left.toFixed(1)}s`);
    const timerBar = document.getElementById('timer-bar');
    if (timerBar) {
      timerBar.style.width = `${(left / state.roundDuration) * 100}%`;
    }

    if (left <= 0) {
      resolveRound('TIMEOUT', state.roundDuration, sessionId);
    }
  }, 100);

  const cfg = BOT_LEVELS[state.currentDifficulty] || BOT_LEVELS.MEDIUM;
  const minTime = state.roundDuration * cfg.minRatio;
  const maxTime = state.roundDuration * cfg.maxRatio;
  const botDelay = (Math.random() * (maxTime - minTime) + minTime) * 1000;

  if (state.botTimeout !== null) clearTimeout(state.botTimeout);

  state.botTimeout = setTimeout(() => {
    if (!isSessionValid(sessionId) || state.roundResolved || state.gameMode !== 'PVE') return;

    if (Math.random() < cfg.acc) {
      resolveRound('BOT', botDelay / 1000, sessionId);
    } else {
      state.bot.hp = Math.max(0, state.bot.hp - 50);
      state.bot.combo = 0;
      showPopup('bot-dmg-popup', '-50 (Bot sai!)');
      updateStatsUI();
      setTextSafe('battle-log', `${cfg.name} chọn sai và tự mất 50 HP!`);

      if (state.bot.hp <= 0) {
        clearActiveTimers();
        state.endGameTimeout = setTimeout(() => {
          if (!isSessionValid(sessionId)) return;
          endGame('WIN', `Bạn đã hạ gục đối thủ sau ${state.round} từ!`);
        }, 1000);
      }
    }
  }, botDelay);
}

export function resolveRound(winner, time, sessionId = state.matchSessionId) {
  if (!isSessionValid(sessionId) || state.roundResolved) return;
  state.roundResolved = true;
  clearActiveTimers();

  document.querySelectorAll('.option-btn').forEach((btn, idx) => {
    btn.disabled = true;
    if (state.currentQuestion && idx === state.currentQuestion.correctIndex) {
      btn.classList.add('correct');
    }
  });

  if (winner === 'PLAYER') {
    const { dmg, isCrit, isUlt } = calcDamage(time, state.player.combo, state.player.mana);
    state.bot.hp = Math.max(0, state.bot.hp - dmg);
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + (isUlt ? 100 : 0));
    state.player.mana = isUlt ? 0 : Math.min(100, state.player.mana + 25);
    state.player.combo += 1;
    state.bot.mana = Math.min(100, state.bot.mana + 15);

    showPopup('bot-dmg-popup', `-${dmg}${isCrit ? ' CRIT!' : ''}${isUlt ? ' BÃO TUYẾT!' : ''}`);
    setTextSafe(
      'battle-log',
      `Bạn đúng sau ${time.toFixed(1)}s! Gây ${dmg} sát thương${isCrit ? ' (CHÍ MẠNG!)' : ''}${isUlt ? ' (TUYỆT CHIÊU BÃO TUYẾT!)' : ''}`
    );
  } else if (winner === 'BOT') {
    const botCfg = BOT_LEVELS[state.currentDifficulty] || BOT_LEVELS.MEDIUM;
    const { dmg, isCrit, isUlt } = calcDamage(time, state.bot.combo, state.bot.mana);
    state.player.hp = Math.max(0, state.player.hp - dmg);
    state.bot.hp = Math.min(state.bot.maxHp, state.bot.hp + (isUlt ? 100 : 0));
    state.bot.mana = isUlt ? 0 : Math.min(100, state.bot.mana + 25);
    state.bot.combo += 1;
    state.player.combo = 0;

    addWrongWordUnique(state.currentQuestion?.target);
    showPopup('player-dmg-popup', `-${dmg}${isCrit ? ' CRIT!' : ''}${isUlt ? ' BÃO TUYẾT!' : ''}`);
    setTextSafe(
      'battle-log',
      `${botCfg.name} nhanh hơn (${time.toFixed(1)}s)! Bạn mất ${dmg} HP.`
    );
  } else {
    state.player.combo = 0;
    state.bot.combo = 0;
    const correctMeaning = state.currentQuestion?.target?.meaning || '';
    setTextSafe('battle-log', `Hết giờ! Đáp án là: ${correctMeaning}`);
  }

  updateStatsUI();

  if (state.bot.hp <= 0 && state.player.hp <= 0) {
    state.endGameTimeout = setTimeout(() => {
      if (!isSessionValid(sessionId)) return;
      endGame('DRAW', `Hai bên cùng cạn kiệt HP sau ${state.round} hiệp!`);
    }, 1200);
    return;
  }
  if (state.bot.hp <= 0) {
    state.endGameTimeout = setTimeout(() => {
      if (!isSessionValid(sessionId)) return;
      endGame('WIN', `Bạn đã hạ gục đối thủ sau ${state.round} từ!`);
    }, 1200);
    return;
  }
  if (state.player.hp <= 0) {
    state.endGameTimeout = setTimeout(() => {
      if (!isSessionValid(sessionId)) return;
      endGame('LOSE', `Bạn đã bị hạ gục ở từ thứ ${state.round}!`);
    }, 1200);
    return;
  }

  if (state.computedMaxRounds > 0 && state.round >= state.computedMaxRounds) {
    state.endGameTimeout = setTimeout(() => {
      if (!isSessionValid(sessionId)) return;
      if (state.player.hp > state.bot.hp) {
        endGame('WIN', `Hoàn thành ${state.computedMaxRounds} từ! Bạn thắng nhờ hơn máu (${state.player.hp} HP vs ${state.bot.hp} HP).`);
      } else if (state.player.hp < state.bot.hp) {
        endGame('LOSE', `Hoàn thành ${state.computedMaxRounds} từ! Bạn thua vì ít máu hơn (${state.player.hp} HP vs ${state.bot.hp} HP).`);
      } else {
        endGame('DRAW', `Hoàn thành ${state.computedMaxRounds} từ! Hai bên hòa nhau với ${state.player.hp} HP.`);
      }
    }, 1200);
    return;
  }

  state.round += 1;
  state.nextRoundTimeout = setTimeout(() => {
    if (!isSessionValid(sessionId)) return;
    startRound(sessionId);
  }, 1800);
}

export function endGame(outcome, reasonText) {
  state.matchActive = false;
  bumpMatchSession();
  clearActiveTimers();
  showOnlyScreen('gameover-screen');

  const titleEl = document.getElementById('result-title');
  if (titleEl) {
    if (outcome === 'WIN') {
      titleEl.textContent = '🏆 CHIẾN THẮNG!';
      titleEl.style.color = '#34d399';
    } else if (outcome === 'DRAW') {
      titleEl.textContent = '🤝 HÒA NHAU!';
      titleEl.style.color = '#fde047';
    } else {
      titleEl.textContent = '💀 THẤT BẠI!';
      titleEl.style.color = '#f43f5e';
    }
  }

  setTextSafe('result-desc', reasonText);

  const wrongBox = document.getElementById('wrong-words-box');
  const wrongList = document.getElementById('wrong-words-list');
  if (wrongBox && wrongList) {
    wrongList.innerHTML = '';
    if (state.wrongWords.length > 0) {
      wrongBox.classList.remove('hidden');
      state.wrongWords.forEach(w => {
        const li = document.createElement('li');
        li.textContent = `${w.word} ${w.reading ? `(${w.reading})` : ''} — ${w.meaning}`;
        wrongList.appendChild(li);
      });
    } else {
      wrongBox.classList.add('hidden');
    }
  }
}

export function initCombatEvents() {
  document.getElementById('start-btn')?.addEventListener('click', startPveMatch);

  document.querySelectorAll('.option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!state.matchActive || state.roundResolved || !state.currentQuestion) return;

      const sessionId = state.matchSessionId;
      const idx = parseInt(btn.dataset.index, 10);
      const timeTaken = (Date.now() - state.roundStartTime) / 1000;

      if (state.gameMode === 'PVP') {
        if (idx === state.currentQuestion.correctIndex) {
          btn.classList.add('correct');
          document.querySelectorAll('.option-btn').forEach(b => (b.disabled = true));
          sendPvpMessage({
            type: 'SUBMIT_ANSWER',
            roomCode: state.pvp.roomCode,
            round: state.round,
            optionIndex: idx,
            timeTaken
          });
        } else {
          btn.classList.add('wrong');
          btn.disabled = true;
          addWrongWordUnique(state.currentQuestion.target);
          sendPvpMessage({
            type: 'WRONG_ANSWER',
            roomCode: state.pvp.roomCode,
            round: state.round,
            optionIndex: idx
          });
        }
        return;
      }

      if (idx === state.currentQuestion.correctIndex) {
        btn.classList.add('correct');
        resolveRound('PLAYER', timeTaken, sessionId);
      } else {
        btn.classList.add('wrong');
        btn.disabled = true;
        state.player.hp = Math.max(0, state.player.hp - 50);
        state.player.combo = 0;
        addWrongWordUnique(state.currentQuestion.target);
        showPopup('player-dmg-popup', '-50 (Sai!)');
        updateStatsUI();
        setTextSafe('battle-log', 'Sai đáp án! Bạn mất 50 HP và mất chuỗi Combo.');

        if (state.player.hp <= 0) {
          endGame('LOSE', 'Bạn đã cạn kiệt HP!');
        }
      }
    });
  });
}