# Store Admin for Android (test app)

A small native shell (Capacitor) that opens `https://admin.bcom.si` and adds what a browser cannot: alerts with our own
order sound, and Google sign-in through the phone's account picker. Decision: [ADR-064](../../docs/adr/064-android-app-shell.md).
It needs internet. It is not published anywhere: you install the APK by hand.

Because it shows the live admin, screen changes reach it with the normal deploy. A new APK is only needed when something
under `apps/mobile/` changes.

## Name, icon and colours

Set them in Super Admin, Mobile apps, then run the **android** workflow again and install the new file. The build falls back
to the files committed here when nothing is saved.

## One-time setup (owner)

Nothing here costs money. Never commit the files or paste them into chat.

1. **Firebase project.** At https://console.firebase.google.com create a project. Choosing the existing Google Cloud
   project that holds the admin's Google sign-in client keeps everything in one place. Google Analytics is not needed.
2. **Android app in Firebase.** Add an Android app with package name `si.bcom.admin` and download `google-services.json`.
3. **GitHub secrets** (repository Settings, Secrets and variables, Actions):
   - `GOOGLE_SERVICES_JSON`: the whole content of `google-services.json`.
   - `ANDROID_DEBUG_KEYSTORE`: a signing key that stays the same between builds. In PowerShell:

     ```powershell
     keytool -genkeypair -keystore "$HOME\bsec-app.keystore" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Store Admin Test"
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\bsec-app.keystore")) | Set-Clipboard
     ```

     This is a test key. A Play Store release will need its own, private one.
4. **Google sign-in.** Read the key's fingerprint:

   ```powershell
   keytool -list -v -keystore "$HOME\bsec-app.keystore" -storepass android | Select-String "SHA1:"
   ```

   In Google Cloud (the project of the admin's Google sign-in client): APIs and services, Credentials, Create OAuth client,
   type **Android**, package `si.bcom.admin`, that SHA-1. Nothing is copied back; the app keeps using the web client ID.
5. **Server key for sending alerts.** Firebase, Project settings, Service accounts, Generate new private key. Base64 it:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\<the-file>.json")) | Set-Clipboard
   ```

   In Coolify set `FCM_SERVICE_ACCOUNT` to that value on **bsec-web and bsec-worker**, then redeploy both. Keep the file in
   your password manager and delete the download.

## Get and install the app

GitHub, Actions, **android**, latest run, download `store-admin-android`, unzip, send `app-debug.apk` to the phone and open
it. Android asks once to allow installing from that source. Then sign in and turn alerts on from Home.

The order sound is `android/app/src/main/res/raw/new_order.mp3`. It belongs to the "New orders" notification category in the phone's settings. Android keeps a category's first
settings, so changing the sound later needs a new category id (`MainActivity.java` and `fcm.ts`).
