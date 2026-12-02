# Free live-voice minutes (Cloudflare Worker)

Players who have no key of their own can still use live voice: the app asks this Worker for a short-lived Gemini Live token, and the Worker mints one with **our** key. The player's voice never passes through the Worker. The overlay connects straight to Google with the token, and each token opens one session of up to 10 minutes.

Limits (per UTC day, set in `wrangler.toml`): 20 sessions per install, 60 per network (IP address), 300 for everyone together. The counters live in one Durable Object per day (SQLite-backed, on Cloudflare's free plan), which handles one request at a time, so a burst of requests cannot slip past the limits. A session that fails at Google is given back. Other web pages are refused (403), and an IPv6 network counts as its /64. Only the models in `ALLOWED_MODELS` are handed out.

**Live at:** https://game-learning-live.mohammed-web.workers.dev (the app's default `liveVoiceServer`). The key behind it is the maintainer's second Gemini key.

## Deploy (once)

Needs a free Cloudflare account. From this folder:

```sh
npx wrangler@4 login
npx wrangler@4 secret put GEMINI_API_KEY       # the key that pays for the free minutes
npx wrangler@4 deploy                          # prints https://game-learning-live.<you>.workers.dev
```

The web demo asks from the browser: `ALLOWED_ORIGINS` (in `wrangler.toml`) lists the pages that get CORS headers (the GitHub Pages site; `localhost` and `127.0.0.1` on any port always do). Other sites get no CORS headers, so browsers refuse them.

Then set that address as the app's `liveVoiceServer` (Settings → Live voice), or make it the default in `packages/hub/src/settings.ts`.

## Check it

```sh
curl https://game-learning-live.<you>.workers.dev/health
pnpm --filter @game-learning/live-worker test
pnpm --filter @game-learning/live-worker exec tsx bench/real.ts       # the Worker logic against the real Gemini API (uses the repo .env)
pnpm --filter @game-learning/live-worker exec tsx bench/deployed.ts   # the deployed Worker: a token from it opens a Live session
```

## Costs and abuse

- The free Gemini tier has its own rate limits, so at hackathon scale the minutes cost nothing. With a paid key, the daily caps above bound the bill.
- A token only opens a Live session on the allowed models, with audio replies. The app sends the companion's prompt, so someone could use their token for other chat. The daily caps keep that small.
- Install ids are random and say nothing about the player. A day's counters are deleted two days later.
