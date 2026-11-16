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
        versionCode = 5
        versionName = "1.1.3"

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
    // Troca de Wi-Fi da pulseira: provisionamento da Espressif (sessão cifrada, modo ponto de acesso).
    // Sem a leitura de QR code, que puxaria câmera, ML Kit e Play Services e o app não usa.
    implementation("com.github.espressif:esp-idf-provisioning-android:lib-2.4.4") {
        exclude(group = "androidx.camera")
        exclude(group = "com.google.mlkit")
        exclude(group = "com.google.android.gms")
        exclude(group = "com.github.yuriy-budiyev")
    }
    // a biblioteca avisa conexão e desconexão da pulseira pelo EventBus
    implementation("org.greenrobot:eventbus:3.3.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
