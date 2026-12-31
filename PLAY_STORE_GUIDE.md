# Publishing HIDE & HUNT to Google Play Store

Your project is already configured as a **PWA** with:
- Web App Manifest: `client/public/manifest.webmanifest`
- App Icons: `client/public/icon-192.png`, `client/public/icon-512.png`
- Privacy Policy URL: `https://<your-domain>/privacy.html` (`client/public/privacy.html`)
- In-app Account Deletion (`Profile → Delete Account` & `DELETE /api/auth/account`)
- Digital Asset Links endpoint: `https://<your-domain>/.well-known/assetlinks.json`

## Step 1: Deploy Live on HTTPS (Render)
1. Deploy your GitHub repo on [Render](https://render.com) using `render.yaml` so your game is live at an HTTPS URL, e.g. `https://hide-and-hunt.onrender.com`.
2. Verify these URLs open in your browser:
   - `https://<your-domain>/manifest.webmanifest`
   - `https://<your-domain>/privacy.html`

## Step 2: Generate the Android App Bundle (`.aab`) using Bubblewrap
Java 17 and the Android SDK are already on your Windows machine. Run these commands in a separate folder (outside the repo, e.g. `C:\Users\hp\Downloads\hide-and-hunt-android`):

```powershell
mkdir C:\Users\hp\Downloads\hide-and-hunt-android
cd C:\Users\hp\Downloads\hide-and-hunt-android

# Initialize TWA Android project from your live HTTPS manifest
npx @bubblewrap/cli init --manifest https://<your-domain>/manifest.webmanifest

# Build signed app-release-bundle.aab + app-release-signed.apk
npx @bubblewrap/cli build
```

When prompted during `init`:
- **Package ID:** `com.hideandhunt.game` (or your own reverse-domain ID)
- **Keystore:** Let Bubblewrap create a new keystore and **save the passwords safely** (you need this keystore for future updates).

## Step 3: Enable Full-Screen Mode (Remove Browser Bar)
1. Print your keystore SHA-256 fingerprint:
   ```powershell
   keytool -list -v -keystore android.keystore -alias android
   ```
2. Copy the **SHA256** value (e.g. `AA:BB:CC:...`) and set these environment variables on **Render**:
   - `ANDROID_PACKAGE_NAME` = `com.hideandhunt.game`
   - `ASSETLINKS_SHA256` = `AA:BB:CC:...`
   *(Note: Once uploaded to Play Console with Play App Signing enabled, also add the App Signing SHA-256 from **Play Console → Setup → App signing** separated by a comma in `ASSETLINKS_SHA256`.)*
3. Check `https://<your-domain>/.well-known/assetlinks.json` returns your package name and SHA-256.

## Step 4: Upload to Google Play Console
1. Create a Google Play Developer account at [play.google.com/console](https://play.google.com/console) (\$25 USD one-time fee).
2. Create a new app → **Game** → **Free**.
3. Under **App content**:
   - **Privacy Policy:** `https://<your-domain>/privacy.html`
   - **Data safety:** Declare Username/Account info + Optional Microphone audio (ephemeral WebRTC, not stored); **Account deletion URL / in-app deletion:** Supported in-app (`Profile → Delete Account`).
4. Upload `app-release-bundle.aab` under **Testing → Closed testing** (new personal accounts require 12+ testers opted in for 14 days before Production release).
