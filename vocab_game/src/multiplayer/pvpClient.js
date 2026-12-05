import {
  state,
  clearActiveTimers,
  bumpMatchSession,
  showOnlyScreen,
  calculateBalancedHp
} from '../core/gameState.js';
import { getVocabList } from '../vocabulary/vocabManager.js';
import { updateStatsUI, showPopup, renderQuestionBoard, speak } from '../ui/uiController.js';
import { endGame } from '../combat/combatEngine.js';

function triggerPvpWordSpeech(wordItem) {
  if (!wordItem) return;
  const textToSpeak = wordItem.reading && /[\u4e00-\u9faf]/.test(wordItem.word)
    ? wordItem.reading
    : wordItem.word;
  speak(textToSpeak, wordItem.lang);
}

export function sendPvpMessage(payload) {
  if (state.pvp.socket && state.pvp.socket.readyState === WebSocket.OPEN) {
    state.pvp.socket.send(JSON.stringify(payload));
  }
}

function setPvpStatus(text, isError = false) {
  const el = document.getElementById('pvp-room-status');
  const slot = document.getElementById('pvp-server-slot');
  if (el) {
    el.textContent = text;
    el.style.color = isError ? '#fb7185' : '#34d399';
  }
  if (slot) {
    slot.textContent = text;
    slot.dataset.pvpReady = isError ? 'false' : 'true';
  }
}

function connectPvpSocket(onOpenCallback) {
  const wsUrl = document.getElementById('pvp-ws-url')?.value.trim() || 'ws://localhost:8080';

  if (
    state.pvp.socket &&
    (state.pvp.socket.readyState === WebSocket.OPEN || state.pvp.socket.readyState === WebSocket.CONNECTING)
  ) {
    state.pvp.intentionalLeave = true;
    state.pvp.socket.close();
  }

  state.pvp.intentionalLeave = false;
  const socket = new WebSocket(wsUrl);
  state.pvp.socket = socket;

  socket.addEventListener('open', () => {
    setPvpStatus('Đã kết nối máy chủ WebSocket...');
    if (typeof onOpenCallback === 'function') onOpenCallback();
  });

  socket.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handlePvpServerMessage(msg);
  });

  socket.addEventListener('close', () => {
    if (
      !state.pvp.intentionalLeave &&
      state.gameMode === 'PVP' &&
      state.matchActive &&
      !document.getElementById('combat-screen').classList.contains('hidden')
    ) {
      clearActiveTimers();
      endGame('LOSE', 'Mất kết nối WebSocket tới máy chủ phòng đấu!');
    } else if (!state.pvp.intentionalLeave) {
      setPvpStatus('Mất kết nối máy chủ WebSocket. Kiểm tra lại địa chỉ hoặc server.', true);
    }
  });

  socket.addEventListener('error', () => {
    setPvpStatus('Không thể kết nối tới WebSocket server.', true);
  });
}

function renderPvpQuestion(qData, roundNum, sessionId = state.matchSessionId) {
  if (!state.matchActive || state.matchSessionId !== sessionId) return;

  state.roundResolved = false;
  state.currentQuestion = qData;

  renderQuestionBoard(qData, roundNum);
  triggerPvpWordSpeech(qData?.target);

  state.roundStartTime = Date.now();
  if (state.timerInterval !== null) clearInterval(state.timerInterval);

  state.timerInterval = setInterval(() => {
    if (!state.matchActive || state.matchSessionId !== sessionId) {
      clearActiveTimers();
      return;
    }

    const elapsed = (Date.now() - state.roundStartTime) / 1000;
    const left = Math.max(0, state.roundDuration - elapsed);
    document.getElementById('timer-text').textContent = `${left.toFixed(1)}s`;
    document.getElementById('timer-bar').style.width = `${(left / state.roundDuration) * 100}%`;

    if (left <= 0 && !state.roundResolved) {
      sendPvpMessage({
        type: 'ROUND_TIMEOUT',
        roomCode: state.pvp.roomCode,
        round: roundNum
      });
    }
  }, 100);
}

function applyPvpRoundResult(msg) {
  if (!state.matchActive) return;

  state.roundResolved = true;
  clearActiveTimers();

  document.querySelectorAll('.option-btn').forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === state.currentQuestion.correctIndex) btn.classList.add('correct');
  });

  const myIdx = state.pvp.myIndex;
  const oppIdx = myIdx === 0 ? 1 : 0;
  const myStats = msg.players?.[myIdx];
  const oppStats = msg.players?.[oppIdx];

  if (myStats && oppStats) {
    state.player.hp = myStats.hp;
    state.player.mana = myStats.mana;
    state.player.combo = myStats.combo;

    state.bot.hp = oppStats.hp;
    state.bot.mana = oppStats.mana;
    state.bot.combo = oppStats.combo;
  }

  if (msg.winnerIndex === myIdx) {
    showPopup('bot-dmg-popup', `-${msg.damage || 100}${msg.isCrit ? ' CRIT!' : ''}${msg.isUlt ? ' BÃO TUYẾT!' : ''}`);
    document.getElementById('battle-log').textContent =
      `Bạn nhanh hơn (${(msg.time || 0).toFixed(1)}s)! Gây ${msg.damage || 100} sát thương${msg.isUlt ? ' (BÃO TUYẾT!)' : ''}.`;
  } else if (typeof msg.winnerIndex === 'number' && msg.winnerIndex !== -1) {
    if (!state.wrongWords.some(w => w.id === state.currentQuestion.target.id)) {
      state.wrongWords.push(state.currentQuestion.target);
    }
    showPopup('player-dmg-popup', `-${msg.damage || 100}${msg.isCrit ? ' CRIT!' : ''}${msg.isUlt ? ' BÃO TUYẾT!' : ''}`);
    document.getElementById('battle-log').textContent =
      `${state.pvp.opponentName} trả lời đúng trước (${(msg.time || 0).toFixed(1)}s)! Bạn mất ${msg.damage || 100} HP.`;
  } else {
    document.getElementById('battle-log').textContent =
      `Hết giờ! Đáp án đúng là: ${state.currentQuestion.target.meaning}`;
  }

  updateStatsUI();
}

function handlePvpServerMessage(msg) {
  switch (msg.type) {
    case 'ROOM_CREATED': {
      state.pvp.roomCode = msg.roomCode;
      state.pvp.role = 'HOST';
      state.pvp.myIndex = 0;
      document.getElementById('pvp-room-code-input').value = msg.roomCode;
      setPvpStatus(`Phòng ${msg.roomCode} đã tạo. Đang chờ đối thủ vào phòng...`);
      document.getElementById('pvp-start-match-btn').classList.add('hidden');
      break;
    }

    case 'ROOM_JOINED': {
      state.pvp.roomCode = msg.roomCode;
      state.pvp.role = msg.role;
      state.pvp.myIndex = msg.playerIndex;
      state.pvp.opponentName = msg.opponentName || 'Đối thủ';
      setPvpStatus(
        msg.role === 'HOST'
          ? `Phòng ${msg.roomCode} sẵn sàng! Đấu với: ${state.pvp.opponentName}`
          : `Đã vào phòng ${msg.roomCode}. Đấu với chủ phòng: ${state.pvp.opponentName} (Chờ chủ phòng bấm bắt đầu)`
      );
      document.getElementById('pvp-start-match-btn').classList.toggle('hidden', msg.role !== 'HOST');
      break;
    }

    case 'OPPONENT_JOINED': {
      state.pvp.opponentName = msg.opponentName || 'Đối thủ';
      setPvpStatus(`Đối thủ "${state.pvp.opponentName}" đã vào phòng ${msg.roomCode}! Sẵn sàng bắt đầu.`);
      if (state.pvp.role === 'HOST') {
        document.getElementById('pvp-start-match-btn').classList.remove('hidden');
      }
      break;
    }

    case 'MATCH_START': {
      const selected = getVocabList().filter(w => w.selected);
      const sessionId = bumpMatchSession();
      clearActiveTimers();

      state.gameMode = 'PVP';
      state.matchActive = true;
      state.activeStudyList = Array.isArray(msg.vocabList) && msg.vocabList.length >= 4
        ? msg.vocabList
        : selected;
      state.roundDuration = msg.roundDuration || state.roundDuration;
      state.computedMaxHp = msg.maxHp || calculateBalancedHp(state.activeStudyList.length);
      state.computedMaxRounds = msg.maxRounds ?? state.activeStudyList.length;

      state.player = { hp: state.computedMaxHp, maxHp: state.computedMaxHp, mana: 0, combo: 0 };
      state.bot = { hp: state.computedMaxHp, maxHp: state.computedMaxHp, mana: 0, combo: 0 };
      state.wrongWords = [];
      state.round = 1;

      const myName = document.getElementById('pvp-player-name')?.value.trim() || 'Bạn';
      document.getElementById('player-display-name').textContent = myName;
      document.getElementById('bot-name').textContent = state.pvp.opponentName;

      showOnlyScreen('combat-screen');
      state.matchActive = true;
      state.matchSessionId = sessionId;

      updateStatsUI();

      if (msg.question) {
        renderPvpQuestion(msg.question, msg.round, sessionId);
      }
      break;
    }

    case 'ROUND_QUESTION': {
      if (!state.matchActive) return;
      state.round = msg.round;
      renderPvpQuestion(msg.question, msg.round, state.matchSessionId);
      break;
    }

    case 'ROUND_RESULT': {
      applyPvpRoundResult(msg);
      break;
    }

    case 'MATCH_END': {
      clearActiveTimers();
      const outcome = msg.isDraw
        ? 'DRAW'
        : msg.winnerIndex === state.pvp.myIndex
          ? 'WIN'
          : 'LOSE';
      endGame(outcome, msg.reason || (outcome === 'WIN' ? 'Bạn thắng trận PvP!' : 'Trận đấu kết thúc!'));
      break;
    }

    case 'OPPONENT_DISCONNECTED': {
      clearActiveTimers();
      if (state.gameMode === 'PVP' && state.matchActive && !document.getElementById('combat-screen').classList.contains('hidden')) {
        endGame('WIN', `Đối thủ "${state.pvp.opponentName}" đã rớt mạng / rời phòng. Bạn giành chiến thắng!`);
      } else {
        setPvpStatus(`Đối thủ "${state.pvp.opponentName}" đã rời phòng hoặc rớt mạng.`, true);
        document.getElementById('pvp-start-match-btn').classList.add('hidden');
      }
      break;
    }

    case 'ERROR': {
      setPvpStatus(msg.message || 'Có lỗi từ phòng đấu.', true);
      break;
    }
  }
}

export function initPvpEvents() {
  document.getElementById('pvp-create-room-btn')?.addEventListener('click', () => {
    const name = document.getElementById('pvp-player-name')?.value.trim() || 'Chủ phòng';
    connectPvpSocket(() => {
      sendPvpMessage({ type: 'CREATE_ROOM', playerName: name });
    });
  });

  document.getElementById('pvp-join-room-btn')?.addEventListener('click', () => {
    const code = document.getElementById('pvp-room-code-input')?.value.trim().toUpperCase();
    const name = document.getElementById('pvp-player-name')?.value.trim() || 'Khách';
    if (!code) {
      return setPvpStatus('Vui lòng nhập mã phòng trước khi vào.', true);
    }
    connectPvpSocket(() => {
      sendPvpMessage({ type: 'JOIN_ROOM', roomCode: code, playerName: name });
    });
  });

  document.getElementById('pvp-start-match-btn')?.addEventListener('click', () => {
    const selectedVocab = getVocabList().filter(w => w.selected);
    if (selectedVocab.length < 4) {
      return setPvpStatus('Cần chọn ít nhất 4 từ vựng ở sảnh PvE trước khi bắt đầu PvP.', true);
    }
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
  });
}