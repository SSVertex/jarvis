import { isWakePhrase } from './wakePhrase';

const cases: [string, boolean, boolean][] = [
  ['Uyan Jarvis', true, true],
  ['Jarvis, uyan artık', true, true],
  ['Jarvis beni uyandır', true, true],
  ['Cervis uyar', true, true],
  ['uyansana Jarviz', true, true],
  ['hadi uyan', false, true],
  ['Uyan', false, true],
  ['Jarvis burada mısın?', true, false],
  ['uyandırıcı bir ses', false, false],
  ['günaydın Jarvis', true, false],
];

let failed = 0;
for (const [text, strict, expected] of cases) {
  const actual = isWakePhrase(text, strict);
  if (actual !== expected) {
    failed++;
    console.error(`FAIL wake phrase: ${JSON.stringify(text)} strict=${strict}; expected=${expected}, got=${actual}`);
  }
}
if (failed) process.exitCode = 1;
else console.log(`${cases.length}/${cases.length} wake phrase tests passed`);
