// Technopac CRM — Helper to set a salesperson mobile number for test calling
const db = require('../db');
const { normalizePhoneNumber } = require('../services/telephony');

const [userId, phone] = process.argv.slice(2);

if (!userId || !phone) {
  console.log('Usage: node scripts/configure-test-agent.js <userId> <phoneNumber>');
  console.log('Example: node scripts/configure-test-agent.js 1 +919845012345');
  process.exit(1);
}

const normPhone = normalizePhoneNumber(phone);
if (!normPhone) {
  console.error(`Error: "${phone}" could not be normalized to a valid Indian mobile number.`);
  process.exit(1);
}

const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(userId);
if (!user) {
  console.error(`Error: User with ID ${userId} not found.`);
  process.exit(1);
}

db.prepare('UPDATE users SET telephony_enabled = 1, business_mobile_number = ? WHERE id = ?').run(normPhone, userId);

console.log(`[✓] Updated User ${user.id} (${user.name}): telephony_enabled = 1, business_mobile_number = ${normPhone}`);
