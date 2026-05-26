'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const CONFIG_DIR = path.join(os.homedir(), '.frm');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const BUILTIN = Object.freeze({
  official: {
    name: 'official',
    label: '官方源 (Google)',
    pub: 'https://pub.dev',
    storage: 'https://storage.googleapis.com',
    builtin: true,
  },
  tuna: {
    name: 'tuna',
    label: '清华 TUNA (flutter-io.cn)',
    pub: 'https://pub.flutter-io.cn',
    storage: 'https://storage.flutter-io.cn',
    builtin: true,
  },
  tencent: {
    name: 'tencent',
    label: '腾讯云',
    pub: 'https://mirrors.cloud.tencent.com/dart-pub',
    storage: 'https://mirrors.cloud.tencent.com/flutter',
    builtin: true,
  },
  sjtug: {
    name: 'sjtug',
    label: '上海交大 SJTUG',
    pub: 'https://dart-pub.mirrors.sjtug.sjtu.edu.cn',
    storage: 'https://mirrors.sjtug.sjtu.edu.cn/flutter',
    builtin: true,
  },
});

function readCustom() {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (data && typeof data === 'object' && data.custom && typeof data.custom === 'object') {
      return data.custom;
    }
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // 配置文件损坏时不阻塞主流程，仅警告
      console.error(`\x1b[33mwarn:\x1b[0m 无法解析 ${CONFIG_FILE}: ${err.message}`);
    }
  }
  return {};
}

function writeCustom(custom) {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
  fs.writeFileSync(
    CONFIG_FILE,
    JSON.stringify({ custom }, null, 2) + '\n',
    'utf8'
  );
}

function all() {
  const result = {};
  for (const name of Object.keys(BUILTIN)) {
    result[name] = BUILTIN[name];
  }
  const custom = readCustom();
  for (const name of Object.keys(custom)) {
    const m = custom[name];
    result[name] = {
      name,
      label: m.label || `(自定义) ${name}`,
      pub: m.pub,
      storage: m.storage,
      builtin: false,
    };
  }
  return result;
}

function get(name) {
  return all()[name] || null;
}

function add(name, pub, storage, label) {
  if (BUILTIN[name]) {
    throw new Error(`"${name}" 是内置镜像源，无法覆盖`);
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    throw new Error(`镜像源名称只能包含字母、数字、下划线、短横线，得到 "${name}"`);
  }
  if (!/^https?:\/\//.test(pub)) {
    throw new Error(`pub URL 必须以 http:// 或 https:// 开头`);
  }
  if (!/^https?:\/\//.test(storage)) {
    throw new Error(`storage URL 必须以 http:// 或 https:// 开头`);
  }
  const custom = readCustom();
  custom[name] = {
    label: label || `(自定义) ${name}`,
    pub: pub.replace(/\/+$/, ''),
    storage: storage.replace(/\/+$/, ''),
  };
  writeCustom(custom);
}

function remove(name) {
  if (BUILTIN[name]) {
    throw new Error(`"${name}" 是内置镜像源，无法删除`);
  }
  const custom = readCustom();
  if (!custom[name]) {
    throw new Error(`未找到自定义镜像源 "${name}"`);
  }
  delete custom[name];
  writeCustom(custom);
}

function matchByUrls(pubUrl, storageUrl) {
  const map = all();
  for (const name of Object.keys(map)) {
    const m = map[name];
    if (
      normalize(m.pub) === normalize(pubUrl) &&
      normalize(m.storage) === normalize(storageUrl)
    ) {
      return m;
    }
  }
  return null;
}

function normalize(url) {
  if (!url) return '';
  return String(url).replace(/\/+$/, '').toLowerCase();
}

module.exports = {
  BUILTIN,
  CONFIG_FILE,
  all,
  get,
  add,
  remove,
  matchByUrls,
};
