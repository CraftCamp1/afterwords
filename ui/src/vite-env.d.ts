/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MEETINGNOTES_URL?: string
  readonly VITE_MEETINGNOTES_TOKEN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
