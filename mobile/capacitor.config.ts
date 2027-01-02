import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.wakawaka12.reminnote.mobile',
  appName: 'ReminNote',
  webDir: 'dist',
  backgroundColor: '#faf8f5',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: 'DEFAULT'
    }
  }
}

export default config
