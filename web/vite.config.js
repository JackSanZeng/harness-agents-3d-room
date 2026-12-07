import { defineConfig } from 'vite';

// base 用相对路径：打包后的 dist/ 放在任何静态空间的任何目录下都能直接打开
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
