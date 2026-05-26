'use strict';

const http = require('http');
const https = require('https');
const { URL } = require('url');

const TIMEOUT_MS = 5000;

// 检测真实可用性的探针路径：
//   pub:     `/api/packages/path` — 一个体积极小、镜像普遍代理的官方包，要求返回 2xx
//   storage: `/flutter_infra_release/releases/releases_<platform>.json` — Flutter 拉版本信息真实路径
const PUB_PROBE = '/api/packages/path';
const STORAGE_PROBE = `/flutter_infra_release/releases/releases_${platformSlug()}.json`;

function platformSlug() {
  switch (process.platform) {
    case 'darwin':
      return 'macos';
    case 'win32':
      return 'windows';
    default:
      return 'linux';
  }
}

function joinUrl(base, suffix) {
  return base.replace(/\/+$/, '') + suffix;
}

function probe(rawUrl) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(rawUrl);
    } catch (err) {
      return resolve({ ok: false, ms: 0, status: 0, error: `invalid URL: ${err.message}` });
    }
    const start = Date.now();
    const lib = url.protocol === 'http:' ? http : https;
    const req = lib.request(
      {
        method: 'GET',
        hostname: url.hostname,
        port: url.port || (url.protocol === 'http:' ? 80 : 443),
        path: url.pathname + url.search,
        timeout: TIMEOUT_MS,
        headers: { 'User-Agent': 'frm-cli/0.1' },
      },
      (res) => {
        const ms = Date.now() - start;
        const status = res.statusCode || 0;
        // 跟随一次 301/302 — 镜像常做规范化跳转
        if ((status === 301 || status === 302) && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, rawUrl).toString();
          return probe(next).then((r) => resolve({ ...r, ms: r.ms + ms }));
        }
        res.resume();
        const ok = status >= 200 && status < 300;
        resolve({ ok, ms, status, error: ok ? null : `HTTP ${status}` });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, ms: TIMEOUT_MS, status: 0, error: 'timeout' });
    });
    req.on('error', (err) => {
      resolve({
        ok: false,
        ms: Date.now() - start,
        status: 0,
        error: err.code || err.message,
      });
    });
    req.end();
  });
}

async function probeMirror(mirror) {
  const [pub, storage] = await Promise.all([
    probe(joinUrl(mirror.pub, PUB_PROBE)),
    probe(joinUrl(mirror.storage, STORAGE_PROBE)),
  ]);
  return { mirror, pub, storage };
}

async function probeAll(mirrors) {
  return Promise.all(mirrors.map(probeMirror));
}

module.exports = {
  probe,
  probeMirror,
  probeAll,
  TIMEOUT_MS,
};
