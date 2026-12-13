# Preserve Kotlinx Serialization classes if minification is enabled later
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.agyremote.app.model.**$$serializer { *; }
-keepclassmembers class com.agyremote.app.model.** {
    *** Companion;
}
