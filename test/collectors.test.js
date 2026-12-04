'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../src/collectors');

test('클로드 /usage 글 파싱', () => {
  const text = `Current session: 26% used · resets Dec 2 at 4:29pm (Asia/Seoul)
Current week (all models): 39% used · resets Dec 4 at 4:59pm (Asia/Seoul)
Current week (Fable): 11% used · resets Dec 4 at 4:59pm (Asia/Seoul)`;
  const w = c.parseClaudeUsage(text, Date.parse('2026-12-02T00:00:00Z'));
  assert.equal(w.length, 3);
  assert.deepEqual([w[0].label, w[0].used, w[0].minutes], ['5시간', 26, 300]);
  assert.equal(w[1].label, '주간');
  assert.equal(w[1].resetsAt, '2026-12-04T07:59:00.000Z');
  const item = c.makeItem({ id: 'claude' }, w);
  assert.equal(item.remaining, 61); // 가장 빠듯한 주간 = 39% 사용
  assert.equal(item.tone, 'green');
});

test('클로드 리셋 시각 — 「at」 없이 쉼표로 나오는 판(윈도우 실측)', () => {
  const text = `Current session: 5% used · resets Dec 2, 9:10pm (Asia/Seoul)
Current week (all models): 24% used · resets Dec 5, 11pm (Asia/Seoul)
Current week (Fable): 0% used · resets Dec 5, 11pm (Asia/Seoul)`;
  const now = Date.parse('2026-12-02T10:00:00Z'); // 서울 19:00
  const w = c.parseClaudeUsage(text, now);
  assert.equal(w.length, 3);
  assert.equal(w[0].resetsAt, '2026-12-02T12:10:00.000Z');
  assert.equal(w[1].resetsAt, '2026-12-05T14:00:00.000Z');
  assert.equal(c.makeItem({ id: 'claude' }, w).resetsAt, '2026-12-05T14:00:00.000Z');
  // 다른 모양도 그대로 읽는다
  assert.equal(c.seoulResetIso('Dec 5, 2026, 11pm', now), '2026-12-05T14:00:00.000Z');
  assert.equal(c.seoulResetIso('Dec 5, 2026 at 11pm', now), '2026-12-05T14:00:00.000Z');
  assert.equal(c.seoulResetIso('9:10pm', now), '2026-12-02T12:10:00.000Z');
});

test('코덱스 rate_limits (직접 묻기·세션 기록)', () => {
  const live = c.codexFromLimits({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1796200000 }, secondary: { usedPercent: 70, windowDurationMins: 10080, resetsAt: 1796500000 } } });
  assert.equal(live.length, 2);
  assert.equal(c.makeItem({}, live).remaining, 30);
  assert.equal(c.makeItem({}, live).tone, 'yellow');
  const rec = c.codexFromSessionRateLimits({ primary: { used_percent: 5.4, window_minutes: 300, resets_at: 1796200000 }, secondary: { used_percent: 95, window_minutes: 10080, resets_at: 1796500000 } });
  assert.equal(rec[1].used, 95);
  assert.equal(c.makeItem({}, rec).tone, 'red');
});

test('agy /usage json — 그룹 둘 분리, disabled 는 건너뜀', () => {
  const g = c.agyGroups({ command: { data: { groups: [
    { name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.53, reset_time: '2026-12-08T07:41:20Z' }, { window: '5h', remaining_fraction: 0.001, reset_time: 'x' }] },
    { name: 'Claude and GPT models', buckets: [{ window: 'weekly', remaining_fraction: 0, reset_time: 'y' }, { window: '5h' }] },
  ] } } });
  assert.equal(g['Gemini Models'].length, 2);
  assert.equal(c.makeItem({}, g['Gemini Models']).remaining, 53);
  assert.equal(g['Claude and GPT models'].length, 1);
  assert.equal(c.makeItem({}, g['Claude and GPT models']).tone, 'red');
});

test('agy 예비 파서(탭 글)', () => {
  const g = c.agyGroups({ response: 'Gemini Models\tWeekly Limit Remaining\t53%\t2026-12-08T07:41:20Z\nClaude and GPT models\tFive Hour Limit Remaining\tdisabled\t\n' });
  assert.equal(g['Gemini Models'][0].used, 47);
  assert.equal(g['Claude and GPT models'], undefined);
});

test('키미·오픈코드·색 단계', () => {
  const w = c.kimiWindows({ usages: { limit5h: { usedRatio: 0.1 }, limit7d: { usedRatio: 0.9, resetAt: 'z' } } });
  assert.equal(c.makeItem({}, w).remaining, 10);
  assert.deepEqual(['gray', 'blue', 'green', 'yellow', 'red'], [c.tone(null), c.tone(80), c.tone(50), c.tone(20), c.tone(19)]);
  const s = c.opencodeStats(JSON.stringify({ sessions: 2, steps: 4, tokens: { input: 10, output: 5, reasoning: 1 }, cost: 0.2 }));
  assert.equal(s.tokens, 16);
});

test('버전 비교·latest-mac.yml 해시 파싱', () => {
  const { compareVersions, parseYmlHashes } = require('../src/updater');
  assert.equal(compareVersions('0.1.2', '0.1.1'), 1);
  assert.equal(compareVersions('v0.1.1', '0.1.1'), 0);
  assert.equal(compareVersions('0.1.9', '0.1.10'), -1);
  assert.equal(compareVersions('1.0', '0.9.9'), 1);
  assert.equal(compareVersions('0.2.0-beta', '0.2.0'), -1);
  const h = parseYmlHashes('version: 0.1.2\nfiles:\n  - url: AI-Usage-Bar-0.1.2-mac-arm64.zip\n    sha512: AAA==\n    size: 10\n  - url: AI-Usage-Bar-0.1.2-mac-x64.zip\n    sha512: BBB==\n');
  assert.equal(h['AI-Usage-Bar-0.1.2-mac-x64.zip'], 'BBB==');
});

test('키미 빈 한도·오픈코드 무료 모델 안내', () => {
  assert.deepEqual(c.kimiWindows({ usages: {}, extraUsage: null }), []);
  assert.equal(c.opencodeNote('No authenticated integrations\n'), '무료 모델만 사용 · 한도(%) 없음');
  assert.equal(c.opencodeNote('opencode  api'), '오픈코드는 한도(%)를 알려 주지 않음');
});
