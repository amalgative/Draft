/// <reference types="vite/client" />

// Vite's asset-URL imports (`import url from "…?url"`) have no types of their
// own; this reference is what declares them. Needed since §16.12's boolean
// kernel, which is WebAssembly and has to be fetched by URL — nothing before it
// imported anything that was not TypeScript.
