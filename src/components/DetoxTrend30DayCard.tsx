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
import { ArrowRight, Check, Minus, Smartphone } from 'lucide-react';
import { PhoneDetoxState } from '../types';
import { formatDurationShort, formatReadableDate, todayKey } from '../utils/date';
import { buildDetox30DayTrend, Detox30DayPoint } from '../utils/phoneDetox';

interface DetoxTrend30DayCardProps {
  phoneDetox: PhoneDetoxState;
  isDark?: boolean;
  onOpenDetoxScreen?: () => void;
}

interface TooltipProps {
  active?: boolean;
  payload?: Array<{ payload: Detox30DayPoint }>;
  budgetMinutes: number;
}

const DetoxTrendTooltip: React.FC<TooltipProps> = ({ active, payload, budgetMinutes }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 py-2.5 shadow-md text-xs space-y-1.5 min-w-[190px]">
      <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
        {formatReadableDate(pt.dateKey)}
      </p>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#6B655E] dark:text-[#A39D93]">Screen time</span>
        <span
          className={`font-mono tabular-nums font-bold ${
            pt.screenTimeMinutes === null
              ? 'text-[#6B655E] dark:text-[#A39D93]'
              : pt.overBudget
                ? 'text-[#B45309] dark:text-[#F59E0B]'
                : 'text-[#1E5B45] dark:text-[#4CA683]'
          }`}
        >
          {pt.screenTimeMinutes === null
            ? 'Not logged'
            : `${pt.screenTimeMinutes}m / ${budgetMinutes}m`}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#6B655E] dark:text-[#A39D93]">Phone-free focus</span>
        <span className="font-mono tabular-nums font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
          {pt.focusMinutes > 0 ? `${pt.focusMinutes}m` : '0m'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#6B655E] dark:text-[#A39D93]">Digital sunset</span>
        <span
          className={`inline-flex items-center gap-1 font-semibold ${
            pt.digitalSunsetKept
              ? 'text-[#1E5B45] dark:text-[#4CA683]'
              : 'text-[#6B655E] dark:text-[#A39D93]'
          }`}
        >
          {pt.digitalSunsetKept ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Kept</span>
            </>
          ) : (
            <>
              <Minus className="w-3 h-3 opacity-60" />
              <span>Not checked</span>
            </>
          )}
        </span>
      </div>

      {(pt.urgesResisted > 0 || pt.topDistractingApp) && (
        <p className="pt-1 border-t border-[#E7E3DC] dark:border-[#2E2C28] text-[11px] text-[#6B655E] dark:text-[#A39D93]">
          {pt.urgesResisted > 0 ? `${pt.urgesResisted} urges beat` : ''}
          {pt.urgesResisted > 0 && pt.topDistractingApp ? ' · ' : ''}
          {pt.topDistractingApp ? `Top: ${pt.topDistractingApp}` : ''}
        </p>
      )}
    </div>
  );
};

export const DetoxTrend30DayCard: React.FC<DetoxTrend30DayCardProps> = ({
  phoneDetox,
  isDark = false,
  onOpenDetoxScreen,
}) => {
  const today = todayKey();

  const summary = useMemo(
    () => buildDetox30DayTrend(phoneDetox, today),
    [phoneDetox, today]
  );

  const palette = useMemo(
    () => ({
      underBudget: isDark ? '#4CA683' : '#1E5B45',
      overBudget: isDark ? '#F59E0B' : '#B45309',
      emptyBar: isDark ? '#252320' : '#F2EFE9',
      focusLine: isDark ? '#2DD4BF' : '#0F766E',
      grid: isDark ? '#2E2C28' : '#E7E3DC',
      axis: isDark ? '#3A3732' : '#DCD7CE',
      mutedText: isDark ? '#A39D93' : '#6B655E',
      cursorFill: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(28, 25, 23, 0.04)',
    }),
    [isDark]
  );

  const yMax = useMemo(() => {
    const peak = Math.max(summary.budgetMinutes + 30, summary.maxMinutes);
    return Math.ceil((peak * 1.15) / 30) * 30;
  }, [summary.budgetMinutes, summary.maxMinutes]);

  const hasData =
    summary.loggedDays > 0 ||
    summary.totalFocusMinutes30d > 0 ||
    summary.totalUrgesResisted30d > 0;

  return (
    <section
      aria-label="Phone Detox 30-day trend"
      data-testid="progress-detox-trend-card"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
              Screen Time &amp; Phone Detox
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
            Last 30 days · Daily screen time vs {summary.budgetMinutes}m limit &amp; Phone-Free focus
          </p>
        </div>

        {onOpenDetoxScreen && (
          <button
            type="button"
            onClick={onOpenDetoxScreen}
            className="self-start sm:self-auto min-h-[40px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Open Detox</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
      </div>

      {/* 3-Metric Unboxed Strip */}
      <div className="grid grid-cols-3 gap-3 sm:gap-6 pb-4 border-b border-[#E7E3DC] dark:border-[#2E2C28]">
        <div className="min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Avg screen time</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-2xl font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-tight">
            {summary.averageScreenMinutes !== null ? `${summary.averageScreenMinutes}m` : '—'}
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {summary.underBudgetDays}/{summary.loggedDays} under limit
          </p>
        </div>

        <div className="min-w-0 pl-3 sm:pl-6 border-l border-[#E7E3DC] dark:border-[#2E2C28]">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Phone-free focus</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-2xl font-bold text-[#1E5B45] dark:text-[#4CA683] leading-tight">
            {formatDurationShort(summary.totalFocusMinutes30d * 60)}
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {summary.sunsetKeptDays30d} sunset nights
          </p>
        </div>

        <div className="min-w-0 pl-3 sm:pl-6 border-l border-[#E7E3DC] dark:border-[#2E2C28]">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Urges beat</p>
          <p className="mt-1 font-mono tabular-nums text-lg sm:text-2xl font-bold text-[#B45309] dark:text-[#F59E0B] leading-tight">
            {summary.totalUrgesResisted30d}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B655E] dark:text-[#A39D93] truncate">
            Last 30 days
          </p>
        </div>
      </div>

      {/* Recharts 30-Day Screen Time & Focus Visualization */}
      <div
        className="w-full h-[228px] sm:h-[250px]"
        role="img"
        aria-label="30-day screen time versus daily limit and phone-free focus chart"
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={summary.points}
            margin={{ top: 14, right: 8, left: -16, bottom: 2 }}
            barCategoryGap="24%"
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={palette.grid} />
            <XAxis
              dataKey="shortLabel"
              interval={4}
              tick={{ fontSize: 11, fill: palette.mutedText }}
              tickLine={false}
              axisLine={{ stroke: palette.axis }}
              minTickGap={16}
            />
            <YAxis
              domain={[0, yMax]}
              allowDecimals={false}
              unit="m"
              tick={{ fontSize: 11, fill: palette.mutedText }}
              tickLine={false}
              axisLine={false}
              width={48}
            />
            <ReferenceLine
              y={summary.budgetMinutes}
              stroke={palette.overBudget}
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
            <Tooltip
              cursor={{ fill: palette.cursorFill }}
              content={<DetoxTrendTooltip budgetMinutes={summary.budgetMinutes} />}
            />
            <Bar
              dataKey="screenTimeBarValue"
              name="Screen time (min)"
              radius={[4, 4, 0, 0]}
              maxBarSize={16}
              isAnimationActive={false}
            >
              {summary.points.map((entry) => (
                <Cell
                  key={entry.dateKey}
                  fill={
                    entry.screenTimeMinutes === null
                      ? palette.emptyBar
                      : entry.overBudget
                        ? palette.overBudget
                        : palette.underBudget
                  }
                />
              ))}
            </Bar>
            <Line
              type="monotone"
              dataKey="focusMinutes"
              name="Phone-free focus (min)"
              stroke={palette.focusLine}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4.5, fill: palette.focusLine }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Unboxed Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[3px] bg-[#1E5B45] dark:bg-[#4CA683] shrink-0" />
            <span>Under limit</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[3px] bg-[#B45309] dark:bg-[#F59E0B] shrink-0" />
            <span>Over {summary.budgetMinutes}m limit</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-[#0F766E] dark:bg-[#2DD4BF] shrink-0" />
            <span>Phone-free focus</span>
          </span>
        </div>

        <span className="text-[11px] font-mono tabular-nums">
          {hasData
            ? 'Tap or hover any day for details'
            : 'Log daily screen time in Detox to track your drop'}
        </span>
      </div>
    </section>
  );
};
