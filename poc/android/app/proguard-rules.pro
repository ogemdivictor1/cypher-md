# JNI bridge: keep the class and native method names referenced from native-lib.cpp
-keep class com.cypher.md.NodeBridge { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}

# Android entry points referenced from the manifest
-keep class com.cypher.md.MainActivity { *; }
-keep class com.cypher.md.NodeService { *; }

# Compose / AndroidX ship their own consumer rules; keep annotations used by reflection
-keepattributes *Annotation*
-keepattributes Signature
-keepattributes InnerClasses
-keepattributes EnclosingMethod
