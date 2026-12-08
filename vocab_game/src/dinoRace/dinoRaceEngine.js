import { JPD113_LESSON1_QUESTIONS } from './dinoRaceData.js';
import { initGrammarImporter } from './grammarImporter.js';
import { state, showOnlyScreen } from '../core/gameState.js';
import { syncMusicPlayback } from '../ui/uiController.js';

const BUILTIN_DECK = {
  id: 'builtin_jpd113_l1',
  name: 'JPD113 - Bài 1 (第1課 • 28 câu)',
  questions: JPD113_LESSON1_QUESTIONS
};

const dinoState = {
  selectedDino: '🦖',
  selectedDinoName: 'Rex Xanh',
  decks: [BUILTIN_DECK],
  activeDeckId: BUILTIN_DECK.id,
  selectedLevel: 'all',
  questions: [],
  currentIndex: 0,
  score: 0,
  combo: 0,
  maxCombo: 0,
  correctCount: 0,
  playerPos: 2,
  botPos: 2,
  wrongAnswers: []
};

let initialized = false;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getActiveDeck() {
  return dinoState.decks.find((d) => d.id === dinoState.activeDeckId) || BUILTIN_DECK;
}

function getEls() {
  return {
    screenSetup: document.getElementById('dr-screen-setup'),
    screenGame: document.getElementById('dr-screen-game'),
    screenResult: document.getElementById('dr-screen-result'),
    activeDeckLabel: document.getElementById('dr-active-deck-label'),
    deckSelector: document.getElementById('dr-deck-selector'),
    levelSelector: document.getElementById('dr-level-selector'),
    hudProgress: document.getElementById('dr-hud-progress'),
    hudScore: document.getElementById('dr-hud-score'),
    hudCombo: document.getElementById('dr-hud-combo'),
    playerRunner: document.getElementById('dr-player-runner'),
    botRunner: document.getElementById('dr-bot-runner'),
    playerSprite: document.getElementById('dr-player-sprite'),
    playerLaneName: document.getElementById('dr-player-lane-name'),
    boostFlame: document.getElementById('dr-boost-flame'),
    tripCactus: document.getElementById('dr-trip-cactus'),
    qLevelBadge: document.getElementById('dr-q-level-badge'),
    qCategory: document.getElementById('dr-q-category'),
    qPassage: document.getElementById('dr-q-passage'),
    qText: document.getElementById('dr-q-text'),
    optionsGrid: document.getElementById('dr-options-grid'),
    feedbackBox: document.getElementById('dr-feedback-box'),
    feedbackTitle: document.getElementById('dr-feedback-title'),
    feedbackExplanation: document.getElementById('dr-feedback-explanation'),
    jsonModal: document.getElementById('dr-json-modal'),
    jsonOutput: document.getElementById('dr-json-output')
  };
}

function renderDeckSelector() {
  const els = getEls();
  const activeDeck = getActiveDeck();

  if (els.activeDeckLabel) {
    els.activeDeckLabel.textContent = `${activeDeck.name} • ${activeDeck.questions.length} câu`;
  }

  if (!els.deckSelector) return;
  els.deckSelector.innerHTML = '';

  dinoState.decks.forEach((deck) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `dr-deck-pill-btn ${deck.id === dinoState.activeDeckId ? 'active' : ''}`;
    btn.textContent = `${deck.name} (${deck.questions.length} câu)`;
    btn.addEventListener('click', () => {
      dinoState.activeDeckId = deck.id;
      dinoState.selectedLevel = 'all';
      renderDeckSelector();
      renderLevelSelector();
    });
    els.deckSelector.appendChild(btn);
  });
}

function renderLevelSelector() {
  const els = getEls();
  if (!els.levelSelector) return;

  const deck = getActiveDeck();
  const allQuestions = deck.questions;
  const levelMeta = [
    { lvl: 1, badgeClass: 'dr-badge-1', label: 'CẤP ĐỘ 1', title: 'Cơ bản / Cấp độ 1', diff: 'Cơ bản' },
    { lvl: 2, badgeClass: 'dr-badge-2', label: 'CẤP ĐỘ 2', title: 'Trung bình / Cấp độ 2', diff: 'Trung bình' },
    { lvl: 3, badgeClass: 'dr-badge-3', label: 'CẤP ĐỘ 3', title: 'Khá / Cấp độ 3', diff: 'Khá' },
    { lvl: 4, badgeClass: 'dr-badge-4', label: 'CẤP ĐỘ 4', title: 'Nâng cao / Cấp độ 4', diff: 'Vận dụng cao' }
  ];

  els.levelSelector.innerHTML = '';

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `dr-level-btn ${dinoState.selectedLevel === 'all' ? 'active' : ''}`;
  allBtn.dataset.level = 'all';
  allBtn.innerHTML = `
    <span class="dr-lvl-badge dr-badge-all">TỔNG HỢP</span>
    <strong>Đua Toàn Bộ (${allQuestions.length} câu)</strong>
    <small>Tất cả câu hỏi trong bộ</small>
  `;
  allBtn.addEventListener('click', () => {
    dinoState.selectedLevel = 'all';
    renderLevelSelector();
  });
  els.levelSelector.appendChild(allBtn);

  levelMeta.forEach((meta) => {
    const count = allQuestions.filter((q) => q.level === meta.lvl).length;
    if (count === 0) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `dr-level-btn ${String(dinoState.selectedLevel) === String(meta.lvl) ? 'active' : ''}`;
    btn.dataset.level = String(meta.lvl);
    btn.innerHTML = `
      <span class="dr-lvl-badge ${meta.badgeClass}">${meta.label}</span>
      <strong>${meta.title}</strong>
      <small>${meta.diff} • ${count} câu hỏi</small>
    `;
    btn.addEventListener('click', () => {
      dinoState.selectedLevel = String(meta.lvl);
      renderLevelSelector();
    });
    els.levelSelector.appendChild(btn);
  });
}

function showSubScreen(targetKey) {
  const els = getEls();
  els.screenSetup?.classList.toggle('hidden', targetKey !== 'setup');
  els.screenGame?.classList.toggle('hidden', targetKey !== 'game');
  els.screenResult?.classList.toggle('hidden', targetKey !== 'result');
}

function updateTrackPositions() {
  const els = getEls();
  if (els.playerRunner) {
    els.playerRunner.style.left = `${Math.max(2, Math.min(dinoState.playerPos, 88))}%`;
  }
  if (els.botRunner) {
    els.botRunner.style.left = `${Math.max(2, Math.min(dinoState.botPos, 88))}%`;
  }
}

function renderQuestion() {
  const els = getEls();
  const q = dinoState.questions[dinoState.currentIndex];
  const total = dinoState.questions.length;
  if (!q) return;

  if (els.hudProgress) els.hudProgress.textContent = `CÂU ${dinoState.currentIndex + 1} / ${total}`;
  if (els.hudScore) els.hudScore.textContent = dinoState.score;
  if (els.hudCombo) els.hudCombo.textContent = `🔥 x${dinoState.combo}`;

  if (els.qLevelBadge) {
    els.qLevelBadge.className = `dr-lvl-badge dr-badge-${q.level}`;
    els.qLevelBadge.textContent = `CẤP ĐỘ ${q.level}`;
  }
  if (els.qCategory) els.qCategory.textContent = q.category;

  if (els.qPassage) {
    if (q.passage) {
      els.qPassage.textContent = q.passage;
      els.qPassage.classList.remove('hidden');
    } else {
      els.qPassage.classList.add('hidden');
    }
  }

  if (els.qText) els.qText.textContent = q.question;
  els.feedbackBox?.classList.add('hidden');
  els.boostFlame?.classList.add('hidden');
  els.tripCactus?.classList.add('hidden');

  if (els.optionsGrid) {
    els.optionsGrid.innerHTML = '';
    const labels = ['A', 'B', 'C', 'D'];
    q.options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';
      btn.textContent = `${labels[idx]}. ${opt}`;
      btn.addEventListener('click', () => handleAnswer(idx, btn));
      els.optionsGrid.appendChild(btn);
    });
  }
}

function handleAnswer(selectedIdx, clickedBtn) {
  const els = getEls();
  const q = dinoState.questions[dinoState.currentIndex];
  if (!q) return;

  const allBtns = els.optionsGrid?.querySelectorAll('.option-btn') || [];
  allBtns.forEach((b) => {
    b.disabled = true;
  });

  const isCorrect = selectedIdx === q.answer;
  const stepDistance = 84 / Math.max(1, dinoState.questions.length);

  if (isCorrect) {
    clickedBtn.classList.add('correct');
    dinoState.combo += 1;
    if (dinoState.combo > dinoState.maxCombo) dinoState.maxCombo = dinoState.combo;
    dinoState.correctCount += 1;
    const earned = 100 + dinoState.combo * 20;
    dinoState.score += earned;

    dinoState.playerPos += stepDistance * 1.12;
    dinoState.botPos += stepDistance * 0.78;
    els.boostFlame?.classList.remove('hidden');

    if (els.feedbackBox) {
      els.feedbackBox.className = 'battle-log dr-feedback-box is-correct';
    }
    if (els.feedbackTitle) {
      els.feedbackTitle.textContent = `✅ Chính xác! (+${earned} điểm • Bứt tốc!)`;
    }
  } else {
    clickedBtn.classList.add('wrong');
    if (allBtns[q.answer]) allBtns[q.answer].classList.add('correct');
    dinoState.combo = 0;

    dinoState.playerPos += stepDistance * 0.35;
    dinoState.botPos += stepDistance * 1.15;
    els.tripCactus?.classList.remove('hidden');

    dinoState.wrongAnswers.push({
      question: q.question,
      correctOption: q.options[q.answer],
      explanation: q.explanation
    });

    if (els.feedbackBox) {
      els.feedbackBox.className = 'battle-log dr-feedback-box is-wrong';
    }
    if (els.feedbackTitle) {
      els.feedbackTitle.textContent = '❌ Chưa chính xác! Vấp xương rồng mất đà rồi!';
    }
  }

  if (els.hudScore) els.hudScore.textContent = dinoState.score;
  if (els.hudCombo) els.hudCombo.textContent = `🔥 x${dinoState.combo}`;
  updateTrackPositions();

  if (els.feedbackExplanation) els.feedbackExplanation.textContent = q.explanation;
  els.feedbackBox?.classList.remove('hidden');
}

function showResult() {
  showSubScreen('result');

  const total = dinoState.questions.length;
  const won = dinoState.playerPos >= dinoState.botPos;
  const activeDeck = getActiveDeck();

  const titleEl = document.getElementById('dr-result-title');
  const subtitleEl = document.getElementById('dr-result-subtitle');
  const scoreEl = document.getElementById('dr-res-score');
  const correctEl = document.getElementById('dr-res-correct');
  const comboEl = document.getElementById('dr-res-max-combo');
  const wrongSection = document.getElementById('dr-wrong-review-section');
  const wrongList = document.getElementById('dr-wrong-list');

  if (titleEl) {
    titleEl.textContent = won
      ? `🏆 ${dinoState.selectedDinoName.toUpperCase()} VỀ ĐÍCH TRƯỚC!`
      : '🥈 ROBO-REX VỀ ĐÍCH TRƯỚC!';
  }
  if (subtitleEl) {
    subtitleEl.textContent = won
      ? `Phong độ cực đỉnh! Bạn đã hoàn thành chặng "${activeDeck.name}".`
      : `Ôn lại các câu sai trong "${activeDeck.name}" và đua lại nhé!`;
  }
  if (scoreEl) scoreEl.textContent = dinoState.score;
  if (correctEl) correctEl.textContent = `${dinoState.correctCount} / ${total}`;
  if (comboEl) comboEl.textContent = `x${dinoState.maxCombo}`;

  if (wrongSection && wrongList) {
    wrongList.innerHTML = '';
    if (dinoState.wrongAnswers.length > 0) {
      wrongSection.classList.remove('hidden');
      dinoState.wrongAnswers.forEach((item) => {
        const li = document.createElement('li');
        li.innerHTML = `<strong>${escapeHtml(item.question.replace(/\n/g, ' '))}</strong><br/>➔ Đáp án đúng: <span class="dr-correct-text">${escapeHtml(item.correctOption)}</span> <em>(${escapeHtml(item.explanation)})</em>`;
        wrongList.appendChild(li);
      });
    } else {
      wrongSection.classList.add('hidden');
    }
  }
}

function startRace() {
  const els = getEls();
  const deck = getActiveDeck();
  const pool = deck.questions;

  if (dinoState.selectedLevel === 'all') {
    dinoState.questions = [...pool];
  } else {
    const lvl = Number(dinoState.selectedLevel);
    const filtered = pool.filter((q) => q.level === lvl);
    dinoState.questions = filtered.length > 0 ? filtered : [...pool];
  }

  dinoState.currentIndex = 0;
  dinoState.score = 0;
  dinoState.combo = 0;
  dinoState.maxCombo = 0;
  dinoState.correctCount = 0;
  dinoState.playerPos = 2;
  dinoState.botPos = 2;
  dinoState.wrongAnswers = [];

  if (els.playerSprite) els.playerSprite.textContent = dinoState.selectedDino;
  if (els.playerLaneName) els.playerLaneName.textContent = `Bạn (${dinoState.selectedDinoName})`;
  updateTrackPositions();

  showSubScreen('game');
  renderQuestion();
}

function nextQuestion() {
  dinoState.currentIndex += 1;
  if (dinoState.currentIndex < dinoState.questions.length) {
    renderQuestion();
  } else {
    showResult();
  }
}

export function openGrammarRaceMode() {
  state.gameMode = 'GRAMMAR_RACE';
  const modeLabel = document.getElementById('selected-mode-label');
  if (modeLabel) modeLabel.textContent = 'Ngữ pháp • Dino Race';

  renderDeckSelector();
  renderLevelSelector();
  showSubScreen('setup');
  showOnlyScreen('dino-race-screen');
  syncMusicPlayback();
}

export function returnToMainMenu() {
  getEls().jsonModal?.classList.add('hidden');
  showSubScreen('setup');
  showOnlyScreen('mode-screen');
  syncMusicPlayback();
}

export function initDinoRaceEvents() {
  if (initialized) return;
  initialized = true;

  renderDeckSelector();
  renderLevelSelector();

  initGrammarImporter({
    onConfirmDeck: (newDeck) => {
      dinoState.decks.push(newDeck);
      dinoState.activeDeckId = newDeck.id;
      dinoState.selectedLevel = 'all';
      renderDeckSelector();
      renderLevelSelector();
    }
  });

  document.getElementById('select-grammar-race-btn')?.addEventListener('click', openGrammarRaceMode);

  document.querySelectorAll('#dr-dino-selector .dr-dino-card').forEach((card) => {
    card.addEventListener('click', () => {
      document.querySelectorAll('#dr-dino-selector .dr-dino-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      dinoState.selectedDino = card.dataset.dino || '🦖';
      dinoState.selectedDinoName = card.dataset.name || 'Rex Xanh';
    });
  });

  document.getElementById('dr-btn-start-game')?.addEventListener('click', startRace);
  document.getElementById('dr-btn-next')?.addEventListener('click', nextQuestion);
  document.getElementById('dr-btn-restart')?.addEventListener('click', startRace);

  document.getElementById('dr-btn-quit')?.addEventListener('click', () => {
    showSubScreen('setup');
  });

  document.getElementById('dr-btn-home')?.addEventListener('click', () => {
    showSubScreen('setup');
  });

  document.getElementById('dr-btn-back-menu-setup')?.addEventListener('click', returnToMainMenu);
  document.getElementById('dr-btn-back-menu-result')?.addEventListener('click', returnToMainMenu);
  document.getElementById('vocab-back-main-menu-btn')?.addEventListener('click', returnToMainMenu);

  const els = getEls();

  document.getElementById('dr-btn-export-json')?.addEventListener('click', () => {
    const activeDeck = getActiveDeck();
    if (els.jsonOutput) {
      els.jsonOutput.value = JSON.stringify(activeDeck.questions, null, 2);
    }
    els.jsonModal?.classList.remove('hidden');
  });

  document.getElementById('dr-btn-close-modal')?.addEventListener('click', () => {
    els.jsonModal?.classList.add('hidden');
  });

  document.getElementById('dr-btn-copy-json')?.addEventListener('click', (e) => {
    if (!els.jsonOutput) return;
    const btn = e.currentTarget;
    const text = els.jsonOutput.value;
    els.jsonOutput.select();

    const markCopied = () => {
      btn.textContent = '✅ Đã sao chép!';
      setTimeout(() => {
        btn.textContent = '📋 Sao chép mã';
      }, 1800);
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(() => {
        try {
          document.execCommand('copy');
          markCopied();
        } catch {}
      });
    } else {
      try {
        document.execCommand('copy');
        markCopied();
      } catch {}
    }
  });
}