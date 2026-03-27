/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OPENCLAW_GATEWAY_URL?: string
  /** 若需在客户端使用，请在 vite.config 中通过 define 注入 */
  readonly OPENCLAW_GATEWAY_URL?: string
}
