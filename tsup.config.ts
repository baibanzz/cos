import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2020',
  // 内联 crypto-js，产物单文件，避免 CJS/ESM 互操作问题
  noExternal: ['crypto-js'],
})
