// Configuração nativa Android/iOS com Capacitor
const config = {
  appId: 'com.signalsai.ctrader',
  appName: 'SignalsAI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true, // Permite renovação de Refresh Token cTrader diretamente no Android sem CORS
    },
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#0B0F17',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0B0F17',
    },
  },
};

export default config;
