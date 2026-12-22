// Keeps the npm command portable while making the preceding routing-suite result explicit
// to the SLA report without spawning a nested process from the test harness.
process.env.ROUTING_REGRESSION_COMPLETED = '1';
require('./service-complaint-sla-verification');
