# BharathMart Mobile — Phase 3 (React Native / Expo)

Covers the mobile surfaces for Phase 3: OTP login, product browsing with
recommendations, real-time chat, cart/checkout, and seller bulk catalog
upload.

## Quick start

```bash
cd mobile
npm install
npx expo start
```

Then scan the QR code with **Expo Go** on your phone, or press `a`/`i` for
an Android/iOS simulator.

## Point it at your backend

Edit `src/api/client.js`:

```js
export const API_BASE_URL = 'http://localhost:4000';
```

- Simulator/emulator on the same machine as the backend → `localhost` is fine.
- Physical device via Expo Go → use your computer's LAN IP instead, e.g.
  `http://192.168.1.5:4000` (find it with `ipconfig`/`ifconfig`).

## Screens

| Screen | File | Notes |
|---|---|---|
| Login (OTP) | `screens/LoginScreen.js` | Two-step: request OTP → verify |
| Home (search + grid) | `screens/HomeScreen.js` | Pull-to-refresh, links to Chats/Cart/Bulk Upload |
| Product detail | `screens/ProductDetailScreen.js` | Shows "Related Products" + "Buyers Also Viewed" rows, Get Best Price, Chat with Seller, Add to Cart |
| Chat list | `screens/ChatListScreen.js` | Reloads on focus |
| Chat | `screens/ChatScreen.js` | Live via Socket.io, `api/socket.js` |
| Cart | `screens/CartScreen.js` | Qty +/-, remove, running total |
| Checkout | `screens/CheckoutScreen.js` | Calls the mock payment flow (see note below) |
| Seller bulk upload | `screens/SellerBulkUploadScreen.js` | Pick CSV/Excel via `expo-document-picker`, shows per-row success/error report |

## Real-time chat

`src/api/socket.js` connects once after login (JWT passed via
`socket.handshake.auth.token`) and is reused across screens. `ChatScreen.js`
joins the conversation's room and listens for `message:new`.

## Payments

Checkout currently calls the backend's mock payment adapter, so it
completes instantly with no real charge — good for demoing the full
cart → order flow. To go live:

1. Switch the backend to `PAYMENT_PROVIDER=razorpay` (or `stripe`) and add real keys.
2. In `CartContext.js`'s `checkout()`, replace the direct `confirmCheckout`
   call with the Razorpay/Stripe React Native SDK checkout sheet, using
   the `payment` object returned by `/api/cart/checkout`.
3. Call `confirmCheckout` with the SDK's real `paymentId`/`signature` on success.

## Known limitation

This is a single Expo project covering the buyer + seller flows most
relevant to Phase 3 (chat, bulk upload, recommendations, cart). Admin
moderation and seller analytics dashboards are web-admin-panel concerns
(Phase 1/2 scope) and aren't duplicated here.
