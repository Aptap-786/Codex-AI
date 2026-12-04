# Codex AI for Android

[Download the signed v0.3.0 APK](https://raw.githubusercontent.com/Aptap-786/Codex-AI/main/dist/v0.3.0/Codex-AI.apk) for Android 8.0 and later.

The APK bundles a phone-first chat and project workspace in an Android Activity. The launcher artwork was generated for this app. Project files and conversations save locally.

## Try the sample workflow

Open **Fieldnotes** and choose **Terminal → Run tests**. One sample test fails for an empty search query. In chat, send **Fix empty search queries**, open **Review edit**, then select **Apply & test**. The local Python runtime runs both tests. The proposal is a built-in sample edit. **Debug** records a line-by-line Python trace with local variables. **Preview** opens the project’s HTML in a separate WebView. Use **Files → Export ZIP** to save a copy.

The workspace supports Python and web templates, UTF-8 source imports, project ZIP import/export, bundled Monaco, Python script execution with a 35-second limit, and Android dictation on devices with a speech recognizer. Project previews support inline HTML, JavaScript, and CSS. They have no access to the workspace bridge and run without network access. The terminal supports a finite set of local Python commands. Debug trace playback is available in this build.

## Optional live AI adapter

The private service under `backend/` uses Google's Antigravity Python SDK and Vertex AI Application Default Credentials. Deploy behind HTTPS on an isolated service account with access to the chosen Vertex AI project. Set `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` and a random `CODEX_BACKEND_TOKEN` of at least 32 characters. A service token is optional when Google OAuth is configured. In the service environment, install `backend/requirements.txt` and run `uvicorn --app-dir backend server:app`. Enter the HTTPS URL under **Settings → AI backend**. Project source is sent to that service on chat submission.

For Google sign-in, create a Google OAuth web client and register `https://your-backend.example/auth/callback`. Set `CODEX_GOOGLE_CLIENT_ID`, `CODEX_GOOGLE_CLIENT_SECRET`, `CODEX_GOOGLE_REDIRECT_URI` and a comma-separated `CODEX_GOOGLE_ALLOWED_EMAILS`. The phone opens the Google-hosted sign-in page in the system browser. After authentication, return to the app to receive a 24-hour session. Run the adapter as one process because pending authorizations and sessions are kept in memory. Live AI requests need a configured Google Cloud project and ADC. Hosted workspace sync, cloud terminals, scheduled automations, third-party plugins, agent teams, and a live breakpoint debugger remain outside this build. The APK uses a local signing certificate and is intended for sideload testing.

## Rebuild

Run `build-apk.sh` with the paths to Android 35's `android.jar`, the Android build tools, and a signing keystore in `ANDROID_JAR`, `ANDROID_BUILD_TOOLS`, `CODEX_SIGNING_KEY`, and `CODEX_SIGNING_PASSWORD`. Install a JDK, or set `ECJ_JAR` to an Eclipse Java compiler jar. The script packages the bundled assets, compiles the Activity, aligns the APK and verifies the resulting signature.
