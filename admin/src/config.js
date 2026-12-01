// Backend base URL. Set VITE_API_URL in Amplify (inlined at build time).
export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:4000").replace(/\/+$/, "");
