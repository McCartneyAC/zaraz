# Зараз
 
A to-do list that works on the feeling instead of the list. It shows one task at a time, asks for only a few minutes, gives you a random theme for starting and a sticker for finishing a slice, and when you skip it asks why, then helps with that specific reason.
 
Data lives in the browser first and syncs to a Google Sheet, so phone and laptop stay in step and nothing is lost if you delete the home-screen icon.
 
## 1. Put it on GitHub Pages
 
1. Make a new public repo called `zaraz` and upload everything in this folder, including the `img` folder.
2. In the repo, go to **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`, and save.
3. The app will be at `https://mccartneyac.github.io/zaraz/`.
 
`Code.gs` can sit in the repo safely. It contains no token.
 
## 2. Make the Sheet backend
 
1. Create a new Google Sheet and call it whatever you like ("Зараз" works).
2. In the Sheet, open **Extensions → Apps Script**. Delete the placeholder code, paste in all of `Code.gs`, and save.
3. In the function dropdown at the top, pick `setup` and press **Run**. Google will ask for permission. It's your own script, so on the "Google hasn't verified this app" screen, click **Advanced**, then **Go to … (unsafe)**, then **Allow**.
4. Open the **Execution log** at the bottom and copy the token it printed.
5. Click **Deploy → New deployment**. Click the gear next to "Select type" and choose **Web app**. Set **Execute as: Me** and **Who has access: Anyone**, then **Deploy**. Copy the **Web app URL** (it ends in `/exec`).
 
"Anyone" means anyone who has the URL can reach the script. That's why there's a token: without it, the script answers every request with "wrong token."
 
## 3. Connect each device
 
Open the app, tap ⚙, paste the URL and the token, and press **Save & sync**. The dot next to ⚙ turns green when it's synced, yellow when changes are waiting, and red if something failed (the settings page shows the error).
 
On iPhone: in Safari, tap **Share → Add to Home Screen**.
 
## Changing the script later
 
After editing `Code.gs`, go to **Deploy → Manage deployments**, click the pencil, set **Version** to **New version**, and click **Deploy**. Doing it this way keeps the same URL. A brand-new deployment would give you a new URL.
 
If the token ever leaks, run `newToken()` from the editor and paste the new one into each device.
 
## The Sheet
 
- `tasks` has one row per task. If you edit a cell by hand, the script stamps the row as updated, so the app takes your version on its next sync.
- `log` is append-only: every add, start, slice, skip (with its reason), feeling before and after, sticker, and so on. In R:
 
```r
library(googlesheets4)
log <- read_sheet("YOUR SHEET URL", sheet = "log")
```
 
Settings → Backups can also download the log and tasks as CSV, or the whole thing as JSON.
 
## Adding stickers
 
Append an object to the list in `stickers.js`: an id, an English name, a Ukrainian word, a rarity (`common`, `uncommon`, `rare`) and SVG drawn in a 120×120 box. The white die-cut border, shadow, and the foil shimmer on rare stickers are added automatically.
 
## How it picks the next task
 
```
score = importance × (1 + aging + pressure) × cooldown
```
 
- **importance:** 1 (nice to do), 2 (matters), 3 (matters a lot)
- **aging:** +0.1 per day since you last worked on it, up to +3, so nothing starves
- **pressure:** 2 ÷ (1 + days of slack), where slack is the time left before the due date (or a fake nearer one) minus the work the task needs. It maxes out at 2 and stops growing once the date passes.
- **cooldown:** ×0.25 for three hours after a plain skip
 
Tasks within 80% of the top score get shuffled, weighted by score, so near-ties take turns. "Why this one?" on the card shows the arithmetic.
 
