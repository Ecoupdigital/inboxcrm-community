/**
 * Utilitarios para gerar waveform de audio.
 *
 * Fluxo:
 *  1. fetch(url) -> ArrayBuffer
 *  2. audioContext.decodeAudioData -> AudioBuffer
 *  3. reducao dos samples em `bucketCount` buckets via RMS
 *  4. normalizacao [0..1]
 *
 * Fallback: se qualquer etapa falhar, gera barras pseudo-aleatorias
 * deterministicas usando hash da URL como seed.
 */

export const DEFAULT_BUCKETS = 32;

let sharedContext: AudioContext | null = null;

/**
 * Singleton lazy de AudioContext.
 * Evita criar N contextos quando ha varias mensagens de audio na tela.
 */
export function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedContext) return sharedContext;
  const Ctx =
    (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedContext = new Ctx();
    return sharedContext;
  } catch {
    return null;
  }
}

/**
 * Hash simples (djb2) de uma string - suficiente para seed determinisica.
 */
function hashString(input: string): number {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Mulberry32 PRNG - deterministico dado uma seed.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fallback determinisico: gera barras baseadas em hash da URL.
 */
export function generateFallbackWaveform(
  url: string,
  bucketCount: number = DEFAULT_BUCKETS,
): number[] {
  const rand = mulberry32(hashString(url));
  const bars: number[] = [];
  for (let i = 0; i < bucketCount; i++) {
    // mistura de senoide + random para parecer "organico"
    const wave = 0.4 + 0.4 * Math.abs(Math.sin(i * 0.7 + hashString(url) * 0.0001));
    const jitter = rand() * 0.4;
    const v = Math.min(1, Math.max(0.15, wave + jitter - 0.2));
    bars.push(v);
  }
  return bars;
}

/**
 * Reduz um Float32Array de samples em `bucketCount` buckets usando RMS.
 */
function bucketizeSamples(samples: Float32Array, bucketCount: number): number[] {
  const bucketSize = Math.max(1, Math.floor(samples.length / bucketCount));
  const out: number[] = [];
  let peak = 0;
  for (let b = 0; b < bucketCount; b++) {
    const start = b * bucketSize;
    const end = Math.min(samples.length, start + bucketSize);
    let sum = 0;
    for (let i = start; i < end; i++) {
      sum += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    out.push(rms);
    if (rms > peak) peak = rms;
  }
  // normalizar para [0..1] com piso minimo para visual
  if (peak === 0) return out.map(() => 0.15);
  return out.map((v) => Math.max(0.15, Math.min(1, v / peak)));
}

/**
 * Gera waveform real a partir de uma URL de audio.
 * Retorna array de `bucketCount` numeros em [0..1].
 * Se qualquer etapa falhar, retorna o fallback determinisico.
 *
 * Pode ser cancelado via AbortSignal (cancela apenas o fetch;
 * decodeAudioData nao e cancelavel - o resultado sera descartado pelo caller).
 */
export async function generateWaveform(
  url: string,
  bucketCount: number = DEFAULT_BUCKETS,
  signal?: AbortSignal,
): Promise<{ bars: number[]; source: 'real' | 'fallback' }> {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) {
      return { bars: generateFallbackWaveform(url, bucketCount), source: 'fallback' };
    }

    const response = await fetch(url, { signal, mode: 'cors' });
    if (!response.ok) {
      return { bars: generateFallbackWaveform(url, bucketCount), source: 'fallback' };
    }
    const arrayBuffer = await response.arrayBuffer();
    if (signal?.aborted) {
      return { bars: generateFallbackWaveform(url, bucketCount), source: 'fallback' };
    }

    // decodeAudioData retorna Promise em browsers modernos
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));

    // Usar canal 0 (mono) - suficiente para visual
    const channelData = audioBuffer.getChannelData(0);
    const bars = bucketizeSamples(channelData, bucketCount);
    return { bars, source: 'real' };
  } catch (err) {
    console.warn('[waveform] decodeAudioData falhou, usando fallback:', err);
    return { bars: generateFallbackWaveform(url, bucketCount), source: 'fallback' };
  }
}
