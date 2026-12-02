# Embed Serey plans with a script tag (developer docs)

The affiliate and partnership program for website owners: one script tag shows Serey plans on your site, visitors sign up and pay without leaving your page, and you earn commission on every sale.

## Quick start

Paste `<script async src="https://serey.io/embed.js" data-ref="YOUR_CODE"></script>` anywhere in your HTML. Replace YOUR_CODE with your referral code from Embed & Earn at /my/embed.

## Options

- data-ref (required): your referral code. Sales are attributed to it.
- data-plan-type (optional): show one tier only, one of homepage, publishing, business_hub or premium_hub. Default is all plans.
- data-container (optional): CSS selector to mount into. Default is where the script tag sits.

## How it works

The script adds a sandboxed iframe from serey.io. A visitor picks a plan and creates an account inside the widget (email, verification code, password). The card step opens in a Stripe popup window, because Stripe Checkout cannot render inside an iframe. The widget then shows a confirmation in place.

## Commission

Sales through your widget count at the standard referral rate: 20% on people you refer directly and 5% on the second level, in the same referral balance and payout process. Attribution is recorded at sign-up, so it counts if the visitor buys later.

## Build your own UI

The plan list is public JSON with no API key: GET https://global-api.serey.io/api/v2/embed/plans?ref=YOUR_CODE. Check ref_valid in the response. Link each plan to https://serey.io/social-media-owners?ref=YOUR_CODE to keep attribution.

## Requirements

Popups must be allowed (the widget falls back to a new tab if blocked). If your site uses a Content-Security-Policy, allow serey.io in script-src and frame-src. It works in plain HTML, WordPress, Webflow, React or Vue.

[Open Embed & Earn](/my/embed)
