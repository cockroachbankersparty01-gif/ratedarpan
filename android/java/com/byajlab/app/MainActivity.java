package com.byajlab.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/** Shows the live ByajLab app, so new rates and features arrive without a new APK. */
public class MainActivity extends Activity {
  private static final String HOST = "cockroachbankersparty01-gif.github.io";
  private static final String HOME = "https://" + HOST + "/ratedarpan/";
  private static final int NAVY = Color.rgb(15, 39, 68);
  private WebView web;
  private boolean fromCache;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(NAVY);
    web = new WebView(this);
    web.setBackgroundColor(NAVY);
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);
    if (Build.VERSION.SDK_INT >= 35) { // the app draws behind the system bars there, so keep clear of them
      root.setOnApplyWindowInsetsListener((v, in) -> {
        Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        v.setPadding(i.left, i.top, i.right, i.bottom);
        return WindowInsets.CONSUMED;
      });
    }
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true); // saved deposits, loans and stars
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (HOST.equals(u.getHost()) && "https".equals(u.getScheme())) return false;
        if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) {
          try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* no browser */ }
        }
        return true;
      }
      @Override public void onPageFinished(WebView v, String url) {
        if (fromCache && url.startsWith(HOME)) { fromCache = false; v.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); }
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        if (!r.isForMainFrame()) return;
        if (!fromCache) { // offline: open the copy kept on this phone
          fromCache = true;
          v.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
          v.post(() -> v.loadUrl(HOME));
        } else {
          fromCache = false;
          v.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
          v.loadDataWithBaseURL(null, "<meta http-equiv=refresh content='5;url=" + HOME + "'><meta name=viewport content='width=device-width'><body style='background:#0f2744;color:#fff;font:18px sans-serif;display:grid;place-content:center;height:90vh;text-align:center;margin:24px'>"
            + "<p>ByajLab needs the internet the first time it opens.</p><p><a style='color:#4fd6c7' href='" + HOME + "'>Try again</a></p>", "text/html", "utf-8", null);
        }
      }
    });
    if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
  }

  @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

  /** Back closes an open sheet, then returns to Rates, then leaves the app. */
  @Override public void onBackPressed() {
    web.evaluateJavascript("(function(){var s=document.getElementById('splash');if(s){s.click();return 1}var d=document.querySelector('dialog[open]');if(d){d.close();return 1}"
      + "var b=document.querySelector('nav [data-t=rates]');if(b&&!b.hasAttribute('aria-current')){b.click();return 1}return 0})()", r -> { if (!"1".equals(r)) finish(); });
  }

  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
