// Versions retenues (à faire évoluer ensemble) :
// - Android Gradle Plugin 8.13.0 : exige Gradle 8.13 au minimum et un JDK 17 ou plus récent ;
// - Gradle 8.14.3 : épinglé dans .github/workflows/android.yml (GRADLE_VERSION) ;
// - JDK 21 : celui du dépôt (.java-version).
plugins {
    id("com.android.application") version "8.13.0" apply false
}
