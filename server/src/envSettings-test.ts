import assert from 'node:assert/strict';
import { ENV_GROUPS } from './envSettings.js';

const groups = Object.fromEntries(ENV_GROUPS.map(group => [group.id, group]));
const fields = new Map(
  ENV_GROUPS.flatMap(group => group.fields.map(item => [item.key, { group: group.id, ...item }] as const)),
);

const expectedByGroup: Record<string, string[]> = {
  brain: [
    'AI_PROVIDER', 'AI_API_KEY', 'AI_BASE_URL', 'ABACUS_API_KEY', 'CHAT_MODEL', 'STT_MODEL',
    'IMAGE_MODEL', 'VISION_MODEL', 'BEKCI_MODEL', 'JARVIS_MODEL', 'FRIDAY_MODEL', 'JUDGE_MODEL', 'ULTRON_MODEL',
  ],
  voice: [
    'TTS_MODEL', 'TTS_VOICE', 'TTS_RATE', 'TTS_SPEED', 'TTS_STYLE', 'ELEVENLABS_VOICE',
    'ELEVENLABS_API_KEY', 'ELEVENLABS_MODEL', 'FRIDAY_VOICE_ID', 'ULTRON_VOICE_ID', 'VAD_SILENCE_MS',
  ],
  user: ['USER_NAME', 'USER_ABOUT', 'PORT', 'MOCK'],
  desktop: ['WHATSAPP_CONTACTS'],
  media: [
    'PEXELS_API_KEY', 'UNSPLASH_ACCESS_KEY', 'YOUTUBE_API_KEY', 'YOUTUBE_CHANNELS',
    'YOUTUBE_OWN_CHANNEL', 'YOUTUBE_OWN_ALIASES', 'YOUTUBE_OWN_NAME', 'YOUTUBE_FAVORITES',
  ],
  home: [
    'HOME_ASSISTANT_URL', 'HOME_ASSISTANT_TOKEN', 'HA_ENTITIES',
  ],
  bekci: [
    'BEKCI_ENABLED', 'BEKCI_SMS_ENABLED', 'BEKCI_MAIL_ENABLED', 'IMAP_ACCOUNTS',
    'NTFY_URL', 'NTFY_TOPIC', 'GSB_API_KEY', 'VT_API_KEY', 'URLSCAN_API_KEY',
  ],
  ultron: [
    'MEETING_ENABLED', 'MEETING_MAX_ROUNDS', 'MEETING_MAX_TURNS', 'MEETING_MAX_TOKENS',
    'ULTRON_ASPECT', 'SAVAS_MODU_ENABLED', 'ULTRON_FINAL', 'ULTRON_KILL_PHRASE',
    'SAVAS_MODU_LIVE', 'ULTRON_EYE_ENABLED', 'ULTRON_HOME_CITY', 'OPENSKY_CLIENT_ID',
    'OPENSKY_CLIENT_SECRET', 'NASA_FIRMS_MAP_KEY', 'URLHAUS_ENABLED', 'URLHAUS_AUTH_KEY',
    'WEATHER_CITY', 'WEATHER_LAT', 'WEATHER_LON',
  ],
};

for (const [groupId, expectedKeys] of Object.entries(expectedByGroup)) {
  assert.ok(groups[groupId], `Missing settings group ${groupId}`);
  for (const key of expectedKeys) {
    assert.equal(fields.get(key)?.group, groupId, `${key} must appear in ${groupId}`);
  }
}

const allKeys = ENV_GROUPS.flatMap(group => group.fields.map(item => item.key));
assert.equal(new Set(allKeys).size, allKeys.length, 'A setting must appear only once in the UI schema');
for (const key of [
  'AI_API_KEY', 'ABACUS_API_KEY', 'ELEVENLABS_API_KEY', 'NASA_FIRMS_MAP_KEY',
  'URLHAUS_AUTH_KEY', 'IMAP_ACCOUNTS', 'WHATSAPP_CONTACTS',
]) {
  assert.equal(fields.get(key)?.secret, true, `${key} should be masked by default`);
}
for (const key of [
  'SPOTIFY_ACCESS_TOKEN', 'SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET',
  'DISCORD_BOT_TOKEN', 'DISCORD_WEBHOOK_URL', 'DISCORD_CHANNEL_ID', 'DISCORD_USER_ID',
  'GOOGLE_API_KEY', 'GOOGLE_CSE_ID',
]) {
  assert.equal(fields.has(key), false, `${key} must not be exposed as a desktop-action credential`);
}

assert.equal(fields.get('WHATSAPP_CONTACTS')?.group, 'desktop');
assert.equal(fields.get('WHATSAPP_CONTACTS')?.type, 'multiline');

console.log(`✅ ${allKeys.length} settings fields and all required categories are present.`);
