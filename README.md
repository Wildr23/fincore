# Капітал (FinCore)

Local-first PWA for personal finance tracking in Ukraine: cash & FX, stocks, Ukrainian government bonds (ОВДП), loans, and an interactive mortgage early-repayment simulator. Data is stored locally in IndexedDB (Dexie) with optional encrypted-in-transit Google Drive (`appDataFolder`) sync.

## Local Development

```bash
npm install
npm run dev          # start dev server
npx vitest run       # run unit tests
npm run lint         # run oxlint
npm run build        # type-check & production PWA build (dist/)
```

## Google Cloud OAuth Client ID Setup (Google Drive Sync)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g., `FinCore`).
2. Go to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Go to **APIs & Services → OAuth consent screen**:
   - Choose **External**, fill in app name (`Капітал`) and support email.
   - Add scope: `https://www.googleapis.com/auth/drive.appdata`.
   - Under **Test users**, add your own Google account email (keeps the app private without verification).
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized JavaScript origins**: add `http://localhost:5173` and your production domain (e.g., `https://kapital.pages.dev` or `https://<user>.github.io`).
5. Copy the generated **Client ID** (`*.apps.googleusercontent.com`), open the app → **Налаштування (Settings)** → paste it into **Google OAuth Client ID**, and click **Підключити Google Drive**.

## Deployment

### Cloudflare Pages (Recommended)
1. Push the repository to GitHub/GitLab.
2. In Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
3. Configure build settings:
   - **Root directory**: `fincore` (if monorepo) or `/`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Deploy, then add the resulting `https://<project>.pages.dev` URL to **Authorized JavaScript origins** in Google Cloud Console.

### GitHub Pages
1. If deploying to a subpath (`https://<user>.github.io/<repo>/`), set `base: '/<repo>/'` in `vite.config.ts` (and update `start_url`/`scope` in the PWA manifest accordingly).
2. Run `npm run build` and publish `dist/` via GitHub Actions (`actions/upload-pages-artifact` + `actions/deploy-pages`) or `gh-pages`.
3. Add `https://<user>.github.io` to **Authorized JavaScript origins** in Google Cloud Console.
