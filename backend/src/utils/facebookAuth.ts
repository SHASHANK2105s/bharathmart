// "Continue with Facebook" — verified the same way as Google sign-in
// (auth.routes.ts): the frontend gets a token from Facebook's own SDK and
// hands it to us; we never see/touch the user's Facebook password. We then
// verify that token directly with Facebook's servers before trusting it,
// the same "never trust a token we haven't verified ourselves" rule as the
// Google flow.
//
// Uses Node's built-in fetch (Node 20+, see backend/Dockerfile) — no extra
// SDK dependency needed, same reasoning as reaching for fetch over adding a
// package for a couple of GET requests.

export interface FacebookProfile {
  id: string;
  name?: string;
  email?: string;
}

export class FacebookAuthError extends Error {}

// debug_token confirms the access token was actually issued to *our* app
// (not some other app's token replayed against our endpoint) and is still
// valid — the equivalent of Google's "audience" check.
async function assertTokenBelongsToOurApp(accessToken: string): Promise<void> {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;
  if (!appId || !appSecret) {
    throw new FacebookAuthError("Facebook sign-in isn't configured on this server yet.");
  }
  const appAccessToken = `${appId}|${appSecret}`;
  const url = `https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(
    accessToken
  )}&access_token=${encodeURIComponent(appAccessToken)}`;
  const res = await fetch(url);
  if (!res.ok) throw new FacebookAuthError("Couldn't verify Facebook token.");
  const body = (await res.json()) as { data?: { app_id?: string; is_valid?: boolean } };
  if (!body.data?.is_valid || body.data.app_id !== appId) {
    throw new FacebookAuthError("Invalid or expired Facebook token.");
  }
}

export async function verifyFacebookToken(accessToken: string): Promise<FacebookProfile> {
  await assertTokenBelongsToOurApp(accessToken);

  const url = `https://graph.facebook.com/me?fields=id,name,email&access_token=${encodeURIComponent(accessToken)}`;
  const res = await fetch(url);
  if (!res.ok) throw new FacebookAuthError("Couldn't fetch the Facebook profile for this token.");
  const profile = (await res.json()) as FacebookProfile;
  if (!profile.id) throw new FacebookAuthError("Facebook didn't return a profile for this token.");
  return profile;
}
