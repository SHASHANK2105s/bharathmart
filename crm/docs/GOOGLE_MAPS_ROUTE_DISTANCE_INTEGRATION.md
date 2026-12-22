# Google Maps route distance integration

## Scope

The field expense claim form now has a user-triggered driving route estimate for its `From` and `To` locations. Selecting a customer suggests its company/name and city/state as the destination; the employee can correct it to the actual site address. The result includes Google Maps attribution and an optional link to open the route in Google Maps.

The numeric claim field remains the employee's actual trip distance. A Routes API estimate is transient UI output and is deliberately not copied into the claim or retained by the CRM. This keeps the estimate separate from reimbursable mileage and avoids retaining Google Maps route content. Other CRM distance fields that represent GPS/geodesic distances or expense records are not silently converted to Google route data. Existing customer directions links remain available.

## Configure

1. In a Google Cloud project, enable Routes API, enable billing, and create a server-side API key restricted to Routes API. Google requires billing and an API key/OAuth for Routes API calls. See [Routes API setup](https://developers.google.com/maps/documentation/routes/get-api-key) and [usage and billing](https://developers.google.com/maps/documentation/routes/usage-and-billing).
2. Set `GOOGLE_MAPS_ROUTES_API_KEY` in the CRM server environment. Never put the server key in browser JavaScript or commit it to source control.
3. Restart the CRM server so it reads the new environment variable.

The API key is intentionally not configured in the repository. Until the owner supplies a restricted key, the UI will show an actionable “not configured” message and manual claim entry continues to work.

## Behavior and limits

- The browser calls authenticated `POST /api/expenses/calculate-route-distance`; the server calls Routes API `computeRoutes` with a minimal field mask for distance and duration.
- The feature only runs after the employee presses **Calculate with Google Maps**, avoiding billable requests while they type. The endpoint limits each authenticated user to 10 calls per minute.
- No result cache or route-result database column is added. The Google estimate is shown temporarily; users enter the actual distance into the claim field according to company policy.
- A missing key, invalid/overlong locations, no route, provider rejection, rate limit, timeout, or network failure returns a clear error. The manual expense flow remains usable.
- Google Maps Platform says to store Maps content only where the service-specific terms expressly permit it. Routes policies list a limited 30-day caching exception for latitude/longitude; they do not list route distance among those exceptions. Review Google's current [Routes API policies](https://developers.google.com/maps/documentation/routes/policies) and [service-specific terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) before changing the no-retention behavior.

## Verification

`npm run test:google-maps-routes` tests input validation, missing configuration, successful km conversion/field mask, no-route handling, provider errors without key leakage, and network failure using a mocked Google response. A real Google request requires the owner's restricted key and a billing-enabled project; no live external request is made by this test.
