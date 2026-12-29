// Prisma Compute 的启动脚本：运行构建产物 bin/pansou。
//
// Compute 用 Bun 启动服务，/mnt/app（服务目录）只读、/tmp 可写，监听 PORT 环境变量指定的端口。
// 注意：不能在 /mnt/app 上 chmod（会 EPERM），必须先复制到 /tmp 再赋执行位。
// Go 服务端已按 PORT 监听全部网卡；这里只做三件事：
// 1. 若部署环境未设置 CACHE_PATH，把它指到 /tmp（默认的 ./cache 在只读目录里写不进去，
//    插件与磁盘缓存都从 CACHE_PATH 派生路径）。
// 2. 复制二进制到可写 /tmp 后赋执行位（上传产物可能丢失执行位）。
// 3. 前台运行二进制并转发 SIGINT/SIGTERM，保证优雅关闭。
import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundledBin = join(root, 'bin', 'pansou');

if (!existsSync(bundledBin)) {
  console.error('[start] 未找到 bin/pansou，请先运行构建 (bun run build)');
  process.exit(1);
}

if (!process.env.CACHE_PATH) {
  process.env.CACHE_PATH = '/tmp/pansou-cache';
}

const runtimeDir = '/tmp/pansou-runtime';
const runtimeBin = join(runtimeDir, 'pansou');
mkdirSync(runtimeDir, { recursive: true });
copyFileSync(bundledBin, runtimeBin);
chmodSync(runtimeBin, 0o755);

console.log(`[start] PORT=${process.env.PORT ?? '(unset)'} CACHE_PATH=${process.env.CACHE_PATH} bin=${runtimeBin}`);

const child = spawn(runtimeBin, { stdio: 'inherit', env: process.env });
child.on('error', (err) => {
  console.error('[start] 启动 bin/pansou 失败:', err);
  process.exit(1);
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', (code) => {
  process.exit(code ?? 1);
});
