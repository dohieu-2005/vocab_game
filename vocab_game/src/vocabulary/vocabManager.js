import { state, calculateBalancedHp, saveVocabSnapshot } from '../core/gameState.js';

export const DEFAULT_SAMPLE_VOCAB = [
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

export function getVocabList() {
  return vocabList;
}

export function setVocabList(nextList) {
  vocabList = Array.isArray(nextList) ? nextList : [];
}

export function updateHpPreview() {
  const selectedCount = vocabList.filter(w => w.selected).length;
  const hpVal = state.hpMode === 'AUTO' ? calculateBalancedHp(selectedCount) : parseInt(state.hpMode, 10);
  const label = document.getElementById('hp-preview-label');
  if (label) label.textContent = `${hpVal} HP`;
}

export function updateSelectedCount() {
  const selectedCount = vocabList.filter(w => w.selected).length;
  const selEl = document.getElementById('selected-count');
  const totEl = document.getElementById('total-count');
  const warningEl = document.getElementById('vocab-warning');
  const startBtn = document.getElementById('start-btn');

  if (selEl) selEl.textContent = selectedCount;
  if (totEl) totEl.textContent = vocabList.length;

  if (selectedCount < 4) {
    warningEl?.classList.remove('hidden');
    if (startBtn) startBtn.disabled = true;
  } else {
    warningEl?.classList.add('hidden');
    if (startBtn) startBtn.disabled = false;
  }

  updateHpPreview();
}

export function renderVocabSelector() {
  const container = document.getElementById('vocab-list-container');
  if (!container) return;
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
      saveVocabSnapshot(vocabList);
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
      saveVocabSnapshot(vocabList);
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

function normalizeMeaning(str) {
  return String(str || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getNextVocabWord() {
  if (state.questionQueue.length === 0) {
    state.questionQueue = [...state.activeStudyList].sort(() => Math.random() - 0.5);
  }
  return state.questionQueue.pop();
}

// Vá lỗi: chống trùng nghĩa đáp án (cả với đáp án đúng lẫn giữa các đáp án gây nhiễu)
export function buildQuestionFromPool(target, pool) {
  const targetNorm = normalizeMeaning(target.meaning);
  const seenNorm = new Set([targetNorm]);
  const distractors = [];

  const candidates = pool
    .filter(item => item.id !== target.id)
    .sort(() => Math.random() - 0.5);

  for (const item of candidates) {
    const norm = normalizeMeaning(item.meaning);
    if (!norm || seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    distractors.push(item.meaning.trim());
    if (distractors.length === 3) break;
  }

  // Dự phòng nếu bộ từ có ít nghĩa khác nhau nên chưa đủ 3 đáp án nhiễu
  const fallbackPool = ['Không rõ nghĩa', 'Đáp án khác', 'Khái niệm khác'];
  for (const fb of fallbackPool) {
    if (distractors.length >= 3) break;
    const norm = normalizeMeaning(fb);
    if (!seenNorm.has(norm)) {
      seenNorm.add(norm);
      distractors.push(fb);
    }
  }

  const options = [...distractors, target.meaning.trim()].sort(() => Math.random() - 0.5);
  return {
    target,
    options,
    correctIndex: options.indexOf(target.meaning.trim())
  };
}

export function initVocabEvents() {
  const handleAddManualWord = () => {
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
    saveVocabSnapshot(vocabList);
  };

  document.getElementById('add-word-btn')?.addEventListener('click', handleAddManualWord);
  document.getElementById('new-meaning-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddManualWord();
    }
  });

  document.getElementById('select-all-btn')?.addEventListener('click', () => {
    vocabList.forEach(w => (w.selected = true));
    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });

  document.getElementById('deselect-all-btn')?.addEventListener('click', () => {
    vocabList.forEach(w => (w.selected = false));
    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });

  document.getElementById('reset-sample-btn')?.addEventListener('click', () => {
    vocabList = DEFAULT_SAMPLE_VOCAB.map(item => ({ ...item }));
    document.getElementById('deck-name').textContent = `Bộ mẫu Anh - Nhật (${vocabList.length} từ)`;
    const statusEl = document.getElementById('manual-add-status');
    if (statusEl) {
      statusEl.style.color = '#bae6fd';
      statusEl.textContent = '↩️ Đã khôi phục bộ từ mẫu.';
    }
    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });

  document.getElementById('word-file')?.addEventListener('change', async function (e) {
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
      saveVocabSnapshot(vocabList);
    } catch (err) {
      statusEl.style.color = '#f43f5e';
      statusEl.textContent = `❌ ${err.message}`;
    }
  });
}