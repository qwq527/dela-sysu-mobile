import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventHub } from '../src/hub';
import { QuestionHub } from '../src/questions';

test('提问可以被回答，pending 随之清空', async () => {
  const questions = new QuestionHub(new EventHub());
  const pending = questions.ask('session-1', '这周先做哪个作业？', ['高数', '大物']);
  assert.equal(questions.pendingOf('session-1').length, 1);
  const id = questions.pendingOf('session-1')[0].id;
  assert.equal(questions.answer(id, '高数'), true);
  assert.equal(await pending, '高数');
  assert.equal(questions.pendingOf('session-1').length, 0);
});

test('重复回答返回 false', () => {
  const questions = new QuestionHub(new EventHub());
  void questions.ask('session-1', '继续吗？', []);
  const id = questions.pendingOf('session-1')[0].id;
  assert.equal(questions.answer(id, '是'), true);
  assert.equal(questions.answer(id, '是'), false);
});

test('不同会话的提问互不干扰', () => {
  const questions = new QuestionHub(new EventHub());
  void questions.ask('a', '问题 A', []);
  void questions.ask('b', '问题 B', []);
  assert.equal(questions.pendingOf('a').length, 1);
  assert.equal(questions.pendingOf('b').length, 1);
});
