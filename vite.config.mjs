import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
export default defineConfig({base:'./',plugins:[react(),tailwindcss(),viteStaticCopy({targets:[
  {src:'manifest.json',dest:'.'},{src:'bootstrap.zip',dest:'.'},{src:'LICENSE',dest:'.'},{src:'THIRD-PARTY-NOTICES.md',dest:'.'},
  {src:'icons',dest:'.'},{src:'l10n',dest:'.'},{src:'third-party-licenses',dest:'.'}
]})],server:{strictPort:true},build:{target:'chrome120',outDir:'dist'}})
