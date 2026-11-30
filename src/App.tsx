import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  CHAPTERS,
  CHARACTERS_BY_ID,
  ENDINGS,
  EVENTS_BY_ID,
  LOCATIONS,
  OCCUPATIONS,
} from './data';
import {
  advanceToNextChapter,
  appendPlaythroughRecord,
  applyChoiceToState,
  applyNodeSideEffects,
  clearAutoSave,
  createInitialGameState,
  deleteManualSlot,
  loadAutoSave,
  loadManualSlots,
  loadPlaythroughRecords,
  loadSettings,
  resolveEnding,
  resolveNextNodeId,
  saveAutoSave,
  saveManualSlot,
  saveSettings,
  startNewOccupationGame,
  updatePlaythroughRecordMemo,
} from './engine/gameEngine';
import type {
  ChoiceOption,
  DelayedEffect,
  DisplayRatioMode,
  GameSettings,
  GameState,
  LocationData,
  OccupationId,
  PlaythroughRecord,
  SaveSlotData,
  TimelineTab,
} from './types/game';
import { playUiSound } from './utils/soundFx';
import { EndingScreen } from './components/EndingScreen';
import { ExplorationView } from './components/ExplorationView';
import { GameModals } from './components/GameModals';
import { HistoricalTimelineModal } from './components/HistoricalTimelineModal';
import { OccupationSelectScreen } from './components/OccupationSelectScreen';
import { TitleScreen } from './components/TitleScreen';
import { TopGameBar, type ActiveModalType } from './components/TopGameBar';
import { VisualNovelStage } from './components/VisualNovelStage';

const RATIO_CYCLE: DisplayRatioMode[] = ['auto', '16:9', '4:3', 'portrait'];

const preloadedImageUrls = new Set<string>();

function preloadImages(urls: string[]) {
  for (const url of urls) {
    if (!url || preloadedImageUrls.has(url)) continue;
    preloadedImageUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

function getDisplayFrameStyle(ratio: DisplayRatioMode): CSSProperties | undefined {
  if (ratio === '16:9') {
    return {
      width: 'min(100vw, calc(100vh * 16 / 9))',
      height: 'min(100vh, max(min(560px, 100vh), calc(100vw * 9 / 16)))',
    };
  }
  if (ratio === '4:3') {
    return {
      width: 'min(100vw, calc(100vh * 4 / 3))',
      height: 'min(100vh, max(min(560px, 100vh), calc(100vw * 3 / 4)))',
    };
  }
  return undefined;
}

export default function App() {
  const [state, setState] = useState<GameState>(() => createInitialGameState());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [autoSave, setAutoSave] = useState<SaveSlotData | null>(() => loadAutoSave());
  const [manualSlots, setManualSlots] = useState<Record<string, SaveSlotData>>(() =>
    loadManualSlots()
  );
  const [records, setRecords] = useState<PlaythroughRecord[]>(() =>
    loadPlaythroughRecords()
  );

  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [focusedSourceId, setFocusedSourceId] = useState<string | null>(null);
  const [recentDelayedEffects, setRecentDelayedEffects] = useState<DelayedEffect[]>(
    []
  );
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timelineInitialTab, setTimelineInitialTab] =
    useState<TimelineTab>('common');
  const [timelineInitialOcc, setTimelineInitialOcc] =
    useState<OccupationId | null>(null);
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);

  // Latest save for Title screen "이어하기"
  const latestSave = useMemo<SaveSlotData | null>(() => {
    const candidates: SaveSlotData[] = [];
    if (autoSave) candidates.push(autoSave);
    Object.values(manualSlots).forEach((s) => candidates.push(s));
    if (candidates.length === 0) return null;
    candidates.sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
    return candidates[0];
  }, [autoSave, manualSlots]);

  // Persist auto-save whenever gameplay state updates
  useEffect(() => {
    if (
      state.occupation &&
      (state.screen === 'DIALOGUE' || state.screen === 'EXPLORE')
    ) {
      saveAutoSave(state);
      setAutoSave(loadAutoSave());
    }
  }, [state]);

  // Preload core screen backgrounds & protagonist sprites on startup
  useEffect(() => {
    const coreUrls: string[] = [
      '/assets/aistudio/Historical_Seoul_commercial_stre__6a771eda_bbc4579d.jpg',
      '/assets/aistudio/Retro_pixel_art_village_scene_9b628550_aea43340.jpg',
    ];
    for (const occ of OCCUPATIONS) {
      coreUrls.push(occ.startBackground, occ.portraitSprite);
    }
    preloadImages(coreUrls);
  }, []);

  // Preload current chapter's backgrounds & character sprites when entering or advancing chapters
  useEffect(() => {
    if (!state.occupation) return;
    const urls: string[] = [];
    for (const loc of LOCATIONS) {
      if (loc.background) urls.push(loc.background);
    }
    const occPrefix =
      state.occupation === 'police_assistant'
        ? 'police_'
        : `${state.occupation}_`;
    const chapterTag = `ch${state.chapter}_`;
    const occNodes = Object.values(EVENTS_BY_ID).filter(
      (n) => n.id.startsWith(occPrefix) && n.id.includes(chapterTag)
    );
    for (const n of occNodes) {
      if (n.background) urls.push(n.background);
      if (n.characters) {
        for (const sc of n.characters) {
          const ch = CHARACTERS_BY_ID[sc.characterId];
          if (!ch) continue;
          const expr = sc.expression ?? ch.defaultExpression;
          const sprite = ch.expressions[expr] ?? ch.expressions[ch.defaultExpression];
          if (sprite) urls.push(sprite);
        }
      }
    }
    preloadImages(urls);
  }, [state.occupation, state.chapter]);

  const unreadSourceCount = useMemo(() => {
    return state.unlockedSources.filter(
      (id) => !state.readSources.includes(id)
    ).length;
  }, [state.unlockedSources, state.readSources]);

  const allOccupationsCompleted = useMemo(() => {
    const completed = new Set(records.map((r) => r.occupation));
    return (
      completed.has('farmer') &&
      completed.has('clerk') &&
      completed.has('police_assistant')
    );
  }, [records]);

  const handleOpenTimeline = useCallback(
    (tab: TimelineTab = 'common', occId: OccupationId | null = null) => {
      playUiSound('paper', settings.soundEnabled);
      setActiveModal(null);
      setTimelineInitialTab(tab);
      setTimelineInitialOcc(occId ?? state.occupation ?? 'farmer');
      setTimelineOpen(true);
    },
    [settings.soundEnabled, state.occupation]
  );

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleCycleDisplayRatio = useCallback(() => {
    playUiSound('click', settings.soundEnabled);
    const idx = RATIO_CYCLE.indexOf(settings.displayRatio);
    const nextRatio = RATIO_CYCLE[(idx + 1) % RATIO_CYCLE.length];
    const nextSettings: GameSettings = { ...settings, displayRatio: nextRatio };
    setSettings(nextSettings);
    saveSettings(nextSettings);
  }, [settings]);

  const handleOpenModal = useCallback(
    (modal: ActiveModalType) => {
      if (modal === 'sources') {
        playUiSound('paper', settings.soundEnabled);
      } else if (modal) {
        playUiSound('click', settings.soundEnabled);
      }
      setFocusedSourceId(null);
      setActiveModal(modal);
    },
    [settings.soundEnabled]
  );

  const handleOpenSourceById = useCallback(
    (sourceId: string) => {
      playUiSound('paper', settings.soundEnabled);
      setFocusedSourceId(sourceId);
      setActiveModal('sources');
    },
    [settings.soundEnabled]
  );

  const handleMarkSourceRead = useCallback((sourceId: string) => {
    setState((prev) => {
      if (prev.readSources.includes(sourceId)) return prev;
      return {
        ...prev,
        readSources: [...prev.readSources, sourceId],
      };
    });
  }, []);

  // Start new game (clears auto-save & enters Prologue)
  const handleStartNewGame = useCallback(() => {
    playUiSound('click', settings.soundEnabled);
    clearAutoSave();
    setAutoSave(null);
    setRecentDelayedEffects([]);
    setActiveRecordId(null);
    const fresh = createInitialGameState();
    setState({ ...fresh, screen: 'PROLOGUE' });
  }, [settings.soundEnabled]);

  const handleContinueGame = useCallback(() => {
    if (!latestSave) return;
    playUiSound('click', settings.soundEnabled);
    setRecentDelayedEffects([]);
    setActiveRecordId(null);
    setState(latestSave.state);
  }, [latestSave, settings.soundEnabled]);

  const handleSelectOccupation = useCallback(
    (occupationId: OccupationId) => {
      playUiSound('chapter', settings.soundEnabled);
      setRecentDelayedEffects([]);
      setActiveRecordId(null);
      const initial = startNewOccupationGame(occupationId);
      const firstNode = initial.currentNodeId
        ? EVENTS_BY_ID[initial.currentNodeId]
        : null;
      setState(firstNode ? applyNodeSideEffects(initial, firstNode) : initial);
    },
    [settings.soundEnabled]
  );

  const handleVisitLocation = useCallback(
    (location: LocationData, startNodeId: string, visitKey: string) => {
      playUiSound('click', settings.soundEnabled);
      const targetNode = EVENTS_BY_ID[startNodeId];
      if (!targetNode) return;

      setState((prev) => {
        const nextVisited = prev.visitedExplorationKeys.includes(visitKey)
          ? prev.visitedExplorationKeys
          : [...prev.visitedExplorationKeys, visitKey];

        const baseState: GameState = {
          ...prev,
          screen: 'DIALOGUE',
          currentNodeId: startNodeId,
          currentLocationId: location.id,
          visitedExplorationKeys: nextVisited,
        };
        return applyNodeSideEffects(baseState, targetNode);
      });
    },
    [settings.soundEnabled]
  );

  const handleStartMainEvent = useCallback(() => {
    if (!state.occupation) return;
    const chapter = CHAPTERS.find((c) => c.number === state.chapter);
    if (!chapter) return;
    const mainNodeId = chapter.mainEventNodeByOccupation[state.occupation];
    if (!mainNodeId) return;
    const mainNode = EVENTS_BY_ID[mainNodeId];
    if (!mainNode) return;

    playUiSound('chapter', settings.soundEnabled);
    setRecentDelayedEffects([]);
    setState((prev) => {
      const next: GameState = {
        ...prev,
        screen: 'DIALOGUE',
        currentNodeId: mainNodeId,
        currentLocationId: mainNode.locationId,
      };
      return applyNodeSideEffects(next, mainNode);
    });
  }, [state.occupation, state.chapter, settings.soundEnabled]);

  const transitionToTarget = useCallback(
    (currentState: GameState, targetId: string | null) => {
      if (!targetId || targetId === '__EXPLORE__') {
        setState({
          ...currentState,
          screen: 'EXPLORE',
          currentNodeId: null,
        });
        return;
      }

      if (targetId === '__NEXT_CHAPTER__') {
        playUiSound('chapter', settings.soundEnabled);
        const { nextState, newlyTriggered } = advanceToNextChapter(currentState);
        setRecentDelayedEffects(newlyTriggered);
        setState(nextState);
        return;
      }

      if (targetId === '__ENDING__') {
        playUiSound('chapter', settings.soundEnabled);
        const ending = resolveEnding(currentState);
        const updatedRecords = appendPlaythroughRecord(currentState, ending);
        setRecords(updatedRecords);
        setActiveRecordId(updatedRecords[0]?.id ?? null);
        clearAutoSave();
        setAutoSave(null);
        setState({
          ...currentState,
          screen: 'ENDING',
          activeEndingId: ending.id,
          currentNodeId: null,
        });
        return;
      }

      const nextNode = EVENTS_BY_ID[targetId];
      if (!nextNode) {
        setState({
          ...currentState,
          screen: 'EXPLORE',
          currentNodeId: null,
        });
        return;
      }

      const nextBase: GameState = {
        ...currentState,
        screen: 'DIALOGUE',
        currentNodeId: nextNode.id,
        currentLocationId: nextNode.locationId,
      };
      setState(applyNodeSideEffects(nextBase, nextNode));
    },
    [settings.soundEnabled]
  );

  const handleAdvanceDialogue = useCallback(() => {
    if (!state.currentNodeId) return;
    const currentNode = EVENTS_BY_ID[state.currentNodeId];
    if (!currentNode) return;

    playUiSound('advance', settings.soundEnabled);
    const nextTarget = resolveNextNodeId(currentNode, state);
    transitionToTarget(state, nextTarget);
  }, [state, settings.soundEnabled, transitionToTarget]);

  const handleSelectChoice = useCallback(
    (choice: ChoiceOption) => {
      playUiSound('choice', settings.soundEnabled);
      const updatedState = applyChoiceToState(state, choice);
      transitionToTarget(updatedState, choice.next);
    },
    [state, settings.soundEnabled, transitionToTarget]
  );

  const handleSaveManualSlot = useCallback(
    (slotId: string) => {
      playUiSound('paper', settings.soundEnabled);
      saveManualSlot(slotId, state);
      setManualSlots(loadManualSlots());
    },
    [state, settings.soundEnabled]
  );

  const handleLoadSlot = useCallback(
    (slot: SaveSlotData) => {
      playUiSound('click', settings.soundEnabled);
      setRecentDelayedEffects([]);
      setActiveRecordId(null);
      setState(slot.state);
    },
    [settings.soundEnabled]
  );

  const handleDeleteSlot = useCallback(
    (slotId: string) => {
      playUiSound('click', settings.soundEnabled);
      deleteManualSlot(slotId);
      setManualSlots(loadManualSlots());
    },
    [settings.soundEnabled]
  );

  const handleReturnToTitle = useCallback(() => {
    playUiSound('click', settings.soundEnabled);
    setState((prev) => ({ ...prev, screen: 'TITLE' }));
  }, [settings.soundEnabled]);

  const handleSaveReflectionMemo = useCallback(
    (memo: string) => {
      if (!state.activeEndingId) return;
      playUiSound('paper', settings.soundEnabled);
      const updated = updatePlaythroughRecordMemo(
        activeRecordId,
        state.activeEndingId,
        memo
      );
      setRecords(updated);
    },
    [activeRecordId, state.activeEndingId, settings.soundEnabled]
  );

  const currentNode = state.currentNodeId
    ? EVENTS_BY_ID[state.currentNodeId] ?? null
    : null;

  const activeEnding =
    state.activeEndingId
      ? ENDINGS.find((e) => e.id === state.activeEndingId) ?? resolveEnding(state)
      : null;

  const isFramedRatio =
    settings.displayRatio === '16:9' || settings.displayRatio === '4:3';
  const frameStyle = getDisplayFrameStyle(settings.displayRatio);

  return (
    <div className="h-viewport-safe w-full overflow-hidden bg-[#08090B] flex items-center justify-center">
      <div
        style={frameStyle}
        className={`relative flex flex-col overflow-hidden bg-[#0E0F11] text-[#E6E3DC] ${
          isFramedRatio
            ? 'border border-[#2A2D34] shadow-[0_0_60px_rgba(0,0,0,0.75)]'
            : 'h-full w-full'
        }`}
      >
        {state.screen === 'TITLE' && (
          <TitleScreen
            latestSave={latestSave}
            recordCount={records.length}
            displayRatio={settings.displayRatio}
            onCycleDisplayRatio={handleCycleDisplayRatio}
            onNewGame={handleStartNewGame}
            onContinue={handleContinueGame}
            onOpenTimeline={() => handleOpenTimeline('common')}
            onOpenRecords={() => handleOpenModal('records')}
            onOpenGuide={() => handleOpenModal('guide')}
            onOpenCredits={() => handleOpenModal('credits')}
          />
        )}

        {(state.screen === 'PROLOGUE' ||
          state.screen === 'OCCUPATION_SELECT') && (
          <OccupationSelectScreen
            step={state.screen}
            onProceedToSelect={() => {
              playUiSound('click', settings.soundEnabled);
              setState((prev) => ({ ...prev, screen: 'OCCUPATION_SELECT' }));
            }}
            onSelectOccupation={handleSelectOccupation}
            onBackToTitle={handleReturnToTitle}
            onOpenTimeline={(occId) =>
              handleOpenTimeline(occId ? 'occupation' : 'common', occId ?? null)
            }
          />
        )}

        {(state.screen === 'EXPLORE' || state.screen === 'DIALOGUE') && (
          <>
            <TopGameBar
              state={state}
              unreadSourceCount={unreadSourceCount}
              displayRatio={settings.displayRatio}
              onCycleDisplayRatio={handleCycleDisplayRatio}
              onOpenModal={handleOpenModal}
              onOpenTimeline={() =>
                handleOpenTimeline('occupation', state.occupation ?? 'farmer')
              }
            />

            {(state.screen === 'EXPLORE' ||
              (state.screen === 'DIALOGUE' && !currentNode)) && (
              <ExplorationView
                state={state}
                recentDelayedEffects={recentDelayedEffects}
                onVisitLocation={handleVisitLocation}
                onStartMainEvent={handleStartMainEvent}
                onOpenSources={() => handleOpenModal('sources')}
              />
            )}

            {state.screen === 'DIALOGUE' && currentNode && (
              <VisualNovelStage
                node={currentNode}
                state={state}
                settings={settings}
                isModalOpen={activeModal !== null || timelineOpen}
                onAdvance={handleAdvanceDialogue}
                onSelectChoice={handleSelectChoice}
                onOpenSourceById={handleOpenSourceById}
              />
            )}
          </>
        )}

        {state.screen === 'ENDING' && activeEnding && (
          <>
            <TopGameBar
              state={state}
              unreadSourceCount={0}
              displayRatio={settings.displayRatio}
              onCycleDisplayRatio={handleCycleDisplayRatio}
              onOpenModal={handleOpenModal}
              onOpenTimeline={() =>
                handleOpenTimeline(
                  allOccupationsCompleted ? 'synthesis' : 'occupation',
                  state.occupation ?? 'farmer'
                )
              }
            />
            <EndingScreen
              key={activeEnding.id}
              ending={activeEnding}
              state={state}
              allOccupationsCompleted={allOccupationsCompleted}
              onSaveReflectionMemo={handleSaveReflectionMemo}
              onRestartOtherOccupation={() => {
                playUiSound('click', settings.soundEnabled);
                setRecentDelayedEffects([]);
                setActiveRecordId(null);
                const fresh = createInitialGameState();
                setState({ ...fresh, screen: 'OCCUPATION_SELECT' });
              }}
              onReturnTitle={handleReturnToTitle}
              onOpenSources={() => handleOpenModal('sources')}
              onOpenSourceById={handleOpenSourceById}
              onOpenTimeline={(tab) =>
                handleOpenTimeline(
                  tab ?? (allOccupationsCompleted ? 'synthesis' : 'occupation'),
                  state.occupation ?? 'farmer'
                )
              }
            />
          </>
        )}

        <GameModals
          activeModal={activeModal}
          initialSourceId={focusedSourceId}
          state={state}
          settings={settings}
          autoSave={autoSave}
          manualSlots={manualSlots}
          records={records}
          onClose={() => setActiveModal(null)}
          onMarkSourceRead={handleMarkSourceRead}
          onSaveSlot={handleSaveManualSlot}
          onLoadSlot={handleLoadSlot}
          onDeleteSlot={handleDeleteSlot}
          onUpdateSettings={handleUpdateSettings}
          onReturnToTitle={handleReturnToTitle}
        />

        <HistoricalTimelineModal
          isOpen={timelineOpen}
          initialTab={timelineInitialTab}
          initialOccupation={timelineInitialOcc}
          records={records}
          onClose={() => setTimelineOpen(false)}
        />
      </div>
    </div>
  );
}
