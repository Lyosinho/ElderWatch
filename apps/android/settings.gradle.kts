pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // provisionamento Wi-Fi da Espressif (troca de rede da pulseira) só é publicado no JitPack
        maven { url = uri("https://jitpack.io") }
    }
}

rootProject.name = "ElderWatch"
include(":app")
