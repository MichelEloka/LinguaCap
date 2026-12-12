plugins {
    id("com.android.application")
}

// Version publiée : android/gradle.properties, remplaçable par -Plinguacap.versionCode=N à la construction.
val versionCodeSaisi = providers.gradleProperty("linguacap.versionCode").get().trim()
val linguacapVersionCode = versionCodeSaisi.toIntOrNull()?.takeIf { it in 1..2_100_000_000 }
    ?: throw GradleException("linguacap.versionCode doit être un entier entre 1 et 2100000000 (reçu : « $versionCodeSaisi »).")
val linguacapVersionName = providers.gradleProperty("linguacap.versionName").get().trim()

// Clé d'envoi (upload key) fournie par l'environnement : le workflow la décode depuis les secrets GitHub.
// Sans ces quatre variables, la version release est signée avec la clé debug locale : un APK d'essai à
// installer sur un téléphone, que Google Play refuse.
val variablesCleEnvoi = listOf("ANDROID_KEYSTORE_PATH", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD")
val cleEnvoi = variablesCleEnvoi.associateWith { nom -> providers.environmentVariable(nom).orNull?.takeIf { it.isNotBlank() } }
val cleEnvoiComplete = cleEnvoi.values.all { it != null }
if (!cleEnvoiComplete && cleEnvoi.values.any { it != null }) {
    logger.warn("Clé d'envoi incomplète (manque : ${cleEnvoi.filterValues { it == null }.keys.joinToString()}) : release signée avec la clé debug.")
}

android {
    namespace = "org.linguacap.app"
    // Google Play exige de cibler Android 16 (API 36) pour les nouvelles applications et mises à jour
    // à partir du 31 août 2026 : relever targetSdk chaque année.
    compileSdk = 36

    defaultConfig {
        applicationId = "org.linguacap.app"
        minSdk = 23
        targetSdk = 36
        versionCode = linguacapVersionCode
        versionName = linguacapVersionName
    }

    signingConfigs {
        if (cleEnvoiComplete) {
            create("envoi") {
                storeFile = file(cleEnvoi.getValue("ANDROID_KEYSTORE_PATH")!!)
                storePassword = cleEnvoi.getValue("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = cleEnvoi.getValue("ANDROID_KEY_ALIAS")
                keyPassword = cleEnvoi.getValue("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("release") {
            // Comme Bubblewrap : R8 réduit le code d'android-browser-helper (aucun code propre à l'application).
            isMinifyEnabled = true
            signingConfig = signingConfigs.getByName(if (cleEnvoiComplete) "envoi" else "debug")
        }
    }
}

dependencies {
    // LauncherActivity, DelegationService et écran de démarrage de la Trusted Web Activity.
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
