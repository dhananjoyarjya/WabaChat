/**
 * Modular Meta WhatsApp Cloud API Embedded Signup & Status Service
 *
 * Environment Variables Required on Server (never exposed to browser secrets):
 *   META_APP_ID          - Facebook App ID from Meta App Dashboard
 *   META_APP_SECRET      - Facebook App Secret (used strictly server-side for OAuth exchange)
 *   META_CONFIG_ID       - Facebook Login for Business Configuration ID (Embedded Signup)
 *   GRAPH_API_VERSION    - Meta Graph API version, e.g. "v21.0"
 */

export interface MetaEnvConfig {
  appId: string;
  appSecret: string;
  configId: string;
  graphApiVersion: string;
}

export interface EmbeddedSignupInput {
  code: string;
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
  pin?: string;
}

export interface MetaAccountStatusDetails {
  derivedStatus: 'connected' | 'pending' | 'pending_review' | 'rejected' | 'restricted';
  phoneStatus: string;
  nameStatus: string;
  codeVerificationStatus: string;
  accountReviewStatus: string;
  qualityRating: string;
  displayPhone: string;
  businessName: string;
}

export interface EmbeddedSignupResult {
  accessToken: string;
  wabaId: string;
  phoneNumberId: string;
  displayPhone: string;
  businessName: string;
  businessId?: string;
  cloudRegistered: boolean;
  verifyStatus: string;
  statusDetails: MetaAccountStatusDetails;
}

const NUMERIC_ID_RE = /^\d{5,30}$/;

function cleanEnv(val: string | undefined): string {
  return (val || '').trim().replace(/^["']|["']$/g, '').trim();
}

export function getMetaEnvConfig(): MetaEnvConfig {
  const rawVersion = cleanEnv(process.env.GRAPH_API_VERSION) || 'v21.0';
  const graphApiVersion = /^v\d+\.\d+$/.test(rawVersion) ? rawVersion : 'v21.0';

  return {
    appId:
      cleanEnv(process.env.META_APP_ID) ||
      cleanEnv(process.env.VITE_META_APP_ID) ||
      cleanEnv(process.env.FACEBOOK_APP_ID),
    appSecret: cleanEnv(process.env.META_APP_SECRET),
    configId:
      cleanEnv(process.env.META_CONFIG_ID) ||
      cleanEnv(process.env.META_EMBEDDED_SIGNUP_CONFIG_ID) ||
      cleanEnv(process.env.META_EMBEDDED_CONFIG_ID) ||
      cleanEnv(process.env.META_SIGNUP_CONFIG_ID) ||
      cleanEnv(process.env.WHATSAPP_CONFIG_ID) ||
      cleanEnv(process.env.VITE_META_CONFIG_ID) ||
      cleanEnv(process.env.META_LOGIN_CONFIG_ID) ||
      cleanEnv(process.env.FACEBOOK_CONFIG_ID) ||
      cleanEnv(process.env.FB_CONFIG_ID),
    graphApiVersion,
  };
}

export function deriveVerifyStatus(params: {
  phoneStatus?: string;
  nameStatus?: string;
  accountReviewStatus?: string;
  cloudRegistered?: boolean;
}): MetaAccountStatusDetails['derivedStatus'] {
  const phoneStatus = (params.phoneStatus || '').toUpperCase();
  const nameStatus = (params.nameStatus || '').toUpperCase();
  const accountReview = (params.accountReviewStatus || '').toUpperCase();

  if (accountReview === 'REJECTED' || phoneStatus === 'BANNED') {
    return 'rejected';
  }
  if (phoneStatus === 'FLAGGED' || phoneStatus === 'RESTRICTED') {
    return 'restricted';
  }
  if (nameStatus === 'DECLINED' || nameStatus === 'REJECTED') {
    return 'rejected';
  }
  if (
    accountReview === 'PENDING' ||
    accountReview === 'DEFERRED' ||
    nameStatus === 'PENDING_REVIEW' ||
    nameStatus === 'PENDING'
  ) {
    return 'pending_review';
  }
  if (phoneStatus === 'CONNECTED' || params.cloudRegistered) {
    return 'connected';
  }
  return 'pending';
}

/**
 * Step 4.1: Exchange the short-lived authorization `code` returned by FB.login()
 * for a Meta Business System / User Access Token.
 */
async function exchangeCodeForAccessToken(
  code: string,
  cfg: MetaEnvConfig
): Promise<string> {
  const tokenUrl = new URL(
    `https://graph.facebook.com/${cfg.graphApiVersion}/oauth/access_token`
  );
  tokenUrl.searchParams.set('client_id', cfg.appId);
  tokenUrl.searchParams.set('client_secret', cfg.appSecret);
  tokenUrl.searchParams.set('code', code.trim());

  const res = await fetch(tokenUrl.toString());
  const json = (await res.json()) as {
    access_token?: string;
    error?: { message?: string; error_user_msg?: string };
  };

  if (!res.ok || !json.access_token) {
    throw new Error(
      json.error?.error_user_msg ||
        json.error?.message ||
        'Meta rejected the authorization code during token exchange.'
    );
  }

  return json.access_token;
}

/**
 * Query live WABA + Phone Number verification, display-name, and quality statuses from Meta Graph API.
 */
export async function fetchLiveMetaAccountStatus(params: {
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  cfg?: MetaEnvConfig;
}): Promise<MetaAccountStatusDetails> {
  const cfg = params.cfg || getMetaEnvConfig();
  if (!NUMERIC_ID_RE.test(params.wabaId) || !NUMERIC_ID_RE.test(params.phoneNumberId)) {
    throw new Error('Invalid WhatsApp numeric IDs');
  }

  const [phoneRes, wabaRes] = await Promise.all([
    fetch(
      `https://graph.facebook.com/${cfg.graphApiVersion}/${params.phoneNumberId}?fields=display_phone_number,verified_name,status,code_verification_status,name_status,quality_rating`,
      { headers: { Authorization: `Bearer ${params.accessToken}` } }
    ),
    fetch(
      `https://graph.facebook.com/${cfg.graphApiVersion}/${params.wabaId}?fields=account_review_status,name`,
      { headers: { Authorization: `Bearer ${params.accessToken}` } }
    ),
  ]);

  const phoneJson = (await phoneRes.json().catch(() => ({}))) as {
    display_phone_number?: string;
    verified_name?: string;
    status?: string;
    code_verification_status?: string;
    name_status?: string;
    quality_rating?: string;
  };
  const wabaJson = (await wabaRes.json().catch(() => ({}))) as {
    account_review_status?: string;
    name?: string;
  };

  const phoneStatus = phoneJson.status || 'PENDING';
  const nameStatus = phoneJson.name_status || 'PENDING_REVIEW';
  const codeVerificationStatus = phoneJson.code_verification_status || 'NOT_VERIFIED';
  const accountReviewStatus = wabaJson.account_review_status || 'PENDING';
  const qualityRating = phoneJson.quality_rating || 'UNKNOWN';

  return {
    derivedStatus: deriveVerifyStatus({
      phoneStatus,
      nameStatus,
      accountReviewStatus,
    }),
    phoneStatus,
    nameStatus,
    codeVerificationStatus,
    accountReviewStatus,
    qualityRating,
    displayPhone: phoneJson.display_phone_number || '',
    businessName: phoneJson.verified_name || wabaJson.name || '',
  };
}

/**
 * Step 4.2: Resolve the user's newly created/selected WABA ID and Phone Number ID.
 */
async function resolveWabaAndPhoneDetails(
  accessToken: string,
  input: EmbeddedSignupInput,
  cfg: MetaEnvConfig
): Promise<{
  wabaId: string;
  phoneNumberId: string;
  displayPhone: string;
  businessName: string;
  numberStatus: string;
  nameStatus: string;
  codeVerificationStatus: string;
  qualityRating: string;
}> {
  let wabaId =
    input.wabaId && NUMERIC_ID_RE.test(input.wabaId.trim()) ? input.wabaId.trim() : '';
  let phoneNumberId =
    input.phoneNumberId && NUMERIC_ID_RE.test(input.phoneNumberId.trim())
      ? input.phoneNumberId.trim()
      : '';

  if (!wabaId) {
    const dbgUrl = new URL(
      `https://graph.facebook.com/${cfg.graphApiVersion}/debug_token`
    );
    dbgUrl.searchParams.set('input_token', accessToken);
    dbgUrl.searchParams.set('access_token', `${cfg.appId}|${cfg.appSecret}`);

    const dbgRes = await fetch(dbgUrl.toString());
    const dbgJson = (await dbgRes.json()) as {
      data?: {
        granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
      };
    };

    const wabaScope = dbgJson.data?.granular_scopes?.find(
      (s) =>
        (s.scope === 'whatsapp_business_management' ||
          s.scope === 'whatsapp_business_messaging') &&
        Array.isArray(s.target_ids) &&
        s.target_ids.length > 0
    );

    const candidateWaba = wabaScope?.target_ids?.[0] || '';
    if (NUMERIC_ID_RE.test(candidateWaba)) {
      wabaId = candidateWaba;
    }
  }

  if (!wabaId) {
    throw new Error(
      'No WhatsApp Business Account (WABA) was created or shared during Meta signup.'
    );
  }

  let displayPhone = '';
  let businessName = '';
  let numberStatus = '';
  let nameStatus = '';
  let codeVerificationStatus = '';
  let qualityRating = '';

  if (!phoneNumberId) {
    const phonesRes = await fetch(
      `https://graph.facebook.com/${cfg.graphApiVersion}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,status,code_verification_status,name_status,quality_rating`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const phonesJson = (await phonesRes.json()) as {
      data?: Array<{
        id: string;
        display_phone_number?: string;
        verified_name?: string;
        status?: string;
        code_verification_status?: string;
        name_status?: string;
        quality_rating?: string;
      }>;
    };

    const first = phonesJson.data?.[0];
    if (first?.id && NUMERIC_ID_RE.test(first.id)) {
      phoneNumberId = first.id;
      displayPhone = first.display_phone_number || '';
      businessName = first.verified_name || '';
      numberStatus = first.status || '';
      nameStatus = first.name_status || '';
      codeVerificationStatus = first.code_verification_status || '';
      qualityRating = first.quality_rating || '';
    }
  } else {
    const phoneRes = await fetch(
      `https://graph.facebook.com/${cfg.graphApiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name,status,code_verification_status,name_status,quality_rating`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const phoneJson = (await phoneRes.json()) as {
      display_phone_number?: string;
      verified_name?: string;
      status?: string;
      code_verification_status?: string;
      name_status?: string;
      quality_rating?: string;
    };
    displayPhone = phoneJson.display_phone_number || '';
    businessName = phoneJson.verified_name || '';
    numberStatus = phoneJson.status || '';
    nameStatus = phoneJson.name_status || '';
    codeVerificationStatus = phoneJson.code_verification_status || '';
    qualityRating = phoneJson.quality_rating || '';
  }

  if (!phoneNumberId) {
    throw new Error(
      'No verified WhatsApp phone number was found in the selected WhatsApp Business Account.'
    );
  }

  return {
    wabaId,
    phoneNumberId,
    displayPhone,
    businessName,
    numberStatus,
    nameStatus,
    codeVerificationStatus,
    qualityRating,
  };
}

/**
 * Step 4.3: Subscribe our Meta App to the customer's WABA webhooks so inbound
 * messages, delivery statuses, and account/display-name review updates arrive automatically.
 */
async function subscribeAppToWaba(
  wabaId: string,
  accessToken: string,
  cfg: MetaEnvConfig
): Promise<void> {
  const subRes = await fetch(
    `https://graph.facebook.com/${cfg.graphApiVersion}/${wabaId}/subscribed_apps`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!subRes.ok) {
    const errText = await subRes.text().catch(() => '');
    console.warn(`[Meta Embedded Signup] WABA webhook subscription warning (${wabaId}): ${errText}`);
  }
}

/**
 * Step 4.4: Register the verified phone number on WhatsApp Cloud API if not already CONNECTED.
 */
async function registerPhoneOnCloudApiIfNeeded(
  phoneNumberId: string,
  currentStatus: string,
  accessToken: string,
  pin: string | undefined,
  cfg: MetaEnvConfig
): Promise<boolean> {
  if (currentStatus.toUpperCase() === 'CONNECTED') {
    return true;
  }

  const cleanPin =
    pin && /^\d{6}$/.test(pin.trim())
      ? pin.trim()
      : String(Math.floor(100000 + Math.random() * 900000));

  try {
    const regRes = await fetch(
      `https://graph.facebook.com/${cfg.graphApiVersion}/${phoneNumberId}/register`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          pin: cleanPin,
        }),
      }
    );
    return regRes.ok;
  } catch {
    return false;
  }
}

/**
 * Orchestrates the complete Step 4 Meta Embedded Signup backend setup and fetches real verification state.
 */
export async function completeMetaEmbeddedSignup(
  input: EmbeddedSignupInput
): Promise<EmbeddedSignupResult> {
  const cfg = getMetaEnvConfig();
  if (!cfg.appId || !cfg.appSecret) {
    throw new Error(
      'Meta App credentials (META_APP_ID and META_APP_SECRET) are not configured on the server.'
    );
  }

  const accessToken = await exchangeCodeForAccessToken(input.code, cfg);
  const resolved = await resolveWabaAndPhoneDetails(accessToken, input, cfg);

  await subscribeAppToWaba(resolved.wabaId, accessToken, cfg);
  const cloudRegistered = await registerPhoneOnCloudApiIfNeeded(
    resolved.phoneNumberId,
    resolved.numberStatus,
    accessToken,
    input.pin,
    cfg
  );

  // Re-fetch live status after Cloud API registration & WABA review lookup
  const statusDetails = await fetchLiveMetaAccountStatus({
    wabaId: resolved.wabaId,
    phoneNumberId: resolved.phoneNumberId,
    accessToken,
    cfg,
  }).catch<MetaAccountStatusDetails>(() => ({
    derivedStatus: deriveVerifyStatus({
      phoneStatus: resolved.numberStatus,
      nameStatus: resolved.nameStatus,
      cloudRegistered,
    }),
    phoneStatus: cloudRegistered ? 'CONNECTED' : resolved.numberStatus || 'PENDING',
    nameStatus: resolved.nameStatus || 'PENDING_REVIEW',
    codeVerificationStatus: resolved.codeVerificationStatus || 'VERIFIED',
    accountReviewStatus: 'PENDING',
    qualityRating: resolved.qualityRating || 'UNKNOWN',
    displayPhone: resolved.displayPhone,
    businessName: resolved.businessName,
  }));

  return {
    accessToken,
    wabaId: resolved.wabaId,
    phoneNumberId: resolved.phoneNumberId,
    displayPhone: statusDetails.displayPhone || resolved.displayPhone,
    businessName: statusDetails.businessName || resolved.businessName,
    businessId:
      input.businessId && NUMERIC_ID_RE.test(input.businessId.trim())
        ? input.businessId.trim()
        : undefined,
    cloudRegistered,
    verifyStatus: statusDetails.derivedStatus,
    statusDetails,
  };
}
