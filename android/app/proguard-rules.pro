# WebView JS köprüsü korunur
-keepclassmembers class com.lastmc.mobile.MainActivity$Bridge {
    public *;
}
-keepattributes JavascriptInterface
