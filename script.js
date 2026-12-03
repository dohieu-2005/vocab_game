// ============================================================================
// PHẦN 1: KHO DỮ LIỆU MẪU & BIẾN CẤU HÌNH
// ============================================================================
const DEFAULT_SAMPLE_VOCAB = [
  { id: 1, word: '食べる', reading: 'たべる', meaning: 'Ăn', lang: 'ja-JP', selected: true },
  { id: 2, word: '環境', reading: 'かんきょう', meaning: 'Môi trường', lang: 'ja-JP', selected: true },
  { id: 3, word: '努力', reading: 'どりょく', meaning: 'Nỗ lực', lang: 'ja-JP', selected: true },
  { id: 4, word: '約束', reading: 'やくそく', meaning: 'Lời hứa', lang: 'ja-JP', selected: true },
  { id: 5, word: 'Ubiquitous', reading: '', meaning: 'Có mặt khắp nơi', lang: 'en-US', selected: true },
  { id: 6, word: 'Resilient', reading: '', meaning: 'Kiên cường', lang: 'en-US', selected: true },
  { id: 7, word: 'Ephemeral', reading: '', meaning: 'Ngắn ngủi, phù du', lang: 'en-US', selected: true },
  { id: 8, word: '準備', reading: 'じゅんび', meaning: 'Chuẩn bị', lang: 'ja-JP', selected: true }
];

let vocabList = DEFAULT_SAMPLE_VOCAB.map(item => ({ ...item }));

const BOT_LEVELS = {
  EASY: { name: 'Bot Tập Sự', minRatio: 0.50, maxRatio: 0.85, acc: 0.6 },
  MEDIUM: { name: 'Bot Thành Thạo', minRatio: 0.28, maxRatio: 0.55, acc: 0.8 },
  HARD: { name: 'Bot Cao Thủ', minRatio: 0.14, maxRatio: 0.32, acc: 0.92 }
};

const USER_VOCAB_STORAGE_KEY = 'dino_vocab_user_data_v1';
const USER_SESSION_STORAGE_KEY = 'dino_vocab_session_v1';

let activeStudyList = [];
let questionQueue = [];
let currentDifficulty = 'MEDIUM';
let hpMode = 'AUTO';
let roundMode = 'AUTO';
let computedMaxHp = 1000;
let computedMaxRounds = 8;
let roundDuration = 10;

let round = 1;
let roundStartTime = 0;
let timerInterval = null;
let botTimeout = null;
let roundResolved = false;
let currentQuestion = null;
let wrongWords = [];

let player = { hp: 1000, maxHp: 1000, mana: 0, combo: 0 };
let bot = { hp: 1000, maxHp: 1000, mana: 0, combo: 0 };


// ============================================================================
// LƯU TRỮ TỰ ĐỘNG KHI QUA LẠI MÀN HÌNH / TẢI LẠI TRANG
// ============================================================================
function buildCurrentPayload() {
  return {
    deckName: document.getElementById('deck-name')?.textContent || `Bộ mẫu Anh - Nhật (${vocabList.length} từ)`,
    vocabList,
    settings: {
      hpMode,
      roundMode,
      roundDuration,
      currentDifficulty
    },
    updatedAt: Date.now()
  };
}

function saveUserVocabState() {
  try {
    localStorage.setItem(USER_VOCAB_STORAGE_KEY, JSON.stringify(buildCurrentPayload()));
  } catch (err) {
    console.warn('Không thể lưu dữ liệu từ vựng:', err);
  }
}

function applySavedPayload(saved) {
  if (!saved) return;

  if (Array.isArray(saved.vocabList) && saved.vocabList.length > 0) {
    vocabList = saved.vocabList;
  }

  if (saved.deckName && document.getElementById('deck-name')) {
    document.getElementById('deck-name').textContent = saved.deckName;
  }

  if (saved.settings) {
    if (saved.settings.hpMode) {
      hpMode = saved.settings.hpMode;
      const hpSelect = document.getElementById('hp-mode-select');
      if (hpSelect) hpSelect.value = hpMode;
    }
    if (saved.settings.roundMode) {
      roundMode = saved.settings.roundMode;
      const roundSelect = document.getElementById('max-rounds-select');
      if (roundSelect) roundSelect.value = roundMode;
    }
    if (typeof saved.settings.roundDuration === 'number') {
      roundDuration = saved.settings.roundDuration;
      const timeInput = document.getElementById('round-time-input');
      const timeLabel = document.getElementById('round-time-label');
      if (timeInput) timeInput.value = roundDuration;
      if (timeLabel) timeLabel.textContent = `${roundDuration} giây`;
    }
    if (saved.settings.currentDifficulty) {
      currentDifficulty = saved.settings.currentDifficulty;
      document.querySelectorAll('.diff-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.level === currentDifficulty);
      });
    }
  }
}

function loadUserVocabState() {
  try {
    const raw = localStorage.getItem(USER_VOCAB_STORAGE_KEY);
    if (!raw) return;
    applySavedPayload(JSON.parse(raw));
  } catch (err) {
    console.warn('Không thể tải dữ liệu từ vựng đã lưu:', err);
  }
}


// ============================================================================
// PHẦN 2: CHỌN CHẾ ĐỘ PvE / PvP (ĐỂ TRỐNG PvP CHỜ SERVER NHIỀU MÁY)
// ============================================================================
function clearActiveTimers() {
  clearInterval(timerInterval);
  clearTimeout(botTimeout);
  timerInterval = null;
  botTimeout = null;
}

function showOnlyScreen(screenId) {
  clearActiveTimers();
  ['mode-screen', 'pvp-placeholder-screen', 'lobby-screen', 'combat-screen', 'gameover-screen'].forEach(id => {
    document.getElementById(id).classList.toggle('hidden', id !== screenId);
  });
}

function openPvpServerPlaceholder() {
  document.getElementById('selected-mode-label').textContent = 'PvP (Chờ Server nhiều máy)';
  showOnlyScreen('pvp-placeholder-screen');
}

document.getElementById('select-pve-btn').addEventListener('click', () => {
  document.getElementById('selected-mode-label').textContent = 'PvE (Đấu với Bot)';
  showOnlyScreen('lobby-screen');
});

document.getElementById('select-pvp-btn').addEventListener('click', openPvpServerPlaceholder);

document.getElementById('pvp-back-btn').addEventListener('click', () => {
  showOnlyScreen('mode-screen');
});

document.getElementById('back-to-mode-btn').addEventListener('click', () => {
  showOnlyScreen('mode-screen');
});


// ============================================================================
// PHẦN 3: CÂN BẰNG MÁU, THÊM/XÓA TỪ & HIỂN THỊ DANH SÁCH TỪ VỰNG
// ============================================================================
function calculateBalancedHp(wordCount) {
  return Math.max(600, Math.round((wordCount * 120) / 50) * 50);
}

function updateHpPreview() {
  const selectedCount = vocabList.filter(w => w.selected).length;
  const hpVal = hpMode === 'AUTO' ? calculateBalancedHp(selectedCount) : parseInt(hpMode, 10);
  document.getElementById('hp-preview-label').textContent = `${hpVal} HP`;
}

function renderVocabSelector() {
  const container = document.getElementById('vocab-list-container');
  container.innerHTML = '';

  vocabList.forEach((item, index) => {
    const label = document.createElement('label');
    label.className = 'vocab-item-row';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = item.selected;
    checkbox.addEventListener('change', () => {
      vocabList[index].selected = checkbox.checked;
      updateSelectedCount();
      saveUserVocabState();
    });

    const textDiv = document.createElement('div');
    textDiv.className = 'vocab-item-text';

    const wordSpan = document.createElement('span');
    wordSpan.className = 'vocab-item-word';
    wordSpan.textContent = item.reading ? `${item.word} (${item.reading})` : item.word;

    const meaningSpan = document.createElement('span');
    meaningSpan.className = 'vocab-item-meaning';
    meaningSpan.textContent = item.meaning;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'remove-word-btn';
    removeBtn.textContent = 'Xóa';
    removeBtn.title = 'Xóa từ này khỏi bộ';
    removeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      vocabList.splice(index, 1);
      renderVocabSelector();
      saveUserVocabState();
    });

    textDiv.appendChild(wordSpan);
    textDiv.appendChild(meaningSpan);
    label.appendChild(checkbox);
    label.appendChild(textDiv);
    label.appendChild(removeBtn);
    container.appendChild(label);
  });

  updateSelectedCount();
}

function updateSelectedCount() {
  const selectedCount = vocabList.filter(w => w.selected).length;
  document.getElementById('selected-count').textContent = selectedCount;
  document.getElementById('total-count').textContent = vocabList.length;

  const warningEl = document.getElementById('vocab-warning');
  const startBtn = document.getElementById('start-btn');

  if (selectedCount < 4) {
    warningEl.classList.remove('hidden');
    startBtn.disabled = true;
  } else {
    warningEl.classList.add('hidden');
    startBtn.disabled = false;
  }

  updateHpPreview();
}

function handleAddManualWord() {
  const wordEl = document.getElementById('new-word-input');
  const readingEl = document.getElementById('new-reading-input');
  const meaningEl = document.getElementById('new-meaning-input');
  const statusEl = document.getElementById('manual-add-status');

  const word = wordEl.value.trim();
  const reading = readingEl.value.trim();
  const meaning = meaningEl.value.trim();

  if (!word || !meaning) {
    statusEl.style.color = '#fb7185';
    statusEl.textContent = '⚠️ Vui lòng nhập đủ Từ vựng và Nghĩa tiếng Việt!';
    return;
  }

  const nextId = vocabList.reduce((max, item) => Math.max(max, item.id || 0), 0) + 1;
  const isJapanese = /[\u3040-\u30ff\u4e00-\u9faf]/.test(word || reading);

  vocabList.push({
    id: nextId,
    word,
    reading,
    meaning,
    lang: isJapanese ? 'ja-JP' : 'en-US',
    selected: true
  });

  document.getElementById('deck-name').textContent = `Bộ từ của bạn (${vocabList.length} từ)`;
  wordEl.value = '';
  readingEl.value = '';
  meaningEl.value = '';
  wordEl.focus();

  statusEl.style.color = '#34d399';
  statusEl.textContent = `✅ Đã thêm "${word}" — ${meaning}`;

  renderVocabSelector();
  saveUserVocabState();
}

document.getElementById('add-word-btn').addEventListener('click', handleAddManualWord);
document.getElementById('new-meaning-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    handleAddManualWord();
  }
});

document.getElementById('select-all-btn').addEventListener('click', () => {
  vocabList.forEach(w => (w.selected = true));
  renderVocabSelector();
  saveUserVocabState();
});

document.getElementById('deselect-all-btn').addEventListener('click', () => {
  vocabList.forEach(w => (w.selected = false));
  renderVocabSelector();
  saveUserVocabState();
});

document.getElementById('reset-sample-btn').addEventListener('click', () => {
  vocabList = DEFAULT_SAMPLE_VOCAB.map(item => ({ ...item }));
  document.getElementById('deck-name').textContent = `Bộ mẫu Anh - Nhật (${vocabList.length} từ)`;
  const statusEl = document.getElementById('manual-add-status');
  statusEl.style.color = '#bae6fd';
  statusEl.textContent = '↩️ Đã khôi phục bộ từ mẫu.';
  renderVocabSelector();
  saveUserVocabState();
});


// ============================================================================
// PHẦN 4: ĐỌC FILE WORD (.DOCX) BẢNG 2 CỘT
// ============================================================================
document.getElementById('word-file').addEventListener('change', async function (e) {
  const file = e.target.files[0];
  if (!file) return;
  const statusEl = document.getElementById('upload-status');

  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer });
    const parser = new DOMParser();
    const doc = parser.parseFromString(result.value, 'text/html');
    const table = doc.querySelector('table');

    if (!table) throw new Error('Không tìm thấy bảng 2 cột trong file Word!');

    const rows = Array.from(table.querySelectorAll('tr'));
    const parsedList = [];

    rows.forEach((row, idx) => {
      const cells = row.querySelectorAll('td, th');
      if (cells.length < 2) return;
      const col1 = cells[0].textContent.trim();
      const col2 = cells[1].textContent.trim();
      if (!col1 || !col2) return;
      if (idx === 0 && (col1.toLowerCase().includes('từ') || col1.toLowerCase().includes('word'))) return;

      let word = col1;
      let reading = '';
      const match = col1.match(/^(.+?)\s*[\(（](.+?)[\)）]$/);
      if (match) {
        word = match[1].trim();
        reading = match[2].trim();
      }

      const isJapanese = /[\u3040-\u30ff\u4e00-\u9faf]/.test(word);
      parsedList.push({
        id: idx + 1,
        word,
        reading,
        meaning: col2,
        lang: isJapanese ? 'ja-JP' : 'en-US',
        selected: true
      });
    });

    if (parsedList.length < 4) throw new Error('Cần ít nhất 4 từ vựng để tạo câu hỏi!');

    vocabList = parsedList;
    document.getElementById('deck-name').textContent = `${file.name} (${vocabList.length} từ)`;
    statusEl.style.color = '#34d399';
    statusEl.textContent = `✅ Đã nạp thành công ${vocabList.length} từ!`;
    renderVocabSelector();
    saveUserVocabState();
  } catch (err) {
    statusEl.style.color = '#f43f5e';
    statusEl.textContent = `❌ ${err.message}`;
  }
});


// ============================================================================
// PHẦN 5: CÀI ĐẶT & BẮT ĐẦU TRẬN ĐẤU PvE
// ============================================================================
document.getElementById('hp-mode-select').addEventListener('change', (e) => {
  hpMode = e.target.value;
  updateHpPreview();
  saveUserVocabState();
});

document.getElementById('max-rounds-select').addEventListener('change', (e) => {
  roundMode = e.target.value;
  saveUserVocabState();
});

const roundTimeInput = document.getElementById('round-time-input');
roundTimeInput.addEventListener('input', () => {
  roundDuration = parseInt(roundTimeInput.value, 10);
  document.getElementById('round-time-label').textContent = `${roundDuration} giây`;
  saveUserVocabState();
});

document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentDifficulty = btn.dataset.level;
    saveUserVocabState();
  });
});

function getNextVocabWord() {
  if (questionQueue.length === 0) {
    questionQueue = [...activeStudyList].sort(() => Math.random() - 0.5);
  }
  return questionQueue.pop();
}

document.getElementById('start-btn').addEventListener('click', () => {
  activeStudyList = vocabList.filter(w => w.selected);
  if (activeStudyList.length < 4) return;

  questionQueue = [...activeStudyList].sort(() => Math.random() - 0.5);
  computedMaxHp = hpMode === 'AUTO' ? calculateBalancedHp(activeStudyList.length) : parseInt(hpMode, 10);
  computedMaxRounds = roundMode === 'AUTO' ? activeStudyList.length : parseInt(roundMode, 10);

  player = { hp: computedMaxHp, maxHp: computedMaxHp, mana: 0, combo: 0 };
  bot = { hp: computedMaxHp, maxHp: computedMaxHp, mana: 0, combo: 0 };
  wrongWords = [];
  round = 1;

  document.getElementById('bot-name').textContent = BOT_LEVELS[currentDifficulty].name;
  showOnlyScreen('combat-screen');

  updateStatsUI();
  startRound();
});

document.getElementById('restart-btn').addEventListener('click', () => {
  showOnlyScreen('mode-screen');
});


// ============================================================================
// PHẦN 6: COMBAT PvE
// ============================================================================
function speak(text, lang) {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    window.speechSynthesis.speak(u);
  }
}

document.getElementById('speak-btn').addEventListener('click', () => {
  if (currentQuestion) {
    speak(currentQuestion.target.reading || currentQuestion.target.word, currentQuestion.target.lang);
  }
});

function updateStatsUI() {
  document.getElementById('player-hp-text').textContent = `${player.hp}/${player.maxHp}`;
  document.getElementById('player-hp-bar').style.width = `${(player.hp / player.maxHp) * 100}%`;
  document.getElementById('player-mana-text').textContent = `${player.mana}%`;
  document.getElementById('player-mana-bar').style.width = `${player.mana}%`;

  const pCombo = document.getElementById('player-combo');
  pCombo.textContent = `${player.combo} COMBO`;
  pCombo.classList.toggle('hidden', player.combo <= 0);

  document.getElementById('bot-hp-text').textContent = `${bot.hp}/${bot.maxHp}`;
  document.getElementById('bot-hp-bar').style.width = `${(bot.hp / bot.maxHp) * 100}%`;
  document.getElementById('bot-mana-text').textContent = `${bot.mana}%`;
  document.getElementById('bot-mana-bar').style.width = `${bot.mana}%`;

  const bCombo = document.getElementById('bot-combo');
  bCombo.textContent = `${bot.combo} COMBO`;
  bCombo.classList.toggle('hidden', bot.combo <= 0);
}

function showPopup(targetId, text) {
  const el = document.getElementById(targetId);
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 1200);
}

function startRound() {
  roundResolved = false;
  document.getElementById('round-badge').textContent =
    computedMaxRounds > 0 ? `HIỆP ${round} / ${computedMaxRounds}` : `HIỆP ${round}`;

  const target = getNextVocabWord();
  const distractors = activeStudyList
    .filter(item => item.id !== target.id)
    .map(item => item.meaning)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3);

  const options = [...distractors, target.meaning].sort(() => Math.random() - 0.5);
  currentQuestion = { target, options, correctIndex: options.indexOf(target.meaning) };

  document.getElementById('word-reading').textContent = target.reading || '';
  document.getElementById('word-main').textContent = target.word;
  speak(target.reading || target.word, target.lang);

  const optionBtns = document.querySelectorAll('.option-btn');
  optionBtns.forEach((btn, idx) => {
    btn.textContent = `${['A', 'B', 'C', 'D'][idx]}. ${options[idx]}`;
    btn.className = 'option-btn';
    btn.disabled = false;
  });

  roundStartTime = Date.now();
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const elapsed = (Date.now() - roundStartTime) / 1000;
    const left = Math.max(0, roundDuration - elapsed);
    document.getElementById('timer-text').textContent = `${left.toFixed(1)}s`;
    document.getElementById('timer-bar').style.width = `${(left / roundDuration) * 100}%`;

    if (left <= 0) {
      resolveRound('TIMEOUT', roundDuration);
    }
  }, 100);

  const cfg = BOT_LEVELS[currentDifficulty];
  const minTime = roundDuration * cfg.minRatio;
  const maxTime = roundDuration * cfg.maxRatio;
  const botDelay = (Math.random() * (maxTime - minTime) + minTime) * 1000;

  clearTimeout(botTimeout);
  botTimeout = setTimeout(() => {
    if (roundResolved) return;
    if (Math.random() < cfg.acc) {
      resolveRound('BOT', botDelay / 1000);
    } else {
      bot.hp = Math.max(0, bot.hp - 50);
      bot.combo = 0;
      showPopup('bot-dmg-popup', '-50 (Bot sai!)');
      updateStatsUI();
      document.getElementById('battle-log').textContent = `${cfg.name} chọn sai và tự mất 50 HP!`;
    }
  }, botDelay);
}

document.querySelectorAll('.option-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (roundResolved) return;
    const idx = parseInt(btn.dataset.index, 10);
    const timeTaken = (Date.now() - roundStartTime) / 1000;

    if (idx === currentQuestion.correctIndex) {
      btn.classList.add('correct');
      resolveRound('PLAYER', timeTaken);
    } else {
      btn.classList.add('wrong');
      btn.disabled = true;
      player.hp = Math.max(0, player.hp - 50);
      player.combo = 0;
      if (!wrongWords.some(w => w.id === currentQuestion.target.id)) {
        wrongWords.push(currentQuestion.target);
      }
      showPopup('player-dmg-popup', '-50 (Sai!)');
      updateStatsUI();
      document.getElementById('battle-log').textContent = 'Sai đáp án! Bạn mất 50 HP và mất chuỗi Combo.';
      if (player.hp <= 0) endGame(false, 'Bạn đã cạn kiệt HP!');
    }
  });
});

function calcDamage(time, combo, mana) {
  const critThreshold = roundDuration * 0.25;
  const slowThreshold = roundDuration * 0.6;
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

function resolveRound(winner, time) {
  if (roundResolved) return;
  roundResolved = true;
  clearActiveTimers();

  document.querySelectorAll('.option-btn').forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === currentQuestion.correctIndex) btn.classList.add('correct');
  });

  if (winner === 'PLAYER') {
    const { dmg, isCrit, isUlt } = calcDamage(time, player.combo, player.mana);
    bot.hp = Math.max(0, bot.hp - dmg);
    player.hp = Math.min(player.maxHp, player.hp + (isUlt ? 100 : 0));
    player.mana = isUlt ? 0 : Math.min(100, player.mana + 25);
    player.combo += 1;
    bot.mana = Math.min(100, bot.mana + 15);

    showPopup('bot-dmg-popup', `-${dmg}${isCrit ? ' CRIT!' : ''}${isUlt ? ' ULT!' : ''}`);
    document.getElementById('battle-log').textContent =
      `Bạn đúng sau ${time.toFixed(1)}s! Gây ${dmg} sát thương${isCrit ? ' (CHÍ MẠNG!)' : ''}`;
  } else if (winner === 'BOT') {
    const { dmg, isCrit, isUlt } = calcDamage(time, bot.combo, bot.mana);
    player.hp = Math.max(0, player.hp - dmg);
    bot.hp = Math.min(bot.maxHp, bot.hp + (isUlt ? 100 : 0));
    bot.mana = isUlt ? 0 : Math.min(100, bot.mana + 25);
    bot.combo += 1;
    player.combo = 0;

    if (!wrongWords.some(w => w.id === currentQuestion.target.id)) {
      wrongWords.push(currentQuestion.target);
    }
    showPopup('player-dmg-popup', `-${dmg}${isCrit ? ' CRIT!' : ''}`);
    document.getElementById('battle-log').textContent =
      `${BOT_LEVELS[currentDifficulty].name} nhanh hơn (${time.toFixed(1)}s)! Bạn mất ${dmg} HP.`;
  } else {
    player.combo = 0;
    bot.combo = 0;
    document.getElementById('battle-log').textContent = `Hết giờ! Đáp án là: ${currentQuestion.target.meaning}`;
  }

  updateStatsUI();

  if (bot.hp <= 0) return setTimeout(() => endGame(true, `Bạn đã hạ gục đối thủ sau ${round} từ!`), 1200);
  if (player.hp <= 0) return setTimeout(() => endGame(false, `Bạn đã bị hạ gục ở từ thứ ${round}!`), 1200);

  if (computedMaxRounds > 0 && round >= computedMaxRounds) {
    return setTimeout(() => {
      if (player.hp > bot.hp) {
        endGame(true, `Hoàn thành ${computedMaxRounds} từ! Bạn thắng nhờ hơn máu (${player.hp} HP vs ${bot.hp} HP).`);
      } else if (player.hp < bot.hp) {
        endGame(false, `Hoàn thành ${computedMaxRounds} từ! Bạn thua vì ít máu hơn (${player.hp} HP vs ${bot.hp} HP).`);
      } else {
        endGame(true, `Hoàn thành ${computedMaxRounds} từ! Hai bên hòa nhau với ${player.hp} HP.`);
      }
    }, 1200);
  }

  round += 1;
  setTimeout(startRound, 1800);
}

function endGame(isWin, reasonText) {
  showOnlyScreen('gameover-screen');

  const titleEl = document.getElementById('result-title');
  titleEl.textContent = isWin ? '🏆 CHIẾN THẮNG!' : '💀 THẤT BẠI!';
  titleEl.style.color = isWin ? '#34d399' : '#f43f5e';
  document.getElementById('result-desc').textContent = reasonText;

  const wrongBox = document.getElementById('wrong-words-box');
  const wrongList = document.getElementById('wrong-words-list');
  wrongList.innerHTML = '';

  if (wrongWords.length > 0) {
    wrongBox.classList.remove('hidden');
    wrongWords.forEach(w => {
      const li = document.createElement('li');
      li.textContent = `${w.word} ${w.reading ? `(${w.reading})` : ''} — ${w.meaning}`;
      wrongList.appendChild(li);
    });
  } else {
    wrongBox.classList.add('hidden');
  }
}


// ============================================================================
// PHẦN 7: TÀI KHOẢN / LIÊN KẾT GOOGLE / GỬI MÃ XÁC THỰC (CLIENT-SIDE READY)
// ============================================================================
let sessionState = {
  loggedIn: false,
  provider: 'guest',
  email: '',
  verified: false,
  pendingCode: ''
};

const authModal = document.getElementById('auth-modal');
const authMsgEl = document.getElementById('auth-message');
const verifyCodeRow = document.getElementById('verify-code-row');
const resendCodeBtn = document.getElementById('resend-code-btn');

function showAuthFeedback(text, isError = false) {
  authMsgEl.textContent = text;
  authMsgEl.className = `auth-message ${isError ? 'error' : 'success'}`;
  authMsgEl.classList.remove('hidden');
}

function saveSessionState() {
  try {
    localStorage.setItem(USER_SESSION_STORAGE_KEY, JSON.stringify(sessionState));
  } catch (err) {
    console.warn('Không thể lưu phiên tài khoản:', err);
  }
}

function renderAuthBar() {
  const dot = document.querySelector('.status-dot');
  const nameLabel = document.getElementById('user-name-label');
  const openBtn = document.getElementById('open-auth-modal-btn');
  const syncBtn = document.getElementById('sync-now-btn');
  const logoutBtn = document.getElementById('logout-btn');

  if (sessionState.loggedIn) {
    const isOk = sessionState.provider === 'google' || sessionState.verified;
    dot.className = `status-dot ${isOk ? 'online' : 'unverified'}`;
    nameLabel.textContent = isOk
      ? `${sessionState.email} (${sessionState.provider === 'google' ? 'Google' : 'Đã xác thực'})`
      : `${sessionState.email} (Chờ xác thực)`;
    openBtn.classList.add('hidden');
    syncBtn.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');
  } else {
    dot.className = 'status-dot offline';
    nameLabel.textContent = 'Khách (Tự lưu trên máy)';
    openBtn.classList.remove('hidden');
    syncBtn.classList.add('hidden');
    logoutBtn.classList.add('hidden');
  }
}

function loadSessionState() {
  try {
    const raw = localStorage.getItem(USER_SESSION_STORAGE_KEY);
    if (raw) {
      sessionState = { ...sessionState, ...JSON.parse(raw) };
    }
  } catch (err) {
    console.warn('Không thể tải phiên tài khoản:', err);
  }
  renderAuthBar();
}

function generateVerifyCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

document.getElementById('open-auth-modal-btn').addEventListener('click', () => {
  authModal.classList.remove('hidden');
  authMsgEl.classList.add('hidden');
});

document.getElementById('close-auth-modal').addEventListener('click', () => {
  authModal.classList.add('hidden');
});

document.getElementById('google-link-btn').addEventListener('click', () => {
  const googleEmail = (document.getElementById('auth-email').value.trim() || 'google.user@gmail.com');
  sessionState = {
    loggedIn: true,
    provider: 'google',
    email: googleEmail,
    verified: true,
    pendingCode: ''
  };
  saveSessionState();
  saveUserVocabState();
  renderAuthBar();
  verifyCodeRow.classList.add('hidden');
  resendCodeBtn.classList.add('hidden');
  showAuthFeedback(`✅ Đã liên kết Google (${googleEmail}) và lưu bộ từ vựng.`);
  setTimeout(() => authModal.classList.add('hidden'), 900);
});

document.getElementById('email-register-btn').addEventListener('click', () => {
  const email = document.getElementById('auth-email').value.trim();
  const pass = document.getElementById('auth-password').value.trim();

  if (!email || !email.includes('@') || pass.length < 6) {
    return showAuthFeedback('⚠️ Nhập Email hợp lệ và mật khẩu tối thiểu 6 ký tự!', true);
  }

  const code = generateVerifyCode();
  sessionState = {
    loggedIn: true,
    provider: 'email',
    email,
    verified: false,
    pendingCode: code
  };
  saveSessionState();
  saveUserVocabState();
  renderAuthBar();

  verifyCodeRow.classList.remove('hidden');
  resendCodeBtn.classList.remove('hidden');
  showAuthFeedback(`📩 Đã tạo tài khoản cho ${email}. Mã xác thực thử nghiệm: ${code} (nhập mã bên dưới để áp dụng).`);
});

document.getElementById('apply-verify-btn').addEventListener('click', () => {
  const inputCode = document.getElementById('verify-code-input').value.trim();
  if (!inputCode || inputCode !== sessionState.pendingCode) {
    return showAuthFeedback('❌ Mã xác thực chưa đúng!', true);
  }

  sessionState.verified = true;
  sessionState.pendingCode = '';
  saveSessionState();
  renderAuthBar();
  verifyCodeRow.classList.add('hidden');
  resendCodeBtn.classList.add('hidden');
  showAuthFeedback('✅ Đã xác thực tài khoản thành công!');
  setTimeout(() => authModal.classList.add('hidden'), 900);
});

document.getElementById('email-login-btn').addEventListener('click', () => {
  const email = document.getElementById('auth-email').value.trim();
  const pass = document.getElementById('auth-password').value.trim();

  if (!email || pass.length < 6) {
    return showAuthFeedback('⚠️ Vui lòng nhập Email và mật khẩu hợp lệ!', true);
  }

  sessionState = {
    loggedIn: true,
    provider: 'email',
    email,
    verified: true,
    pendingCode: ''
  };
  saveSessionState();
  renderAuthBar();
  showAuthFeedback('✅ Đăng nhập thành công!');
  setTimeout(() => authModal.classList.add('hidden'), 900);
});

resendCodeBtn.addEventListener('click', () => {
  if (!sessionState.email) return;
  const code = generateVerifyCode();
  sessionState.pendingCode = code;
  saveSessionState();
  showAuthFeedback(`📩 Đã gửi lại mã xác thực tới ${sessionState.email}: ${code}`);
});

document.getElementById('sync-now-btn').addEventListener('click', () => {
  saveUserVocabState();
  alert(`✅ Đã lưu & đồng bộ ${vocabList.length} từ vựng của tài khoản ${sessionState.email}.`);
});

document.getElementById('logout-btn').addEventListener('click', () => {
  sessionState = {
    loggedIn: false,
    provider: 'guest',
    email: '',
    verified: false,
    pendingCode: ''
  };
  saveSessionState();
  renderAuthBar();
});

// Khôi phục dữ liệu khi mở trang
loadUserVocabState();
loadSessionState();
renderVocabSelector();