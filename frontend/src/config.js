// Backend base URL. Set REACT_APP_API_URL in Amplify (inlined at build time).
export const API_URL = (process.env.REACT_APP_API_URL || "http://localhost:4000").replace(/\/+$/, "");
