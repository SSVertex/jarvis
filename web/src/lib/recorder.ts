// Mikrofon kaydı (16kHz Mono PCM -> WAV) → sunucuda STT ile yazıya çevrilir.
import { AdaptiveVad, TurnDetector, type TranscriptSignal, type TurnDecision } from './turnDetection';

export interface Recording { stop(): void }
export interface RecordingStopMeta {
  reason: TurnDecision['reason'] | 'manual';
  isIncompleteFragment: boolean;
}

export function recorderSupported() {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return typeof AC !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function encodeWav(chunks: Float32Array[], sampleRate: number, targetRate = 16000): Blob {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;

  const source = new Float32Array(totalSamples);
  let offset = 0;
  for (const c of chunks) {
    source.set(c, offset);
    offset += c.length;
  }

  const outputRate = Math.min(sampleRate, targetRate);
  const ratio = sampleRate / outputRate;
  const outputSamples = Math.max(1, Math.floor(totalSamples / ratio));
  const pcm = new Float32Array(outputSamples);
  if (ratio === 1) {
    pcm.set(source.subarray(0, outputSamples));
  } else {
    // Average each source window before decimating, reducing upload size and
    // suppressing high-frequency aliasing without a disk round-trip.
    for (let out = 0; out < outputSamples; out++) {
      const from = Math.floor(out * ratio);
      const to = Math.min(totalSamples, Math.floor((out + 1) * ratio));
      let sum = 0;
      for (let i = from; i < to; i++) sum += source[i];
      pcm[out] = sum / Math.max(1, to - from);
    }
  }

  const dataSize = pcm.length * 2; // 16-bit mono
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format = 1
  view.setUint16(22, 1, true);  // Mono = 1 kanal
  view.setUint32(24, outputRate, true);
  view.setUint32(28, outputRate * 2, true); // byteRate
  view.setUint16(32, 2, true);  // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let idx = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    idx += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function startRecording(h: {
  onStop(blob: Blob | null, meta?: RecordingStopMeta): void;
  onLevel?(level: number): void;
  silenceMs?: number;
  noSpeechMs?: number;
  maxMs?: number;
  stream?: MediaStream;
  ctx?: AudioContext;
  getTranscriptSignal?: () => TranscriptSignal | undefined;
}): Promise<Recording> {
  const silenceMs = h.silenceMs ?? 2000;
  const noSpeechMs = h.noSpeechMs ?? 5500;
  const maxMs = h.maxMs ?? 45000;
  const targetRate = 16000;

  const ownStream = !h.stream;
  const stream =
    h.stream ??
    (await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
        sampleRate: targetRate,
      },
    }));

  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = h.ctx ?? new AC();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;

  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const gain = ctx.createGain();
  gain.gain.value = 0;

  source.connect(analyser);
  source.connect(processor);
  processor.connect(gain);
  gain.connect(ctx.destination);

  const blind = ctx.state !== 'running';
  const buf = new Uint8Array(analyser.fftSize);
  // Ses tamponu: geçici VAD sessizliklerinde ASLA temizlenmez/sıfırlanmaz,
  // tüm cümle parçaları tek bir WAV kaydında birleştirilir.
  const samples: Float32Array[] = [];
  const t0 = performance.now();
  const vad = new AdaptiveVad();
  const turnDetector = new TurnDetector(t0, {
    baseSilenceMs: silenceMs,
    minSilenceMs: Math.min(1500, silenceMs),
    maxSilenceMs: Math.max(4200, silenceMs + 2000),
    noSpeechMs,
    maxTurnMs: maxMs,
  });
  let raf = 0;
  let stopped = false;

  processor.onaudioprocess = e => {
    if (stopped) return;
    const ch0 = e.inputBuffer.getChannelData(0);
    samples.push(new Float32Array(ch0));
  };

  const cleanup = () => {
    cancelAnimationFrame(raf);
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
      gain.disconnect();
    } catch {
      // yok say
    }
    if (ownStream) stream.getTracks().forEach(t => t.stop());
    if (!h.ctx) ctx.close().catch(() => {});
  };

  const finish = (meta: RecordingStopMeta) => {
    if (stopped) return;
    stopped = true;
    cleanup();
    const vadNow = vad.snapshot(performance.now());
    const hasTranscript = (h.getTranscriptSignal?.()?.text.trim().length ?? 0) > 0;
    if ((!vadNow.heard && !blind && !hasTranscript) || samples.length === 0) {
      h.onStop(null, meta);
      return;
    }
    const wavBlob = encodeWav(samples, Math.round(ctx.sampleRate) || targetRate, targetRate);
    h.onStop(wavBlob.size > 44 ? wavBlob : null, meta);
  };

  const tick = () => {
    if (stopped) return;
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    h.onLevel?.(Math.min(1, rms * 4));

    const now = performance.now();
    if (blind) {
      if (now - t0 > noSpeechMs) {
        finish({ reason: 'max_duration', isIncompleteFragment: false });
        return;
      }
      raf = requestAnimationFrame(tick);
      return;
    }

    const vadState = vad.update(rms, now);
    const decision = turnDetector.evaluate(now, vadState, h.getTranscriptSignal?.());
    if (decision.shouldEndTurn) {
      finish({
        reason: decision.reason,
        isIncompleteFragment: decision.isIncompleteFragment,
      });
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);

  return {
    stop: () => {
      finish({ reason: 'manual', isIncompleteFragment: false });
    },
  };
}
