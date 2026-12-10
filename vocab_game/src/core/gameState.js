export { initializeModeMenu, setSelectedMode } from '../ui/modeMenu.js';

export const BOT_LEVELS = {
  EASY: {
    name: 'Bot Tập Sự',
    baseDamage: 75,
    reactionMs: 4200,
    accuracy: 0.6,
    minRatio: 0.5,
    maxRatio: 0.85,
    acc: 0.6
  },
  MEDIUM: {
    name: 'Bot Thành Thạo',
    baseDamage: 105,
    reactionMs: 2800,
    accuracy: 0.8,
    minRatio: 0.28,
    maxRatio: 0.55,
    acc: 0.8
  },
  HARD: {
    name: 'Bot Cao Thủ',
    baseDamage: 140,
    reactionMs: 1700,
    accuracy: 0.92,
    minRatio: 0.14,
    maxRatio: 0.32,
    acc: 0.92
  }
};

export const ACTIVE_EVENT_THEME = 'noel';

export const EVENT_THEMES = {
  noel: { label: 'Giáng Sinh', folder: './vocab_game/ảnh/noel' },
  tet: { label: 'Tết Nguyên Đán', folder: './vocab_game/ảnh/tet' },
  he: { label: 'Mùa Hè', folder: './vocab_game/ảnh/he' },
  root: { label: 'Mặc định', folder: './vocab_game/ảnh' }
};

export const USER_VOCAB_STORAGE_KEY = 'dino_vocab_user_data_v1';

export const state = {
  gameMode: 'PVE', // 'PVE' | 'PVP' | 'GRAMMAR_RACE' | 'SPEAKING'
  eventTheme: ACTIVE_EVENT_THEME,
  matchSessionId: 0,
  matchActive: false,
  playerName: 'Bạn (Player)',
  vocabList: [],
  selectedVocab: [],
  activeStudyList: [],
  questionQueue: [],
  currentDifficulty: 'MEDIUM',
  hpMode: 'AUTO',
  roundMode: 'AUTO',
  computedMaxHp: 1000,
  computedMaxRounds: 8,
  roundDuration: 10,

  audio: {
    voiceVolume: 1.0,
    voiceMuted: false,
    musicVolume: 0.35,
    musicEnabled: true
  },

  round: 1,
  roundStartTime: 0,
  timerInterval: null,
  botTimeout: null,
  nextRoundTimeout: null,
  endGameTimeout: null,
  roundResolved: false,
  currentQuestion: null,
  wrongWords: [],

  player: { hp: 1000, maxHp: 1000, mana: 0, combo: 0 },
  bot: { hp: 1000, maxHp: 1000, mana: 0, combo: 0 },

  pvp: {
    socket: null,
    roomCode: '',
    role: '',
    myIndex: 0,
    opponentName: 'Đối thủ',
    intentionalLeave: false
  }
};

export function getBotConfig(levelKey = state.currentDifficulty) {
  return BOT_LEVELS[levelKey] || BOT_LEVELS.MEDIUM;
}

export function clearActiveTimers() {
  if (state.timerInterval !== null) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  if (state.botTimeout !== null) {
    clearTimeout(state.botTimeout);
    state.botTimeout = null;
  }
  if (state.nextRoundTimeout !== null) {
    clearTimeout(state.nextRoundTimeout);
    state.nextRoundTimeout = null;
  }
  if (state.endGameTimeout !== null) {
    clearTimeout(state.endGameTimeout);
    state.endGameTimeout = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}

export function bumpMatchSession() {
  state.matchSessionId += 1;
  return state.matchSessionId;
}

export function showOnlyScreen(screenId) {
  if (screenId !== 'combat-screen') {
    state.matchActive = false;
    bumpMatchSession();
  }
  clearActiveTimers();
  [
    'mode-screen',
    'pvp-placeholder-screen',
    'lobby-screen',
    'combat-screen',
    'gameover-screen',
    'dino-race-screen',
    'speaking-screen'
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== screenId);
  });
}

export function calculateBalancedHp(wordCount) {
  return Math.max(600, Math.min(2000, Math.round((wordCount * 120) / 50) * 50));
}

export function saveVocabSnapshot(vocabList) {
  try {
    const listToSave = Array.isArray(vocabList) ? vocabList : state.vocabList;
    const payload = {
      deckName:
        document.getElementById('deck-name')?.textContent ||
        `Bộ mẫu Anh - Nhật (${listToSave.length} từ)`,
      playerName: state.playerName,
      vocabList: listToSave,
      settings: {
        hpMode: state.hpMode,
        roundMode: state.roundMode,
        roundDuration: state.roundDuration,
        currentDifficulty: state.currentDifficulty,
        audio: { ...state.audio }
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
    if (!raw) return defaultList.map((item) => ({ ...item }));
    const saved = JSON.parse(raw);

    if (saved.deckName && document.getElementById('deck-name')) {
      document.getElementById('deck-name').textContent = saved.deckName;
    }

    if (typeof saved.playerName === 'string' && saved.playerName.trim()) {
      state.playerName = saved.playerName.trim();
    }

    state.eventTheme = EVENT_THEMES[ACTIVE_EVENT_THEME] ? ACTIVE_EVENT_THEME : 'noel';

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
        document.querySelectorAll('.diff-btn').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.level === state.currentDifficulty);
        });
      }
      if (saved.settings.audio) {
        state.audio = {
          voiceVolume:
            typeof saved.settings.audio.voiceVolume === 'number'
              ? Math.min(1, Math.max(0, saved.settings.audio.voiceVolume))
              : 1.0,
          voiceMuted: Boolean(saved.settings.audio.voiceMuted),
          musicVolume:
            typeof saved.settings.audio.musicVolume === 'number'
              ? Math.min(1, Math.max(0, saved.settings.audio.musicVolume))
              : 0.35,
          musicEnabled: saved.settings.audio.musicEnabled !== false
        };
      }
    }

    if (Array.isArray(saved.vocabList) && saved.vocabList.length > 0) {
      return saved.vocabList;
    }
  } catch (err) {
    console.warn('Không thể tải dữ liệu từ vựng đã lưu:', err);
  }
  return defaultList.map((item) => ({ ...item }));
}
