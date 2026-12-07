package com.example.knowledgegraph;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebSettings;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {

    private WebView webView;
    private static final String PAGE_URL = "file:///android_asset/docs/diagnostic-offline.html";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // 安全复测修正（SecSkills/android-h1 检查项）：
        // 纯离线单页应用只加载自身 asset，不开放 file:// 跨文件读取能力，
        // 防止资产页被注入后拖取同 APK 内其他本地文件。
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);

        webView.setWebViewClient(new WebViewClient());

        webView.loadUrl(PAGE_URL);

        setContentView(webView);
    }

    @Override
    public void onBackPressed() {
        // 允许在离线文档内回退历史，退无可退再退出
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
