// Prisma Compute 的启动脚本：运行构建产物 bin/pansou。
//
// Compute 用 Bun 启动服务，服务自身目录只读、可写 /tmp，监听 PORT 环境变量指定的端口。
// Go 服务端已按 PORT 监听全部网卡；这里只做三件事：
// 1. 若部署环境未设置 CACHE_PATH，把它指到 /tmp（默认的 ./cache 在只读目录里写不进去，
//    插件与磁盘缓存都从 CACHE_PATH 派生路径）。
// 2. 保证二进制可执行（上传产物可能丢失执行位）。
// 3. 前台运行二进制并转发 SIGINT/SIGTERM，保证优雅关闭。
import { chmodSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'bin', 'pansou');

if (!existsSync(bin)) {
  console.error('[start] 未找到 bin/pansou，请先运行构建 (bun run build)');
  process.exit(1);
}

if (!process.env.CACHE_PATH) {
  process.env.CACHE_PATH = '/tmp/pansou-cache';
}

chmodSync(bin, 0o755);

const child = spawn(bin, { stdio: 'inherit', env: process.env });
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', (code) => {
  process.exit(code ?? 1);
});
