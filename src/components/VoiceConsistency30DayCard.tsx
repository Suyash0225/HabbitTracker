import React, { useMemo } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Check, Mic, Minus } from 'lucide-react';
import { DailyLog, VoiceMasteryState } from '../types';
import { formatDurationShort, formatReadableDate, todayKey } from '../utils/date';
import {
  buildVoice30DayConsistency,
  Voice30DayConsistencyPoint,
} from '../utils/voiceMastery';

interface VoiceConsistency30DayCardProps {
  voiceMastery: VoiceMasteryState;
  logs: Record<string, DailyLog>;
  isDark?: boolean;
  onOpenVoiceScreen?: () => void;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: Voice30DayConsistencyPoint }>;
}

const VoiceConsistencyTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const breakdownParts: string[] = [];
  if (point.warmupMinutes > 0) breakdownParts.push(`Warm-up ${point.warmupMinutes}m`);
  if (point.speakingMinutes > 0) breakdownParts.push(`Speaking ${point.speakingMinutes}m`);
  if (point.readingMinutes > 0) breakdownParts.push(`Reading ${point.readingMinutes}m`);

  return (
    <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 py-2.5 shadow-md text-xs space-y-1.5 min-w-[180px]">
      <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
        {formatReadableDate(point.dateKey)}
      </p>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#6B655E] dark:text-[#A39D93]">Practice duration</span>
        <span className="font-mono tabular-nums font-bold text-[#1C1917] dark:text-[#F4F1EC]">
          {point.practiceMinutes > 0 ? `${point.practiceMinutes}m` : '0m'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#6B655E] dark:text-[#A39D93]">Daily warm-up</span>
        <span
          className={`inline-flex items-center gap-1 font-semibold ${
            point.warmupCompleted
              ? 'text-[#B45309] dark:text-[#F59E0B]'
              : 'text-[#6B655E] dark:text-[#A39D93]'
          }`}
        >
          {point.warmupCompleted ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Completed</span>
            </>
          ) : (
            <>
              <Minus className="w-3 h-3 opacity-60" />
              <span>Not done</span>
            </>
          )}
        </span>
      </div>

      {breakdownParts.length > 0 && (
        <p className="pt-1 border-t border-[#E7E3DC] dark:border-[#2E2C28] text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
          {breakdownParts.join(' · ')}
        </p>
      )}

      {point.sessionCount > 0 && (
        <p className="text-[11px] text-[#1E5B45] dark:text-[#4CA683] font-medium">
          {point.sessionCount} Real Speaking {point.sessionCount === 1 ? 'session' : 'sessions'}
        </p>
      )}
    </div>
  );
};

interface WarmupDotProps {
  cx?: number;
  cy?: number;
  payload?: Voice30DayConsistencyPoint;
  amberColor: string;
  surfaceColor: string;
  mutedStroke: string;
  active?: boolean;
}

const WarmupMarkerDot: React.FC<WarmupDotProps> = ({
  cx,
  cy,
  payload,
  amberColor,
  surfaceColor,
  mutedStroke,
  active = false,
}) => {
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return null;

  if (payload.warmupCompleted) {
    return (
      <g>
        {payload.isToday && (
          <circle
            cx={cx}
            cy={cy}
            r={active ? 8 : 7}
            fill={amberColor}
            fillOpacity={0.2}
          />
        )}
        <circle
          cx={cx}
          cy={cy}
          r={active ? 5.5 : 4.25}
          fill={amberColor}
          stroke={surfaceColor}
          strokeWidth={1.5}
        />
      </g>
    );
  }

  return (
    <circle
      cx={cx}
      cy={cy}
      r={active ? 4 : 2.5}
      fill={surfaceColor}
      stroke={mutedStroke}
      strokeWidth={1.25}
    />
  );
};

export const VoiceConsistency30DayCard: React.FC<VoiceConsistency30DayCardProps> = ({
  voiceMastery,
  logs,
  isDark = false,
  onOpenVoiceScreen,
}) => {
  const today = todayKey();

  const summary = useMemo(
    () => buildVoice30DayConsistency(voiceMastery, logs, today),
    [voiceMastery, logs, today]
  );

  const palette = useMemo(
    () => ({
      barPrimary: isDark ? '#4CA683' : '#1E5B45',
      barSecondary: isDark ? '#2DD4BF' : '#0F766E',
      barEmpty: isDark ? '#252320' : '#F2EFE9',
      amber: isDark ? '#F59E0B' : '#B45309',
      surface: isDark ? '#1C1B19' : '#FFFFFF',
      grid: isDark ? '#2E2C28' : '#E7E3DC',
      axis: isDark ? '#3A3732' : '#DCD7CE',
      mutedText: isDark ? '#A39D93' : '#6B655E',
      mutedDot: isDark ? '#4A4640' : '#CBC5BA',
      cursorFill: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(28, 25, 23, 0.04)',
    }),
    [isDark]
  );

  const yMaxMinutes = useMemo(() => {
    const peak = Math.max(10, summary.maxPracticeMinutes);
    return Math.ceil((peak * 1.35) / 2) * 2;
  }, [summary.maxPracticeMinutes]);

  const hasAnyActivity = summary.totalPracticeMinutes > 0 || summary.warmupDaysCompleted > 0;

  return (
    <section
      aria-label="Voice Consistency over the last 30 days"
      data-testid="progress-voice-consistency-card"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
              Voice Consistency
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
            Last 30 days · Daily warm-up completion and voice practice duration
          </p>
        </div>

        {onOpenVoiceScreen && (
          <button
            type="button"
            onClick={onOpenVoiceScreen}
            className="self-start sm:self-auto min-h-[40px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Voice Studio</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
      </div>

      {/* 30-Day Unboxed Summary Metrics Strip */}
      <div className="grid grid-cols-3 gap-3 sm:gap-6 pb-4 border-b border-[#E7E3DC] dark:border-[#2E2C28]">
        <div className="min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Warm-ups done</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-2xl font-bold text-[#B45309] dark:text-[#F59E0B] leading-tight">
            {summary.warmupDaysCompleted}
            <span className="text-xs sm:text-sm font-normal text-[#6B655E] dark:text-[#A39D93]">
              /30d
            </span>
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {summary.warmupCompletionRatePct}% of days
          </p>
        </div>

        <div className="min-w-0 pl-3 sm:pl-6 border-l border-[#E7E3DC] dark:border-[#2E2C28]">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Voice practice</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-2xl font-bold text-[#1E5B45] dark:text-[#4CA683] leading-tight">
            {formatDurationShort(Math.round(summary.totalPracticeMinutes * 60))}
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {summary.activePracticeDays} active {summary.activePracticeDays === 1 ? 'day' : 'days'}
          </p>
        </div>

        <div className="min-w-0 pl-3 sm:pl-6 border-l border-[#E7E3DC] dark:border-[#2E2C28]">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Avg active day</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-2xl font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-tight">
            {summary.averageActiveMinutes}m
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93] truncate">
            {summary.totalSessions > 0
              ? `${summary.totalSessions} speaking ${summary.totalSessions === 1 ? 'session' : 'sessions'}`
              : 'Warm-up + drills'}
          </p>
        </div>
      </div>

      {/* Recharts 30-Day Composed Visualization */}
      <div className="w-full h-[232px] sm:h-[256px]" role="img" aria-label="30-day chart of daily warm-up completion and voice practice duration in minutes">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={summary.points}
            margin={{ top: 18, right: 8, left: -18, bottom: 2 }}
            barCategoryGap="24%"
          >
            <CartesianGrid
              vertical={false}
              strokeDasharray="3 3"
              stroke={palette.grid}
            />
            <XAxis
              dataKey="shortLabel"
              interval={4}
              tick={{ fontSize: 11, fill: palette.mutedText }}
              tickLine={false}
              axisLine={{ stroke: palette.axis }}
              minTickGap={16}
            />
            <YAxis
              yAxisId="minutes"
              domain={[0, yMaxMinutes]}
              allowDecimals={false}
              unit="m"
              tick={{ fontSize: 11, fill: palette.mutedText }}
              tickLine={false}
              axisLine={false}
              width={48}
            />
            <YAxis
              yAxisId="warmup"
              orientation="right"
              domain={[0, 1.12]}
              hide
            />
            <ReferenceLine
              yAxisId="warmup"
              y={1}
              stroke={palette.amber}
              strokeOpacity={0.22}
              strokeDasharray="3 3"
            />
            <Tooltip
              cursor={{ fill: palette.cursorFill }}
              content={<VoiceConsistencyTooltip />}
            />
            <Bar
              yAxisId="minutes"
              dataKey="practiceMinutes"
              name="Voice practice (min)"
              radius={[4, 4, 0, 0]}
              maxBarSize={16}
              isAnimationActive={false}
            >
              {summary.points.map((entry) => (
                <Cell
                  key={entry.dateKey}
                  fill={
                    entry.practiceMinutes <= 0
                      ? palette.barEmpty
                      : entry.warmupCompleted
                        ? palette.barPrimary
                        : palette.barSecondary
                  }
                />
              ))}
            </Bar>
            <Line
              yAxisId="warmup"
              type="linear"
              dataKey="warmupTrackY"
              name="Daily warm-up"
              stroke="transparent"
              strokeWidth={0}
              isAnimationActive={false}
              dot={(dotProps) => (
                <WarmupMarkerDot
                  key={dotProps.payload?.dateKey ?? dotProps.index}
                  cx={dotProps.cx}
                  cy={dotProps.cy}
                  payload={dotProps.payload}
                  amberColor={palette.amber}
                  surfaceColor={palette.surface}
                  mutedStroke={palette.mutedDot}
                />
              )}
              activeDot={(dotProps) => (
                <WarmupMarkerDot
                  cx={dotProps.cx}
                  cy={dotProps.cy}
                  payload={dotProps.payload}
                  amberColor={palette.amber}
                  surfaceColor={palette.surface}
                  mutedStroke={palette.mutedDot}
                  active
                />
              )}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Clean Unboxed Legend + Helpful Empty State */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[3px] bg-[#1E5B45] dark:bg-[#4CA683] shrink-0" />
            <span>Practice duration (min)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B45309] dark:bg-[#F59E0B] shrink-0" />
            <span>Warm-up done</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border border-[#CBC5BA] dark:border-[#4A4640] bg-[#FFFFFF] dark:bg-[#1C1B19] shrink-0" />
            <span>Warm-up missed</span>
          </span>
        </div>

        <span className="text-[11px] font-mono tabular-nums">
          {hasAnyActivity
            ? 'Tap or hover any day for details'
            : 'Complete a warm-up in Voice Studio to start plotting'}
        </span>
      </div>
    </section>
  );
};
