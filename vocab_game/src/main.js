import { loadVocabSnapshot } from './core/gameState.js';
import {
  DEFAULT_SAMPLE_VOCAB,
  setVocabList,
  renderVocabSelector,
  initVocabEvents
} from './vocabulary/vocabManager.js';
import { initCombatEvents } from './combat/combatEngine.js';
import { initPvpEvents } from './multiplayer/pvpClient.js';
import { initUiEvents } from './ui/uiController.js';

function bootstrapApp() {
  const loadedVocab = loadVocabSnapshot(DEFAULT_SAMPLE_VOCAB);
  setVocabList(loadedVocab);

  renderVocabSelector();

  initUiEvents();
  initVocabEvents();
  initCombatEvents();
  initPvpEvents();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}