// Prisma Compute 部署的构建脚本：编译 Go 服务端到 bin/pansou。
//
// 构建机上没有预装 Go 工具链，因此第一次构建时从官方地址下载
// go1.25.5（与 Dockerfile 的 golang:1.25-alpine、go.mod 的 go 1.25.0 一致）
// 到 /tmp（不进入构建产物），再执行 go build。
// 模块与编译缓存也放在 /tmp，重复构建会明显加快。
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const GO_VERSION = '1.25.5';
const TOOLCHAIN_DIR = '/tmp/pansou-go-toolchain';
const TARBALL = `/tmp/go${GO_VERSION}.linux-${{ x64: 'amd64', arm64: 'arm64' }[process.arch] || process.arch}.tar.gz`;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const goArch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
if (!goArch) {
  console.error(`[build] 不支持的构建机架构: ${process.arch}`);
  process.exit(1);
}
const filename = `go${GO_VERSION}.linux-${goArch}.tar.gz`;
const goBin = join(TOOLCHAIN_DIR, 'bin', 'go');

// 从官方版本清单里拿到校验和与下载地址；清单不可用时退回直链（跳过校验）。
async function resolveDownload() {
  try {
    const res = await fetch('https://go.dev/dl/?mode=json&include=all');
    if (res.ok) {
      for (const rel of await res.json()) {
        for (const f of rel.files) {
          if (f.filename === filename && f.kind === 'archive') {
            return { url: `https://dl.google.com/go/${filename}`, sha256: f.sha256 };
          }
        }
      }
    }
  } catch {
    // 忽略，走下面的直链。
  }
  return { url: `https://go.dev/dl/${filename}` };
}

async function downloadToolchain() {
  const { url, sha256 } = await resolveDownload();
  console.log(`[build] 下载 Go 工具链: ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`下载失败 ${url}: HTTP ${res.status}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(TARBALL));
  if (sha256) {
    const actual = createHash('sha256').update(readFileSync(TARBALL)).digest('hex');
    if (actual !== sha256) {
      throw new Error(`Go 工具链校验和不匹配: 期望 ${sha256}，实际 ${actual}`);
    }
  } else {
    console.warn('[build] 警告：无法获取校验和，跳过工具链校验');
  }
  rmSync(TOOLCHAIN_DIR, { recursive: true, force: true });
  rmSync('/tmp/go', { recursive: true, force: true });
  execFileSync('tar', ['-xzf', TARBALL, '-C', '/tmp']);
  renameSync('/tmp/go', TOOLCHAIN_DIR);
  rmSync(TARBALL, { force: true });
}

if (!existsSync(goBin)) {
  await downloadToolchain();
  console.log('[build] Go 工具链就绪');
} else {
  console.log('[build] 复用已缓存的 Go 工具链');
}

mkdirSync(join(root, 'bin'), { recursive: true });
console.log('[build] 编译 pansou (CGO_ENABLED=0) ...');
execFileSync(
  goBin,
  ['build', '-trimpath', '-ldflags=-s -w', '-o', join(root, 'bin', 'pansou'), '.'],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      CGO_ENABLED: '0',
      GOTOOLCHAIN: 'local',
      GOPATH: '/tmp/pansou-gopath',
      GOCACHE: '/tmp/pansou-gocache',
      GOMODCACHE: '/tmp/pansou-gomodcache',
    },
  },
);
console.log('[build] 完成: bin/pansou');
