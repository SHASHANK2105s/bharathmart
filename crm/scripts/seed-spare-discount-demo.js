'use strict';

if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
  console.error('Refusing to seed demo spare parts: NODE_ENV is production.');
  process.exit(1);
}

const db = require('../db');
const { seedDemoCatalog } = require('../services/spare-discounts');

try {
  const seeded = seedDemoCatalog();
  console.log(`Seeded ${seeded.length} illustrative spare parts into the local demo catalog.`);
  for (const part of seeded) console.log(`- ${part.id}: ${part.name} — ₹${part.unit_price.toLocaleString('en-IN')}`);
  console.log('These demo prices are not approved for customer invoicing.');
} catch (err) {
  console.error('Could not seed the spare discount demo catalog:', err.message);
  process.exitCode = 1;
} finally {
  db.close();
}
