import { initializeModeMenu, loadVocabSnapshot } from './core/gameState.js';
import {
  DEFAULT_SAMPLE_VOCAB,
  setVocabList,
  renderVocabSelector,
  initVocabEvents
} from './vocabulary/vocabManager.js';
import { initUiEvents } from './ui/uiController.js';
import { initCombatEvents } from './combat/combatEngine.js';
import { initPvpEvents } from './multiplayer/pvpClient.js';
import { initDinoRaceEvents } from './dinoRace/dinoRaceEngine.js';

document.addEventListener('DOMContentLoaded', () => {
  initializeModeMenu();
  const initialVocab = loadVocabSnapshot(DEFAULT_SAMPLE_VOCAB);
  setVocabList(initialVocab);
  renderVocabSelector();

  initUiEvents();
  initVocabEvents();
  initCombatEvents();
  initPvpEvents();
  initDinoRaceEvents();

  import('./speaking/speakingEngine.js')
    .then((mod) => {
      if (typeof mod.initSpeakingEvents === 'function') {
        mod.initSpeakingEvents();
      }
    })
    .catch((err) => {
      console.warn('Không thể tải module Luyện nói (các chế độ khác vẫn hoạt động):', err);
    });
});
