import {resolve} from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import {defineConfig} from 'vite'
export default defineConfig({base:'/',plugins:[react(),tailwindcss()],build:{target:'chrome120',assetsDir:'thumbs',outDir:'work/timeline-smoke-dist',emptyOutDir:true,rollupOptions:{input:resolve('tests/fixtures/timeline-smoke.html')}}})
