// Technopac CRM — Exotel Cloud Telephony Provider Adapter
// Official Exotel Voice v1 "Connect Two Numbers" REST API Implementation
// Docs: https://developer.exotel.com

const telephonyConfig = require('../../../config/telephony');

/**
 * Initiates an outbound Connect Two Numbers call via Exotel REST API.
 * Bridges salesperson mobile (From) to customer mobile (To) with Exotel ExoPhone as CallerId.
 *
 * @param {Object} params
 * @param {string} params.from - Salesperson mobile number (E.164 format e.g. +919845012345)
 * @param {string} params.to - Customer mobile number (E.164 format e.g. +919876543210)
 * @param {string} [params.callerId] - Virtual ExoPhone number displayed to both parties
 * @param {string} [params.customField] - Internal CRM call ID or metadata passed for correlation
 * @param {number} [params.timeLimit] - Max duration of call in seconds (optional)
 * @param {string} [params.statusCallback] - Webhook URL for call events (optional)
 * @param {boolean} [params.record] - Whether to record call (default: true)
 * @param {Object} [options] - Optional overrides for dependency injection / testing
 * @param {Function} [options.fetch] - Custom fetch function for mocked testing
 * @param {Object} [options.config] - Custom config override for testing
 * @returns {Promise<{ success: boolean, providerCallId?: string, status?: string, code?: string, message?: string, raw?: Object }>}
 */
async function initiateCall(params, options = {}) {
  const config = options.config || telephonyConfig;
  const fetchFn = options.fetch || globalThis.fetch;

  // 1. Ensure provider credentials are fully available
  const accountSid = config.accountSid;
  const apiKey = config.apiKey;
  const apiToken = config.apiToken;
  const subdomain = config.subdomain || 'api.exotel.com';
  const virtualNumber = params.callerId || config.virtualNumber;

  if (!accountSid || !apiKey || !apiToken || !virtualNumber) {
    return {
      success: false,
      code: 'EXOTEL_CONFIG_MISSING',
      message: 'Exotel credentials or virtual number are not configured.',
    };
  }

  // 2. Validate phone number parameters
  if (!params.from || !params.to) {
    return {
      success: false,
      code: 'MISSING_CALL_PARTIES',
      message: 'Both agent mobile number and customer phone number are required.',
    };
  }

  // 3. Construct Exotel API URL
  // Exotel Connect Two Numbers endpoint: POST https://<subdomain>/v1/Accounts/<account_sid>/Calls/connect.json
  const endpointUrl = `https://${subdomain}/v1/Accounts/${encodeURIComponent(accountSid)}/Calls/connect.json`;

  // 4. Construct URL-encoded request body
  const bodyParams = new URLSearchParams();
  bodyParams.append('From', params.from);
  bodyParams.append('To', params.to);
  bodyParams.append('CallerId', virtualNumber);
  bodyParams.append('CallType', 'trans'); // Transactional B2B call

  if (params.record !== false && config.recordings?.enabled !== false) {
    bodyParams.append('Record', 'true');
  }

  if (params.timeLimit) {
    bodyParams.append('TimeLimit', String(params.timeLimit));
  }

  if (params.customField) {
    bodyParams.append('CustomField', String(params.customField));
  }

  if (params.statusCallback) {
    bodyParams.append('StatusCallback', params.statusCallback);
    bodyParams.append('StatusCallbackEvents[0]', 'terminal');
  }

  // 5. Construct Basic Authorization header
  const authHeader = 'Basic ' + Buffer.from(`${apiKey}:${apiToken}`).toString('base64');

  // 6. Execute HTTP request with timeout protection
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000); // 12-second timeout

  try {
    const response = await fetchFn(endpointUrl, {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: bodyParams.toString(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    let data;
    const contentType = response.headers?.get ? response.headers.get('content-type') : '';
    try {
      data = await response.json();
    } catch (_) {
      data = { rawText: 'Non-JSON response from Exotel' };
    }

    // 7. Handle Success response (HTTP 200 / 201)
    if (response.ok && data?.Call) {
      const callData = data.Call;
      const providerCallId = callData.Sid;

      if (!providerCallId) {
        return {
          success: false,
          code: 'EXOTEL_INVALID_RESPONSE',
          message: 'Exotel accepted request but did not return a Call SID.',
        };
      }

      return {
        success: true,
        providerCallId,
        status: 'initiated', // Initial status is initiated; never assume answered/completed
        message: 'Call request accepted by Exotel. Your mobile phone will ring shortly.',
        raw: {
          Sid: callData.Sid,
          Status: callData.Status,
          DateCreated: callData.DateCreated,
          Direction: callData.Direction,
          PhoneNumberSid: callData.PhoneNumberSid,
        },
      };
    }

    // 8. Handle HTTP errors from Exotel API
    const httpStatus = response.status;
    const exotelErrorMsg = data?.RestException?.Message || data?.message || '';

    if (httpStatus === 401) {
      return {
        success: false,
        code: 'EXOTEL_AUTH_FAILED',
        message: 'Exotel authentication failed. Please verify API credentials.',
      };
    }

    if (httpStatus === 403) {
      // Typically insufficient balance, account suspended, or DND restriction
      return {
        success: false,
        code: 'EXOTEL_FORBIDDEN',
        message: exotelErrorMsg || 'Exotel rejected the call (check account credits or DND restrictions).',
      };
    }

    if (httpStatus === 400) {
      return {
        success: false,
        code: 'EXOTEL_BAD_REQUEST',
        message: exotelErrorMsg || 'Exotel rejected phone numbers or call parameters.',
      };
    }

    if (httpStatus === 429) {
      return {
        success: false,
        code: 'EXOTEL_RATE_LIMITED',
        message: 'Exotel call rate limit reached. Please wait a moment before trying again.',
      };
    }

    return {
      success: false,
      code: 'EXOTEL_API_ERROR',
      message: exotelErrorMsg || `Exotel API error (HTTP ${httpStatus}). Please use manual call logging.`,
    };

  } catch (err) {
    clearTimeout(timeoutId);

    if (err.name === 'AbortError' || err.code === 'ETIMEDOUT') {
      return {
        success: false,
        code: 'EXOTEL_TIMEOUT',
        message: 'Request to Exotel timed out. Please check network connectivity.',
      };
    }

    return {
      success: false,
      code: 'EXOTEL_NETWORK_ERROR',
      message: 'Network error connecting to Exotel cloud telephony service.',
    };
  }
}

module.exports = {
  initiateCall,
};

