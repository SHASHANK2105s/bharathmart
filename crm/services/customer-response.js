'use strict';

// Shared Part 2 response choices and defaults; the saved action remains the CRM's canonical history.
const RESPONSES = Object.freeze({
  interested: { label: 'Interested – wants to proceed', action: 'Plan the next discussion', task: 'Follow-up Call', requiredDate: false },
  wants_quotation: { label: 'Wants a quotation', action: 'Prepare quotation', task: null, requiredDate: false },
  price_too_high: { label: 'Price is too high', action: 'Review price objection', task: 'Follow-up Call', requiredDate: true, objection: 'price_high' },
  technical_clarification: { label: 'Needs technical clarification', action: 'Answer technical question', task: 'Other', requiredDate: true, objection: 'technical_mismatch' },
  wants_demo: { label: 'Wants a machine demonstration', action: 'Schedule a demonstration', task: 'Site Visit', requiredDate: true },
  wants_site_visit: { label: 'Wants a site visit', action: 'Schedule a site visit', task: 'Site Visit', requiredDate: true },
  needs_time: { label: 'Needs time to decide', action: 'Call back after the customer decides', task: 'Follow-up Call', requiredDate: true },
  management_discussion: { label: 'Wants to discuss with management', action: 'Call after management discussion', task: 'Follow-up Call', requiredDate: true },
  not_interested: { label: 'Not interested', action: 'Close as lost with reason', task: null, requiredDate: false },
  unable_to_contact: { label: 'Unable to contact', action: 'Try contacting again', task: 'Follow-up Call', requiredDate: true },
  callback_requested: { label: 'Call back requested', action: 'Call back at the requested time', task: 'Follow-up Call', requiredDate: true },
  other: { label: 'Other', action: 'Complete the next step in the remarks', task: 'Follow-up Call', requiredDate: true },
});

const OBJECTION_CATEGORIES = Object.freeze(['price_high', 'competitor_quote', 'technical_mismatch', 'delivery_timeline', 'budget_constraint', 'payment_terms', 'other']);
const RESPONSE_STATUSES = Object.freeze(['awaiting_action', 'in_progress', 'resolved']);

module.exports = { RESPONSES, OBJECTION_CATEGORIES, RESPONSE_STATUSES };
