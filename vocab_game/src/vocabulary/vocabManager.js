import { state, calculateBalancedHp, saveVocabSnapshot } from '../core/gameState.js';

export const DEFAULT_SAMPLE_VOCAB = [
  { id: 1, word: '食べる', reading: 'たべる (taberu)', meaning: 'Ăn', selected: true },
  { id: 2, word: '飲む', reading: 'のむ (nomu)', meaning: 'Uống', selected: true },
  { id: 3, word: '学校', reading: 'がっこう (gakkou)', meaning: 'Trường học', selected: true },
  { id: 4, word: '先生', reading: 'せんせい (sensei)', meaning: 'Giáo viên', selected: true },
  { id: 5, word: 'Apple', reading: '/ˈæp.əl/', meaning: 'Quả táo', selected: true },
  { id: 6, word: 'Journey', reading: '/ˈdʒɜː.ni/', meaning: 'Hành trình', selected: true },
  { id: 7, word: 'Knowledge', reading: '/ˈnɒl.ɪdʒ/', meaning: 'Kiến thức', selected: true },
  { id: 8, word: 'Victory', reading: '/ˈvɪk.tər.i/', meaning: 'Chiến thắng', selected: true }
];

let vocabList = DEFAULT_SAMPLE_VOCAB.map(item => ({ ...item }));

export function getVocabList() {
  return vocabList;
}

export function setVocabList(newList) {
  vocabList = Array.isArray(newList) ? newList : [];
}

export function updateHpPreview() {
  const selectedCount = vocabList.filter(w => w.selected).length;
  const previewEl = document.getElementById('hp-preview-text');
  if (!previewEl) return;

  if (state.hpMode === 'AUTO') {
    const autoHp = calculateBalancedHp(Math.max(4, selectedCount));
    previewEl.textContent = `HP tự động hiện tại: ${autoHp} HP (dựa trên ${selectedCount} từ đã chọn)`;
  } else {
    previewEl.textContent = `HP cố định đã chọn: ${state.hpMode} HP`;
  }
}

export function updateSelectedCount() {
  const selectedCount = vocabList.filter(w => w.selected).length;
  const totalCount = vocabList.length;

  const selectedEl = document.getElementById('selected-count');
  const totalEl = document.getElementById('total-count');
  const warningEl = document.getElementById('vocab-warning');
  const startBtn = document.getElementById('start-btn');

  if (selectedEl) selectedEl.textContent = selectedCount;
  if (totalEl) totalEl.textContent = totalCount;

  const isValid = selectedCount >= 4;
  if (warningEl) warningEl.classList.toggle('hidden', isValid);
  if (startBtn) startBtn.disabled = !isValid;

  updateHpPreview();
}

export function renderVocabSelector() {
  const container = document.getElementById('vocab-list-container');
  if (!container) return;
  container.innerHTML = '';

  vocabList.forEach(item => {
    const row = document.createElement('div');
    row.className = `vocab-item-row ${item.selected ? 'selected' : ''}`;
    row.title = `${item.word}${item.reading ? ` (${item.reading})` : ''} — ${item.meaning}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(item.selected);
    checkbox.setAttribute('aria-label', `Chọn từ ${item.word}`);
    checkbox.addEventListener('change', () => {
      item.selected = checkbox.checked;
      row.classList.toggle('selected', item.selected);
      updateSelectedCount();
      saveVocabSnapshot(vocabList);
    });

    const textWrap = document.createElement('div');
    textWrap.className = 'vocab-item-text';

    const wordLine = document.createElement('div');
    wordLine.className = 'vocab-item-word-line';

    const wordSpan = document.createElement('span');
    wordSpan.className = 'vocab-item-word';
    wordSpan.textContent = item.word;
    wordLine.appendChild(wordSpan);

    if (item.reading) {
      const readingSpan = document.createElement('span');
      readingSpan.className = 'vocab-item-reading';
      readingSpan.textContent = item.reading;
      wordLine.appendChild(readingSpan);
    }

    const meaningSpan = document.createElement('span');
    meaningSpan.className = 'vocab-item-meaning';
    meaningSpan.textContent = item.meaning;

    textWrap.appendChild(wordLine);
    textWrap.appendChild(meaningSpan);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'remove-word-btn';
    removeBtn.textContent = '✕';
    removeBtn.title = 'Xóa từ này';
    removeBtn.setAttribute('aria-label', `Xóa từ ${item.word}`);
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      vocabList = vocabList.filter(w => w.id !== item.id);
      renderVocabSelector();
      saveVocabSnapshot(vocabList);
    });

    row.addEventListener('click', (e) => {
      if (e.target !== checkbox && e.target !== removeBtn) {
        checkbox.checked = !checkbox.checked;
        item.selected = checkbox.checked;
        row.classList.toggle('selected', item.selected);
        updateSelectedCount();
        saveVocabSnapshot(vocabList);
      }
    });

    row.appendChild(checkbox);
    row.appendChild(textWrap);
    row.appendChild(removeBtn);
    container.appendChild(row);
  });

  updateSelectedCount();
}

function isHeaderRow(cols) {
  const joined = cols.join(' ').toLowerCase();
  const hasWordHeader =
    /(^|\s)(word|term|front|từ|từ vựng|từ tiếng nhật|từ tiếng anh|kanji|hiragana|katakana)(\s|\(|$)/i.test(joined);
  const hasMeaningHeader =
    /(^|\s)(meaning|definition|back|nghĩa|nghĩa tiếng việt|tiếng việt|dịch)(\s|\(|$)/i.test(joined);
  return hasWordHeader && hasMeaningHeader;
}

function parseRowsToVocab(rows) {
  const parsed = [];
  rows.forEach((cols, idx) => {
    if (!Array.isArray(cols)) return;
    const cleaned = cols.map(c => (c === undefined || c === null ? '' : String(c).trim()));
    const nonEmpty = cleaned.filter(Boolean);
    if (nonEmpty.length < 2) return;

    if (idx <= 1 && isHeaderRow(nonEmpty)) {
      return;
    }

    let word = '';
    let reading = '';
    let meaning = '';
    if (cleaned.length >= 3 && cleaned[2]) {
      word = cleaned[0];
      reading = cleaned[1];
      meaning = cleaned[2];
    } else {
      word = cleaned[0];
      meaning = cleaned.slice(1).join(' - ');
    }

    if (word && meaning) {
      parsed.push({
        id: Date.now() + idx + Math.random(),
        word,
        reading,
        meaning,
        selected: true
      });
    }
  });
  return parsed;
}

function splitRowColumns(line) {
  if (line.includes('\t')) return line.split('\t');
  if (line.includes(';')) return line.split(';');
  if (line.includes('|')) return line.split('|');
  if (line.includes(' - ')) return line.split(' - ');
  if (line.includes(' – ')) return line.split(' – ');
  if (line.includes(':')) return line.split(':');
  return line.split(',');
}

function parseVocabContent(text, ext) {
  if (ext === 'json') {
    const data = JSON.parse(text);
    const arr = Array.isArray(data) ? data : (data.words || data.vocab || []);
    return arr
      .map((item, idx) => ({
        id: item.id ?? (Date.now() + idx + Math.random()),
        word: String(item.word || item.term || item.front || '').trim(),
        reading: String(item.reading || item.ipa || item.kana || '').trim(),
        meaning: String(item.meaning || item.definition || item.back || '').trim(),
        selected: item.selected !== false
      }))
      .filter(x => x.word && x.meaning && !isHeaderRow([x.word, x.meaning]));
  }

  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const rows = lines.map(splitRowColumns);
  return parseRowsToVocab(rows);
}

async function parseDocxArrayBuffer(arrayBuffer) {
  if (typeof JSZip === 'undefined') {
    throw new Error('JSZip chưa tải được để đọc file .docx');
  }

  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Không tìm thấy word/document.xml trong file .docx');
  }

  const xmlText = await docXmlFile.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');

  const rows = [];

  // 1. Đọc các dòng trong bảng (w:tr -> w:tc) nếu có
  const tableRows = Array.from(xmlDoc.getElementsByTagNameNS('*', 'tr'));
  tableRows.forEach(tr => {
    const cells = Array.from(tr.getElementsByTagNameNS('*', 'tc')).map(tc =>
      Array.from(tc.getElementsByTagNameNS('*', 't')).map(t => t.textContent || '').join('').trim()
    );
    if (cells.filter(Boolean).length >= 2) {
      rows.push(cells);
    }
  });

  // 2. Đọc các đoạn văn bản thường (w:p) ngoài bảng
  const paragraphs = Array.from(xmlDoc.getElementsByTagNameNS('*', 'p'));
  paragraphs.forEach(p => {
    const isInsideTable = Boolean(p.closest && p.closest('tc'));
    if (isInsideTable) return;
    const lineText = Array.from(p.getElementsByTagNameNS('*', 't'))
      .map(t => t.textContent || '')
      .join('')
      .trim();
    if (lineText) {
      rows.push(splitRowColumns(lineText));
    }
  });

  return parseRowsToVocab(rows);
}

function extractLegacyDocText(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let raw = '';
  for (let i = 0; i < bytes.length; i += 2) {
    const code = bytes[i] | ((bytes[i + 1] ?? 0) << 8);
    if ((code >= 32 && code <= 126) || code === 10 || code === 13 || code >= 0x00c0) {
      raw += String.fromCharCode(code);
    } else if (raw.length > 0 && !raw.endsWith(' ') && !raw.endsWith('\n')) {
      raw += ' ';
    }
  }
  const lines = raw
    .split(/\r?\n/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => s.length >= 3);
  return parseRowsToVocab(lines.map(splitRowColumns));
}

export function getNextVocabWord() {
  if (state.questionQueue.length === 0) {
    state.questionQueue = [...state.activeStudyList].sort(() => Math.random() - 0.5);
  }
  return state.questionQueue.pop();
}

export function buildQuestionFromPool(targetWord, pool) {
  const distractors = pool
    .filter(w => w.id !== targetWord.id)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3)
    .map(w => w.meaning);

  while (distractors.length < 3) {
    distractors.push(`Đáp án phụ ${distractors.length + 1}`);
  }

  const options = [...distractors, targetWord.meaning].sort(() => Math.random() - 0.5);
  const correctIndex = options.indexOf(targetWord.meaning);

  return { target: targetWord, options, correctIndex };
}

export function initVocabEvents() {
  const fileInput = document.getElementById('file-input');
  const fileStatus = document.getElementById('file-status');
  const deckName = document.getElementById('deck-name');

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const ext = file.name.split('.').pop().toLowerCase();

    if (ext === 'docx') {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const parsed = await parseDocxArrayBuffer(ev.target.result);
          if (parsed.length < 4) {
            if (fileStatus) {
              fileStatus.textContent = '❌ File .docx cần có ít nhất 4 dòng từ vựng hợp lệ (VD: Apple - Quả táo).';
              fileStatus.style.color = '#dc2626';
            }
            return;
          }
          vocabList = parsed;
          if (deckName) deckName.textContent = `${file.name} (${vocabList.length} từ)`;
          if (fileStatus) {
            fileStatus.textContent = `✅ Đã nạp ${vocabList.length} từ từ Word "${file.name}" (đã chọn tất cả).`;
            fileStatus.style.color = '#15803d';
          }
          renderVocabSelector();
          saveVocabSnapshot(vocabList);
        } catch (err) {
          console.error(err);
          if (fileStatus) {
            fileStatus.textContent = '❌ Không đọc được file .docx. Hãy kiểm tra hoặc lưu lại dưới dạng .docx chuẩn.';
            fileStatus.style.color = '#dc2626';
          }
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    if (ext === 'doc') {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          let parsed = [];
          if (typeof JSZip !== 'undefined') {
            try {
              parsed = await parseDocxArrayBuffer(ev.target.result);
            } catch {}
          }
          if (parsed.length < 4) {
            parsed = extractLegacyDocText(ev.target.result);
          }
          if (parsed.length < 4) {
            if (fileStatus) {
              fileStatus.textContent = '❌ File .doc cũ khó bóc tách trực tiếp; hãy mở Word và lưu thành .docx hoặc .csv/.xlsx.';
              fileStatus.style.color = '#dc2626';
            }
            return;
          }
          vocabList = parsed;
          if (deckName) deckName.textContent = `${file.name} (${vocabList.length} từ)`;
          if (fileStatus) {
            fileStatus.textContent = `✅ Đã nạp ${vocabList.length} từ từ "${file.name}" (đã chọn tất cả).`;
            fileStatus.style.color = '#15803d';
          }
          renderVocabSelector();
          saveVocabSnapshot(vocabList);
        } catch {
          if (fileStatus) {
            fileStatus.textContent = '❌ Không đọc được file .doc. Hãy lưu sang .docx hoặc .csv.';
            fileStatus.style.color = '#dc2626';
          }
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    if (ext === 'xlsx' || ext === 'xls') {
      if (typeof XLSX === 'undefined') {
        if (fileStatus) {
          fileStatus.textContent = '❌ Thư viện đọc Excel (SheetJS) chưa tải được. Hãy kiểm tra mạng hoặc dùng CSV/JSON/TXT.';
          fileStatus.style.color = '#dc2626';
        }
        return;
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = new Uint8Array(ev.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
          const parsed = parseRowsToVocab(rows);

          if (parsed.length < 4) {
            if (fileStatus) {
              fileStatus.textContent = '❌ File Excel cần có ít nhất 4 dòng từ vựng hợp lệ (Từ | Cách đọc [tuỳ chọn] | Nghĩa).';
              fileStatus.style.color = '#dc2626';
            }
            return;
          }

          vocabList = parsed;
          if (deckName) deckName.textContent = `${file.name} (${vocabList.length} từ)`;
          if (fileStatus) {
            fileStatus.textContent = `✅ Đã nạp ${vocabList.length} từ từ Excel "${file.name}" (đã chọn tất cả).`;
            fileStatus.style.color = '#15803d';
          }
          renderVocabSelector();
          saveVocabSnapshot(vocabList);
        } catch (err) {
          console.error(err);
          if (fileStatus) {
            fileStatus.textContent = '❌ Không đọc được file Excel. Vui lòng kiểm tra lại định dạng bảng.';
            fileStatus.style.color = '#dc2626';
          }
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = parseVocabContent(ev.target.result, ext);
        if (parsed.length < 4) {
          if (fileStatus) {
            fileStatus.textContent = '❌ File cần có ít nhất 4 từ vựng hợp lệ (Từ, Cách đọc [tuỳ chọn], Nghĩa).';
            fileStatus.style.color = '#dc2626';
          }
          return;
        }
        vocabList = parsed;
        if (deckName) deckName.textContent = `${file.name} (${vocabList.length} từ)`;
        if (fileStatus) {
          fileStatus.textContent = `✅ Đã nạp ${vocabList.length} từ từ "${file.name}" (đã chọn tất cả).`;
          fileStatus.style.color = '#15803d';
        }
        renderVocabSelector();
        saveVocabSnapshot(vocabList);
      } catch {
        if (fileStatus) {
          fileStatus.textContent = '❌ Lỗi đọc file. Vui lòng kiểm tra định dạng CSV / TXT / JSON / XLSX / DOCX.';
          fileStatus.style.color = '#dc2626';
        }
      }
    };
    reader.readAsText(file, 'UTF-8');
  });

  const addWordBtn = document.getElementById('add-word-btn');
  const newWordInput = document.getElementById('new-word-input');
  const newReadingInput = document.getElementById('new-reading-input');
  const newMeaningInput = document.getElementById('new-meaning-input');
  const manualAddStatus = document.getElementById('manual-add-status');

  addWordBtn?.addEventListener('click', () => {
    const word = newWordInput?.value.trim() || '';
    const reading = newReadingInput?.value.trim() || '';
    const meaning = newMeaningInput?.value.trim() || '';

    if (!word || !meaning) {
      if (manualAddStatus) {
        manualAddStatus.textContent = '⚠️ Vui lòng nhập đầy đủ cả Từ vựng và Nghĩa tiếng Việt.';
        manualAddStatus.style.color = '#dc2626';
      }
      return;
    }

    vocabList.unshift({
      id: Date.now() + Math.random(),
      word,
      reading,
      meaning,
      selected: true
    });

    if (newWordInput) newWordInput.value = '';
    if (newReadingInput) newReadingInput.value = '';
    if (newMeaningInput) newMeaningInput.value = '';
    if (deckName) deckName.textContent = `Bộ từ tùy chỉnh (${vocabList.length} từ)`;
    if (manualAddStatus) {
      manualAddStatus.textContent = `✅ Đã thêm "${word}" vào danh sách và tự động chọn tham gia trận!`;
      manualAddStatus.style.color = '#15803d';
    }

    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });

  document.getElementById('select-all-vocab-btn')?.addEventListener('click', () => {
    vocabList.forEach(w => { w.selected = true; });
    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });

  document.getElementById('clear-all-vocab-btn')?.addEventListener('click', () => {
    vocabList.forEach(w => { w.selected = false; });
    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });

  document.getElementById('reset-default-vocab-btn')?.addEventListener('click', () => {
    vocabList = DEFAULT_SAMPLE_VOCAB.map(item => ({ ...item }));
    if (deckName) deckName.textContent = `Bộ mẫu Anh - Nhật (${vocabList.length} từ)`;
    if (fileStatus) fileStatus.textContent = '';
    if (manualAddStatus) {
      manualAddStatus.textContent = '↩️ Đã khôi phục bộ từ vựng mẫu mặc định.';
      manualAddStatus.style.color = '#1d4ed8';
    }
    renderVocabSelector();
    saveVocabSnapshot(vocabList);
  });
}
