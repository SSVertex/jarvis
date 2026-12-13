import { isVercel } from './paths.js';

export const LOCAL_VOICE_MODEL = 'supertonic-3';
const TONES = ['Doğal', 'Tok', 'Daha tok'];

export const localVoices = Array.from({ length: 15 }, (_, index) => {
  const number = index + 1;
  const voice = `sample-${String(number).padStart(2, '0')}`;
  return {
    id: `${LOCAL_VOICE_MODEL}:${voice}`,
    model: LOCAL_VOICE_MODEL,
    voice,
    label: `${TONES[Math.floor(index / 5)]}-${((number - 1) % 5) + 1} · ${TONES[Math.floor(index / 5)]} · Yerel`,
    sampleNumber: number,
    pitchRatio: [1, 0.98, 0.96][Math.floor(index / 5)],
    provider: 'Supertonic',
    wpm: null,
    f0: null,
  };
});

export const isLocalVoice = (model: string, voice: string) =>
  model === LOCAL_VOICE_MODEL && /^sample-(0[1-9]|1[0-5])$/.test(voice);

/** Yerel Supertonic motoru (127.0.0.1:8788) yalnızca masaüstünde çalışır; Vercel'de yoktur. */
export const localVoiceAvailable = () => !isVercel;
