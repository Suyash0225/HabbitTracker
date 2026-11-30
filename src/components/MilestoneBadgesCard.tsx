import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  AudioLines,
  Award,
  CalendarCheck,
  CheckCircle2,
  Flame,
  Lock,
  Mic,
  Moon,
  PauseCircle,
  Shield,
  ShieldCheck,
  Smartphone,
  Trophy,
  Wind,
} from 'lucide-react';
import { DailyLog, Goal, PhoneDetoxState, VoiceMasteryState } from '../types';
import { formatReadableDate, todayKey } from '../utils/date';
import {
  evaluateMilestoneBadges,
  MilestoneBadgeStatus,
  MilestoneCategory,
  MilestoneIconId,
} from '../utils/milestones';
import { M3_EASE_EMPHASIZED_DECEL, M3_SPRING_SNAPPY, M3_SPRING_SPATIAL } from '../utils/motion';

interface MilestoneBadgesCardProps {
  goals: Goal[];
  logs: Record<string, DailyLog>;
  voiceMastery?: VoiceMasteryState;
  phoneDetox?: PhoneDetoxState;
  onOpenVoiceScreen?: () => void;
  onOpenDetoxScreen?: () => void;
}

type BadgeFilter = 'all' | MilestoneCategory;

function renderBadgeIcon(icon: MilestoneIconId, className: string) {
  switch (icon) {
    case 'flame':
      return <Flame className={className} />;
    case 'calendar-check':
      return <CalendarCheck className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'trophy':
      return <Trophy className={className} />;
    case 'wind':
      return <Wind className={className} />;
    case 'mic':
      return <Mic className={className} />;
    case 'audio-lines':
      return <AudioLines className={className} />;
    case 'award':
      return <Award className={className} />;
    case 'smartphone-off':
      return <Smartphone className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'pause-circle':
      return <PauseCircle className={className} />;
    case 'shield-check':
      return <ShieldCheck className={className} />;
  }
}

export const MilestoneBadgesCard: React.FC<MilestoneBadgesCardProps> = ({
  goals,
  logs,
  voiceMastery,
  phoneDetox,
  onOpenVoiceScreen,
  onOpenDetoxScreen,
}) => {
  const today = todayKey();
  const [filter, setFilter] = useState<BadgeFilter>('all');
  const [selectedBadgeId, setSelectedBadgeId] = useState<string | null>(null);

  const overview = useMemo(
    () => evaluateMilestoneBadges(goals, logs, voiceMastery, phoneDetox, today),
    [goals, logs, voiceMastery, phoneDetox, today]
  );

  const visibleBadges = useMemo(() => {
    if (filter === 'all') return overview.badges;
    return overview.badges.filter((b) => b.category === filter);
  }, [filter, overview.badges]);

  const selectedBadge: MilestoneBadgeStatus | null = useMemo(() => {
    if (!selectedBadgeId) return null;
    return overview.badges.find((b) => b.id === selectedBadgeId) ?? null;
  }, [overview.badges, selectedBadgeId]);

  return (
    <section
      aria-label="Milestone Badges"
      data-testid="progress-milestone-badges"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-6 space-y-5"
    >
      {/* Header + Segmented Filter */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
            <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
              Milestone Badges
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
            <span className="font-mono tabular-nums font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              {overview.unlockedCount}/{overview.totalCount} unlocked
            </span>
            <span aria-hidden="true"> · </span>
            {overview.nextMilestone ? (
              <span>
                Next: {overview.nextMilestone.title} (
                <span className="font-mono tabular-nums">
                  {overview.nextMilestone.remainingValue}
                  {overview.nextMilestone.unitShort ? overview.nextMilestone.unitShort : ''} to go
                </span>
                )
              </span>
            ) : (
              <span>All streak milestones achieved</span>
            )}
          </p>
        </div>

        {/* Interactive Category Filter Control */}
        <div
          role="group"
          aria-label="Filter milestone badges"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320] self-start shrink-0 m3-scroll-x max-w-full"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'habits', label: 'Habits' },
              { id: 'voice', label: 'Voice' },
              { id: 'detox', label: 'Detox' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setSelectedBadgeId(null);
                }}
                className={`relative min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#1C1917] dark:text-[#F4F1EC]'
                    : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="badges-filter-pill"
                    aria-hidden="true"
                    transition={M3_SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-2xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Streak Benchmarks Strip */}
      <div className="grid grid-cols-3 gap-3 sm:gap-6 pb-4 border-b border-[#E7E3DC] dark:border-[#2E2C28]">
        <div className="min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Habit streak</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#1E5B45] dark:text-[#4CA683] leading-tight">
            {overview.habitCurrentStreak}
            <span className="text-xs font-sans font-medium text-[#6B655E] dark:text-[#A39D93]">
              {' '}
              d
            </span>
          </p>
          <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
            Best: {overview.habitBestStreak}d
          </p>
        </div>

        <div className="min-w-0 pl-3 sm:pl-6 border-l border-[#E7E3DC] dark:border-[#2E2C28]">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Voice streak</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#B45309] dark:text-[#F59E0B] leading-tight">
            {overview.voiceCurrentStreak}
            <span className="text-xs font-sans font-medium text-[#6B655E] dark:text-[#A39D93]">
              {' '}
              d
            </span>
          </p>
          <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
            Best: {overview.voiceBestStreak}d
          </p>
        </div>

        <div className="min-w-0 pl-3 sm:pl-6 border-l border-[#E7E3DC] dark:border-[#2E2C28]">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Sunset streak</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-xl font-bold text-[#0F766E] dark:text-[#2DD4BF] leading-tight">
            {overview.detoxSunsetStreak}
            <span className="text-xs font-sans font-medium text-[#6B655E] dark:text-[#A39D93]">
              {' '}
              n
            </span>
          </p>
          <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93] truncate">
            Under limit: {overview.detoxUnderLimitStreak}d
          </p>
        </div>
      </div>

      {/* Unlockable Digital Badge Grid */}
      <div
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        role="list"
        aria-label="Unlockable streak badges"
      >
        {visibleBadges.map((badge, index) => {
          const isSelected = selectedBadgeId === badge.id;
          const accentTone =
            badge.category === 'habits'
              ? {
                  emblem:
                    'bg-[#1E5B45]/12 dark:bg-[#4CA683]/18 text-[#1E5B45] dark:text-[#4CA683] border-[#1E5B45]/30 dark:border-[#4CA683]/40',
                  text: 'text-[#1E5B45] dark:text-[#4CA683]',
                  bar: 'bg-[#1E5B45] dark:bg-[#4CA683]',
                  catLabel: 'Habits',
                }
              : badge.category === 'voice'
                ? {
                    emblem:
                      'bg-[#B45309]/12 dark:bg-[#F59E0B]/18 text-[#B45309] dark:text-[#F59E0B] border-[#B45309]/30 dark:border-[#F59E0B]/40',
                    text: 'text-[#B45309] dark:text-[#F59E0B]',
                    bar: 'bg-[#B45309] dark:bg-[#F59E0B]',
                    catLabel: 'Voice',
                  }
                : {
                    emblem:
                      'bg-[#0F766E]/12 dark:bg-[#2DD4BF]/18 text-[#0F766E] dark:text-[#2DD4BF] border-[#0F766E]/30 dark:border-[#2DD4BF]/40',
                    text: 'text-[#0F766E] dark:text-[#2DD4BF]',
                    bar: 'bg-[#0F766E] dark:bg-[#2DD4BF]',
                    catLabel: 'Detox',
                  };

          const lockedEmblem =
            'bg-[#F2EFE9] dark:bg-[#252320] text-[#8E877D] dark:text-[#6E6961] border-[#E7E3DC] dark:border-[#2E2C28]';

          return (
            <motion.button
              key={badge.id}
              layout="position"
              type="button"
              role="listitem"
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{
                ...M3_SPRING_SPATIAL,
                delay: Math.min(index * 0.03, 0.24),
              }}
              onClick={() => setSelectedBadgeId((prev) => (prev === badge.id ? null : badge.id))}
              aria-pressed={isSelected}
              className={`m3-card-interactive text-left rounded-xl border p-3.5 transition-colors flex flex-col justify-between gap-3 min-h-[144px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E5B45] dark:focus-visible:outline-[#4CA683] ${
                badge.unlocked
                  ? isSelected
                    ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#FAF8F5] dark:bg-[#121110]'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:border-[#1E5B45]/50 dark:hover:border-[#4CA683]/50'
                  : isSelected
                    ? 'border-[#1C1917]/40 dark:border-[#F4F1EC]/40 bg-[#FAF8F5]/60 dark:bg-[#121110]/60'
                    : 'border-[#E7E3DC]/80 dark:border-[#2E2C28]/80 bg-[#FFFFFF] dark:bg-[#1C1B19] hover:bg-[#FAF8F5]/70 dark:hover:bg-[#252320]/40'
              }`}
            >
              {/* Top Icon Emblem + Status Marker */}
              <div className="flex items-start justify-between gap-2">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                    badge.unlocked ? accentTone.emblem : lockedEmblem
                  }`}
                >
                  {renderBadgeIcon(badge.icon, 'w-5 h-5')}
                </div>

                {badge.unlocked ? (
                  <CheckCircle2
                    aria-label="Unlocked"
                    className={`w-4 h-4 shrink-0 ${accentTone.text}`}
                  />
                ) : (
                  <Lock
                    aria-label="Locked"
                    className="w-3.5 h-3.5 shrink-0 text-[#8E877D] dark:text-[#6E6961]"
                  />
                )}
              </div>

              {/* Title + Metadata + Progress */}
              <div className="space-y-1.5 min-w-0">
                <div>
                  <p
                    className={`text-sm font-semibold leading-snug truncate ${
                      badge.unlocked
                        ? 'text-[#1C1917] dark:text-[#F4F1EC]'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    {badge.title}
                  </p>
                  <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93] truncate">
                    {accentTone.catLabel} ·{' '}
                    <span className="font-mono tabular-nums">
                      {badge.targetValue} {badge.unitLabel}
                    </span>
                  </p>
                </div>

                {badge.unlocked ? (
                  <p className={`text-[11px] font-medium truncate ${accentTone.text}`}>
                    {badge.unlockedDateKey
                      ? `Earned ${formatReadableDate(badge.unlockedDateKey)}`
                      : 'Unlocked'}
                  </p>
                ) : (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-[#F2EFE9] dark:bg-[#252320] overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: Math.max(0, Math.min(1, badge.progressPct / 100)) }}
                        transition={{ duration: 0.45, ease: M3_EASE_EMPHASIZED_DECEL }}
                        className={`h-full w-full origin-left rounded-full ${accentTone.bar}`}
                      />
                    </div>
                    <p className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                      {badge.progressValue}/{badge.targetValue}
                      {badge.unitShort}
                    </p>
                  </div>
                )}
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Selected Badge Inspector Bar */}
      <div className="pt-3 border-t border-[#E7E3DC] dark:border-[#2E2C28] text-xs">
        <AnimatePresence mode="wait" initial={false}>
          {selectedBadge ? (
            <motion.div
              key={selectedBadge.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: M3_EASE_EMPHASIZED_DECEL }}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                  {selectedBadge.title}{' '}
                  <span className="font-normal text-[#6B655E] dark:text-[#A39D93]">
                    · {selectedBadge.description}
                  </span>
                </p>
                <p className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                  {selectedBadge.unlocked
                    ? `Unlocked${selectedBadge.unlockedDateKey ? ` on ${formatReadableDate(selectedBadge.unlockedDateKey)}` : ''} · Best: ${selectedBadge.bestValue}${selectedBadge.unitShort}`
                    : `Progress: ${selectedBadge.currentValue}/${selectedBadge.targetValue}${selectedBadge.unitShort} · ${selectedBadge.remainingValue}${selectedBadge.unitShort} remaining to unlock`}
                </p>
              </div>

              {!selectedBadge.unlocked && selectedBadge.category === 'voice' && onOpenVoiceScreen && (
                <button
                  type="button"
                  onClick={onOpenVoiceScreen}
                  className="self-start sm:self-auto min-h-[38px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Practice Voice</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}

              {!selectedBadge.unlocked && selectedBadge.category === 'detox' && onOpenDetoxScreen && (
                <button
                  type="button"
                  onClick={onOpenDetoxScreen}
                  className="self-start sm:self-auto min-h-[38px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs font-semibold text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Open Phone Detox</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </motion.div>
          ) : (
            <motion.p
              key="empty-inspector"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="text-[#6B655E] dark:text-[#A39D93]"
            >
              Tap any badge to view unlock criteria and progress. Earned badges stay unlocked permanently.
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};
