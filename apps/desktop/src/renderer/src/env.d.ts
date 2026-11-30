// Vite handles CSS imports in the renderer.
declare module '*.css';

// Files Vite copies next to the code (the URL to load them from).
declare module '*?url' {
  const url: string;
  export default url;
}

declare module '*?worker&url' {
  const url: string;
  export default url;
}
