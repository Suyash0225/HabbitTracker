import { useState } from 'react';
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
import { AppScreen, Goal, TimerMode } from './types';
import { makeLogKey } from './utils/analytics';
import { todayKey } from './utils/date';

export default function App() {
  const store = useAppStore();
  const { state, nowMs, activeAlarm, toast } = store;

  const [screen, setScreen] = useState<AppScreen>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => todayKey());
  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [showSettings, setShowSettings] = useState(false);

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

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#FAF8F5] dark:bg-[#121110] text-[#1C1917] dark:text-[#F4F1EC] transition-colors">
      <OfflineIndicator />

      {/* Top Navigation Bar — Desktop 3-Zone Contract / Mobile Compact 48px Bar + Status Bar Safe Area */}
      <header className="sticky top-0 z-30 pt-safe-top border-b border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5]/95 dark:bg-[#121110]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto h-12 lg:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setScreen('today')}
            className="min-h-[48px] flex items-center text-lg font-extrabold font-display tracking-tight text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Daymark
          </button>

          {/* Zone 2: Desktop Navigation Links (4 main screens) */}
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
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setScreen(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  screen === item.id
                    ? 'border-[#1E5B45] dark:border-[#4CA683] text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                    : 'border-transparent text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Desktop Primary Action / Mobile Settings Trigger */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openNewGoal}
              className="hidden lg:inline-flex min-h-[40px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold items-center gap-1.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
          </div>
        </div>
      </header>

      {/* Desktop Sub-bar for Quick Theme, Test Alarm & Install (keeps top header clean 3-zone) */}
      <div className="hidden lg:block max-w-6xl mx-auto px-8 pt-4">
        <div className="flex items-center justify-end gap-3 text-xs text-[#6B655E] dark:text-[#A39D93]">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[36px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center gap-1.5 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors whitespace-nowrap cursor-pointer"
          >
            {state.preferences.theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" />
                <span>Daylight</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </>
            )}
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

      {/* Main Content Workspace (generous bottom padding clears + Add Goal, ActiveTimerBar, bottom nav & Android gesture area) */}
      <main
        className={`w-full flex-1 max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-3 sm:pt-4 lg:pt-6 ${
          state.activeTimer
            ? screen === 'today'
              ? 'pb-[calc(232px+var(--safe-bottom))] lg:pb-24'
              : 'pb-[calc(172px+var(--safe-bottom))] lg:pb-24'
            : screen === 'today'
              ? 'pb-[calc(156px+var(--safe-bottom))] lg:pb-14'
              : 'pb-[calc(96px+var(--safe-bottom))] lg:pb-14'
        }`}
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
      </main>

      {/* Thumb-Zone + Add Goal Button on Today (always clear of bottom nav & Android gesture bar) */}
      {screen === 'today' && (
        <button
          type="button"
          onClick={openNewGoal}
          style={{
            bottom: state.activeTimer
              ? 'calc(146px + var(--safe-bottom))'
              : 'calc(74px + var(--safe-bottom))',
          }}
          className="fixed right-3.5 sm:right-4 z-30 lg:hidden min-h-[48px] px-4 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] shadow-lg shadow-black/20 inline-flex items-center justify-center gap-2 text-sm font-semibold active:scale-95 transition-transform whitespace-nowrap cursor-pointer"
          aria-label="Add Goal"
        >
          <Plus className="w-5 h-5 shrink-0" />
          <span>Add Goal</span>
        </button>
      )}

      {/* Persistent Active Timer Bar (visible whenever a timer is active and modal is closed) */}
      {state.activeTimer && activeTimerGoal && !timerModalTarget && (
        <ActiveTimerBar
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

      {/* Mobile Fixed 5-Tab Bottom Bar (60px + Android bottom gesture inset; combined with 48px top bar <= 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF]/95 dark:bg-[#1C1B19]/95 backdrop-blur-md pb-safe-nav"
      >
        <div className="grid grid-cols-5 h-[60px]">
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
                className={`min-h-[48px] h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#1E5B45] dark:text-[#4CA683]'
                    : 'text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[11px] font-medium tracking-tight">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Drawers */}
      {showGoalEditor && (
        <GoalEditorSheet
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

      {timerModalTarget && timerModalGoal && (
        <TaskTimerModal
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

      {/* Single Active Timer Conflict Prompt */}
      {timerConflict && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 pt-safe-top pb-safe-nav flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-6 shadow-xl">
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
          </div>
        </div>
      )}

      {showSettings && (
        <SettingsDrawer
          goals={state.goals}
          preferences={state.preferences}
          onUpdatePreferences={store.updatePreferences}
          onPickCustomSound={store.pickCustomAlarmSound}
          onRemoveCustomSound={store.removeCustomAlarmSound}
          onPreviewCustomSound={store.previewCustomAlarmSound}
          onStopCustomPreview={store.stopCustomPreview}
          onTestAlarm={store.triggerTestAlarm}
          onTestFocusNotification={store.triggerFocusTimeNotification}
          onExportBackup={store.exportBackupJson}
          onImportBackup={store.importBackupJson}
          onClose={() => setShowSettings(false)}
        />
      )}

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

      {/* Undoable Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            bottom: state.activeTimer
              ? 'calc(144px + var(--safe-bottom))'
              : 'calc(76px + var(--safe-bottom))',
          }}
          className="fixed left-1/2 -translate-x-1/2 lg:bottom-6 z-40 max-w-[92vw] rounded-2xl bg-[#1C1917] dark:bg-[#F4F1EC] text-[#FAF8F5] dark:text-[#121110] px-4 py-2 shadow-lg flex items-center gap-3 text-sm"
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
        </div>
      )}
    </div>
  );
}
