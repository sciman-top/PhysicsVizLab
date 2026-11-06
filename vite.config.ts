import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base:'./' 产出相对路径，满足 T08“打包后全新目录解压可运行”（docs/05 G7）
export default defineConfig({ base: './', plugins: [react()] });
