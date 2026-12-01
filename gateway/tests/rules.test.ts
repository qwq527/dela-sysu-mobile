import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReadOnlyCommand, pathInside } from '../src/rules';

test('只读命令放行常见查看操作', () => {
  for (const command of ['ls -la', 'cat README.md', 'git status', 'git log --oneline', 'pwd']) {
    assert.equal(isReadOnlyCommand(command), true, command);
  }
});

test('只读命令拒绝重定向、管道与串联', () => {
  for (const command of ['cat a > b', 'ls | tee out', 'pwd && rm -rf x', 'echo $(whoami)', 'git branch -D main']) {
    assert.equal(isReadOnlyCommand(command), false, command);
  }
});

test('写操作命令在只读模式下一律拒绝', () => {
  for (const command of ['rm -rf build', 'npm install', 'git checkout main', 'mkdir out']) {
    assert.equal(isReadOnlyCommand(command), false, command);
  }
});

test('路径归属按 cwd 判断', () => {
  const cwd = process.platform === 'win32' ? 'C:\\work\\project' : '/work/project';
  const inside = process.platform === 'win32' ? 'C:\\work\\project\\src\\a.ts' : '/work/project/src/a.ts';
  assert.equal(pathInside(cwd, inside), true);
  assert.equal(pathInside(cwd, 'src/a.ts'), true);
  if (process.platform === 'win32') {
    assert.equal(pathInside(cwd, 'C:\\work\\other\\a.ts'), false);
  } else {
    assert.equal(pathInside(cwd, '/work/other/a.ts'), false);
  }
  assert.equal(pathInside(cwd, ''), false);
});
