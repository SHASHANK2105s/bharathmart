// Technopac CRM — Central Provider-Agnostic Telephony Configuration
// Keeps secrets strictly out of source code and defaults to unconfigured state.

const fs = require('fs');
const path = require('path');

// Safe local .env loading if present in project root (Node 20+)
const envPath = path.resolve(__dirname, '../.env');
if (
  (process.env.NODE_ENV !== 'production' || process.env.LOAD_DOTENV_IN_PROD === 'true') &&
  fs.existsSync(envPath) &&
  typeof process.loadEnvFile === 'function'
) {
  try {
    process.loadEnvFile(envPath);
  } catch (_) {}
}

module.exports = {
  // Telephony execution mode: 'simulation' (local testing at ₹0) or 'live' (commercial carrier) or 'unconfigured'
  mode: process.env.TELEPHONY_MODE || (process.env.TELEPHONY_PROVIDER === 'self_hosted' ? 'simulation' : 'unconfigured'),

  // Master toggle: active if explicitly enabled or running in local simulation / self-hosted mode
  isEnabled: process.env.TELEPHONY_ENABLED === 'true' || process.env.TELEPHONY_MODE === 'simulation' || process.env.TELEPHONY_PROVIDER === 'self_hosted',

  // Telephony engine / provider candidate: 'self_hosted' | 'simulation' | 'exotel' | 'myoperator' | 'knowlarity' | 'custom' | 'unconfigured'
  provider: process.env.TELEPHONY_PROVIDER || (process.env.TELEPHONY_MODE === 'simulation' ? 'self_hosted' : 'unconfigured'),

  // Central Department Virtual Business Numbers (DIDs)
  salesNumber: process.env.TELEPHONY_SALES_NUMBER || process.env.TELEPHONY_VIRTUAL_NUMBER || '+918012345001',
  serviceNumber: process.env.TELEPHONY_SERVICE_NUMBER || '+918012345002',

  // Backward-compatibility alias for virtualNumber (defaults to Sales number)
  get virtualNumber() {
    return this.salesNumber;
  },

  // Configurable fallback staff user ID when no department agent answers (default: User 1 / Admin)
  fallbackAgentId: parseInt(process.env.TELEPHONY_FALLBACK_AGENT_ID, 10) || 1,

  // Commercial Provider credentials (populated via environment variables upon vendor agreement)
  accountSid: process.env.TELEPHONY_ACCOUNT_SID || '',
  apiKey: process.env.TELEPHONY_API_KEY || '',
  apiToken: process.env.TELEPHONY_API_TOKEN || '',
  subdomain: process.env.TELEPHONY_SUBDOMAIN || 'api.exotel.com',

  // Webhook authentication secret / signing token
  webhookSecret: process.env.TELEPHONY_WEBHOOK_SECRET || '',

  // Public address of POST /api/telephony/webhook (e.g. https://crm.technopac.in/api/telephony/webhook). Sent with
  // every outbound call so the provider reports ringing / answered / ended, which closes the dialer and opens the Log
  // call card. Must be reachable from the internet (not localhost). Empty: the provider is not told where to report.
  statusCallbackUrl: process.env.TELEPHONY_STATUS_CALLBACK_URL || '',

  // Feature toggles
  recordings: {
    enabled: process.env.TELEPHONY_RECORDING_ENABLED !== 'false',
    autoDownload: process.env.TELEPHONY_RECORDING_AUTO_DOWNLOAD === 'true',
  },

  // Helper to determine if telephony engine is ready for calls
  isConfigured() {
    if (!this.isEnabled) return false;
    if (this.provider === 'self_hosted' || this.mode === 'simulation') {
      return Boolean(this.salesNumber && this.serviceNumber);
    }
    if (this.provider === 'exotel') {
      return Boolean(this.accountSid && this.apiKey && this.apiToken && (this.virtualNumber || this.salesNumber));
    }
    return false;
  },

  // Resolves business caller ID based on department
  getDepartmentNumber(department) {
    if (String(department).toLowerCase() === 'service') {
      return this.serviceNumber;
    }
    return this.salesNumber;
  },

  // Resolves department based on the incoming business number dialed
  getDepartmentByNumber(incomingNumber) {
    if (!incomingNumber) return 'sales';
    const cleanedIncoming = incomingNumber.replace(/[^\d+]/g, '');
    const cleanedService = (this.serviceNumber || '').replace(/[^\d+]/g, '');
    if (cleanedService && cleanedIncoming.endsWith(cleanedService.slice(-10))) {
      return 'service';
    }
    return 'sales';
  },
};


