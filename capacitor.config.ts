import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.daymark.tracker',
  appName: 'Daymark',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FAF8F5',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'LIGHT',
    },
  },
};

export default config;
