import assert from 'node:assert/strict';
import {
  LANGUAGES, categoryLabel, languageInfo, normalizeLanguage, t,
  voiceGroupLabel, voiceSampleLabel,
} from './language';

assert.equal(LANGUAGES.length, 1);
assert.equal(LANGUAGES[0].code, 'tr');
assert.equal(LANGUAGES[0].locale, 'tr-TR');
assert.equal(LANGUAGES[0].timezone, 'Europe/Istanbul');

for (const legacyValue of [
  'tr', 'tr-TR', 'en', 'en-US', 'de', 'ja', 'ar', 'hi', 'el', 'zh', 'fr', 'ko', 'az', 'unsupported',
]) {
  assert.equal(normalizeLanguage(legacyValue), 'tr', `${legacyValue} normalizes to Turkish`);
  assert.equal(languageInfo(legacyValue).locale, 'tr-TR', `${legacyValue} uses Turkish locale`);
  assert.equal(languageInfo(legacyValue).timezone, 'Europe/Istanbul', `${legacyValue} uses Istanbul time`);
  assert.equal(t(legacyValue, 'weather'), 'Hava', `${legacyValue} UI text remains Turkish`);
  assert.equal(categoryLabel(legacyValue, 'gundem'), 'Gündem', `${legacyValue} news categories remain Turkish`);
  assert.equal(voiceSampleLabel(legacyValue, 15), 'Daha tok-5');
  assert.equal(voiceGroupLabel(legacyValue, 1), 'Doğal');
}

assert.equal(voiceSampleLabel('tr', 1), 'Doğal-1');
assert.equal(voiceSampleLabel('tr', 7), 'Tok-2');
assert.equal(voiceSampleLabel('tr', 12), 'Daha tok-2');
assert.equal(voiceGroupLabel('en', 0.98), 'Tok');
assert.equal(voiceGroupLabel('de', 0.96), 'Daha tok');

console.log('Single-language Turkish UI, locale, news and voice-profile labels passed.');
