plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.elderwatch.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.elderwatch.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        // Servidor do painel e da API. Outro servidor: ./gradlew assembleDebug -PelderwatchUrl=https://...
        val url = (project.findProperty("elderwatchUrl") as String?) ?: "https://elderwatch.codag.site"
        buildConfigField("String", "BASE_URL", "\"$url\"")
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
