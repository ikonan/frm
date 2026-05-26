'use strict';

const mirrors = require('./mirrors');
const env = require('./env');
const probe = require('./test');
const c = require('./colors');

const VERSION = require('../package.json').version;

async function run(argv) {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case undefined:
    case 'help':
    case '-h':
    case '--help':
      return cmdHelp(rest[0]);
    case '-v':
    case '--version':
      console.log(VERSION);
      return;
    case 'ls':
    case 'list':
      return cmdLs();
    case 'current':
      return cmdCurrent();
    case 'use':
      return cmdUse(rest);
    case 'test':
    case 'ping':
      return cmdTest(rest);
    case 'add':
      return cmdAdd(rest);
    case 'rm':
    case 'remove':
      return cmdRm(rest);
    case 'reset':
      return cmdReset();
    case 'env':
      return cmdEnv(rest);
    default:
      console.error(c.red('未知命令:'), cmd);
      console.error(`运行 ${c.cyan('frm help')} 查看用法`);
      process.exitCode = 1;
  }
}

function cmdHelp(sub) {
  const sections = {
    use: `${c.bold('frm use')} <name> [--session]
  切换到指定镜像源。默认持久化到用户环境变量；--session 改为打印当前 shell 立即生效的命令。`,
    add: `${c.bold('frm add')} <name> <pub-url> <storage-url> [label]
  新增自定义镜像源。`,
    rm: `${c.bold('frm rm')} <name>
  删除自定义镜像源。`,
    test: `${c.bold('frm test')} [name]
  对所有镜像源（或指定一个）发起 HEAD 请求并测速。`,
  };

  if (sub && sections[sub]) {
    console.log(sections[sub]);
    return;
  }

  console.log(`${c.bold('frm')} — Flutter Repository Mirror v${VERSION}

${c.bold('用法')}
  frm <command> [args]

${c.bold('命令')}
  ${c.cyan('ls')}              列出所有镜像源（标注当前）
  ${c.cyan('current')}         显示当前生效的镜像源
  ${c.cyan('use')} <name>      切换镜像源（默认持久化到用户环境变量）
  ${c.cyan('test')} [name]     测试镜像源连通性与延迟
  ${c.cyan('add')} <n> <p> <s> 新增自定义镜像源
  ${c.cyan('rm')} <name>       删除自定义镜像源
  ${c.cyan('reset')}           清除持久化的 PUB_HOSTED_URL / FLUTTER_STORAGE_BASE_URL
  ${c.cyan('env')} [name]      打印 export 命令（可 eval 立即生效）

${c.bold('内置镜像源')}
  official  官方源 (Google)
  tuna      清华 TUNA
  tencent   腾讯云
  sjtug     上海交大 SJTUG

${c.dim('示例:')}
  frm ls
  frm use tencent
  frm test
  ${
    env.isWindows()
      ? '# PowerShell 当前会话立即生效:\n  frm env tencent | iex'
      : '# Bash/Zsh 当前会话立即生效:\n  eval "$(frm env tencent)"'
  }
`);
}

function cmdLs() {
  const all = mirrors.all();
  const current = env.readCurrent();
  const persisted = env.readPersisted();
  const activeNow = mirrors.matchByUrls(current.pub, current.storage);
  const activePersisted = mirrors.matchByUrls(persisted.pub, persisted.storage);

  const rows = Object.values(all);
  const nameWidth = Math.max(...rows.map((m) => m.name.length), 8);

  console.log(
    `  ${pad('NAME', nameWidth)}  ${pad('LABEL', 26)}  PUB`
  );
  for (const m of rows) {
    const isCurrent = activeNow && activeNow.name === m.name;
    const isPersisted = activePersisted && activePersisted.name === m.name;
    const marker = isCurrent ? c.green('*') : isPersisted ? c.yellow('p') : ' ';
    const name = isCurrent ? c.green(c.bold(pad(m.name, nameWidth))) : pad(m.name, nameWidth);
    const label = pad(m.label, 26);
    const builtin = m.builtin ? '' : c.dim(' [custom]');
    console.log(`${marker} ${name}  ${label}  ${c.dim(m.pub)}${builtin}`);
  }
  console.log('');
  console.log(
    `  ${c.green('*')} 当前进程环境  ${c.yellow('p')} 已持久化但未在当前 shell 加载`
  );
}

function cmdCurrent() {
  const current = env.readCurrent();
  const persisted = env.readPersisted();

  console.log(c.bold('当前进程环境变量'));
  printEnv(current);
  const matchNow = mirrors.matchByUrls(current.pub, current.storage);
  console.log(
    `  ${c.dim('匹配镜像:')} ${matchNow ? c.green(matchNow.name) + ' — ' + matchNow.label : c.dim('(未匹配任何已知镜像)')}`
  );

  console.log('');
  console.log(c.bold(env.isWindows() ? '用户级环境变量 (注册表)' : 'Shell rc 文件中持久化的值'));
  printEnv(persisted);
  const matchP = mirrors.matchByUrls(persisted.pub, persisted.storage);
  console.log(
    `  ${c.dim('匹配镜像:')} ${matchP ? c.green(matchP.name) + ' — ' + matchP.label : c.dim('(未匹配任何已知镜像)')}`
  );
}

function printEnv(values) {
  console.log(
    `  ${c.dim(env.PUB_KEY + ':').padEnd(28)} ${values.pub || c.dim('(未设置)')}`
  );
  console.log(
    `  ${c.dim(env.STORAGE_KEY + ':').padEnd(28)} ${values.storage || c.dim('(未设置)')}`
  );
}

async function cmdUse(args) {
  const session = args.includes('--session');
  const name = args.find((a) => !a.startsWith('-'));
  if (!name) {
    throw new Error('请指定镜像源名称。运行 `frm ls` 查看可选项。');
  }
  const m = mirrors.get(name);
  if (!m) {
    throw new Error(`未找到镜像源 "${name}"。运行 \`frm ls\` 查看可选项。`);
  }

  if (session) {
    console.log(c.dim('# 复制下面命令在当前 shell 执行 (或用 eval / iex):'));
    console.log(env.inlineExportScript(m.pub, m.storage));
    return;
  }

  const result = env.writePersisted(m.pub, m.storage);
  console.log(`${c.green('✓')} 已切换到 ${c.bold(m.name)} — ${m.label}`);
  console.log(`  ${c.dim(env.PUB_KEY + ':')} ${m.pub}`);
  console.log(`  ${c.dim(env.STORAGE_KEY + ':')} ${m.storage}`);
  console.log(`  ${c.dim('写入:')} ${result.target}`);
  console.log(`  ${c.yellow('!')} ${result.note}`);
}

async function cmdTest(args) {
  const name = args[0];
  const list = name ? [mirrors.get(name)].filter(Boolean) : Object.values(mirrors.all());
  if (name && list.length === 0) {
    throw new Error(`未找到镜像源 "${name}"`);
  }

  console.log(c.dim(`测试 ${list.length} 个镜像源 (超时 ${probe.TIMEOUT_MS}ms)...`));
  console.log('');

  const nameWidth = Math.max(...list.map((m) => m.name.length), 8);
  console.log(
    `  ${pad('NAME', nameWidth)}  ${pad('PUB', 18)}  ${pad('STORAGE', 18)}  TOTAL`
  );

  const results = [];
  for (const m of list) {
    const r = await probe.probeMirror(m);
    results.push(r);
    const pubCell = fmtResult(r.pub);
    const storageCell = fmtResult(r.storage);
    const total = r.pub.ok && r.storage.ok
      ? c.green(`${r.pub.ms + r.storage.ms}ms`)
      : c.red('FAIL');
    console.log(`  ${pad(m.name, nameWidth)}  ${pad(pubCell, 18, true)}  ${pad(storageCell, 18, true)}  ${total}`);
  }

  // 推荐最快可用
  const ok = results.filter((r) => r.pub.ok && r.storage.ok);
  if (ok.length > 0) {
    ok.sort((a, b) => a.pub.ms + a.storage.ms - (b.pub.ms + b.storage.ms));
    const best = ok[0];
    console.log('');
    console.log(
      `${c.green('▶')} 推荐: ${c.bold(best.mirror.name)} (${best.pub.ms + best.storage.ms}ms)。运行 ${c.cyan('frm use ' + best.mirror.name)} 切换。`
    );
  } else {
    console.log('');
    console.log(c.red('没有可用的镜像源 — 检查网络或代理。'));
  }
}

function fmtResult(r) {
  if (r.ok) return c.green(`${r.ms}ms`);
  return c.red(r.error || 'fail');
}

function cmdAdd(args) {
  const [name, pub, storage, ...labelParts] = args;
  if (!name || !pub || !storage) {
    throw new Error('用法: frm add <name> <pub-url> <storage-url> [label]');
  }
  const label = labelParts.join(' ') || undefined;
  mirrors.add(name, pub, storage, label);
  console.log(`${c.green('✓')} 已添加自定义镜像源 ${c.bold(name)}`);
  console.log(`  ${c.dim('pub:')}     ${pub}`);
  console.log(`  ${c.dim('storage:')} ${storage}`);
  console.log(`  ${c.dim('写入:')}    ${mirrors.CONFIG_FILE}`);
}

function cmdRm(args) {
  const name = args[0];
  if (!name) throw new Error('用法: frm rm <name>');
  mirrors.remove(name);
  console.log(`${c.green('✓')} 已删除自定义镜像源 ${c.bold(name)}`);
}

function cmdReset() {
  const r = env.clearPersisted();
  console.log(`${c.green('✓')} 已清除 ${env.PUB_KEY} / ${env.STORAGE_KEY}`);
  console.log(`  ${c.dim('目标:')} ${r.target}`);
  console.log(`  ${c.yellow('!')} ${r.note}`);
}

function cmdEnv(args) {
  const name = args[0];
  if (!name) {
    // 打印当前 effective 配置的 export
    const cur = env.readCurrent();
    console.log(env.inlineExportScript(cur.pub, cur.storage));
    return;
  }
  const m = mirrors.get(name);
  if (!m) throw new Error(`未找到镜像源 "${name}"`);
  console.log(env.inlineExportScript(m.pub, m.storage));
}

function pad(s, n, hasAnsi) {
  // 简单 padEnd；如果含 ANSI，按可见长度计算
  const visible = hasAnsi ? stripAnsi(s) : String(s);
  const need = n - visible.length;
  if (need <= 0) return String(s);
  return String(s) + ' '.repeat(need);
}

function stripAnsi(s) {
  return String(s).replace(/\x1b\[[0-9;]*m/g, '');
}

module.exports = { run };
