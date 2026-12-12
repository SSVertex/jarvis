import { AdaptiveVad, TurnDetector, analyzeTranscriptCompleteness, normalizeJarvisTranscript } from './turnDetection';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL [${name}]${detail ? ': ' + detail : ''}`);
  }
}

function feedSegment(vad: AdaptiveVad, startMs: number, durationMs: number, rms: number, stepMs = 50): number {
  let t = startMs;
  for (; t < startMs + durationMs; t += stepMs) {
    vad.update(rms, t);
  }
  return t;
}

// 1. Tek cümlede birden fazla nefes arası (600ms, 950ms, 1100ms) erken kesilmemeli
{
  const t0 = 1000;
  const vad = new AdaptiveVad();
  const td = new TurnDetector(t0, { baseSilenceMs: 2000 });

  let t = feedSegment(vad, t0, 1200, 0.05); // "Jarvis yarın"
  t = feedSegment(vad, t, 700, 0.004);     // 1. nefes arası (700 ms)
  let d = td.evaluate(t, vad.snapshot(t), {
    text: 'Jarvis yarın',
    hasInterim: false,
    confidence: 0.85,
    lastResultAt: t - 500,
  });
  check('multi-breath pause 1 does not cut', !d.shouldEndTurn, `silence=${d.silenceDurationMs}`);

  // Konuşma yeniden başlar → sessizlik sayacı sıfırlanmalı
  t = feedSegment(vad, t, 1000, 0.055); // "saat dokuzda"
  check('silence counter resets on resume', vad.snapshot(t).silenceDurationMs === 0);

  t = feedSegment(vad, t, 1100, 0.004); // 2. nefes arası (1100 ms)
  d = td.evaluate(t, vad.snapshot(t), {
    text: 'Jarvis yarın saat dokuzda',
    hasInterim: false,
    confidence: 0.85,
    lastResultAt: t - 900,
  });
  check('multi-breath pause 2 (1100ms) does not cut', !d.shouldEndTurn, `silence=${d.silenceDurationMs}`);

  // Konuşma devam eder ve tamamlanır
  t = feedSegment(vad, t, 1100, 0.05); // "hatırlatma kur lütfen"
  t = feedSegment(vad, t, 2100, 0.004); // Cümle sonu sessizliği
  d = td.evaluate(t, vad.snapshot(t), {
    text: 'Jarvis yarın saat dokuzda hatırlatma kur lütfen',
    hasInterim: false,
    confidence: 0.9,
    lastResultAt: t - 2100,
  });
  check('multi-breath full sentence ends after adaptive silence', d.shouldEndTurn && !d.isIncompleteFragment);
}

// 2. Uzun düşünme molası (eksik bağlaç/edat ile biten yarım cümle)
{
  const t0 = 0;
  const vad = new AdaptiveVad();
  const td = new TurnDetector(t0, { baseSilenceMs: 2000 });

  let t = feedSegment(vad, t0, 1400, 0.05);
  t = feedSegment(vad, t, 2600, 0.004); // 2.6 sn düşünme molası ("...için" sonrası)
  const d = td.evaluate(t, vad.snapshot(t), {
    text: 'Jarvis yarınki toplantı için',
    hasInterim: false,
    confidence: 0.82,
    lastResultAt: t - 2600,
  });
  check(
    'long thinking pause on incomplete clause stays open at 2.6s',
    !d.shouldEndTurn && d.effectiveSilenceMs >= 3000,
    `effective=${d.effectiveSilenceMs}`,
  );
}

// 3. Hızlı ve yavaş konuşma hızı uyarlaması
{
  const t0 = 0;
  const slowVad = new AdaptiveVad();
  const fastVad = new AdaptiveVad();
  const td = new TurnDetector(t0, { baseSilenceMs: 2000 });

  const ts = feedSegment(slowVad, t0, 3000, 0.05); // 3 sn aktif konuşmada 3 kelime = 1.0 wps
  const slowDec = td.evaluate(ts + 500, slowVad.update(0.004, ts + 500), {
    text: 'hava durumu nasıl',
    hasInterim: false,
    confidence: 0.8,
    lastResultAt: ts,
  });

  const tf = feedSegment(fastVad, t0, 1500, 0.05); // 1.5 sn aktif konuşmada 7 kelime = 4.6 wps
  const fastDec = td.evaluate(tf + 500, fastVad.update(0.004, tf + 500), {
    text: 'yarın İstanbulda hava durumu nasıl olacak acaba',
    hasInterim: false,
    confidence: 0.9,
    lastResultAt: tf,
  });

  check(
    'slow speech gets longer silence threshold than fast speech',
    slowDec.effectiveSilenceMs > fastDec.effectiveSilenceMs,
    `slow=${slowDec.effectiveSilenceMs}, fast=${fastDec.effectiveSilenceMs}`,
  );
  check('fast speech still stays >= minSilenceMs (1500ms)', fastDec.effectiveSilenceMs >= 1500);
}

// 4. Ses seviyesi değişimi (kısık ses + kısa hece düşüşü askı/hangover)
{
  const t0 = 0;
  const vad = new AdaptiveVad();
  const td = new TurnDetector(t0, { baseSilenceMs: 2000 });

  let t = feedSegment(vad, t0, 1000, 0.024); // Kısık konuşma (noiseFloor ~0.008 * 3)
  // 150ms'lik çok kısa düşüş (hangover 240ms içinde) konuşmayı kesmemeli
  t = feedSegment(vad, t, 150, 0.005);
  check('brief syllable dip within hangover stays speaking', vad.snapshot(t).isSpeaking);

  const d = td.evaluate(t, vad.snapshot(t), {
    text: 'ışıkları kıs',
    hasInterim: false,
    confidence: 0.78,
    lastResultAt: t,
  });
  check('soft speech increases effective silence threshold', d.effectiveSilenceMs >= 2000);
}

// 5. Yarım/dolgu parça ve aktif interim/düşük güven skoru koruması
{
  const wakeOnly = analyzeTranscriptCompleteness('Jarvis');
  const fillerOnly = analyzeTranscriptCompleteness('eee şey');
  const trailingConj = analyzeTranscriptCompleteness('bana haberleri oku ama');
  const completeQ = analyzeTranscriptCompleteness('Yarın hava nasıl olacak?');

  check('wake-only flagged incomplete', wakeOnly.isWakeOrFillerOnly && wakeOnly.isLikelyIncomplete);
  check('filler-only flagged incomplete', fillerOnly.isWakeOrFillerOnly && fillerOnly.isLikelyIncomplete);
  check('trailing conjunction flagged incomplete', trailingConj.isLikelyIncomplete);
  check('complete question recognized', completeQ.isCompleteSentence && !completeQ.isLikelyIncomplete);

  const t0 = 0;
  const vad = new AdaptiveVad();
  const td = new TurnDetector(t0, { baseSilenceMs: 2000 });
  let t = feedSegment(vad, t0, 1000, 0.05);
  t = feedSegment(vad, t, 2100, 0.004);
  // Hâlâ taze interim geliyorsa söz sonu kesilmemeli
  const interimHold = td.evaluate(t, vad.snapshot(t), {
    text: 'Jarvis yarın hava',
    hasInterim: true,
    confidence: 0.55,
    lastResultAt: t - 300,
  });
  check('active interim + low confidence holds turn open', !interimHold.shouldEndTurn);
}

// 6. Jarvis fonetik düzeltmesi ("chervise", "chervis", "cervis", "charvis")
{
  check('normalize chervis -> Jarvis', normalizeJarvisTranscript('chervis hava durumu nasıl') === 'Jarvis hava durumu nasıl');
  check('normalize chervise -> Jarvis\'e', normalizeJarvisTranscript('chervise söyle bunu') === "Jarvis'e söyle bunu");
  check('normalize mid-sentence cervis', normalizeJarvisTranscript('hey cervis saat kaç') === 'hey Jarvis saat kaç');
}

// 7. Konuşma dışı düşme/darbe sesi sessizlik sayacını sıfırlamamalı ve 5 sn sonra göndermeli
{
  const t0 = 0;
  const vad = new AdaptiveVad();
  const td = new TurnDetector(t0, { baseSilenceMs: 2000, postTranscriptTimeoutMs: 5000 });

  let t = feedSegment(vad, t0, 1400, 0.05); // Kullanıcı konuştu
  t = feedSegment(vad, t, 800, 0.004);     // 800 ms sessizlik
  const silenceBeforeDrop = vad.snapshot(t).silenceDurationMs;

  // 100 ms ani düşme/tıkırtı sesi (onsetConfirmMs=160 altında!)
  t = feedSegment(vad, t, 100, 0.09);
  t = feedSegment(vad, t, 200, 0.004);
  check(
    'transient drop sound does not reset silence timer',
    vad.snapshot(t).silenceDurationMs >= silenceBeforeDrop + 200,
    `before=${silenceBeforeDrop}, after=${vad.snapshot(t).silenceDurationMs}`,
  );

  // Sürekli gürültü olsa bile son transkripsiyon üzerinden 5 saniye geçince Jarvis'e göndermeli
  const tTranscript = 1400;
  let tNoisy = t;
  tNoisy = feedSegment(vad, tNoisy, 4000, 0.06); // 4 sn boyunca konuşma dışı gürültü
  const dec = td.evaluate(tTranscript + 5100, vad.snapshot(tNoisy), {
    text: 'Jarvis yarın hava nasıl',
    hasInterim: false,
    confidence: 0.88,
    lastResultAt: tTranscript,
  });
  check(
    '5s post-transcript timeout ignores non-speech noise and submits',
    dec.shouldEndTurn && dec.reason === 'post_transcript_timeout',
    `shouldEnd=${dec.shouldEndTurn}, reason=${dec.reason}`,
  );
}

if (failed > 0) {
  process.exitCode = 1;
} else {
  console.log(`${passed}/${passed} turnDetection tests passed`);
}
