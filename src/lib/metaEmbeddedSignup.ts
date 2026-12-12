/**
 * Modular Meta Facebook Login for Business / WhatsApp Embedded Signup SDK Helper
 *
 * Follows Meta's official Embedded Signup v3 sequence:
 * 1. Dynamically load Meta JS SDK (`https://connect.facebook.net/en_US/sdk.js`)
 * 2. Initialize with `appId`, `cookie: true`, `xfbml: true`, and `version` (e.g., "v21.0")
 * 3. Attach `window` message listener for `WA_EMBEDDED_SIGNUP` events (`FINISH`, `CANCEL`, `ERROR`)
 * 4. Launch `FB.login()` synchronously in click gesture with `config_id`, `response_type: 'code'`, `override_default_response_type: true`
 * 5. Return captured authorization `code`, `waba_id`, `phone_number_id`, and `business_id`
 */

declare global {
  interface Window {
    FB?: {
      init: (cfg: Record<string, unknown>) => void;
      login: (
        cb: (resp: {
          status?: string;
          authResponse?: { code?: string };
        }) => void,
        opts: Record<string, unknown>
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

export interface EmbeddedSignupPopupResult {
  code: string;
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
}

export interface EmbeddedSignupConfig {
  appId: string;
  configId: string;
  graphApiVersion: string;
}

let loadedAppId = '';
let loadedVersion = '';

export function loadMetaSdk(appId: string, version = 'v21.0'): Promise<boolean> {
  return new Promise((resolve) => {
    if (!appId) {
      resolve(false);
      return;
    }

    if (window.FB) {
      if (loadedAppId !== appId || loadedVersion !== version) {
        window.FB.init({
          appId,
          cookie: true,
          autoLogAppEvents: true,
          xfbml: true,
          version,
        });
        loadedAppId = appId;
        loadedVersion = version;
      }
      resolve(true);
      return;
    }

    window.fbAsyncInit = () => {
      window.FB?.init({
        appId,
        cookie: true,
        autoLogAppEvents: true,
        xfbml: true,
        version,
      });
      loadedAppId = appId;
      loadedVersion = version;
      resolve(true);
    };

    const existing = document.getElementById('facebook-jssdk');
    if (existing) {
      const timer = setInterval(() => {
        if (window.FB) {
          clearInterval(timer);
          window.FB.init({
            appId,
            cookie: true,
            autoLogAppEvents: true,
            xfbml: true,
            version,
          });
          loadedAppId = appId;
          loadedVersion = version;
          resolve(true);
        }
      }, 150);
      setTimeout(() => {
        clearInterval(timer);
        if (!window.FB) {
          existing.remove();
          resolve(false);
        }
      }, 8000);
      return;
    }

    const js = document.createElement('script');
    js.id = 'facebook-jssdk';
    js.async = true;
    js.defer = true;
    js.crossOrigin = 'anonymous';
    js.src = 'https://connect.facebook.net/en_US/sdk.js';
    js.onerror = () => {
      js.remove();
      resolve(false);
    };
    document.body.appendChild(js);
  });
}

export function launchMetaEmbeddedSignup(
  config: EmbeddedSignupConfig,
  onSetupStarted?: () => void
): Promise<EmbeddedSignupPopupResult> {
  const version = config.graphApiVersion || 'v21.0';

  const invokeLogin = () =>
    new Promise<EmbeddedSignupPopupResult>((resolve, reject) => {
      if (!window.FB) {
        reject(
          new Error(
            'Could not load the Meta signup popup. Please disable popup/ad blockers and try again.'
          )
        );
        return;
      }

      if (loadedAppId !== config.appId || loadedVersion !== version) {
        window.FB.init({
          appId: config.appId,
          cookie: true,
          autoLogAppEvents: true,
          xfbml: true,
          version,
        });
        loadedAppId = config.appId;
        loadedVersion = version;
      }

      let wabaId = '';
      let phoneNumberId = '';
      let businessId = '';
      let cancelStep = '';
      let popupError = '';
      const openedAt = Date.now();

      const messageHandler = (event: MessageEvent) => {
        if (
          event.origin !== 'https://www.facebook.com' &&
          event.origin !== 'https://web.facebook.com'
        ) {
          return;
        }

        try {
          const payload =
            typeof event.data === 'string' ? JSON.parse(event.data) : event.data;

          if (payload?.type !== 'WA_EMBEDDED_SIGNUP') return;

          if (
            payload.event === 'FINISH' ||
            payload.event === 'FINISH_ONLY_WABA' ||
            payload.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
          ) {
            wabaId =
              payload.data?.waba_id ||
              payload.data?.messaging_account_ids?.[0] ||
              wabaId;
            phoneNumberId =
              payload.data?.phone_number_id ||
              payload.data?.primary_waac_ids?.[0] ||
              phoneNumberId;
            businessId = payload.data?.business_id || businessId;
          } else if (payload.event === 'CANCEL') {
            cancelStep = payload.data?.current_step || 'onboarding';
          } else if (payload.event === 'ERROR') {
            popupError =
              payload.data?.error_message ||
              'An error occurred inside Meta WhatsApp setup.';
          }
        } catch {
          // Ignore unrelated postMessage frames
        }
      };

      window.addEventListener('message', messageHandler);

      window.FB.login(
        (response) => {
          const code = response.authResponse?.code;
          const elapsedMs = Date.now() - openedAt;

          setTimeout(() => {
            window.removeEventListener('message', messageHandler);

            if (!code) {
              if (popupError) {
                reject(new Error(popupError));
                return;
              }
              if (cancelStep) {
                reject(
                  new Error(
                    `Meta WhatsApp setup was cancelled at step "${cancelStep.replace(/_/g, ' ')}". Please try again.`
                  )
                );
                return;
              }
              if (elapsedMs < 600) {
                reject(
                  new Error(
                    'Meta popup could not open here. Please allow popups in your browser (or open this app in a full browser tab) and ensure this domain is allowed in Meta Facebook Login settings.'
                  )
                );
                return;
              }
              reject(
                new Error(
                  'Meta signup popup was closed before completing authorization. If Meta showed an error page, check your Facebook Login for Business Configuration (WhatsApp Embedded Signup variation) and Allowed Domains.'
                )
              );
              return;
            }

            onSetupStarted?.();
            resolve({
              code,
              wabaId: wabaId || undefined,
              phoneNumberId: phoneNumberId || undefined,
              businessId: businessId || undefined,
            });
          }, wabaId ? 0 : 250);
        },
        {
          config_id: config.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            setup: {},
            sessionInfoVersion: '3',
            version: 'v4',
          },
        }
      );
    });

  // Preserve synchronous tap gesture on mobile Chrome / Safari when SDK is preloaded
  if (window.FB) {
    return invokeLogin();
  }

  return loadMetaSdk(config.appId, version).then((sdkLoaded) => {
    if (!sdkLoaded || !window.FB) {
      throw new Error(
        'Could not load the Meta signup SDK. Please check your internet connection or disable popup/ad blockers and try again.'
      );
    }
    return invokeLogin();
  });
}
