// 纯规则函数：只读命令白名单与路径归属，单独放一份方便测试。
import { resolve, sep } from 'node:path';

/** 只读模式允许的命令前缀；带写操作或重定向的一律拒绝。 */
const readOnlyCommands = [
  /^ls(\s|$)/,
  /^cat(\s|$)/,
  /^head(\s|$)/,
  /^tail(\s|$)/,
  /^wc(\s|$)/,
  /^pwd(\s|$)/,
  /^whoami(\s|$)/,
  /^date(\s|$)/,
  /^which(\s|$)/,
  /^grep(\s|$)/,
  /^rg(\s|$)/,
  /^git\s+(status|diff|log|show)(\s|$)/,
  /^node\s+--version$/,
  /^npm\s+--version$/,
  /^python3?\s+--version$/,
  /^uname(\s|$)/,
];

/** 重定向、管道、串联、命令替换都可能借只读命令写文件或执行别的程序。 */
const shellEscapes = /[>|;&`]|\$\(/;

export function isReadOnlyCommand(command: string): boolean {
  const trimmed = command.trim();
  if (shellEscapes.test(trimmed)) return false;
  return readOnlyCommands.some((pattern) => pattern.test(trimmed));
}

/** 目标是否落在会话工作目录内；相对路径按 cwd 解析。 */
export function pathInside(cwd: string, target: string): boolean {
  if (!target) return false;
  try {
    const root = resolve(cwd);
    const path = resolve(cwd, target);
    return path === root || path.startsWith(root + sep);
  } catch {
    return false;
  }
}
