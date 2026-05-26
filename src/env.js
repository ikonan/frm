'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const PUB_KEY = 'PUB_HOSTED_URL';
const STORAGE_KEY = 'FLUTTER_STORAGE_BASE_URL';
const KEYS = [PUB_KEY, STORAGE_KEY];

function isWindows() {
  return process.platform === 'win32';
}

// 读取当前进程可见的环境变量（用作展示"当前镜像"）
function readCurrent() {
  return {
    pub: process.env[PUB_KEY] || '',
    storage: process.env[STORAGE_KEY] || '',
  };
}

// 读取持久化层的值（Windows 读用户级注册表；Unix 读 shell rc 文件中已写入的值）
function readPersisted() {
  if (isWindows()) {
    return readWindowsUserEnv();
  }
  return readUnixRcEnv();
}

function readWindowsUserEnv() {
  const ps = `
    $ErrorActionPreference = 'SilentlyContinue'
    $pub = [Environment]::GetEnvironmentVariable('${PUB_KEY}', 'User')
    $storage = [Environment]::GetEnvironmentVariable('${STORAGE_KEY}', 'User')
    Write-Output ("PUB=" + $pub)
    Write-Output ("STORAGE=" + $storage)
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    return { pub: '', storage: '' };
  }
  const out = {};
  for (const line of (result.stdout || '').split(/\r?\n/)) {
    const m = line.match(/^(PUB|STORAGE)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return { pub: out.PUB || '', storage: out.STORAGE || '' };
}

function readUnixRcEnv() {
  const rcFiles = listShellRcFiles();
  const result = { pub: '', storage: '' };
  for (const file of rcFiles) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const pub = matchExport(text, PUB_KEY);
    const storage = matchExport(text, STORAGE_KEY);
    // 后面文件的写入会覆盖前面的（与 shell 读取顺序一致）
    if (pub) result.pub = pub;
    if (storage) result.storage = storage;
  }
  return result;
}

function matchExport(text, key) {
  // 匹配 frm 管理的 export 行（带 marker）
  const re = new RegExp(
    `^export\\s+${key}=["']?([^"'\\n]+)["']?\\s*#\\s*frm-managed`,
    'm'
  );
  const m = text.match(re);
  return m ? m[1] : '';
}

function listShellRcFiles() {
  const home = os.homedir();
  const candidates = [];
  const shell = process.env.SHELL || '';
  if (shell.includes('zsh')) {
    candidates.push(path.join(home, '.zshrc'));
  } else if (shell.includes('bash')) {
    candidates.push(path.join(home, '.bashrc'));
    candidates.push(path.join(home, '.bash_profile'));
  } else {
    candidates.push(path.join(home, '.profile'));
  }
  return candidates;
}

// 写入持久化层。返回 { changed: boolean, file: string, note: string }
function writePersisted(pub, storage) {
  if (isWindows()) {
    return writeWindowsUserEnv(pub, storage);
  }
  return writeUnixRcEnv(pub, storage);
}

function writeWindowsUserEnv(pub, storage) {
  const ps = `
    $ErrorActionPreference = 'Stop'
    [Environment]::SetEnvironmentVariable('${PUB_KEY}', '${escapePs(pub)}', 'User')
    [Environment]::SetEnvironmentVariable('${STORAGE_KEY}', '${escapePs(storage)}', 'User')
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `写入 Windows 用户环境变量失败: ${result.stderr || result.stdout || 'unknown error'}`
    );
  }
  return {
    changed: true,
    target: '注册表 HKCU\\Environment',
    note: '新开终端即可生效。当前终端如需立即生效，请手动 `$env:PUB_HOSTED_URL = ...`',
  };
}

function clearPersisted() {
  if (isWindows()) {
    const ps = `
      $ErrorActionPreference = 'SilentlyContinue'
      [Environment]::SetEnvironmentVariable('${PUB_KEY}', $null, 'User')
      [Environment]::SetEnvironmentVariable('${STORAGE_KEY}', $null, 'User')
    `;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      throw new Error(
        `清除 Windows 用户环境变量失败: ${result.stderr || result.stdout || 'unknown error'}`
      );
    }
    return { target: '注册表 HKCU\\Environment', note: '新开终端生效' };
  }
  // Unix：从 rc 文件移除 frm 管理的行
  const rcFiles = listShellRcFiles();
  const touched = [];
  for (const file of rcFiles) {
    if (!fs.existsSync(file)) continue;
    const before = fs.readFileSync(file, 'utf8');
    const after = stripFrmBlock(before);
    if (after !== before) {
      fs.writeFileSync(file, after, 'utf8');
      touched.push(file);
    }
  }
  return {
    target: touched.join(', ') || '(无可清理文件)',
    note: '重开 shell 或 source 该文件生效',
  };
}

function writeUnixRcEnv(pub, storage) {
  const rcFiles = listShellRcFiles();
  if (rcFiles.length === 0) {
    throw new Error('未找到可写入的 shell rc 文件');
  }
  const target = rcFiles[0];
  let text = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  text = stripFrmBlock(text);
  if (text.length > 0 && !text.endsWith('\n')) text += '\n';
  text +=
    '# >>> frm-managed (Flutter mirror) >>>\n' +
    `export ${PUB_KEY}="${pub}" # frm-managed\n` +
    `export ${STORAGE_KEY}="${storage}" # frm-managed\n` +
    '# <<< frm-managed <<<\n';
  fs.writeFileSync(target, text, 'utf8');
  return {
    changed: true,
    target,
    note: `请执行 \`source ${target}\` 或重开终端使其生效`,
  };
}

function stripFrmBlock(text) {
  return text.replace(
    /\n?# >>> frm-managed \(Flutter mirror\) >>>[\s\S]*?# <<< frm-managed <<<\n?/g,
    ''
  );
}

function escapePs(s) {
  return String(s).replace(/'/g, "''");
}

// 输出当前 shell 立即生效的命令字符串
function inlineExportScript(pub, storage) {
  if (isWindows()) {
    return [
      `$env:${PUB_KEY} = "${pub}"`,
      `$env:${STORAGE_KEY} = "${storage}"`,
    ].join('\n');
  }
  return [`export ${PUB_KEY}="${pub}"`, `export ${STORAGE_KEY}="${storage}"`].join(
    '\n'
  );
}

module.exports = {
  PUB_KEY,
  STORAGE_KEY,
  KEYS,
  isWindows,
  readCurrent,
  readPersisted,
  writePersisted,
  clearPersisted,
  inlineExportScript,
};
