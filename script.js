// ============================================================================
// PHẦN 1: KHO DỮ LIỆU MẪU & BIẾN CẤU HÌNH
// ============================================================================
let vocabList = [
  { id: 1, word: '食べる', reading: 'たべる', meaning: 'Ăn', lang: 'ja-JP', selected: true },
  { id: 2, word: '環境', reading: 'かんきょう', meaning: 'Môi trường', lang: 'ja-JP', selected: true },
  { id: 3, word: '努力', reading: 'どりょく', meaning: 'Nỗ lực', lang: 'ja-JP', selected: true },
  { id: 4, word: '約束', reading: 'やくそく', meaning: 'Lời hứa', lang: 'ja-JP', selected: true },
  { id: 5, word: 'Ubiquitous', reading: '', meaning: 'Có mặt khắp nơi', lang: 'en-US', selected: true },
  { id: 6, word: 'Resilient', reading: '', meaning: 'Kiên cường', lang: 'en-US', selected: true },
  { id: 7, word: 'Ephemeral', reading: '', meaning: 'Ngắn ngủi, phù du', lang: 'en-US', selected: true },
  { id: 8, word: '準備', reading: 'じゅんび', meaning: 'Chuẩn bị', lang: 'ja-JP', selected: true }
];

// Tỷ lệ tốc độ của Bot (tính theo % của thời gian suy nghĩ bạn cài đặt)
const BOT_LEVELS = {
  EASY: { name: 'Bot Tập Sự', minRatio: 0.50, maxRatio: 0.85, acc: 0.6 },
  MEDIUM: { name: 'Bot Thành Thạo', minRatio: 0.28, maxRatio: 0.55, acc: 0.8 },
  HARD: { name: 'Bot Cao Thủ', minRatio: 0.14, maxRatio: 0.32, acc: 0.92 }
};

let activeStudyList = [];         // Danh sách chỉ gồm các từ bạn đã tích chọn để học
let currentDifficulty = 'MEDIUM';
let maxRounds = 10;               // Số hiệp tối đa (0 = Vô tận)
let roundDuration = 10;           // Thời gian suy nghĩ mỗi hiệp (giây)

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
// PHẦN 2: HIỂN THỊ DANH SÁCH TỪ VỰNG & TÍCH CHỌN TỪ MUỐN HỌC
// ============================================================================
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
    });

    const textDiv = document.createElement('div');
    textDiv.className = 'vocab-item-text';

    const wordSpan = document.createElement('span');
    wordSpan.className = 'vocab-item-word';
    wordSpan.textContent = item.reading ? `${item.word} (${item.reading})` : item.word;

    const meaningSpan = document.createElement('span');
    meaningSpan.className = 'vocab-item-meaning';
    meaningSpan.textContent = item.meaning;

    textDiv.appendChild(wordSpan);
    textDiv.appendChild(meaningSpan);
    label.appendChild(checkbox);
    label.appendChild(textDiv);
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
}

// Nút "Chọn tất cả" và "Bỏ chọn hết"
document.getElementById('select-all-btn').addEventListener('click', () => {
  vocabList.forEach(w => (w.selected = true));
  renderVocabSelector();
});

document.getElementById('deselect-all-btn').addEventListener('click', () => {
  vocabList.forEach(w => (w.selected = false));
  renderVocabSelector();
});

// Khởi tạo danh sách từ mẫu ngay khi mở web
renderVocabSelector();


// ============================================================================
// PHẦN 3: ĐỌC FILE WORD (.DOCX) BẢNG 2 CỘT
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
        selected: true // Mặc định tích chọn tất cả từ mới nạp
      });
    });

    if (parsedList.length < 4) throw new Error('Cần ít nhất 4 từ vựng để tạo câu hỏi!');

    vocabList = parsedList;
    document.getElementById('deck-name').textContent = `${file.name} (${vocabList.length} từ)`;
    statusEl.style.color = '#34d399';
    statusEl.textContent = `✅ Đã nạp thành công ${vocabList.length} từ vựng! Bạn có thể bỏ tích những từ đã thuộc bên dưới.`;
    renderVocabSelector();
  } catch (err) {
    statusEl.style.color = '#f43f5e';
    statusEl.textContent = `❌ ${err.message}`;
  }
});


// ============================================================================
// PHẦN 4: CÀI ĐẶT THỜI GIAN, SỐ HIỆP, ĐỘ KHÓ & ĐIỀU HƯỚNG SẢNH
// ============================================================================
// Thanh trượt chỉnh thời gian suy nghĩ (5s - 30s)
const roundTimeInput = document.getElementById('round-time-input');
roundTimeInput.addEventListener('input', () => {
  roundDuration = parseInt(roundTimeInput.value, 10);
  document.getElementById('round-time-label').textContent = roundDuration;
});

// Chọn số hiệp đấu
const maxRoundsSelect = document.getElementById('max-rounds-select');
maxRoundsSelect.addEventListener('change', () => {
  maxRounds = parseInt(maxRoundsSelect.value, 10);
});

// Chọn độ khó Bot
document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentDifficulty = btn.dataset.level;
  });
});

// Bấm nút VÀO TRẬN NGAY
document.getElementById('start-btn').addEventListener('click', () => {
  activeStudyList = vocabList.filter(w => w.selected);
  if (activeStudyList.length < 4) return;

  player = { hp: 1000, maxHp: 1000, mana: 0, combo: 0 };
  bot = { hp: 1000, maxHp: 1000, mana: 0, combo: 0 };
  wrongWords = [];
  round = 1;

  document.getElementById('bot-name').textContent = BOT_LEVELS[currentDifficulty].name;
  document.getElementById('lobby-screen').classList.add('hidden');
  document.getElementById('gameover-screen').classList.add('hidden');
  document.getElementById('combat-screen').classList.remove('hidden');

  updateStatsUI();
  startRound();
});

document.getElementById('restart-btn').addEventListener('click', () => {
  document.getElementById('gameover-screen').classList.add('hidden');
  document.getElementById('lobby-screen').classList.remove('hidden');
});


// ****************************************************************************
// ⚔️ KHU VỰC CODE COMBAT (PHẦN 5 - PHẦN 8) ⚔️
// ****************************************************************************

// ============================================================================
// PHẦN 5 [COMBAT]: ÂM THANH & CẬP NHẬT THANH HP / MANA / COMBO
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
  if (player.combo > 0) {
    pCombo.textContent = `${player.combo} COMBO`;
    pCombo.classList.remove('hidden');
  } else {
    pCombo.classList.add('hidden');
  }

  document.getElementById('bot-hp-text').textContent = `${bot.hp}/${bot.maxHp}`;
  document.getElementById('bot-hp-bar').style.width = `${(bot.hp / bot.maxHp) * 100}%`;
  document.getElementById('bot-mana-text').textContent = `${bot.mana}%`;
  document.getElementById('bot-mana-bar').style.width = `${bot.mana}%`;

  const bCombo = document.getElementById('bot-combo');
  if (bot.combo > 0) {
    bCombo.textContent = `${bot.combo} COMBO`;
    bCombo.classList.remove('hidden');
  } else {
    bCombo.classList.add('hidden');
  }
}

function showPopup(targetId, text) {
  const el = document.getElementById(targetId);
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 1200);
}


// ============================================================================
// PHẦN 6 [COMBAT]: KHỞI TẠO HIỆP ĐẤU, ĐẾM NGƯỢC TÙY CHỈNH & AI BOT
// ============================================================================
function startRound() {
  roundResolved = false;
  document.getElementById('round-badge').textContent =
    maxRounds > 0 ? `HIỆP ${round} / ${maxRounds}` : `HIỆP ${round}`;

  // Bốc từ vựng từ danh sách ĐÃ TÍCH CHỌN (activeStudyList)
  const target = activeStudyList[Math.floor(Math.random() * activeStudyList.length)];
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

  // Đếm ngược theo roundDuration người dùng đã cài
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

  // Bot ra đòn tỷ lệ thuận với roundDuration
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


// ============================================================================
// PHẦN 7 [COMBAT]: BẮT SỰ KIỆN CHỌN ĐÁP ÁN & TÍNH SÁT THƯƠNG
// ============================================================================
document.querySelectorAll('.option-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (roundResolved) return;
    const idx = parseInt(btn.dataset.index);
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
  // Chí mạng nếu trả lời trong 25% thời gian đầu tiên (VD: <= 2.5s nếu hiệp 10s)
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
  clearInterval(timerInterval);
  clearTimeout(botTimeout);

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

  // Kiểm tra điều kiện kết thúc do hết HP
  if (bot.hp <= 0) return setTimeout(() => endGame(true, 'Bạn đã hạ gục đối thủ!'), 1200);
  if (player.hp <= 0) return setTimeout(() => endGame(false, 'Bạn đã bị hạ gục!'), 1200);

  // Kiểm tra điều kiện kết thúc do đạt giới hạn số hiệp
  if (maxRounds > 0 && round >= maxRounds) {
    return setTimeout(() => {
      if (player.hp > bot.hp) {
        endGame(true, `Hết ${maxRounds} hiệp! Bạn thắng nhờ hơn máu (${player.hp} HP vs ${bot.hp} HP).`);
      } else if (player.hp < bot.hp) {
        endGame(false, `Hết ${maxRounds} hiệp! Bạn thua vì ít máu hơn (${player.hp} HP vs ${bot.hp} HP).`);
      } else {
        endGame(true, `Hết ${maxRounds} hiệp! Hai bên hòa nhau với ${player.hp} HP.`);
      }
    }, 1200);
  }

  round += 1;
  setTimeout(startRound, 1800);
}


// ============================================================================
// PHẦN 8 [COMBAT]: MÀN HÌNH KẾT THÚC & ÔN TẬP TỪ SAI
// ============================================================================
function endGame(isWin, reasonText) {
  document.getElementById('combat-screen').classList.add('hidden');
  document.getElementById('gameover-screen').classList.remove('hidden');

  const titleEl = document.getElementById('result-title');
  titleEl.textContent = isWin ? '🏆 CHIẾN THẮNG!' : '💀 THẤT BẠI!';
  titleEl.style.color = isWin ? '#34d399' : '#f43f5e';
  document.getElementById('result-desc').textContent = reasonText || `Trận đấu kết thúc sau ${round} hiệp.`;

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