// Application Android LinguaKlar : Trusted Web Activity qui ouvre https://linguaklar.emichfer.org dans Chrome.
// Construite par le workflow .github/workflows/android.yml (Gradle installé par la CI, sans wrapper) ;
// marche à suivre dans infra/android/README.md.
pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "linguacap-android"
include(":app")
