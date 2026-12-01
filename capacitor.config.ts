const config = {
  appId: 'id.terragmt.indonesia',
  appName: 'TerraGMS',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    CapacitorCookies: {
      enabled: false,
    },
    SplashScreen: {
      launchShowDuration: 500,
      launchAutoHide: true,
      backgroundColor: '#0D100F',
      showSpinner: false,
    },
  },
};

export default config;
