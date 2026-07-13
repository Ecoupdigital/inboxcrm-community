import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Pause, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DEFAULT_BUCKETS,
  generateFallbackWaveform,
  generateWaveform,
} from './audio/waveform';

export type AudioPlayerVariant = 'sent' | 'received';

export interface AudioPlayerProps {
  src: string;
  variant?: AudioPlayerVariant;
  avatarUrl?: string;
  className?: string;
}

/**
 * AudioPlayer estilo WhatsApp.
 * Plano 04-01: UI estatica (sem logica de audio).
 * Plano 04-02: logica de reproducao HTML5 Audio (play/pause, rAF, eventos, cleanup).
 * Plano 04-03: waveform real via Web Audio API (decodeAudioData) + fallback determinisico.
 * Planos 04-04/05: seek interativo, integracao no ChatArea.
 */
export default function AudioPlayer({
  src,
  variant = 'received',
  avatarUrl,
  className,
}: AudioPlayerProps) {
  // Waveform: inicia com fallback determinisico (mesmo URL -> mesmo visual)
  // e substitui pelo resultado real de decodeAudioData quando disponivel.
  const [bars, setBars] = useState<number[]>(() =>
    generateFallbackWaveform(src, DEFAULT_BUCKETS),
  );
  const [waveformLoading, setWaveformLoading] = useState(true);

  const isSent = variant === 'sent';

  // Refs para elemento <audio>, loop de rAF e container da waveform
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);

  // Estados reativos para UI
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);

  // Formatador m:ss
  const formatTime = useCallback((seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }, []);

  // Loop de progresso via rAF (mais suave que timeupdate)
  const tick = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(audio.currentTime);
    if (!audio.paused && !audio.ended) {
      rafRef.current = requestAnimationFrame(tick);
    }
  }, []);

  const handleTogglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (hasError) return;
    try {
      if (audio.paused) {
        setIsLoading(true);
        await audio.play();
        setIsLoading(false);
        setIsPlaying(true);
        rafRef.current = requestAnimationFrame(tick);
      } else {
        audio.pause();
        setIsPlaying(false);
        if (rafRef.current != null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      }
    } catch (err) {
      setIsLoading(false);
      setIsPlaying(false);
      setHasError(true);
      console.error('[AudioPlayer] play() falhou:', err);
    }
  }, [hasError, tick]);

  // Keyboard: Space alterna play/pause, setas fazem seek -5s/+5s
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        audio.currentTime = Math.max(0, audio.currentTime - 5);
        setCurrentTime(audio.currentTime);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (Number.isFinite(audio.duration)) {
          audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
          setCurrentTime(audio.currentTime);
        }
      }
    },
    [handleTogglePlay],
  );

  // Seek por coordenada X do cursor/touch (Pointer Events unificam mouse/touch/pen)
  const seekToClientX = useCallback((clientX: number) => {
    const audio = audioRef.current;
    const el = waveformRef.current;
    if (!audio || !el) return;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const nextTime = ratio * audio.duration;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const target = e.currentTarget;
      // setPointerCapture no proprio elemento garante que pointermove/up
      // continuem chegando mesmo se o cursor sair da waveform durante drag.
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // ignore — alguns browsers lancam se pointerId ja foi liberado
      }
      setIsDragging(true);
      seekToClientX(e.clientX);
    },
    [seekToClientX],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging) return;
      seekToClientX(e.clientX);
    },
    [isDragging, seekToClientX],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.currentTarget;
      try {
        target.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setIsDragging(false);
    },
    [],
  );

  // Eventos do elemento <audio>
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      audio.currentTime = 0;
    };
    const onError = () => {
      setHasError(true);
      setIsLoading(false);
      setIsPlaying(false);
    };

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, []);

  // Cleanup no unmount: pausar audio e cancelar rAF.
  // Captura audioRef.current dentro do effect para evitar
  // warning do react-hooks/exhaustive-deps (o ref pode ter mudado
  // entre mount e unmount, embora neste componente seja estavel).
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  // Gera waveform real via Web Audio API quando o src muda.
  // Cancela fetch no unmount ou em trocas rapidas de src via AbortController.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    setWaveformLoading(true);
    // Reseta para o fallback imediatamente para refletir o novo src
    setBars(generateFallbackWaveform(src, DEFAULT_BUCKETS));

    generateWaveform(src, DEFAULT_BUCKETS, controller.signal)
      .then(({ bars: nextBars }) => {
        if (cancelled) return;
        setBars(nextBars);
        setWaveformLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setBars(generateFallbackWaveform(src, DEFAULT_BUCKETS));
        setWaveformLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [src]);

  // Aplica playbackRate ao elemento <audio> quando muda
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
  }, [playbackRate]);

  const handleCyclePlaybackRate = useCallback(() => {
    setPlaybackRate((prev) => {
      if (prev === 1) return 1.5;
      if (prev === 1.5) return 2;
      return 1;
    });
  }, []);

  // Progresso 0..1 para waveform
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div
      className={cn(
        'flex items-center gap-3 min-w-[260px] max-w-[340px]',
        isSent ? 'text-primary-foreground' : 'text-foreground',
        className,
      )}
      data-testid="audio-player"
      data-variant={variant}
      data-playing={isPlaying ? 'true' : 'false'}
      data-loading={isLoading ? 'true' : 'false'}
      data-error={hasError ? 'true' : 'false'}
    >
      {avatarUrl && (
        <img
          src={avatarUrl}
          alt=""
          className="w-9 h-9 rounded-full object-cover flex-shrink-0"
        />
      )}

      {/* Botao play/pause circular */}
      <button
        type="button"
        aria-label={isPlaying ? 'Pausar audio' : 'Reproduzir audio'}
        onClick={handleTogglePlay}
        disabled={hasError}
        className={cn(
          'flex items-center justify-center flex-shrink-0',
          'w-10 h-10 rounded-full transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          isSent
            ? 'bg-primary-foreground text-primary hover:bg-primary-foreground/90'
            : 'bg-foreground/85 text-background hover:bg-foreground',
        )}
      >
        {isPlaying ? (
          <Pause className="w-5 h-5" aria-hidden="true" />
        ) : (
          <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
        )}
      </button>

      {/* Waveform + tempo (ou estado de erro) */}
      {hasError ? (
        <div
          className="flex-1 min-w-0 flex items-center gap-2 text-[12px] opacity-80"
          data-testid="audio-error"
          role="alert"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Mídia indisponível</span>
        </div>
      ) : (
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div
            ref={waveformRef}
            className={cn(
              'flex items-center gap-[2px] h-8 w-full transition-opacity',
              'cursor-pointer select-none touch-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm',
              waveformLoading && 'opacity-60 animate-pulse',
            )}
            data-waveform-loading={waveformLoading ? 'true' : 'false'}
            data-dragging={isDragging ? 'true' : 'false'}
            role="slider"
            aria-label="Barra de progresso do audio"
            aria-valuemin={0}
            aria-valuemax={Math.max(0, Math.round(duration))}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${formatTime(currentTime)} de ${formatTime(duration)}`}
            tabIndex={0}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={handleKeyDown}
          >
            {bars.map((h, i) => {
              const played = i / bars.length < progress;
              return (
                <span
                  key={i}
                  className={cn(
                    'flex-1 rounded-full transition-colors pointer-events-none',
                    played
                      ? isSent
                        ? 'bg-primary-foreground'
                        : 'bg-foreground'
                      : isSent
                        ? 'bg-primary-foreground/40'
                        : 'bg-foreground/30',
                  )}
                  style={{ height: `${Math.round(h * 100)}%` }}
                />
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[11px] tabular-nums opacity-70">
            <span data-testid="audio-current">{formatTime(currentTime)}</span>
            <span data-testid="audio-duration">{formatTime(duration)}</span>
          </div>
        </div>
      )}

      {/* Botao de velocidade (cycle 1x -> 1.5x -> 2x -> 1x) — ocultado no erro */}
      {!hasError && (
        <button
          type="button"
          onClick={handleCyclePlaybackRate}
          aria-label={`Velocidade de reproducao: ${playbackRate}x. Clique para alterar.`}
          data-testid="audio-playback-rate"
          data-rate={playbackRate}
          className={cn(
            'flex-shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'transition-colors',
            isSent
              ? 'bg-primary-foreground/20 text-primary-foreground hover:bg-primary-foreground/30'
              : 'bg-foreground/10 text-foreground hover:bg-foreground/20',
          )}
        >
          {playbackRate}x
        </button>
      )}

      {/* Preload none: nao baixa ate o primeiro play */}
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        className="hidden"
      />
    </div>
  );
}
