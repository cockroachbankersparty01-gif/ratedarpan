# ByajLab

Mera Mool Dhan

Tracks bank deposit and loan rates in India. Every day, a GitHub job reads each bank's published rates from public rate pages, uses Gemini where a table needs interpreting, saves them in `rates.json` and republishes the site.

## Set up

1. Make this repository public: **Settings > General > Danger Zone > Change visibility**. Free GitHub accounts can only host a site from a public repository.
2. Get a Gemini API key from Google AI Studio: https://aistudio.google.com/apikey
3. In the repository, open **Settings > Secrets and variables > Actions**. Add a secret named `GEMINI_API_KEY` with your key as the value.
4. Open **Settings > Pages** and set the source to **GitHub Actions**.
5. Open **Actions > Update rates > Run workflow** to do the first check now.

The free tier is enough, because the updater does not use Google Search.

Never put the key in `index.html` or any other file. Anyone can read a public repository.

## How it decides

- A rate is only replaced if the new number is printed on one of the pages opened. Otherwise the old rate stays.
- Pages that a site's robots.txt closes to bots are skipped. The page list is at the top of `update.mjs`.
- A very large jump must show up on two runs in a row before it is accepted.
- Lenders that could not be rechecked are marked "older rate" in the app.
- Every change is listed in the app under "Recent changes".

Automatic readings can still be wrong. Check with the bank before you act on a rate.

## Change things

- Schedule: the `cron` line in `.github/workflows/update.yml` (UTC time).
- Model: set `GEMINI_MODEL` for `update.mjs`. The default is `gemini-3.8-flash`, then `gemini-3.5-flash-lite` if that is refused.

Deposits and loans you add in the app are saved in your own browser only, not in the repository.
