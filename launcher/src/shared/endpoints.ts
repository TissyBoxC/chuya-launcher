/**
 * Managed endpoints for the current server deployment.
 *
 * These are deliberately kept in one place so moving from the IP-derived
 * sslip.io host to a real domain later is a single, auditable change.
 */
export const CHUYA_SKIN_SITE_URL = 'https://chuya.103-79-184-61.sslip.io'
export const CHUYA_YGGDRASIL_URL = `${CHUYA_SKIN_SITE_URL}/api/yggdrasil`
export const CHUYA_OAUTH_ISSUER_URL = 'https://auth.chuya.103-79-184-61.sslip.io'
export const CHUYA_OAUTH_CLIENT_ID = '1'
export const CHUYA_BACKEND_URL = 'https://launcher.103-79-184-61.sslip.io'
export const CHUYA_SERVER_HOST = '103.79.184.61'
export const CHUYA_SERVER_PORT = 25565

export const CHUYA_REGISTRATION_URL = `${CHUYA_SKIN_SITE_URL}/auth/register`
export const CHUYA_FORGOT_PASSWORD_URL = `${CHUYA_SKIN_SITE_URL}/auth/forgot`
export const CHUYA_AVATAR_URL_TEMPLATE = `${CHUYA_SKIN_SITE_URL}/avatar/{username}`
