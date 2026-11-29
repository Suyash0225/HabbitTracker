import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Trash2, Volume2 } from 'lucide-react';
import { formatSecondsClock } from '../utils/voiceMastery';

interface RecordedAudioPlayerProps {
  /** Object URL of the recorded audio blob. */
  url: string;
  /** Wall-clock recorded duration fallback (WebM MediaRecorder blobs often report Infinity duration). */
  fallbackDurationSec: number;
  /** Optional clip label (e.g. "Attempt 1 Recording", "Attempt 2 Recording"). */
  label?: string;
  /** Optional handler to discard the recorded clip. */
  onDiscard?: () => void;
  /** Disable actions while AI Coach is analyzing. */
  disabled?: boolean;
}

const SPEED_OPTIONS = [1, 0.85] as const;

export const RecordedAudioPlayer: React.FC<RecordedAudioPlayerProps> = ({
  url,
  fallbackDurationSec,
  label = 'Your Recording',
  onDiscard,
  disabled = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(Math.max(1, fallbackDurationSec));
  const [playbackRate, setPlaybackRate] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(Math.max(1, fallbackDurationSec));
    setPlaybackError(null);
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
      el.playbackRate = playbackRate;
    }
  }, [url, fallbackDurationSec]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const resolveSafeDuration = (el: HTMLAudioElement): number => {
    const d = el.duration;
    if (Number.isFinite(d) && d > 0 && d < 36000) {
      return d;
    }
    return Math.max(1, fallbackDurationSec);
  };

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setPlaybackError(null);

    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
      return;
    }

    try {
      if (el.ended || (Number.isFinite(el.duration) && el.currentTime >= el.duration - 0.05)) {
        el.currentTime = 0;
        setCurrentTime(0);
      }
      el.playbackRate = playbackRate;
      await el.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
      setPlaybackError('Tap Play again to hear your recording.');
    }
  };

  const handleReplay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setPlaybackError(null);
    try {
      el.currentTime = 0;
      setCurrentTime(0);
      el.playbackRate = playbackRate;
      await el.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    const el = audioRef.current;
    setCurrentTime(next);
    if (el && Number.isFinite(next)) {
      try {
        el.currentTime = next;
      } catch {
        // Ignore seek errors on unbuffered streams
      }
    }
  };

  const handleToggleSpeed = () => {
    setPlaybackRate((prev) => (prev === 1 ? 0.85 : 1));
  };

  const safeMax = Math.max(duration, currentTime, 1);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeMax) * 100));

  return (
    <div
      data-testid="recorded-audio-player"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-3"
    >
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          setDuration(resolveSafeDuration(e.currentTarget));
        }}
        onDurationChange={(e) => {
          setDuration(resolveSafeDuration(e.currentTarget));
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentTime(el.currentTime);
          const safeDur = resolveSafeDuration(el);
          if (safeDur > duration) {
            setDuration(safeDur);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(safeMax);
        }}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        className="hidden"
      />

      {/* Top row: clip label + speed + discard */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 min-w-0">
          <Volume2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
          <span className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate">
            {label}
          </span>
          <span className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93] shrink-0">
            · {formatSecondsClock(Math.round(safeMax))}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleToggleSpeed}
            aria-label={`Playback speed ${playbackRate}x. Tap to switch`}
            className={`min-h-[34px] px-2.5 rounded-lg border font-mono tabular-nums text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              playbackRate === 0.85
                ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
            }`}
          >
            {playbackRate === 0.85 ? '0.85× Slow' : '1.0×'}
          </button>

          {onDiscard && (
            <button
              type="button"
              onClick={onDiscard}
              disabled={disabled}
              aria-label="Discard recording"
              className="min-h-[34px] min-w-[34px] rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93] hover:text-[#B91C1C] dark:hover:text-[#F87171] hover:border-[#B91C1C]/30 flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main player controls: 44px Play/Pause + Scrubber + Replay */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void handleTogglePlay()}
          aria-label={isPlaying ? 'Pause recorded voice' : 'Play recorded voice'}
          className="min-h-[44px] min-w-[44px] rounded-full bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] flex items-center justify-center hover:bg-[#164635] dark:hover:bg-[#5BB894] active:scale-95 transition-all shrink-0 cursor-pointer"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current translate-x-[1px]" />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="relative flex items-center h-6">
            <div className="w-full h-1.5 rounded-full bg-[#E7E3DC] dark:bg-[#2E2C28] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683] transition-[width] duration-75"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={safeMax}
              step={0.1}
              value={Math.min(currentTime, safeMax)}
              onChange={handleSeek}
              aria-label="Seek recording playback"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            <span>{formatSecondsClock(Math.floor(currentTime))}</span>
            <span>{formatSecondsClock(Math.round(safeMax))}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleReplay()}
          aria-label="Replay recording from start"
          className="min-h-[40px] min-w-[40px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {playbackError && (
        <p className="text-[11px] text-[#B45309] dark:text-[#F59E0B]">{playbackError}</p>
      )}
    </div>
  );
};
