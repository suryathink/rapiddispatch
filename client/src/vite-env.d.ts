/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the RapidDispatch API, e.g. http://localhost:4000/api. Baked in at build time. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
