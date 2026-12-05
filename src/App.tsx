import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Mic,
  Moon,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Target,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, MotionConfig, useMotionValueEvent, useScroll } from 'motion/react';
import { AndroidRippleHost } from './components/AndroidRippleHost';
import { GoalEditorSheet } from './components/GoalEditorSheet';
import { GoalsScreen } from './components/GoalsScreen';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PhoneDetoxScreen } from './components/PhoneDetoxScreen';
import { ProgressScreen } from './components/ProgressScreen';
import { SettingsDrawer } from './components/SettingsDrawer';
import { ActiveTimerBar, TaskTimerModal } from './components/TaskTimerModal';
import { TodayScreen } from './components/TodayScreen';
import { VoiceMasteryCard } from './components/VoiceMasteryCard';
import { WakeUpAlarmOverlay } from './components/WakeUpAlarmOverlay';
import { useAppStore } from './store/useAppStore';
import { androidAlarms } from './native/androidAlarms';
import { AppScreen, Goal, TimerMode } from './types';
import { makeLogKey } from './utils/analytics';
import { todayKey } from './utils/date';
import {
  M3_EASE_EMPHASIZED_DECEL,
  M3_SPRING_BOUNCY,
  M3_SPRING_SNAPPY,
  M3_SPRING_SPATIAL,
  M3ScrollProgressLine,
} from './utils/motion';

const SCREEN_ORDER: AppScreen[] = ['today', 'goals', 'voice', 'detox', 'progress'];

export default function App() {
  const store = useAppStore();
  const { state, nowMs, activeAlarm, toast } = store;

  const [screen, setScreenState] = useState<AppScreen>('today');
  const [navDirection, setNavDirection] = useState<1 | -1>(1);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayKey());
  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [showExitAppConfirm, setShowExitAppConfirm] = useState(false);
  const allowWebExitRef = useRef(false);

  const isFocusModeActive = focusMode && screen === 'today';

  // Scroll-linked header depth & Android 17 Extended FAB collapse-on-scroll-down
  const [isScrolled, setIsScrolled] = useState(false);
  const [fabCollapsed, setFabCollapsed] = useState(false);
  const lastScrollYRef = useRef(0);
  const { scrollY } = useScroll();

  useMotionValueEvent(scrollY, 'change', (latest) => {
    setIsScrolled(latest > 12);
    const delta = latest - lastScrollYRef.current;
    if (latest < 48) {
      setFabCollapsed(false);
    } else if (delta > 10 && latest > 90) {
      setFabCollapsed(true);
    } else if (delta < -10) {
      setFabCollapsed(false);
    }
    lastScrollYRef.current = latest;
  });

  const setScreen = useCallback(
    (next: AppScreen) => {
      if (next === screen) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const prevIdx = SCREEN_ORDER.indexOf(screen);
      const nextIdx = SCREEN_ORDER.indexOf(next);
      setNavDirection(nextIdx >= prevIdx ? 1 : -1);
      setScreenState(next);
      if (next !== 'today') {
        setFocusMode(false);
      }
      setFabCollapsed(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [screen]
  );

  // Task Timer Modal target
  const [timerModalTarget, setTimerModalTarget] = useState<{
    goalId: string;
    dateKey: string;
    topicId?: string;
  } | null>(null);

  // Conflict prompt when attempting to start a second timer while one is already active
  const [timerConflict, setTimerConflict] = useState<{
    requestedGoal: Goal;
    requestedDateKey: string;
    requestedTopicId?: string;
    activeGoalName: string;
  } | null>(null);

  const openNewGoal = () => {
    setEditingGoal(null);
    setShowGoalEditor(true);
  };

  const openEditGoal = (goal: Goal) => {
    setEditingGoal(goal);
    setShowGoalEditor(true);
  };

  const handleSaveGoal = (
    data: Omit<Goal, 'id' | 'createdDate' | 'scheduleHistory' | 'status'>,
    existingId?: string
  ) => {
    if (existingId) {
      store.updateGoal(existingId, data);
    } else {
      store.addGoal(data);
    }
  };

  const handleOpenTimer = (goal: Goal, dateKey: string, topicId?: string) => {
    if (state.activeTimer && state.activeTimer.goalId !== goal.id) {
      const runningGoal = state.goals.find((g) => g.id === state.activeTimer?.goalId);
      setTimerConflict({
        requestedGoal: goal,
        requestedDateKey: dateKey,
        requestedTopicId: topicId,
        activeGoalName: runningGoal?.name ?? 'another task',
      });
      return;
    }
    setTimerModalTarget({ goalId: goal.id, dateKey, topicId });
  };

  const handleStartTimer = (
    goalId: string,
    dateKey: string,
    mode: TimerMode,
    topicId?: string
  ) => {
    const res = store.startOrOpenTimer(goalId, dateKey, mode, topicId);
    if (!res.ok) {
      const reqGoal = state.goals.find((g) => g.id === goalId);
      if (reqGoal) {
        setTimerConflict({
          requestedGoal: reqGoal,
          requestedDateKey: dateKey,
          activeGoalName: res.activeGoalName,
        });
      }
    }
  };

  const activeTimerGoal = state.activeTimer
    ? state.goals.find((g) => g.id === state.activeTimer?.goalId) ?? null
    : null;

  const timerModalGoal = timerModalTarget
    ? state.goals.find((g) => g.id === timerModalTarget.goalId) ?? null
    : null;

  const toggleTheme = () => {
    store.updatePreferences({
      theme: state.preferences.theme === 'dark' ? 'light' : 'dark',
    });
  };

  // Unified Back button handler (Android hardware/gesture Back + Web browser Back)
  const handleAppBackRequest = useCallback(() => {
    if (showExitAppConfirm) {
      setShowExitAppConfirm(false);
      return;
    }
    if (timerConflict) {
      setTimerConflict(null);
      return;
    }
    if (timerModalTarget) {
      setTimerModalTarget(null);
      return;
    }
    if (showGoalEditor) {
      setShowGoalEditor(false);
      setEditingGoal(null);
      return;
    }
    if (showSettings) {
      setShowSettings(false);
      return;
    }
    if (isFocusModeActive) {
      window.dispatchEvent(new CustomEvent('daymark-request-exit-focus'));
      return;
    }
    if (screen !== 'today') {
      setScreen('today');
      return;
    }
    setShowExitAppConfirm(true);
  }, [
    isFocusModeActive,
    screen,
    setScreen,
    showExitAppConfirm,
    showGoalEditor,
    showSettings,
    timerConflict,
    timerModalTarget,
  ]);

  const handleConfirmExitApp = useCallback(() => {
    setShowExitAppConfirm(false);
    if (androidAlarms.isNativeAndroid()) {
      void androidAlarms.exitApp();
      return;
    }
    allowWebExitRef.current = true;
    window.close();
    // If the browser blocks window.close(), step back past our history sentinel
    window.setTimeout(() => {
      if (window.history.length > 1) {
        window.history.go(-2);
      }
    }, 60);
  }, []);

  // Listen for native Android Back button events dispatched from MainActivity
  useEffect(() => {
    const onNativeBack = () => handleAppBackRequest();
    window.addEventListener('daymark-app-back', onNativeBack);
    return () => window.removeEventListener('daymark-app-back', onNativeBack);
  }, [handleAppBackRequest]);

  // Web / PWA root Back guard + tab close confirmation
  useEffect(() => {
    if (androidAlarms.isNativeAndroid()) return;

    try {
      if (!window.history.state?.daymarkRootGuard) {
        window.history.pushState({ daymarkRootGuard: true }, '');
      }
    } catch {
      // Ignore history restrictions in sandboxed frames
    }

    const onPopState = () => {
      if (allowWebExitRef.current) return;
      try {
        window.history.pushState({ daymarkRootGuard: true }, '');
      } catch {
        // Ignore
      }
      handleAppBackRequest();
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowWebExitRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [handleAppBackRequest]);

  useEffect(() => {
    if (!showExitAppConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowExitAppConfirm(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showExitAppConfirm]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100dvh] flex flex-col bg-[#FAF8F5] dark:bg-[#121110] text-[#1C1917] dark:text-[#F4F1EC] transition-colors duration-300">
        <AndroidRippleHost />
        <OfflineIndicator />

        {/* Top Navigation Bar — Desktop 3-Zone Contract / Mobile Compact 48px Bar + Scroll Progress Line */}
        <header
          className={`sticky top-0 z-30 pt-safe-top border-b bg-[#FAF8F5]/90 dark:bg-[#121110]/90 backdrop-blur-xl transition-shadow duration-200 ${
            isScrolled
              ? 'border-[#E7E3DC] dark:border-[#2E2C28] shadow-[0_6px_22px_-16px_rgba(28,25,23,0.35)] dark:shadow-[0_8px_24px_-14px_rgba(0,0,0,0.75)]'
              : 'border-[#E7E3DC]/75 dark:border-[#2E2C28]/75'
          }`}
        >
          <div className="max-w-6xl mx-auto h-12 lg:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 lg:gap-8">
            {/* Zone 1: Single-element Brand Wordmark */}
            <button
              type="button"
              onClick={() => setScreen('today')}
              className="min-h-[48px] flex items-center text-lg font-extrabold font-display tracking-tight text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Daymark
            </button>

            {/* Zone 2: Desktop Navigation Links (hidden in Focus Mode to minimize distractions) */}
            {!isFocusModeActive && (
              <nav
                aria-label="Primary navigation"
                className="hidden lg:flex items-center gap-8 text-sm font-medium"
              >
                {(
                  [
                    { id: 'today', label: 'Today' },
                    { id: 'goals', label: 'Goals' },
                    { id: 'voice', label: 'Voice' },
                    { id: 'detox', label: 'Detox' },
                    { id: 'progress', label: 'Progress' },
                  ] as const
                ).map((item) => {
                  const active = screen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setScreen(item.id)}
                      className={`relative py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                          : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {active && (
                        <motion.span
                          layoutId="desktop-nav-underline"
                          transition={M3_SPRING_SPATIAL}
                          className="absolute left-0 right-0 -bottom-[1px] h-[2.5px] rounded-full bg-[#1E5B45] dark:bg-[#4CA683]"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            )}

            {/* Zone 3: Desktop Primary Action / Mobile Settings Trigger (hidden in Focus Mode) */}
            <div className="flex items-center gap-2 shrink-0">
              {!isFocusModeActive ? (
                <>
                  <button
                    type="button"
                    onClick={openNewGoal}
                    className="hidden lg:inline-flex min-h-[40px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold items-center gap-1.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] shadow-xs hover:shadow-md transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Goal</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="lg:hidden min-h-[48px] min-w-[48px] -mr-2 flex items-center justify-center rounded-xl text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                    aria-label="Alarms, theme, and device settings"
                  >
                    <SlidersHorizontal className="w-5 h-5" />
                  </button>
                </>
              ) : (
                <span className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93] whitespace-nowrap">
                  Distraction-free view
                </span>
              )}
            </div>
          </div>

          {/* Scroll-linked spring progress hairline */}
          {!isFocusModeActive && <M3ScrollProgressLine />}
        </header>

        {/* Desktop Sub-bar for Quick Theme, Test Alarm & Install (hidden in Focus Mode) */}
        {!isFocusModeActive && (
          <div className="hidden lg:block max-w-6xl mx-auto px-8 pt-4 w-full">
            <div className="flex items-center justify-end gap-3 text-xs text-[#6B655E] dark:text-[#A39D93]">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={toggleTheme}
                className="min-h-[36px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center gap-1.5 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors whitespace-nowrap cursor-pointer"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={state.preferences.theme}
                    initial={{ rotate: -40, opacity: 0, scale: 0.7 }}
                    animate={{ rotate: 0, opacity: 1, scale: 1 }}
                    exit={{ rotate: 40, opacity: 0, scale: 0.7 }}
                    transition={M3_SPRING_SNAPPY}
                    className="inline-flex items-center"
                  >
                    {state.preferences.theme === 'dark' ? (
                      <Sun className="w-3.5 h-3.5" />
                    ) : (
                      <Moon className="w-3.5 h-3.5" />
                    )}
                  </motion.span>
                </AnimatePresence>
                <span>{state.preferences.theme === 'dark' ? 'Daylight' : 'Dark'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="min-h-[36px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center gap-1.5 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors whitespace-nowrap cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Content Workspace with Android 17 Shared-Axis Directional Transitions */}
        <main
          className={`w-full flex-1 max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-3 sm:pt-4 lg:pt-6 ${
            isFocusModeActive
              ? 'pb-[calc(32px+var(--safe-bottom))] lg:pb-12'
              : state.activeTimer
                ? screen === 'today'
                  ? 'pb-[calc(232px+var(--safe-bottom))] lg:pb-24'
                  : 'pb-[calc(172px+var(--safe-bottom))] lg:pb-24'
                : screen === 'today'
                  ? 'pb-[calc(156px+var(--safe-bottom))] lg:pb-14'
                  : 'pb-[calc(96px+var(--safe-bottom))] lg:pb-14'
          }`}
        >
          <AnimatePresence mode="wait" initial={false} custom={navDirection}>
            <motion.div
              key={screen}
              custom={navDirection}
              initial={{ opacity: 0, x: navDirection * 22, scale: 0.992 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: navDirection * -16, scale: 0.994 }}
              transition={{
                ...M3_SPRING_SPATIAL,
                opacity: { duration: 0.16, ease: M3_EASE_EMPHASIZED_DECEL },
              }}
            >
              {screen === 'today' && (
                <TodayScreen
                  goals={state.goals}
                  logs={state.logs}
                  dailyNote={state.dailyNotes[selectedDate] ?? ''}
                  activeTimer={state.activeTimer}
                  lastStudyContext={state.lastStudyContext}
                  nowMs={nowMs}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  onToggleDone={store.toggleDone}
                  onAdjustCount={store.adjustCount}
                  onSetCountValue={store.setCountValue}
                  onSetDurationMinutes={store.setDurationMinutes}
                  onSetMissedReason={store.setMissedReason}
                  onSetDailyNote={store.setDailyNote}
                  onToggleTopic={store.toggleStudyTopic}
                  onOpenTimer={handleOpenTimer}
                  onOpenNewGoal={openNewGoal}
                  onOpenSettings={() => setShowSettings(true)}
                  settingsOpen={showSettings}
                  onEditGoal={openEditGoal}
                  voiceMastery={state.voiceMastery}
                  onOpenVoiceScreen={() => setScreen('voice')}
                  focusMode={isFocusModeActive}
                  onToggleFocusMode={() => setFocusMode((v) => !v)}
                  onPauseTimer={store.pauseTimer}
                  onResumeTimer={store.resumeTimer}
                  onFinishTimer={store.finishTimer}
                  onStartTimer={handleStartTimer}
                />
              )}

              {screen === 'goals' && (
                <GoalsScreen
                  goals={state.goals}
                  focusNotificationsEnabled={state.preferences.focusNotificationsEnabled}
                  focusTimes={state.preferences.focusTimes}
                  onToggleFocusNotifications={(enabled) =>
                    store.updatePreferences({ focusNotificationsEnabled: enabled })
                  }
                  onUpdateFocusTimes={(focusTimes) => store.updatePreferences({ focusTimes })}
                  onTestFocusNotification={store.triggerFocusTimeNotification}
                  onAddGoal={openNewGoal}
                  onEditGoal={openEditGoal}
                  onSetStatus={store.setGoalStatus}
                  onToggleReminder={store.toggleGoalReminder}
                  onToggleTopic={store.toggleStudyTopic}
                />
              )}

              {screen === 'voice' && (
                <VoiceMasteryCard
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  goals={state.goals}
                  voiceMastery={state.voiceMastery}
                  onToggleCheck={store.toggleVoiceCheck}
                  onSetCheck={store.setVoiceCheck}
                  onUpdateDurations={store.updateVoiceDurations}
                  onSaveScript={store.saveVoiceScript}
                  onSaveFeedback={store.saveVoiceFeedback}
                  onSaveRealSpeakingSession={store.saveRealSpeakingSession}
                  onSaveAdaptiveWarmup={store.saveAdaptiveWarmup}
                />
              )}

              {screen === 'detox' && (
                <PhoneDetoxScreen
                  phoneDetox={state.phoneDetox}
                  vibrationEnabled={state.preferences.vibrationEnabled}
                  onUpdateSettings={store.updatePhoneDetoxSettings}
                  onLogScreenTime={store.logScreenTime}
                  onSaveFocusSession={store.savePhoneFreeSession}
                  onLogUrgePause={store.logUrgePause}
                  onToggleDigitalSunsetKept={store.toggleDigitalSunsetKept}
                  onTestDigitalSunset={store.triggerTestDigitalSunset}
                  onNavigateVoice={() => setScreen('voice')}
                  onNavigateToday={() => setScreen('today')}
                />
              )}

              {screen === 'progress' && (
                <ProgressScreen
                  goals={state.goals}
                  logs={state.logs}
                  voiceMastery={state.voiceMastery}
                  phoneDetox={state.phoneDetox}
                  isDark={state.preferences.theme === 'dark'}
                  onOpenVoiceScreen={() => setScreen('voice')}
                  onOpenDetoxScreen={() => setScreen('detox')}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Android 17 Scroll-Morphing Extended FAB (hidden in Focus Mode) */}
        <AnimatePresence>
          {screen === 'today' && !isFocusModeActive && (
            <motion.button
              key="today-mobile-fab"
              type="button"
              layout
              initial={{ opacity: 0, scale: 0.72, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.72, y: 16 }}
              transition={M3_SPRING_SPATIAL}
              onClick={openNewGoal}
              style={{
                bottom: state.activeTimer
                  ? 'calc(146px + var(--safe-bottom))'
                  : 'calc(74px + var(--safe-bottom))',
              }}
              className={`fixed right-3.5 sm:right-4 z-30 lg:hidden min-h-[52px] ${
                fabCollapsed ? 'w-[52px] px-0 rounded-[18px]' : 'px-4 rounded-2xl'
              } bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] shadow-lg shadow-black/22 inline-flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap cursor-pointer overflow-hidden`}
              aria-label="Add Goal"
            >
              <motion.span layout="position" className="inline-flex items-center justify-center">
                <Plus className="w-5 h-5 shrink-0" />
              </motion.span>
              <AnimatePresence initial={false}>
                {!fabCollapsed && (
                  <motion.span
                    key="fab-label"
                    initial={{ opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: 'auto' }}
                    exit={{ opacity: 0, width: 0 }}
                    transition={M3_SPRING_SNAPPY}
                    className="overflow-hidden whitespace-nowrap"
                  >
                    Add Goal
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Persistent Active Timer Bar (hidden in Focus Mode since TodayScreen renders the dedicated Active Timer) */}
        <AnimatePresence>
          {state.activeTimer && activeTimerGoal && !timerModalTarget && !isFocusModeActive && (
            <ActiveTimerBar
              key="active-timer-bar"
              timer={state.activeTimer}
              goal={activeTimerGoal}
              nowMs={nowMs}
              onOpen={() =>
                setTimerModalTarget({
                  goalId: state.activeTimer!.goalId,
                  dateKey: state.activeTimer!.dateKey,
                })
              }
              onTogglePause={() =>
                state.activeTimer?.status === 'running' ? store.pauseTimer() : store.resumeTimer()
              }
              onFinish={() => store.finishTimer(false)}
            />
          )}
        </AnimatePresence>

        {/* Android 17 Material 3 Expressive 5-Tab Bottom Navigation Bar (hidden in Focus Mode) */}
        <AnimatePresence>
          {!isFocusModeActive && (
            <motion.nav
              key="mobile-bottom-nav"
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: 72 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 72 }}
              transition={M3_SPRING_SPATIAL}
              className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E7E3DC]/90 dark:border-[#2E2C28]/90 bg-[#FFFFFF]/92 dark:bg-[#1C1B19]/92 backdrop-blur-xl pb-safe-nav shadow-[0_-6px_24px_-16px_rgba(28,25,23,0.22)] dark:shadow-[0_-8px_28px_-14px_rgba(0,0,0,0.7)]"
            >
              <div className="grid grid-cols-5 h-[62px] px-1">
                {(
                  [
                    { id: 'today', label: 'Today', Icon: CheckCircle2 },
                    { id: 'goals', label: 'Goals', Icon: Target },
                    { id: 'voice', label: 'Voice', Icon: Mic },
                    { id: 'detox', label: 'Detox', Icon: Smartphone },
                    { id: 'progress', label: 'Progress', Icon: BarChart3 },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = screen === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setScreen(id)}
                      className={`relative min-h-[48px] h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                        active
                          ? 'text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      <span className="relative flex items-center justify-center w-14 h-8">
                        {active && (
                          <motion.span
                            layoutId="mobile-nav-pill"
                            transition={M3_SPRING_SPATIAL}
                            className="absolute inset-0 rounded-full bg-[#1E5B45]/13 dark:bg-[#4CA683]/20"
                          />
                        )}
                        <motion.span
                          animate={active ? { scale: 1.08, y: -0.5 } : { scale: 1, y: 0 }}
                          transition={M3_SPRING_BOUNCY}
                          className="relative z-10 inline-flex items-center justify-center"
                        >
                          <Icon className="w-[20px] h-[20px]" strokeWidth={active ? 2.4 : 1.9} />
                        </motion.span>
                      </span>
                      <span
                        className={`text-[10.5px] tracking-tight leading-none transition-all ${
                          active ? 'font-bold' : 'font-medium opacity-85'
                        }`}
                      >
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.nav>
          )}
        </AnimatePresence>

        {/* Modals & Drawers wrapped in AnimatePresence for smooth Android 17 entrances & exits */}
        <AnimatePresence>
          {showGoalEditor && (
            <GoalEditorSheet
              key="goal-editor-sheet"
              existingGoal={editingGoal}
              defaultToneId={state.preferences.defaultToneId}
              customToneName={state.preferences.customToneName}
              focusTimes={state.preferences.focusTimes}
              onSave={handleSaveGoal}
              onClose={() => {
                setShowGoalEditor(false);
                setEditingGoal(null);
              }}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {timerModalTarget && timerModalGoal && (
            <TaskTimerModal
              key="task-timer-modal"
              goal={timerModalGoal}
              dateKey={timerModalTarget.dateKey}
              initialTopicId={timerModalTarget.topicId}
              log={state.logs[makeLogKey(timerModalTarget.dateKey, timerModalGoal.id)]}
              activeTimer={state.activeTimer}
              nowMs={nowMs}
              onClose={() => setTimerModalTarget(null)}
              onStart={handleStartTimer}
              onPause={store.pauseTimer}
              onResume={store.resumeTimer}
              onUpdateConfig={store.updateActiveTimerConfig}
              onFinish={store.finishTimer}
              onDiscard={store.discardTimer}
            />
          )}
        </AnimatePresence>

        {/* Single Active Timer Conflict Prompt */}
        <AnimatePresence>
          {timerConflict && (
            <motion.div
              key="timer-conflict-dialog"
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-50 pt-safe-top pb-safe-nav flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 10 }}
                transition={M3_SPRING_SPATIAL}
                className="w-full max-w-sm rounded-3xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-6 shadow-2xl"
              >
                <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                  Another timer is active
                </h2>
                <p className="mt-2 text-sm text-[#6B655E] dark:text-[#A39D93]">
                  Only one timer can run at a time. <strong>{timerConflict.activeGoalName}</strong> is currently active.
                </p>
                <div className="mt-5 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const current = state.activeTimer;
                      setTimerConflict(null);
                      if (current) {
                        setTimerModalTarget({ goalId: current.goalId, dateKey: current.dateKey });
                      }
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold cursor-pointer"
                  >
                    Return to active timer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      store.finishTimer(false);
                      const { requestedGoal, requestedDateKey, requestedTopicId } = timerConflict;
                      setTimerConflict(null);
                      setTimerModalTarget({
                        goalId: requestedGoal.id,
                        dateKey: requestedDateKey,
                        topicId: requestedTopicId,
                      });
                    }}
                    className="w-full min-h-[44px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                  >
                    Finish current & switch to {timerConflict.requestedGoal.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimerConflict(null)}
                    className="w-full min-h-[40px] rounded-xl text-xs font-medium text-[#6B655E] dark:text-[#A39D93] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showSettings && (
            <SettingsDrawer
              key="settings-drawer"
              goals={state.goals}
              preferences={state.preferences}
              onUpdatePreferences={store.updatePreferences}
              onPickSystemRingtone={store.pickSystemRingtone}
              onPickCustomSound={store.pickCustomAlarmSound}
              onRemoveCustomSound={store.removeCustomAlarmSound}
              onPreviewCustomSound={store.previewCustomAlarmSound}
              onStopCustomPreview={store.stopCustomPreview}
              onTestAlarm={store.triggerTestAlarm}
              onScheduleTestAlarm10s={store.scheduleTestAlarm10s}
              onTestFocusNotification={store.triggerFocusTimeNotification}
              onExportBackup={store.exportBackupJson}
              onImportBackup={store.importBackupJson}
              onClose={() => setShowSettings(false)}
            />
          )}
        </AnimatePresence>

        {activeAlarm && (
          <WakeUpAlarmOverlay
            alarm={activeAlarm}
            challengeMode={state.preferences.wakeUpChallengeMode}
            mantraText={state.preferences.wakeUpMantra}
            onTempMute={store.temporarilyMuteActiveAlarm}
            onResumeAudio={store.resumeActiveAlarmImmediately}
            onDismiss={store.dismissActiveAlarm}
            onSnooze={store.snoozeActiveAlarm}
          />
        )}

        {/* Exit App Confirmation Dialog (Yes / No) */}
        <AnimatePresence>
          {showExitAppConfirm && (
            <motion.div
              key="exit-app-confirm-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="exit-app-confirm-title"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => {
                if (e.target === e.currentTarget) setShowExitAppConfirm(false);
              }}
              className="fixed inset-0 z-50 pt-safe-top pb-safe-nav flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.92, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 10 }}
                transition={M3_SPRING_SPATIAL}
                className="w-full max-w-sm rounded-3xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-6 shadow-2xl"
              >
                <h2
                  id="exit-app-confirm-title"
                  className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]"
                >
                  Exit Daymark?
                </h2>
                <p className="mt-2 text-sm text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
                  {state.activeTimer && activeTimerGoal
                    ? `Your timer for "${activeTimerGoal.name}" is still running. Are you sure you want to exit the app?`
                    : 'Are you sure you want to exit the app? Your progress is saved automatically.'}
                </p>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowExitAppConfirm(false)}
                    className="min-h-[48px] px-4 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    No, Stay
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmExitApp}
                    className="min-h-[48px] px-4 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC] text-sm font-semibold hover:bg-[#F2EFE9] dark:hover:bg-[#2E2C28] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Yes, Exit
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Undoable Toast Feedback with Android 17 Floating Pill Spring */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id ?? toast.text}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 26, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 18, scale: 0.94 }}
              transition={M3_SPRING_SPATIAL}
              style={{
                bottom: isFocusModeActive
                  ? 'calc(20px + var(--safe-bottom))'
                  : state.activeTimer
                    ? 'calc(144px + var(--safe-bottom))'
                    : 'calc(76px + var(--safe-bottom))',
              }}
              className="fixed left-1/2 -translate-x-1/2 lg:bottom-6 z-40 max-w-[92vw] rounded-2xl bg-[#1C1917] dark:bg-[#F4F1EC] text-[#FAF8F5] dark:text-[#121110] px-4 py-2 shadow-xl flex items-center gap-3 text-sm"
            >
              <span className="truncate">{toast.text}</span>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    store.dismissToast();
                  }}
                  className="min-h-[40px] px-1 font-semibold text-[#4CA683] dark:text-[#1E5B45] whitespace-nowrap cursor-pointer"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={store.dismissToast}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
