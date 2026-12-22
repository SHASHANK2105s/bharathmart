const http = require('http');

function check(options, label) {
  return new Promise((resolve) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const titleMatch = data.match(/<title>([^<]+)<\/title>/);
        const title = titleMatch ? titleMatch[1] : (data.length + ' bytes');
        console.log(`[${res.statusCode}] ${label}: ${title}`);
        resolve({ status: res.statusCode, title });
      });
    });
    req.on('error', (err) => {
      console.error(`[ERR] ${label}: ${err.message}`);
      resolve({ error: err });
    });
    req.end();
  });
}

(async () => {
  console.log('Testing Technopac Portal Routes & Host Resolution:');
  await check({ host: 'localhost', port: 5000, path: '/' }, 'GET / (CRM)');
  await check({ host: 'localhost', port: 5000, path: '/hrms' }, 'GET /hrms (HRMS)');
  await check({ host: 'localhost', port: 5000, path: '/', headers: { host: 'hrms.technopac.in' } }, 'Host: hrms.technopac.in / (HRMS VirtualHost)');
  await check({ host: 'localhost', port: 5000, path: '/', headers: { host: 'crm.technopac.in' } }, 'Host: crm.technopac.in / (CRM VirtualHost)');
  await check({ host: 'localhost', port: 5000, path: '/api/auth/me' }, 'GET /api/auth/me (Unauthorized)');
})();
