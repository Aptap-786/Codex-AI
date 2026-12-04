package dev.codex.mobile;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.webkit.*;
import org.json.JSONObject;
import java.io.*;
import java.util.*;

public final class MainActivity extends Activity {
    private static final String HOST = "codex.local";
    private static final int SURFACE = 0xff131311;
    private FrameLayout content;
    private WebView web;
    private WebView preview;
    private String pendingExport;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        configureWindow();
        web = new WebView(this);
        web.setBackgroundColor(SURFACE);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Device(), "CodexDevice");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocal(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!isLocal(url)) return null;
                String path = url.getPath();
                if (path == null || path.contains("..")) return missing();
                String asset = path.equals("/") ? "index.html" : path.substring(1);
                String type = URLConnectionType.forAsset(asset);
                Map<String, String> headers = new HashMap<>();
                headers.put("X-Content-Type-Options", "nosniff");
                if (asset.equals("python-worker.js")) {
                    headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self'");
                }
                try {
                    return new WebResourceResponse(type, null, 200, "OK", headers, getAssets().open(asset));
                } catch (IOException error) {
                    return missing();
                }
            }
        });
        showContent(web);
        web.loadUrl("https://" + HOST + "/");
    }

    @SuppressWarnings("deprecation")
    private void configureWindow() {
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        content = new FrameLayout(this);
        content.setBackgroundColor(SURFACE);
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);

            // Inset the container so WebView receives the actual available viewport.
            content.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets safeArea = windowInsets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime());
                if (view.getPaddingLeft() != safeArea.left || view.getPaddingTop() != safeArea.top
                        || view.getPaddingRight() != safeArea.right || view.getPaddingBottom() != safeArea.bottom) {
                    view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
                }
                return WindowInsets.CONSUMED;
            });
        } else {
            window.setStatusBarColor(SURFACE);
            window.setNavigationBarColor(SURFACE);
            window.getDecorView().setSystemUiVisibility(0);
        }
        setContentView(content);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
                controller.show(WindowInsets.Type.systemBars());
            }
        }
        content.requestApplyInsets();
    }

    private void showContent(View view) {
        content.removeAllViews();
        content.addView(view, new FrameLayout.LayoutParams(-1, -1));
        content.requestApplyInsets();
    }

    private static boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost()) && url.getPort() == -1;
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override public void onBackPressed() {
        if (preview != null) {
            WebView previousPreview = preview;
            preview = null;
            showContent(web);
            ((android.view.ViewGroup) previousPreview.getParent()).removeView(previousPreview);
            previousPreview.destroy();
            return;
        }
        web.evaluateJavascript("window.codexBack()", result -> {
            if ("false".equals(result)) finish();
        });
    }

    @Override protected void onDestroy() {
        if (content != null) content.removeAllViews();
        if (preview != null) {
            ((android.view.ViewGroup) preview.getParent()).removeView(preview);
            preview.destroy();
        }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    private final class Device {
        @JavascriptInterface public void pickFile() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.setType("*/*");
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(intent, 1);
            });
        }
        @JavascriptInterface public void exportZip(String name, String zip) {
            runOnUiThread(() -> {
                pendingExport = zip;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.setType("application/zip");
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(intent, 2);
            });
        }
        @JavascriptInterface public void openGoogleSignIn(String address) {
            Uri url = Uri.parse(address);
            if (!"https".equals(url.getScheme()) || !"accounts.google.com".equals(url.getHost())
                    || !"/o/oauth2/v2/auth".equals(url.getPath()) || url.getPort() != -1) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                catch (android.content.ActivityNotFoundException error) { result("error", "No browser is installed."); }
            });
        }
        @JavascriptInterface public void openPreview(String html) {
            runOnUiThread(() -> {
                if (preview != null || html.length() > 500_000) return;
                preview = new WebView(MainActivity.this);
                preview.getSettings().setJavaScriptEnabled(true);
                preview.getSettings().setAllowFileAccess(false);
                preview.getSettings().setAllowContentAccess(false);
                preview.getSettings().setBlockNetworkLoads(true);
                preview.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        return true;
                    }
                });
                android.widget.LinearLayout layout = new android.widget.LinearLayout(MainActivity.this);
                layout.setOrientation(android.widget.LinearLayout.VERTICAL);
                layout.setBackgroundColor(SURFACE);
                android.widget.Button back = new android.widget.Button(MainActivity.this);
                back.setText("Back to Codex AI");
                back.setOnClickListener(view -> onBackPressed());
                layout.addView(back);
                layout.addView(preview, new android.widget.LinearLayout.LayoutParams(-1, 0, 1));
                showContent(layout);
                String policy = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'\">";
                String encoded = android.util.Base64.encodeToString((policy + html).getBytes(java.nio.charset.StandardCharsets.UTF_8), 2);
                preview.loadData(encoded, "text/html", "base64");
            });
        }
        @JavascriptInterface public void dictate() {
            runOnUiThread(() -> {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                try { startActivityForResult(intent, 3); }
                catch (android.content.ActivityNotFoundException error) { result("error", "Voice input is unavailable on this device."); }
            });
        }
    }

    @Override protected void onActivityResult(int request, int status, Intent data) {
        super.onActivityResult(request, status, data);
        String export = pendingExport;
        if (request == 2) pendingExport = null;
        if (status != RESULT_OK || data == null) return;
        try {
            if (request == 1 && data.getData() != null) {
                Uri uri = data.getData();
                String name = "import.txt";
                try (android.database.Cursor cursor = getContentResolver().query(uri, new String[]{"_display_name"}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
                }
                try (InputStream input = getContentResolver().openInputStream(uri)) {
                    if (input == null) throw new IOException("Could not read file.");
                    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                    byte[] chunk = new byte[8192];
                    for (int count; (count = input.read(chunk)) != -1;) {
                        if (buffer.size() + count > 2_000_000) throw new IOException("Choose a file under 2 MB.");
                        buffer.write(chunk, 0, count);
                    }
                    web.evaluateJavascript("window.codexImport(" + JSONObject.quote(name) + "," + JSONObject.quote(android.util.Base64.encodeToString(buffer.toByteArray(), 2)) + ")", null);
                }
            } else if (request == 2 && export != null && data.getData() != null) {
                try (OutputStream output = getContentResolver().openOutputStream(data.getData())) {
                    if (output == null) throw new IOException("Could not write export.");
                    output.write(android.util.Base64.decode(export, 0));
                }
                result("notice", "Project ZIP saved.");
            } else if (request == 3) {
                ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (matches != null && !matches.isEmpty()) result("voice", matches.get(0));
            }
        } catch (IOException error) { result("error", error.getMessage()); }
    }

    private void result(String type, String message) {
        web.evaluateJavascript("window.codexDeviceResult(" + JSONObject.quote(type) + "," + JSONObject.quote(message) + ")", null);
    }

    private static final class URLConnectionType {
        static String forAsset(String name) {
            if (name.endsWith(".js")) return "application/javascript";
            if (name.endsWith(".css")) return "text/css";
            if (name.endsWith(".html")) return "text/html";
            if (name.endsWith(".wasm")) return "application/wasm";
            if (name.endsWith(".json")) return "application/json";
            if (name.endsWith(".woff2")) return "font/woff2";
            if (name.endsWith(".ttf")) return "font/ttf";
            return "application/octet-stream";
        }
    }
}
