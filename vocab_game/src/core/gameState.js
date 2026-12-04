export const BOT_LEVELS = {
  EASY: { name: 'Bot Tập Sự', minRatio: 0.50, maxRatio: 0.85, acc: 0.6 },
  MEDIUM: { name: 'Bot Thành Thạo', minRatio: 0.28, maxRatio: 0.55, acc: 0.8 },
  HARD: { name: 'Bot Cao Thủ', minRatio: 0.14, maxRatio: 0.32, acc: 0.92 }
};

export const USER_VOCAB_STORAGE_KEY = 'dino_vocab_user_data_v1';

export const state = {
  gameMode: 'PVE', // 'PVE' | 'PVP'
  activeStudyList: [],
  questionQueue: [],
  currentDifficulty: 'MEDIUM',
  hpMode: 'AUTO',
  roundMode: 'AUTO',
  computedMaxHp: 1000,
  computedMaxRounds: 8,
  roundDuration: 10,

  round: 1,
  roundStartTime: 0,
  timerInterval: null,
  botTimeout: null,
  roundResolved: false,
  currentQuestion: null,
  wrongWords: [],

  player: { hp: 1000, maxHp: 1000, mana: 0, combo: 0 },
  bot: { hp: 1000, maxHp: 1000, mana: 0, combo: 0 },

  pvp: {
    socket: null,
    roomCode: '',
    role: '', // 'HOST' | 'GUEST'
    myIndex: 0,
    opponentName: 'Đối thủ',
    intentionalLeave: false
  }
};

export function clearActiveTimers() {
  clearInterval(state.timerInterval);
  clearTimeout(state.botTimeout);
  state.timerInterval = null;
  state.botTimeout = null;
}

export function showOnlyScreen(screenId) {
  clearActiveTimers();
  ['mode-screen', 'pvp-placeholder-screen', 'lobby-screen', 'combat-screen', 'gameover-screen'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== screenId);
  });
}

export function calculateBalancedHp(wordCount) {
  return Math.max(600, Math.round((wordCount * 120) / 50) * 50);
}

export function saveVocabSnapshot(vocabList) {
  try {
    const payload = {
      deckName: document.getElementById('deck-name')?.textContent || `Bộ mẫu Anh - Nhật (${vocabList.length} từ)`,
      vocabList,
      settings: {
        hpMode: state.hpMode,
        roundMode: state.roundMode,
        roundDuration: state.roundDuration,
        currentDifficulty: state.currentDifficulty
      },
      updatedAt: Date.now()
    };
    localStorage.setItem(USER_VOCAB_STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('Không thể lưu dữ liệu từ vựng:', err);
  }
}

export function loadVocabSnapshot(defaultList) {
  try {
    const raw = localStorage.getItem(USER_VOCAB_STORAGE_KEY);
    if (!raw) return defaultList.map(item => ({ ...item }));
    const saved = JSON.parse(raw);

    if (saved.deckName && document.getElementById('deck-name')) {
      document.getElementById('deck-name').textContent = saved.deckName;
    }

    if (saved.settings) {
      if (saved.settings.hpMode) {
        state.hpMode = saved.settings.hpMode;
        const hpSelect = document.getElementById('hp-mode-select');
        if (hpSelect) hpSelect.value = state.hpMode;
      }
      if (saved.settings.roundMode) {
        state.roundMode = saved.settings.roundMode;
        const roundSelect = document.getElementById('max-rounds-select');
        if (roundSelect) roundSelect.value = state.roundMode;
      }
      if (typeof saved.settings.roundDuration === 'number') {
        state.roundDuration = saved.settings.roundDuration;
        const timeInput = document.getElementById('round-time-input');
        const timeLabel = document.getElementById('round-time-label');
        if (timeInput) timeInput.value = state.roundDuration;
        if (timeLabel) timeLabel.textContent = `${state.roundDuration} giây`;
      }
      if (saved.settings.currentDifficulty) {
        state.currentDifficulty = saved.settings.currentDifficulty;
        document.querySelectorAll('.diff-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.level === state.currentDifficulty);
        });
      }
    }

    if (Array.isArray(saved.vocabList) && saved.vocabList.length > 0) {
      return saved.vocabList;
    }
  } catch (err) {
    console.warn('Không thể tải dữ liệu từ vựng đã lưu:', err);
  }
  return defaultList.map(item => ({ ...item }));
}