const COLUMN_ALIASES = {
  question: ['question', 'cau_hoi', 'cauhoi', 'prompt', 'q'],
  optionA: ['option_a', 'opt_a', 'a', 'dap_an_a', 'dapan_a', 'choice_a'],
  optionB: ['option_b', 'opt_b', 'b', 'dap_an_b', 'dapan_b', 'choice_b'],
  optionC: ['option_c', 'opt_c', 'c', 'dap_an_c', 'dapan_c', 'choice_c'],
  optionD: ['option_d', 'opt_d', 'd', 'dap_an_d', 'dapan_d', 'choice_d'],
  answer: ['answer', 'dap_an', 'dapan', 'correct', 'dap_an_dung', 'key'],
  explanation: ['explanation', 'giai_thich', 'giaithich', 'note', 'reason'],
  level: ['level', 'cap_do', 'capdo', 'lvl'],
  category: ['category', 'chu_de', 'chude', 'topic', 'type'],
  passage: ['passage', 'doan_van', 'doanvan', 'context', 'reading'],
  speakText: ['speak_text', 'speaktext', 'doc_jp', 'audio_text', 'tts']
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeKey(rawKey) {
  return String(rawKey || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function pickField(rowObj, aliasList) {
  for (const alias of aliasList) {
    if (Object.prototype.hasOwnProperty.call(rowObj, alias)) {
      const val = rowObj[alias];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

function detectCsvDelimiter(sampleText) {
  const firstLine = sampleText.split(/\r?\n/).find((line) => line.trim().length > 0) || '';
  let commaCount = 0;
  let semiCount = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ',') commaCount += 1;
      if (ch === ';') semiCount += 1;
    }
  }
  return semiCount > commaCount ? ';' : ',';
}

function parseCsvMatrix(text) {
  const cleanText = String(text || '').replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(cleanText);
  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        currentCell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && next === '\n') i += 1;
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function resolveAnswerIndex(rawAnswer, options) {
  const cleaned = String(rawAnswer || '').trim();
  if (!cleaned) return -1;

  const letterMap = { a: 0, b: 1, c: 2, d: 3 };
  const lower = cleaned.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(letterMap, lower)) {
    const idx = letterMap[lower];
    return idx < options.length ? idx : -1;
  }

  if (/^[1-4]$/.test(cleaned)) {
    const idx = Number(cleaned) - 1;
    return idx < options.length ? idx : -1;
  }

  const exactIdx = options.findIndex((opt) => opt.toLowerCase() === lower);
  if (exactIdx !== -1) return exactIdx;

  const prefixMatch = options.findIndex(
    (opt) => opt.toLowerCase().startsWith(`${lower}.`) || opt.toLowerCase().startsWith(`${lower})`)
  );
  return prefixMatch;
}

function parseLevel(rawLevel) {
  const cleaned = String(rawLevel || '').trim();
  if (!cleaned) return 1;
  const match = cleaned.match(/[1-4]/);
  return match ? Number(match[0]) : 1;
}

export function validateAndNormalizeQuestions(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) {
    return {
      questions: [],
      errors: ['File trống hoặc thiếu dòng tiêu đề cột / dòng dữ liệu câu hỏi.'],
      warnings: []
    };
  }

  const headers = matrix[0].map(normalizeKey);
  const questions = [];
  const errors = [];
  const warnings = [];

  for (let rIdx = 1; rIdx < matrix.length; rIdx += 1) {
    const row = matrix[rIdx];
    const rowNum = rIdx + 1;

    const rowObj = {};
    headers.forEach((h, cIdx) => {
      if (h) rowObj[h] = row[cIdx] ?? '';
    });

    const questionText = pickField(rowObj, COLUMN_ALIASES.question);
    if (!questionText) {
      errors.push(`Dòng ${rowNum}: Thiếu nội dung câu hỏi (cột "question").`);
      continue;
    }

    const optA = pickField(rowObj, COLUMN_ALIASES.optionA);
    const optB = pickField(rowObj, COLUMN_ALIASES.optionB);
    const optC = pickField(rowObj, COLUMN_ALIASES.optionC);
    const optD = pickField(rowObj, COLUMN_ALIASES.optionD);

    const options = [optA, optB, optC, optD].filter((o) => o !== '');
    if (options.length < 2) {
      errors.push(`Dòng ${rowNum}: Cần có ít nhất 2 lựa chọn đáp án hợp lệ.`);
      continue;
    }

    const rawAnswer = pickField(rowObj, COLUMN_ALIASES.answer);
    const answerIdx = resolveAnswerIndex(rawAnswer, options);
    if (answerIdx === -1) {
      errors.push(
        `Dòng ${rowNum}: Đáp án "${rawAnswer || '(trống)'}" không hợp lệ (hãy dùng A/B/C/D, 1-4 hoặc ghi đúng nội dung lựa chọn).`
      );
      continue;
    }

    const rawLevel = pickField(rowObj, COLUMN_ALIASES.level);
    const level = parseLevel(rawLevel);
    if (rawLevel && !/^[1-4]$/.test(rawLevel.trim())) {
      warnings.push(`Dòng ${rowNum}: Cấp độ "${rawLevel}" chưa chuẩn 1–4, đã đặt mặc định Cấp độ ${level}.`);
    }

    const category = pickField(rowObj, COLUMN_ALIASES.category) || 'Bài tập tải lên';
    const explanation =
      pickField(rowObj, COLUMN_ALIASES.explanation) || `Đáp án đúng là: ${options[answerIdx]}.`;
    const passage = pickField(rowObj, COLUMN_ALIASES.passage);
    const speakText = pickField(rowObj, COLUMN_ALIASES.speakText) || questionText;

    questions.push({
      level,
      category,
      passage,
      question: questionText,
      options,
      answer: answerIdx,
      speakText,
      explanation
    });
  }

  return { questions, errors, warnings };
}

async function extractLinesFromDocx(file) {
  if (typeof JSZip === 'undefined') {
    throw new Error('Thư viện giải nén (JSZip) chưa sẵn sàng trên trang.');
  }

  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docXmlEntry = zip.file('word/document.xml');
  if (!docXmlEntry) {
    throw new Error('File .docx không hợp lệ hoặc thiếu nội dung văn bản (word/document.xml).');
  }

  const xmlText = await docXmlEntry.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Không thể phân tích cú pháp XML bên trong file .docx.');
  }

  const wNs = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const paragraphs = Array.from(xmlDoc.getElementsByTagNameNS(wNs, 'p'));
  const lines = [];

  for (const p of paragraphs) {
    const textNodes = Array.from(p.getElementsByTagNameNS(wNs, 't'));
    const tabNodes = p.getElementsByTagNameNS(wNs, 'tab').length;
    const brNodes = p.getElementsByTagNameNS(wNs, 'br').length;

    let line = textNodes.map((t) => t.textContent || '').join('');
    if (tabNodes > 0) line += ' ';
    if (brNodes > 0 && !line.trim()) continue;

    const cleaned = line.replace(/\s+/g, ' ').trim();
    if (cleaned) {
      lines.push(cleaned);
    }
  }

  return lines;
}

function parseQuestionsFromDocxLines(lines) {
  const questions = [];
  const errors = [];
  const warnings = [];

  const blocks = [];
  let currentBlock = null;

  const questionStartRe = /^(?:câu\s*(\d+)\s*[:.]?\s*)(.*)$/i;
  const optionRe = /^([A-Da-d])\s*[.)]\s*(.+)$/;
  const answerRe = /^(?:đáp\s*án(?:\s*đúng)?|answer)\s*[:：]\s*(.+)$/i;
  const explainRe = /^(?:giải\s*thích|explanation)\s*[:：]\s*(.+)$/i;
  const levelRe = /^(?:cấp\s*độ|level)\s*[:：]\s*(.+)$/i;
  const categoryRe = /^(?:chủ\s*đề|dạng\s*bài|category)\s*[:：]\s*(.+)$/i;
  const passageRe = /^(?:đoạn\s*văn|hội\s*thoại|passage)\s*[:：]\s*(.+)$/i;
  const speakRe = /^(?:đọc\s*jp|phát\s*âm|speak_text)\s*[:：]\s*(.+)$/i;
  const explicitQuestionRe = /^(?:câu\s*hỏi|question)\s*[:：]\s*(.+)$/i;

  for (const line of lines) {
    if (
      /^(?:mẫu\s*bài\s*tập|tài\s*liệu\s*chuẩn\s*hóa|\d+\.\s*(?:quy\s*tắc|bảng\s*nhãn|bộ\s*câu\s*hỏi))/i.test(
        line
      )
    ) {
      continue;
    }

    const qMatch = line.match(questionStartRe);
    if (qMatch) {
      if (currentBlock) blocks.push(currentBlock);
      currentBlock = {
        label: `Câu ${qMatch[1]}`,
        question: (qMatch[2] || '').trim(),
        options: { A: '', B: '', C: '', D: '' },
        rawAnswer: '',
        explanation: '',
        level: 1,
        rawLevel: '',
        category: '',
        passage: '',
        speakText: ''
      };
      continue;
    }

    if (!currentBlock) continue;

    const eqMatch = line.match(explicitQuestionRe);
    if (eqMatch) {
      currentBlock.question = eqMatch[1].trim();
      continue;
    }

    const optMatch = line.match(optionRe);
    if (optMatch) {
      const key = optMatch[1].toUpperCase();
      currentBlock.options[key] = optMatch[2].trim();
      continue;
    }

    const ansMatch = line.match(answerRe);
    if (ansMatch) {
      currentBlock.rawAnswer = ansMatch[1].trim();
      continue;
    }

    const expMatch = line.match(explainRe);
    if (expMatch) {
      currentBlock.explanation = expMatch[1].trim();
      continue;
    }

    const lvlMatch = line.match(levelRe);
    if (lvlMatch) {
      currentBlock.rawLevel = lvlMatch[1].trim();
      const numMatch = currentBlock.rawLevel.match(/[1-4]/);
      currentBlock.level = numMatch ? Number(numMatch[0]) : 1;
      continue;
    }

    const catMatch = line.match(categoryRe);
    if (catMatch) {
      currentBlock.category = catMatch[1].trim();
      continue;
    }

    const pasMatch = line.match(passageRe);
    if (pasMatch) {
      currentBlock.passage = pasMatch[1].trim();
      continue;
    }

    const spkMatch = line.match(speakRe);
    if (spkMatch) {
      currentBlock.speakText = spkMatch[1].trim();
      continue;
    }

    if (!currentBlock.question) {
      currentBlock.question = line;
    }
  }

  if (currentBlock) blocks.push(currentBlock);

  if (blocks.length === 0) {
    errors.push('Không tìm thấy câu hỏi nào theo định dạng "Câu <số>: ..." trong file .docx.');
    return { questions, errors, warnings };
  }

  const orderedKeys = ['A', 'B', 'C', 'D'];
  for (const blk of blocks) {
    if (!blk.question) {
      errors.push(`${blk.label}: Thiếu nội dung câu hỏi.`);
      continue;
    }

    const options = orderedKeys.map((k) => blk.options[k]).filter(Boolean);
    if (options.length < 2) {
      errors.push(`${blk.label}: Cần có ít nhất 2 lựa chọn (A, B, C, D).`);
      continue;
    }

    const answerIdx = resolveAnswerIndex(blk.rawAnswer, options);
    if (answerIdx === -1) {
      errors.push(
        `${blk.label}: Đáp án "${blk.rawAnswer || '(trống)'}" không hợp lệ (hãy dùng A/B/C/D hoặc 1-4).`
      );
      continue;
    }

    if (blk.rawLevel && !/^[1-4]$/.test(blk.rawLevel)) {
      warnings.push(`${blk.label}: Cấp độ "${blk.rawLevel}" chưa chuẩn 1–4, đã đặt mặc định Cấp độ ${blk.level}.`);
    }

    if (!blk.explanation) {
      warnings.push(`${blk.label}: Chưa có dòng "Giải thích:", đã tự tạo giải thích mặc định.`);
    }

    questions.push({
      level: blk.level,
      category: blk.category || 'Bài tập Word (.docx)',
      passage: blk.passage,
      question: blk.question,
      options,
      answer: answerIdx,
      speakText: blk.speakText || blk.question,
      explanation: blk.explanation || `Đáp án đúng là ${options[answerIdx]}.`
    });
  }

  return { questions, errors, warnings };
}

async function parseUploadedGrammarFile(file) {
  const fileName = (file.name || '').toLowerCase();

  if (fileName.endsWith('.docx')) {
    const lines = await extractLinesFromDocx(file);
    return parseQuestionsFromDocxLines(lines);
  }

  if (fileName.endsWith('.csv')) {
    const text = await file.text();
    return validateAndNormalizeQuestions(parseCsvMatrix(text));
  }

  if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
    if (typeof XLSX === 'undefined') {
      throw new Error('Thư viện đọc Excel (XLSX) chưa sẵn sàng trên trang.');
    }
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('File Excel không có trang tính (sheet) nào.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const matrix = rawRows
      .map((r) => r.map((c) => String(c ?? '').trim()))
      .filter((r) => r.some((c) => c !== ''));
    return validateAndNormalizeQuestions(matrix);
  }

  throw new Error('Chỉ hỗ trợ file định dạng .docx, .csv, .xlsx hoặc .xls.');
}

export function initGrammarImporter({ onConfirmDeck }) {
  const fileInput = document.getElementById('dr-file-input');
  const previewBox = document.getElementById('dr-preview-box');
  const previewSummary = document.getElementById('dr-preview-summary');
  const previewErrors = document.getElementById('dr-preview-errors');
  const previewList = document.getElementById('dr-preview-list');
  const deckNameInput = document.getElementById('dr-custom-deck-name');
  const confirmBtn = document.getElementById('dr-btn-confirm-import');
  const cancelBtn = document.getElementById('dr-btn-cancel-import');
  const statusEl = document.getElementById('dr-upload-status');

  let pendingImport = null;

  function setStatus(msg, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.style.color = isError ? '#fda4af' : '#7dd3fc';
  }

  function renderPreview(fileName, result) {
    if (!previewBox) return;
    pendingImport = null;

    if (previewSummary) {
      const validCount = result.questions.length;
      const errCount = result.errors.length;
      previewSummary.textContent = `Tệp "${fileName}": ${validCount} câu hỏi hợp lệ${errCount > 0 ? `, ${errCount} dòng lỗi` : ''}.`;
    }

    if (previewErrors) {
      const msgs = [...result.errors, ...result.warnings];
      if (msgs.length > 0) {
        previewErrors.innerHTML = msgs.map((m) => `<li>${escapeHtml(m)}</li>`).join('');
        previewErrors.classList.remove('hidden');
      } else {
        previewErrors.innerHTML = '';
        previewErrors.classList.add('hidden');
      }
    }

    if (previewList) {
      previewList.innerHTML = '';
      if (result.questions.length === 0) {
        previewList.innerHTML =
          '<div class="dr-preview-empty">Không có câu hỏi hợp lệ nào để xem trước. Bộ câu hỏi hiện tại vẫn được giữ nguyên.</div>';
      } else {
        result.questions.slice(0, 12).forEach((q, idx) => {
          const item = document.createElement('div');
          item.className = 'dr-preview-item';
          const labels = ['A', 'B', 'C', 'D'];
          const optsText = q.options.map((o, i) => `${labels[i]}. ${escapeHtml(o)}`).join(' | ');
          item.innerHTML = `
            <div class="dr-preview-q"><strong>Câu ${idx + 1} [Cấp ${escapeHtml(q.level)} • ${escapeHtml(q.category)}]:</strong> ${escapeHtml(q.question.replace(/\n/g, ' '))}</div>
            <div class="dr-preview-meta">${optsText} — <span class="dr-correct-text">Đúng: ${labels[q.answer]}</span></div>
          `;
          previewList.appendChild(item);
        });
        if (result.questions.length > 12) {
          const more = document.createElement('div');
          more.className = 'dr-preview-more';
          more.textContent = `... và còn ${result.questions.length - 12} câu hỏi khác.`;
          previewList.appendChild(more);
        }
      }
    }

    if (deckNameInput) {
      const cleanTitle = fileName.replace(/\.(docx|csv|xlsx|xls)$/i, '').trim() || 'Bộ ngữ pháp tải lên';
      deckNameInput.value = cleanTitle;
    }

    if (confirmBtn) {
      confirmBtn.disabled = result.questions.length === 0;
    }

    if (result.questions.length > 0) {
      pendingImport = {
        fileName,
        questions: result.questions
      };
    }

    previewBox.classList.remove('hidden');
  }

  async function handleFileSelected(file) {
    if (!file) return;
    setStatus(`Đang đọc tệp "${file.name}"...`, false);
    try {
      const parsed = await parseUploadedGrammarFile(file);
      renderPreview(file.name, parsed);
      if (parsed.questions.length > 0) {
        setStatus(`Đã đọc "${file.name}". Hãy kiểm tra bản xem trước và bấm "Xác nhận dùng bộ này".`, false);
      } else {
        setStatus('Tệp không có câu hỏi hợp lệ. Dữ liệu đang chơi vẫn giữ nguyên.', true);
      }
    } catch (err) {
      pendingImport = null;
      previewBox?.classList.add('hidden');
      setStatus(`Lỗi đọc tệp: ${err.message || 'Không thể xử lý tệp.'}`, true);
    }
  }

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
    e.target.value = '';
  });

  confirmBtn?.addEventListener('click', () => {
    if (!pendingImport || pendingImport.questions.length === 0) return;
    const title =
      (deckNameInput?.value || '').trim() ||
      pendingImport.fileName.replace(/\.(docx|csv|xlsx|xls)$/i, '');
    const deck = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: title,
      questions: pendingImport.questions
    };
    if (typeof onConfirmDeck === 'function') {
      onConfirmDeck(deck);
    }
    pendingImport = null;
    previewBox?.classList.add('hidden');
    setStatus(`Đã thêm bộ "${deck.name}" (${deck.questions.length} câu) vào phiên hiện tại.`, false);
  });

  cancelBtn?.addEventListener('click', () => {
    pendingImport = null;
    previewBox?.classList.add('hidden');
    setStatus('Đã huỷ xem trước tệp tải lên.', false);
  });
}