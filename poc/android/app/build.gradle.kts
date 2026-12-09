plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val firebaseConfig = file("google-services.json")
if (firebaseConfig.isFile) apply(plugin = "com.google.gms.google-services")
val authLinkHost = if (firebaseConfig.isFile) {
    val config = groovy.json.JsonSlurper().parse(firebaseConfig) as Map<*, *>
    val projectId = (config["project_info"] as Map<*, *>)["project_id"] as String
    require(projectId.matches(Regex("[a-z0-9-]+"))) { "Invalid Firebase project ID" }
    "$projectId.firebaseapp.com"
} else "unconfigured.invalid"

android {
    namespace = "com.cypher.md"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.cypher.md"
        minSdk = 24
        targetSdk = 35
        versionCode = 102
        versionName = "0.3.76-poc"
        buildConfigField("boolean", "AUTH_EMULATOR", "false")
        buildConfigField("String", "AUTH_LINK_HOST", "\"$authLinkHost\"")
        manifestPlaceholders["authLinkHost"] = authLinkHost

        externalNativeBuild {
            cmake {
                arguments += listOf(
                    "-DANDROID_STL=c++_shared",
                    "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON"
                )
            }
        }
        ndk {
            // Universal APK: ship 64-bit + 32-bit in a single artifact (no ABI splits).
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    externalNativeBuild {
        cmake {
            path = file("CMakeLists.txt")
            version = "3.22.1"
        }
    }

    sourceSets["main"].jniLibs.srcDirs("libnode/bin")

    buildFeatures {
        buildConfig = true
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildTypes {
        debug {
            val emulator = providers.gradleProperty("cypherAuthEmulator").orNull == "true"
            buildConfigField("boolean", "AUTH_EMULATOR", emulator.toString())
            if (emulator) {
                buildConfigField("String", "AUTH_LINK_HOST", "\"demo-cypher.firebaseapp.com\"")
                manifestPlaceholders["authLinkHost"] = "demo-cypher.firebaseapp.com"
            }
        }
        release {
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    doFirst { check(firebaseConfig.isFile) { "Release requires app/google-services.json for com.cypher.md" } }
}

dependencies {
    implementation("com.google.firebase:firebase-auth:24.0.1")
    implementation("com.google.firebase:firebase-firestore:26.1.1")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.0")
    implementation("org.jetbrains.kotlin:kotlin-stdlib:2.0.21")
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    debugImplementation("androidx.compose.ui:ui-tooling")
    testImplementation("junit:junit:4.13.2")
}
