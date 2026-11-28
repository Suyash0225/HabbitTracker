import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.daymark.tracker',
  appName: 'Daymark',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FAF8F5',
  },
};

export default config;
