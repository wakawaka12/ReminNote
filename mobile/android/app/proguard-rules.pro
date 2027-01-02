# Capacitor & ReminNoteNative Targeted R8 Keep Rules
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,JavascriptInterface

# App entry points & manifest-registered components
-keep public class com.wakawaka12.reminnote.mobile.MainActivity { *; }
-keep public class com.wakawaka12.reminnote.mobile.ReminNoteAlarmReceiver { *; }
-keep public class com.wakawaka12.reminnote.mobile.ReminNoteActionReceiver { *; }
-keep public class com.wakawaka12.reminnote.mobile.ReminNoteBootReceiver { *; }
-keep public class com.wakawaka12.reminnote.mobile.ReminNoteWidgetProvider { *; }
-keep public class com.wakawaka12.reminnote.mobile.ReminNoteWidgetService { *; }
-keep public class com.wakawaka12.reminnote.mobile.ReminNoteRescheduleWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# Capacitor plugins invoked via reflection
-keep @com.getcapacitor.annotation.CapacitorPlugin class * extends com.getcapacitor.Plugin {
    public <init>();
    @com.getcapacitor.PluginMethod public void *(com.getcapacitor.PluginCall);
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public void *(com.getcapacitor.PluginCall);
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# WorkManager worker constructors
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# OkHttp optional warnings
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
