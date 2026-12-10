const LAST_MODE_STORAGE_KEY = 'dino_last_mode_v1';

const MODE_LABELS = {
  vocab: 'Từ vựng (Đấu với máy)',
  pvp: 'Đấu PvP (2 người chơi)',
  grammar: 'Ngữ pháp (Đua khủng long)',
  speaking: 'Luyện nói (JP / EN)'
};

const MODE_ACCENTS = {
  vocab: '#38bdf8',
  pvp: '#fb7185',
  grammar: '#4ade80',
  speaking: '#fbbf24'
};

function readStoredMode() {
  try {
    const saved = localStorage.getItem(LAST_MODE_STORAGE_KEY);
    return saved && MODE_LABELS[saved] ? saved : '';
  } catch {
    return '';
  }
}

function writeStoredMode(modeKey) {
  try {
    if (modeKey && MODE_LABELS[modeKey]) {
      localStorage.setItem(LAST_MODE_STORAGE_KEY, modeKey);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

export function applyLastModeHighlight(modeKey) {
  const normalized = modeKey && MODE_LABELS[modeKey] ? modeKey : '';
  const labelEl = document.getElementById('selected-mode-label');

  if (labelEl) {
    labelEl.textContent = normalized
      ? MODE_LABELS[normalized]
      : 'Chạm vào một thẻ để bắt đầu';
  }

  document.querySelectorAll('#mode-screen .mode-card').forEach((card) => {
    const key = card.dataset.modeKey || '';
    const isLast = Boolean(normalized) && key === normalized;
    card.classList.toggle('is-last', isLast);
    if (isLast) {
      card.style.setProperty('--mode-accent', MODE_ACCENTS[key] || '#fbbf24');
    } else {
      card.style.removeProperty('--mode-accent');
    }
  });
}

export function setSelectedMode(modeKey) {
  if (!modeKey || !MODE_LABELS[modeKey]) return;
  writeStoredMode(modeKey);
  applyLastModeHighlight(modeKey);
}

export function initializeModeMenu() {
  const storedMode = readStoredMode();
  applyLastModeHighlight(storedMode);
}
