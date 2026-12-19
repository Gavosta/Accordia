package com.accordeurvirtuose.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Dialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_AUDIO_PERMISSION = 1001;
    private Dialog oauthPopupDialog;
    private WebView oauthPopupWebView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GithubOtaPlugin.class);
        super.onCreate(savedInstanceState);

        configureMobileSystemBars();
        configureOAuthPopupSupport();

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[]{Manifest.permission.RECORD_AUDIO},
                REQUEST_AUDIO_PERMISSION
            );
        }
    }

    @Override
    public void onDestroy() {
        dismissOAuthPopup();
        super.onDestroy();
    }

    private void configureMobileSystemBars() {
        Window window = getWindow();
        int appBgColor = Color.parseColor("#0A0A0C");

        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(appBgColor);
        window.setNavigationBarColor(appBgColor);

        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            rootView.setBackgroundColor(appBgColor);
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(rootView);
        }
    }

    private boolean isOAuthUrl(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
            return false;
        }
        String host = uri.getHost();
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.ROOT);
        return lower.equals("localhost")
            || lower.equals("127.0.0.1")
            || lower.endsWith(".firebaseapp.com")
            || lower.equals("accounts.google.com")
            || lower.equals("accounts.youtube.com")
            || lower.equals("apis.google.com")
            || lower.equals("oauth2.googleapis.com")
            || lower.equals("myaccount.google.com")
            || lower.endsWith(".googleusercontent.com")
            || lower.endsWith(".gstatic.com")
            || lower.endsWith(".google.com");
    }

    private String sanitizeOAuthUserAgent(String rawUa) {
        if (rawUa == null) return "";
        return rawUa
            .replaceAll(";\\s*wv\\b", "")
            .replaceAll("\\s*Version/\\d+(?:\\.\\d+)*", "")
            .replaceAll("\\s{2,}", " ")
            .trim();
    }

    private void openInExternalBrowser(Uri uri) {
        try {
            if (uri != null && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            }
        } catch (Exception ignored) {
            // No browser available
        }
    }

    private void dismissOAuthPopup() {
        if (oauthPopupWebView != null) {
            try {
                oauthPopupWebView.stopLoading();
                ViewGroup parent = (ViewGroup) oauthPopupWebView.getParent();
                if (parent != null) {
                    parent.removeView(oauthPopupWebView);
                }
                oauthPopupWebView.destroy();
            } catch (Exception ignored) {
                // Ignore cleanup errors
            }
            oauthPopupWebView = null;
        }
        if (oauthPopupDialog != null) {
            try {
                if (oauthPopupDialog.isShowing()) {
                    oauthPopupDialog.dismiss();
                }
            } catch (Exception ignored) {
                // Ignore cleanup errors
            }
            oauthPopupDialog = null;
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureOAuthPopupSupport() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }

        WebView mainWebView = getBridge().getWebView();
        WebSettings mainSettings = mainWebView.getSettings();
        mainSettings.setSupportMultipleWindows(true);
        mainSettings.setJavaScriptCanOpenWindowsAutomatically(true);
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(mainWebView, true);

        mainWebView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onCreateWindow(
                WebView view,
                boolean isDialog,
                boolean isUserGesture,
                Message resultMsg
            ) {
                if (resultMsg == null || !(resultMsg.obj instanceof WebView.WebViewTransport)) {
                    return false;
                }

                dismissOAuthPopup();

                final WebView popupWebView = new WebView(MainActivity.this);
                WebSettings popupSettings = popupWebView.getSettings();
                popupSettings.setJavaScriptEnabled(true);
                popupSettings.setDomStorageEnabled(true);
                popupSettings.setJavaScriptCanOpenWindowsAutomatically(true);
                popupSettings.setSupportMultipleWindows(false);
                popupSettings.setAllowFileAccess(false);
                popupSettings.setAllowContentAccess(false);
                popupSettings.setUserAgentString(
                    sanitizeOAuthUserAgent(popupSettings.getUserAgentString())
                );
                CookieManager.getInstance().setAcceptThirdPartyCookies(popupWebView, true);

                LinearLayout root = new LinearLayout(MainActivity.this);
                root.setOrientation(LinearLayout.VERTICAL);
                root.setBackgroundColor(Color.parseColor("#0A0A0C"));

                LinearLayout header = new LinearLayout(MainActivity.this);
                header.setOrientation(LinearLayout.HORIZONTAL);
                header.setGravity(Gravity.CENTER_VERTICAL);
                int padH = (int) (14 * getResources().getDisplayMetrics().density);
                int padV = (int) (10 * getResources().getDisplayMetrics().density);
                header.setPadding(padH, padV, padH, padV);
                header.setBackgroundColor(Color.parseColor("#141418"));

                TextView title = new TextView(MainActivity.this);
                title.setText("Connexion Google");
                title.setTextColor(Color.WHITE);
                title.setTextSize(15);
                LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1f
                );
                header.addView(title, titleParams);

                Button closeBtn = new Button(MainActivity.this);
                closeBtn.setText("Fermer");
                closeBtn.setAllCaps(false);
                closeBtn.setTextColor(Color.WHITE);
                closeBtn.setBackgroundColor(Color.parseColor("#26262C"));
                closeBtn.setOnClickListener(v -> dismissOAuthPopup());
                header.addView(closeBtn);

                root.addView(
                    header,
                    new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                );
                root.addView(
                    popupWebView,
                    new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        0,
                        1f
                    )
                );

                final Dialog dialog = new Dialog(
                    MainActivity.this,
                    android.R.style.Theme_DeviceDefault_NoActionBar
                );
                dialog.setContentView(root);
                dialog.setCancelable(true);
                dialog.setOnCancelListener(d -> dismissOAuthPopup());
                Window dialogWindow = dialog.getWindow();
                if (dialogWindow != null) {
                    dialogWindow.setLayout(
                        WindowManager.LayoutParams.MATCH_PARENT,
                        WindowManager.LayoutParams.MATCH_PARENT
                    );
                    WindowCompat.setDecorFitsSystemWindows(dialogWindow, false);
                    dialogWindow.setStatusBarColor(Color.parseColor("#141418"));
                    dialogWindow.setNavigationBarColor(Color.parseColor("#0A0A0C"));
                    WindowInsetsControllerCompat dialogInsets =
                        WindowCompat.getInsetsController(dialogWindow, dialogWindow.getDecorView());
                    if (dialogInsets != null) {
                        dialogInsets.setAppearanceLightStatusBars(false);
                        dialogInsets.setAppearanceLightNavigationBars(false);
                    }
                }
                ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
                    Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(root);

                popupWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest request) {
                        Uri uri = request.getUrl();
                        if (uri == null) return false;
                        String scheme = uri.getScheme();
                        if ("about".equalsIgnoreCase(scheme)) {
                            return false;
                        }
                        if (isOAuthUrl(uri)) {
                            return false;
                        }
                        if ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) {
                            openInExternalBrowser(uri);
                            dismissOAuthPopup();
                        }
                        return true;
                    }
                });

                popupWebView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onCloseWindow(WebView window) {
                        dismissOAuthPopup();
                    }
                });

                oauthPopupWebView = popupWebView;
                oauthPopupDialog = dialog;
                dialog.show();

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popupWebView);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public void onCloseWindow(WebView window) {
                dismissOAuthPopup();
            }
        });
    }
}

