'use strict';

const { verifyAlibabaWebhookAuth } = require('../services/alibaba-webhook-auth');
const checks = [];

function check(name, passed) {
  checks.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}`);
}

const configured = { app_id: 'test-app', webhook_secret: 'test-only-shared-secret' };

check('production refuses Alibaba credentials without a webhook secret',
  verifyAlibabaWebhookAuth({ app_id: 'test-app' }, undefined, true).status === 503);
check('non-production keeps the documented legacy unauthenticated path',
  verifyAlibabaWebhookAuth({ app_id: 'test-app' }, undefined, false).ok);
check('configured secret rejects a missing request secret',
  verifyAlibabaWebhookAuth(configured, undefined, false).status === 401);
check('configured secret rejects a mismatched request secret',
  verifyAlibabaWebhookAuth(configured, 'incorrect-secret', false).status === 401);
check('configured secret accepts an exact matching request secret',
  verifyAlibabaWebhookAuth(configured, 'test-only-shared-secret', true).ok);
check('empty configured secret fails closed as invalid configuration',
  verifyAlibabaWebhookAuth({ webhook_secret: '  ' }, undefined, true).status === 503);
check('non-string configured secret fails closed as invalid configuration',
  verifyAlibabaWebhookAuth({ webhook_secret: 12345 }, undefined, true).status === 503);

const passed = checks.filter(Boolean).length;
console.log(`TOTAL: ${checks.length} | PASSED: ${passed} | FAILED: ${checks.length - passed}`);
if (passed !== checks.length) process.exitCode = 1;
