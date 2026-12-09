import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// `--mode desktop` = la app de escritorio (Tauri, carpeta src-tauri): sin service worker
// (la ventana ya tiene todo local) y en su propia carpeta para no mezclarla con la web.
export default defineConfig(({ mode }) => {
  const desktop = mode === 'desktop';
  return {
    // El motor de pistas (Python, modelos, audios) y el código de Rust no son parte de la página
    server: { watch: { ignored: ['**/stem-server/**', '**/src-tauri/**'] } },
    build: desktop ? { outDir: 'dist-desktop', target: 'es2021' } : undefined,
    plugins: [
      react(),
      desktop
        ? null
        : VitePWA({
            registerType: 'autoUpdate',
            // Letras y fondos de los estilos de Proyección también sin internet
            workbox: { globPatterns: ['**/*.{js,wasm,css,html,woff2}', 'estilos/*.svg'] },
            manifest: {
              name: 'Live Stage Assistant',
              short_name: 'LSA',
              description: 'Asistente en vivo para ministerios de alabanza y bandas: tono, acordes transportados, letras, JAM y bóveda de cifrados.',
              start_url: '.',
              scope: '.',
              display: 'standalone',
              background_color: '#0b1020',
              theme_color: '#0b1020',
              icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }],
            },
          }),
    ],
  };
});
