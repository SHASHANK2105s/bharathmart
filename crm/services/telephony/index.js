// Technopac CRM — Provider-Independent Cloud Telephony Service
// Clean abstraction layer prepared for local self-hosted engine or commercial cloud providers.
// Supports multi-department lines (Sales & Service), staff routing, fallback, and call logging.

const db = require('../../db');
const telephonyConfig = require('../../config/telephony');
const { recordLeadActivity } = require('../lead-activity');

// Normalizes and validates Indian & international phone numbers
function normalizePhoneNumber(rawPhone) {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  let cleaned = rawPhone.trim().replace(/[^\d+]/g, '');
  if (!cleaned) return null;

  // Handle standard 10-digit Indian numbers
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  // Handle 11-digit starting with 0
  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  // Handle +91 format
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  // General E.164 format check (7 to 15 digits)
  if (/^\+?[1-9]\d{6,14}$/.test(cleaned)) {
    return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  }

  return null;
}

/**
 * Initiates an outbound Click-to-Call connection.
 * Dispatches via self-hosted simulation adapter (at ₹0 cost) or commercial provider if configured.
 * 
 * @param {Object} params
 * @param {string} [params.leadId] - Lead ID (e.g. ENQ-0001)
 * @param {string} [params.customerId] - Customer ID
 * @param {string} params.recipientNumber - Customer phone number
 * @param {number} params.salespersonId - Staff user ID
 * @param {string} [params.department] - 'sales' | 'service' (defaults to 'sales')
 * @param {Object} [options]
 */
/** Public status-callback address for the provider, with the webhook secret as ?token= when one is set; '' when not configured. */
function statusCallbackFor(config) {
  const base = String(config.statusCallbackUrl || '').trim();
  if (!/^https?:\/\//i.test(base)) return '';
  if (!config.webhookSecret) return base;
  return `${base}${base.includes('?') ? '&' : '?'}token=${encodeURIComponent(config.webhookSecret)}`;
}

async function initiateClickToCall({ leadId, customerId, recipientNumber, salespersonId, department = 'sales' }, options = {}) {
  const config = options.config || telephonyConfig;
  const isSimulation = config.provider === 'self_hosted' || config.mode === 'simulation';

  // 1. Fetch staff telephony profile
  const salesperson = db.prepare(`
    SELECT id, name, email, role, tier, telephony_enabled, business_mobile_number, telephony_provider, caller_id_override, availability_status
    FROM users WHERE id = ?
  `).get(salespersonId);

  if (!salesperson) {
    return {
      success: false,
      code: 'SALESPERSON_NOT_FOUND',
      message: 'Staff record not found.',
    };
  }

  if (!salesperson.telephony_enabled) {
    return {
      success: false,
      code: 'TELEPHONY_DISABLED_FOR_USER',
      message: 'Cloud telephony is not enabled for your account. Please use the manual Phone Call Panel.',
    };
  }

  // Determine agent's registered phone number
  let agentMobile = normalizePhoneNumber(salesperson.business_mobile_number);
  if (!agentMobile) {
    if (isSimulation) {
      agentMobile = '+919876543210'; // Safe mock default for local simulation
    } else {
      return {
        success: false,
        code: 'INVALID_AGENT_NUMBER',
        message: 'Your registered business mobile number is missing or invalid. Please contact the administrator.',
      };
    }
  }

  // 2. Validate recipient number
  const targetNumber = normalizePhoneNumber(recipientNumber);
  if (!targetNumber) {
    return {
      success: false,
      code: 'INVALID_RECIPIENT_NUMBER',
      message: 'Invalid recipient phone number. Please verify the phone number format.',
    };
  }

  // 3. Verify lead if provided
  if (leadId) {
    const lead = db.prepare('SELECT id FROM leads WHERE id = ?').get(leadId);
    if (!lead) {
      return {
        success: false,
        code: 'LEAD_NOT_FOUND',
        message: 'Lead record not found.',
      };
    }
  }

  // 4. Verify telephony engine readiness
  if (!config.isConfigured()) {
    return {
      success: false,
      code: 'TELEPHONY_NOT_CONFIGURED',
      message: 'Telephony engine is not yet configured. Please verify environment settings.',
    };
  }

  // 5. Determine department caller ID
  const cleanDept = String(department).toLowerCase() === 'service' ? 'service' : 'sales';
  const callerId = salesperson.caller_id_override || (typeof config.getDepartmentNumber === 'function' ? config.getDepartmentNumber(cleanDept) : (config.salesNumber || config.virtualNumber || '+918012345001'));
  const callId = db.nextSequentialId ? db.nextSequentialId('telephony_calls', 'CALL-') : `CALL-${Date.now()}`;
  const now = Date.now();

  // 6. Provider selection and dispatch
  if (isSimulation) {
    const selfHostedAdapter = require('./adapters/self-hosted');
    const callResult = await selfHostedAdapter.initiateCall({
      from: agentMobile,
      to: targetNumber,
      callerId,
      department: cleanDept,
      customField: callId,
      record: config.recordings?.enabled !== false,
    });

    db.prepare(`
      INSERT INTO telephony_calls (
        id, lead_id, customer_id, salesperson_id, department, direction, provider, provider_call_id,
        caller_number, recipient_number, business_number, status, started_at, duration_seconds,
        recording_url, recording_status, metadata, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'outbound', 'self_hosted', ?, ?, ?, ?, 'initiated', ?, 0, ?, ?, ?, ?, ?)
    `).run(
      callId,
      leadId || null,
      customerId || null,
      salespersonId,
      cleanDept,
      callResult.providerCallId,
      agentMobile,
      targetNumber,
      callerId,
      now,
      callResult.raw?.recordingUrl || null,
      callResult.raw?.recordingUrl ? 'available' : 'none',
      JSON.stringify(callResult.raw || {}),
      now,
      now
    );

    return {
      success: true,
      callId,
      providerCallId: callResult.providerCallId,
      status: 'initiated',
      department: cleanDept,
      mode: 'simulation',
      message: `Simulated ${cleanDept.toUpperCase()} call initiated (₹0 cost). Dialing: ${targetNumber} via ${callerId}`,
    };
  }

  if (config.provider === 'exotel') {
    const exotelAdapter = require('./adapters/exotel');
    const callResult = await exotelAdapter.initiateCall({
      from: agentMobile,
      to: targetNumber,
      callerId,
      customField: callId,
      record: config.recordings?.enabled !== false,
      // Where Exotel reports the end of the call (30 Oct 2026). The webhook checks ?token= against the webhook secret.
      statusCallback: statusCallbackFor(config),
    }, options);

    if (!callResult.success) {
      return {
        success: false,
        code: callResult.code,
        message: callResult.message,
      };
    }

    db.prepare(`
      INSERT INTO telephony_calls (
        id, lead_id, customer_id, salesperson_id, department, direction, provider, provider_call_id,
        caller_number, recipient_number, business_number, status, started_at, duration_seconds,
        recording_status, metadata, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'outbound', 'exotel', ?, ?, ?, ?, 'initiated', ?, 0, 'none', ?, ?, ?)
    `).run(
      callId,
      leadId || null,
      customerId || null,
      salespersonId,
      cleanDept,
      callResult.providerCallId,
      agentMobile,
      targetNumber,
      callerId,
      now,
      JSON.stringify(callResult.raw || {}),
      now,
      now
    );

    return {
      success: true,
      callId,
      providerCallId: callResult.providerCallId,
      status: 'initiated',
      department: cleanDept,
      mode: 'live',
      message: 'Call request accepted by Exotel. Your mobile phone will ring shortly.',
    };
  }

  return {
    success: false,
    code: 'UNSUPPORTED_PROVIDER',
    message: `Telephony provider '${config.provider}' is not supported.`,
  };
}

/**
 * Routes an incoming call to the appropriate department staff group with fallback.
 * 
 * @param {Object} params
 * @param {string} params.callerNumber - Phone number of customer calling in
 * @param {string} [params.dialedNumber] - Virtual business number dialed
 * @param {string} [params.department] - Explicit department or auto-detected from dialedNumber
 * @param {string} [params.simulateOutcome] - 'completed' | 'missed' | 'busy' | 'failed'
 * @param {number} [params.durationSeconds] - Duration if answered (default: 45)
 */
async function routeInboundCall({
  callerNumber,
  dialedNumber,
  department,
  simulateOutcome = 'completed',
  durationSeconds = 45,
}) {
  const normCaller = normalizePhoneNumber(callerNumber) || callerNumber || 'Unknown';
  const resolvedDept = department || telephonyConfig.getDepartmentByNumber(dialedNumber);
  const cleanDept = String(resolvedDept).toLowerCase() === 'service' ? 'service' : 'sales';
  const businessNumber = dialedNumber || telephonyConfig.getDepartmentNumber(cleanDept);

  // 1. Match caller to existing Lead if available
  let matchedLead = null;
  let matchedLeadId = null;
  const digitsOnly = normCaller.replace(/\D/g, '');
  if (digitsOnly.length >= 7) {
    matchedLead = db.prepare("SELECT * FROM leads WHERE phone LIKE ? OR phone = ? ORDER BY created_at DESC LIMIT 1")
      .get(`%${digitsOnly.slice(-10)}%`, normCaller);
    if (matchedLead) matchedLeadId = matchedLead.id;
  }

  // 2. Determine agent routing (Strict Active-Only Enforcement)
  let assignedUser = null;
  let isFallback = false;
  let routingNote = '';

  // Priority A: If existing customer, route to assigned Sales Engineer IF Active
  if (cleanDept === 'sales' && matchedLead && matchedLead.owner_id) {
    const owner = db.prepare("SELECT id, name, email, tier, state, branch, availability_status, business_mobile_number FROM users WHERE id = ? AND is_active = 1").get(matchedLead.owner_id);
    if (owner && owner.availability_status === 'Active') {
      assignedUser = owner;
      routingNote = `Direct Account Route: Lead ${matchedLead.id} caller connected to assigned Sales Engineer ${owner.name} (Active).`;
    } else if (owner) {
      routingNote = `Assigned Sales Engineer ${owner.name} is currently ${owner.availability_status || 'Unavailable'} (${owner.break_type || ''}). Bypassing to active regional backup.`;
    }
  }

  // Priority B: Active frontline team member in caller's state/territory (Sales Engineers first, then Branch Head)
  const targetState = matchedLead ? matchedLead.state : null;
  if (!assignedUser && targetState && cleanDept === 'sales') {
    let stateCandidates = db.prepare(`
      SELECT id, name, email, tier, state, branch, availability_status, business_mobile_number
      FROM users
      WHERE is_active = 1 
        AND state = ?
        AND tier = 'sales_engineer'
        AND availability_status = 'Active'
      ORDER BY last_assigned_at ASC, id ASC
    `).all(targetState);

    if (stateCandidates.length === 0) {
      stateCandidates = db.prepare(`
        SELECT id, name, email, tier, state, branch, availability_status, business_mobile_number
        FROM users
        WHERE is_active = 1 
          AND state = ?
          AND tier IN ('branch_head', 'sales_manager')
          AND availability_status = 'Active'
        ORDER BY last_assigned_at ASC, id ASC
      `).all(targetState);
    }

    if (stateCandidates.length > 0) {
      assignedUser = stateCandidates[0];
      routingNote += ` Routed to active ${targetState} team member ${assignedUser.name} (${assignedUser.tier}).`;
    }
  }

  // Priority C: Any on-duty Active frontline specialist across regions
  if (!assignedUser) {
    let candidateUsers = (cleanDept === 'service')
      ? db.prepare(`
          SELECT id, name, email, tier, availability_status, business_mobile_number
          FROM users
          WHERE is_active = 1 AND tier = 'service_engineer' AND availability_status = 'Active'
          ORDER BY last_assigned_at ASC, id ASC
        `).all()
      : db.prepare(`
          SELECT id, name, email, tier, availability_status, business_mobile_number
          FROM users
          WHERE is_active = 1 AND tier = 'sales_engineer' AND availability_status = 'Active'
          ORDER BY last_assigned_at ASC, id ASC
        `).all();

    if (candidateUsers.length === 0 && cleanDept === 'sales') {
      candidateUsers = db.prepare(`
        SELECT id, name, email, tier, availability_status, business_mobile_number
        FROM users
        WHERE is_active = 1 AND tier IN ('branch_head', 'sales_manager') AND availability_status = 'Active'
        ORDER BY last_assigned_at ASC, id ASC
      `).all();
    }

    if (candidateUsers.length > 0) {
      assignedUser = candidateUsers[0];
      routingNote += ` Routed to on-duty ${cleanDept} specialist ${assignedUser.name} (${assignedUser.tier}).`;
    }
  }

  // Priority D: Fallback to Administrator / Desk if all candidates on break / offline
  if (!assignedUser) {
    isFallback = true;
    const fallbackId = telephonyConfig.fallbackAgentId || 1;
    assignedUser = db.prepare('SELECT id, name, email, tier, availability_status, business_mobile_number FROM users WHERE id = ?').get(fallbackId);
    if (!assignedUser) {
      assignedUser = { id: 1, name: 'Admin Fallback Desk', tier: 'super_admin' };
    }
    routingNote = `[FALLBACK] All ${cleanDept} staff are on break or unavailable. Routed to fallback manager ${assignedUser.name}.`;
  }

  // Update round-robin timestamp for the chosen agent
  if (assignedUser && !isFallback) {
    try {
      db.prepare('UPDATE users SET last_assigned_at = ? WHERE id = ?').run(Date.now(), assignedUser.id);
    } catch (_) {}
  }

  // 3. Determine status & timing
  const statusLower = String(simulateOutcome).toLowerCase();
  const isRinging = statusLower === 'ringing';
  const isAnswered = statusLower === 'completed' || statusLower === 'answered';
  const finalStatus = isRinging ? 'ringing' : (isAnswered ? 'completed' : (statusLower === 'missed' ? 'missed' : (statusLower === 'busy' ? 'busy' : 'failed')));
  const duration = isAnswered ? (Number(durationSeconds) || 45) : 0;
  const sampleRecordingUrl = isAnswered && telephonyConfig.recordings?.enabled
    ? `/uploads/telephony/recordings/simulated_${cleanDept}_call.mp3`
    : null;

  const now = Date.now();
  const callId = db.nextSequentialId ? db.nextSequentialId('telephony_calls', 'CALL-') : `CALL-${now}`;
  const providerCallId = `SIM-IN-${cleanDept.toUpperCase()}-${now}-${Math.floor(1000 + Math.random() * 9000)}`;

  const metadata = {
    mode: 'simulation',
    department: cleanDept,
    isFallback,
    matchedLeadId,
    assignedUserId: assignedUser.id,
    assignedUserName: assignedUser.name,
    routingNote,
    timestamp: new Date().toISOString(),
  };

  db.prepare(`
    INSERT INTO telephony_calls (
      id, lead_id, customer_id, salesperson_id, department, direction, provider, provider_call_id,
      caller_number, recipient_number, business_number, status, started_at, answered_at, ended_at,
      duration_seconds, recording_url, recording_status, notes, metadata, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, 'inbound', 'self_hosted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    callId,
    matchedLeadId,
    assignedUser.id,
    cleanDept,
    providerCallId,
    normCaller,
    assignedUser.business_mobile_number || businessNumber,
    businessNumber,
    finalStatus,
    isRinging ? now : (now - (duration * 1000)),
    isAnswered ? (now - (duration * 1000)) : null,
    isAnswered ? now : null,
    duration,
    sampleRecordingUrl,
    sampleRecordingUrl ? 'available' : 'none',
    routingNote,
    JSON.stringify(metadata),
    now,
    now
  );

  afterCallEnded(callId);
  return {
    success: true,
    callId,
    providerCallId,
    department: cleanDept,
    direction: 'inbound',
    callerNumber: normCaller,
    businessNumber,
    assignedUser: { id: assignedUser.id, name: assignedUser.name, tier: assignedUser.tier },
    isFallback,
    status: finalStatus,
    durationSeconds: duration,
    recordingUrl: sampleRecordingUrl,
    matchedLeadId,
    routingNote,
  };
}

/**
 * Fetches a telephony call record by ID
 */
function getCallById(id) {
  return db.prepare(`
    SELECT c.*, u.name as staff_name, u.tier as staff_tier, l.name as lead_name, l.company as lead_company, sc.complaint as complaint_desc
    FROM telephony_calls c
    LEFT JOIN users u ON u.id = c.salesperson_id
    LEFT JOIN leads l ON l.id = c.lead_id
    LEFT JOIN service_complaints sc ON sc.id = c.service_complaint_id
    WHERE c.id = ?
  `).get(id);
}

/**
 * Fetches all telephony call records associated with a lead
 */
function getCallsByLeadId(leadId) {
  return db.prepare(`
    SELECT c.*, u.name as staff_name
    FROM telephony_calls c
    LEFT JOIN users u ON u.id = c.salesperson_id
    WHERE c.lead_id = ?
    ORDER BY c.created_at DESC
  `).all(leadId);
}

/**
 * Fetches recent telephony call logs across departments with staff and complaint details.
 *
 * `salespersonId` restricts the result to one staff member's own calls. Call records carry
 * customer phone numbers, customer company names, free-text notes and recording URLs, so
 * the route layer uses this to give individual contributors their own history only, while
 * management tiers (who need the cross-department oversight view) pass no filter.
 */
function getRecentCalls(limit = 25, salespersonId = null) {
  const params = [];
  let where = '';
  if (salespersonId != null) {
    where = 'WHERE c.salesperson_id = ?';
    params.push(salespersonId);
  }
  return db.prepare(`
    SELECT 
      c.id, c.lead_id, c.customer_id, c.salesperson_id, c.department, c.direction,
      c.provider, c.provider_call_id, c.caller_number, c.recipient_number, c.business_number,
      c.status, c.started_at, c.duration_seconds, c.recording_url, c.recording_status,
      c.service_complaint_id, c.notes, c.created_at,
      u.name as staff_name, u.tier as staff_tier,
      l.name as lead_name, l.company as lead_company,
      sc.status as complaint_status
    FROM telephony_calls c
    LEFT JOIN users u ON u.id = c.salesperson_id
    LEFT JOIN leads l ON l.id = c.lead_id
    LEFT JOIN service_complaints sc ON sc.id = c.service_complaint_id
    ${where}
    ORDER BY c.created_at DESC
    LIMIT ?
  `).all(...params, limit);
}

/**
 * Links a telephony call record directly to a Service Complaint ticket
 */
function linkServiceComplaint(callId, serviceComplaintId) {
  if (!callId || !serviceComplaintId) return false;
  const result = db.prepare(`
    UPDATE telephony_calls
    SET service_complaint_id = ?, updated_at = ?
    WHERE id = ?
  `).run(serviceComplaintId, Date.now(), callId);
  return result.changes > 0;
}

/**
 * Process incoming provider webhook event idempotently
 */
async function processWebhookEvent({
  providerCallId,
  status,
  durationSeconds,
  recordingUrl,
  callerNumber,
  recipientNumber,
  department,
  serviceComplaintId,
  rawPayload,
}) {
  if (!providerCallId) {
    return { success: false, code: 'MISSING_PROVIDER_CALL_ID', message: 'provider_call_id is required' };
  }

  const now = Date.now();
  const existingCall = db.prepare('SELECT * FROM telephony_calls WHERE provider_call_id = ?').get(providerCallId);

  if (existingCall) {
    let newStatus = existingCall.status;
    if (status && (existingCall.status !== 'completed' || status === 'completed')) {
      newStatus = status.toLowerCase();
    }

    const duration = durationSeconds !== undefined ? Number(durationSeconds) : existingCall.duration_seconds;
    const recUrl = recordingUrl || existingCall.recording_url;
    const recStatus = recUrl ? 'available' : existingCall.recording_status;
    const linkedComplaint = serviceComplaintId || existingCall.service_complaint_id;
    const dept = department || existingCall.department;
    const endedAt = (newStatus === 'completed' || newStatus === 'failed' || newStatus === 'missed' || newStatus === 'no-answer' || newStatus === 'busy' || newStatus === 'canceled')
      ? (existingCall.ended_at || now) 
      : existingCall.ended_at;

    db.prepare(`
      UPDATE telephony_calls
      SET status = ?, duration_seconds = ?, recording_url = ?, recording_status = ?,
          department = ?, service_complaint_id = ?, ended_at = ?, metadata = ?, updated_at = ?
      WHERE id = ?
    `).run(
      newStatus,
      duration,
      recUrl,
      recStatus,
      dept,
      linkedComplaint,
      endedAt,
      JSON.stringify(rawPayload || {}),
      now,
      existingCall.id
    );

    // Stop SLA clock or register customer response if completed and linked to a lead
    if (newStatus === 'completed' && existingCall.lead_id) {
      try {
        recordLeadActivity({
          leadId: existingCall.lead_id,
          eventType: 'customer_responded',
          userId: existingCall.salesperson_id,
          channel: 'Cloud Call',
          notes: `${dept.toUpperCase()} Call completed (${duration}s)${recUrl ? ` | Recording available` : ''}`,
          metadata: { telephony_call_id: existingCall.id, department: dept, duration_seconds: duration, recording_url: recUrl },
          createdAt: now,
        });
      } catch (_) {}
    }

    afterCallEnded(existingCall.id);
    return { success: true, action: 'updated', callId: existingCall.id, status: newStatus };
  }

  // If inbound call not yet registered, insert safely
  const callId = db.nextSequentialId ? db.nextSequentialId('telephony_calls', 'CALL-') : `CALL-${now}`;
  const cleanDept = department ? String(department).toLowerCase() : telephonyConfig.getDepartmentByNumber(recipientNumber);

  let matchedLeadId = null;
  if (callerNumber) {
    const digits = callerNumber.replace(/\D/g, '');
    if (digits.length >= 7) {
      const matched = db.prepare("SELECT id FROM leads WHERE phone LIKE ? OR phone = ? ORDER BY created_at DESC LIMIT 1")
        .get(`%${digits.slice(-10)}%`, callerNumber);
      if (matched) matchedLeadId = matched.id;
    }
  }

  db.prepare(`
    INSERT INTO telephony_calls (
      id, lead_id, customer_id, salesperson_id, department, direction, provider, provider_call_id,
      caller_number, recipient_number, business_number, status, started_at, duration_seconds,
      recording_url, recording_status, service_complaint_id, metadata, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    callId,
    matchedLeadId,
    telephonyConfig.fallbackAgentId || 1,
    cleanDept,
    telephonyConfig.provider,
    providerCallId,
    callerNumber || 'Unknown',
    recipientNumber || telephonyConfig.getDepartmentNumber(cleanDept),
    telephonyConfig.getDepartmentNumber(cleanDept),
    status ? status.toLowerCase() : 'initiated',
    now,
    durationSeconds || 0,
    recordingUrl || null,
    recordingUrl ? 'available' : 'none',
    serviceComplaintId || null,
    JSON.stringify(rawPayload || {}),
    now,
    now
  );

  afterCallEnded(callId);
  return { success: true, action: 'created', callId, status };
}

// Missed inbound calls get a call-back and notifications (8 Nov 2026, services/telephony/missed-calls.js).
function afterCallEnded(callId) {
  try { require('./missed-calls').handleCallEnded(db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(callId)); }
  catch (e) { console.error('[Telephony missed-call follow-up]', e && e.message ? e.message : e); }
}

module.exports = {
  normalizePhoneNumber,
  initiateClickToCall,
  routeInboundCall,
  getCallById,
  getCallsByLeadId,
  getRecentCalls,
  linkServiceComplaint,
  processWebhookEvent,
};
