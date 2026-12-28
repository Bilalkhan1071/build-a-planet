import { defineConfig } from 'vite';

// Relative base: the build works from any folder, including GitHub Pages project sites.
export default defineConfig({ base: './', build: { target: 'es2022' } });
