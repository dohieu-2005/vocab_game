import { loadVocabSnapshot } from './core/gameState.js';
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
  const initialVocab = loadVocabSnapshot(DEFAULT_SAMPLE_VOCAB);
  setVocabList(initialVocab);
  renderVocabSelector();

  initUiEvents();
  initVocabEvents();
  initCombatEvents();
  initPvpEvents();
  initDinoRaceEvents();
});