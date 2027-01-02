# Capacitor & ReminNoteNative R8 Keep Rules
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep class com.wakawaka12.reminnote.mobile.** { *; }
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public void *(com.getcapacitor.PluginCall);
}
-keep class okhttp3.** { *; }
-keep interface okhttp3.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class androidx.work.** { *; }
