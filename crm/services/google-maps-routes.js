'use strict';

const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';

async function drivingDistance({ origin, destination, fetchImpl = globalThis.fetch, apiKey = process.env.GOOGLE_MAPS_ROUTES_API_KEY }) {
  const from = String(origin || '').trim();
  const to = String(destination || '').trim();
  if (!from || !to) {
    const error = new Error('Enter both the starting point and destination.');
    error.status = 400;
    throw error;
  }
  if (from.length > 200 || to.length > 200) {
    const error = new Error('Each location must be 200 characters or fewer.');
    error.status = 400;
    throw error;
  }
  if (!apiKey) {
    const error = new Error('Google Maps route calculation is not configured. Ask the CRM administrator to set GOOGLE_MAPS_ROUTES_API_KEY.');
    error.status = 503;
    error.code = 'GOOGLE_MAPS_NOT_CONFIGURED';
    throw error;
  }
  if (typeof fetchImpl !== 'function') {
    const error = new Error('This server version does not support Google Maps route calculation.');
    error.status = 503;
    throw error;
  }

  let response;
  try {
    response = await fetchImpl(ROUTES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
      },
      body: JSON.stringify({
        origin: { address: from },
        destination: { address: to },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_UNAWARE',
        units: 'METRIC',
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (_) {
    const error = new Error('Google Maps could not be reached. Check the connection and try again.');
    error.status = 502;
    error.code = 'GOOGLE_MAPS_UNAVAILABLE';
    throw error;
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const providerMessage = String(payload.error?.message || '').toLowerCase();
    const error = new Error(response.status === 403
      ? 'Google Maps rejected the request. Check that Routes API is enabled, billing is active, and the server API key is restricted correctly.'
      : response.status === 429
        ? 'Google Maps request limit reached. Wait a moment and try again.'
        : 'Google Maps could not calculate this route. Check the locations and try again.');
    error.status = response.status === 429 ? 429 : 502;
    error.code = response.status === 403 ? 'GOOGLE_MAPS_CONFIG_ERROR' : 'GOOGLE_MAPS_ROUTE_ERROR';
    error.providerMessage = providerMessage.slice(0, 160);
    throw error;
  }

  const meters = Number(payload.routes?.[0]?.distanceMeters);
  const duration = String(payload.routes?.[0]?.duration || '');
  if (!Number.isFinite(meters) || meters <= 0) {
    const error = new Error('Google Maps did not find a driving route for these locations. Check the addresses or enter the distance manually.');
    error.status = 422;
    error.code = 'GOOGLE_MAPS_NO_ROUTE';
    throw error;
  }
  return { distance_km: Math.round((meters / 1000) * 10) / 10, duration, provider: 'Google Maps' };
}

module.exports = { drivingDistance, ROUTES_URL };
