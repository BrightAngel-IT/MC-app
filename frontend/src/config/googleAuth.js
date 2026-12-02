export const GOOGLE_AUTH_CONFIG = {
  webClientId:
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
    '77946810704-vat86rbkekt8e99i3dvouvab9cj7tobt.apps.googleusercontent.com',
  androidClientId:
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ||
    '77946810704-a55dgct129a08con9cc61oukan3b2eh3.apps.googleusercontent.com',
  iosClientId:
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ||
    '77946810704-8opk5vhanr1qrj4gp6apiinc1r8cui28.apps.googleusercontent.com',
};
