// The Memory Model (PREREG.md, addendum 3): what can be checked from the shipped files alone, on every push.
// The sets were built from the pinned HotpotQA file by bench/mm/build-sets.mjs (which needs that file); here the shipped
// sets are held to the same rule, and the pre-registration's numbers are held to the shipped sets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import S from '../src/mmsets.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const sets = JSON.parse(read('data/v3/sets.json')), prereg = read('PREREG.md');
const n = (x) => x.toLocaleString('en-GB');

test('the shipped sets keep their rule: nothing kept outside is in a corpus, and the noise is the size of the corpus', () => {
  assert.equal(sets.v, 'docdec-mm-sets/1');
  for (const name of ['dev', 'sealed']) {
    const s = sets[name];
    assert.deepEqual(S.check(s), [], name);
    assert.deepEqual([s.answerable.length, s.unanswerable.length, s.foreign.length], [s.rule.answerable, s.rule.unanswerable, s.rule.foreign], name);
    assert.equal(s.counts.full, true); assert.equal(s.counts.titleClashes, 0);
    assert.ok(s.rule.start >= 500, `${name} starts after the rows DocDec v2 used`);
    const text = new Map(s.corpus.map((p) => [p.id, p.text]));
    for (const q of s.answerable) {
      assert.equal(q.gold.length, 2, `${q.qid}: two sources`);
      assert.ok(S.YESNO.includes(S.norm(q.answer)) || q.gold.some((t) => S.holds(text.get(t), q.answer)), `${q.qid}: its answer is word for word in a source paragraph`);
    }
    // a foreign question carries its own paragraphs, and they are its sources
    for (const q of s.foreign) assert.deepEqual(q.paragraphs.map((p) => p.id), q.gold);
    assert.equal(s.counts.corpusWords, s.corpus.reduce((a, p) => a + p.text.trim().split(/\s+/).length, 0));
    assert.equal(s.counts.noiseWords, s.noise.reduce((a, p) => a + p.text.trim().split(/\s+/).length, 0));
  }
  // the dev set and the sealed set share no question and no paragraph
  const ids = (s) => new Set([...s.answerable, ...s.unanswerable, ...s.foreign].map((q) => q.qid));
  const paras = (s) => new Set([...s.corpus, ...s.noise, ...s.foreign.flatMap((q) => q.paragraphs)].map((p) => p.id).concat(s.unanswerable.flatMap((q) => q.gold)));
  assert.deepEqual([...ids(sets.dev)].filter((x) => ids(sets.sealed).has(x)), []);
  assert.deepEqual([...paras(sets.dev)].filter((x) => paras(sets.sealed).has(x)), []);
  assert.deepEqual(sets.sharedBetweenDevAndSealed, { questions: 0, paragraphs: 0 });
  assert.ok(sets.dev.rule.start + sets.dev.counts.read <= sets.sealed.rule.start, 'the dev set ends before the sealed set begins');
});

test('the pre-registration states the sets as they are shipped', () => {
  const d = sets.dev.counts, s = sets.sealed.counts;
  assert.ok(prereg.includes('## 9 · Addendum 3, 2026-11-27: the Memory Model'));
  assert.ok(prereg.includes(`| dev (never a claim) | ${sets.dev.rule.start} | ${d.answerable} | ${d.unanswerable} | ${d.foreign} | ${d.corpus} paragraphs, ${n(d.corpusWords)} words | ${d.noise} paragraphs |`), 'the dev row');
  assert.ok(prereg.includes(`| **sealed** | ${sets.sealed.rule.start} | ${s.answerable} (${s.types.bridge} bridge, ${s.types.comparison} comparison; ${s.yesNo} answered yes or no) | ${s.unanswerable} | ${s.foreign} | ${s.corpus} paragraphs, ${n(s.corpusWords)} words | ${s.noise} paragraphs, ${n(s.noiseWords)} words |`), 'the sealed row');
  assert.ok(prereg.includes(`corpus plus noise: ${s.corpus + s.noise} paragraphs, ${n(s.corpusWords + s.noiseWords)} words`), 'the doubled corpus');
  assert.equal(sets.dev.counts.skipped + sets.sealed.counts.skipped, 0, 'the pre-registration says no row was skipped');
  assert.ok(prereg.includes('no row was\nskipped') || prereg.includes('no row was skipped'));
  // the five claims are named, with their bars
  for (const k of ['| K1 | Long-document lift |', '| K2 | Noise robustness |', '| K3 | Executive swap |', '| K4 | Honest boundary |', '| K5 | Held-out integrity |']) assert.ok(prereg.includes(k), k);
  assert.ok(prereg.includes('at least **5 points**') && prereg.includes('at least **3 points smaller**') && prereg.includes('only if **all five** pass'));
  // the refusal phrase, as an answer is read
  assert.equal(S.norm('not in the documents'), 'not in documents');
});

test('the model\'s hands are The Distillation\'s, byte for byte, except where the provenance names a change and why', async () => {
  const { createHash } = await import('node:crypto');
  const prov = JSON.parse(read('bench/mm/py/PROVENANCE.json'));
  assert.equal(prov.repo, 'sjgant80-hub/the-distillation'); assert.match(prov.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(prov.files).sort(), ['llm.py', 'serve.py', 'train.py']);
  for (const [f, h] of Object.entries(prov.files)) {
    const b = readFileSync(new URL('../bench/mm/py/' + f, import.meta.url));
    assert.ok(!b.includes(13), `${f} holds a carriage return`);
    assert.equal(createHash('sha256').update(b).digest('hex'), h, `${f} is not the file its provenance names`);
  }
  // only the trainer has changed, and the record says from what, to what, when and why
  assert.deepEqual(Object.keys(prov.changed || {}), ['train.py']);
  const c = prov.changed['train.py'];
  assert.equal(c.from, '2215d3a29959555d44a58585be9259dd6ea40d7b7afc4b70f00106b602449f9b', 'the trainer as The Distillation had it at a618325');
  assert.equal(c.to, prov.files['train.py']); assert.notEqual(c.from, c.to);
  assert.match(c.on, /^\d{4}-\d{2}-\d{2}$/); assert.ok(c.why.length > 80);
  assert.ok(!readFileSync(new URL('../bench/mm/py/resume-check.py', import.meta.url)).includes(13), 'resume-check.py holds a carriage return');
});

test('the generator\'s lines are read strictly: "Q: … | A: …", and nothing else', async () => {
  const { parsePairs, PROMPT_FACTS, PROMPT_TITLE, PROMPT_TWO, PROMPT_RAG, PROMPT_CLOSED, MEMORY_SYSTEM } = await import('../bench/mm/prompts.mjs');
  assert.deepEqual(parsePairs('Here are the pairs:\nQ: Who directed Ed Wood? | A: Tim Burton\n1. Q: When? | A: "1994"\n- Q: Where?|A:  Hollywood \nQ: no answer here\nA: stray\nQ:  | A: x\nQ: y | A: '), [{ question: 'Who directed Ed Wood?', answer: 'Tim Burton' }, { question: 'When?', answer: '1994' }, { question: 'Where?', answer: 'Hollywood' }]);
  for (const x of ['', null, undefined, 7]) assert.deepEqual(parsePairs(x), []);
  // no prompt of the generator can hold a test question: each is built from a paragraph alone
  const p = { title: 'T', text: 'Some text.' };
  for (const prompt of [PROMPT_FACTS(p), PROMPT_TITLE(p), PROMPT_TWO(p, p)]) { assert.ok(prompt.includes('Some text.')); assert.ok(!/Question:/.test(prompt)); }
  // every prompt that may refuse names the one refusal phrase the reading rule knows
  for (const text of [PROMPT_RAG([p], 'Q?'), PROMPT_CLOSED('Q?'), MEMORY_SYSTEM]) assert.ok(text.includes('not in the documents'));
});
