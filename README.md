# ByajLab

Mera Mool Dhan. Compares fixed deposit and loan rates at Indian banks.

Live app: https://cockroachbankersparty01-gif.github.io/ratedarpan/

## How rates stay correct

Every Monday at about 6:07 am India time, a GitHub Actions job runs the tests, reads each bank's rates and publishes the app. GitHub can start scheduled jobs late or miss one, so Tuesday and Wednesday are backups that only run if no check worked in the last 4 days.

- **Source:** RateScan, which reads each bank's own rate page. Fixed deposits, home loans and personal loans are also compared with Paisabazaar.
- **Every tenure:** each bank's full list of tenures is saved, special ones such as 444 days included, and shown when its tile is tapped.
- **Two readers:** fixed rules read every number. Gemini then reads the same tables separately. It can confirm or question a figure, but never sets one. If they differ on a changed rate, the earlier rate stays unless Paisabazaar or the next run confirms the new one. If Gemini is unavailable, the update carries on with the fixed rules.
- **Fixed rules:** numbers are read from the printed tables. A tenure is only used if it covers exactly 1, 3 or 5 years, for ordinary deposits under 3 crore rupees.
- **Checks:** a figure is refused if it is empty, negative or out of range (fixed deposits must be 2% to 12%), if a senior rate is below the general rate, or if a loan range is upside down.
- **Spikes:** a jump of more than 2 points is held for review. It is used only if the second source shows the same figure, or it is still there on the next run.
- **Failures:** if one lender cannot be read, its last good rates stay and the app marks them "Cached Snapshot". The last 30 runs, with every failure and flag, are kept under `runs` in `rates.json`.

## Run it

Needs Node 22. There is nothing to install. `GEMINI_API_KEY` is optional: without it, the second reading is skipped.

    node --test tests/*.test.mjs     # run the tests
    node update.mjs                  # refresh rates.json
    python3 -m http.server 8000      # open the app at http://localhost:8000

In production: **Actions > Update rates > Run workflow** starts a refresh at any time. Pushing to `main` runs the tests and publishes, without fetching rates. If a test fails, nothing is published.

The **Refresh rates** button in the app loads the newest published rates. It cannot start a new check of the banks, because that would need a private key inside a public page.

## Files

- `index.html`: the app and the launch animation
- `core.mjs`: parser, checks, sorting and calculators, shared by the app, updater and tests
- `update.mjs`: the updater
- `gemini.mjs`: the second reader
- `rates.json`: the only place rates are stored
- `tests/`: automated tests

Deposits and loans you add are saved in your own browser only.
