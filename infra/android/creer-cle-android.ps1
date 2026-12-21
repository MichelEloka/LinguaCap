<#
.SYNOPSIS
Crée la clé d'envoi (upload key) de l'application Android LinguaKarl et l'enregistre dans les secrets GitHub.

.DESCRIPTION
À lancer une seule fois, depuis la racine du dépôt :
    powershell -NoProfile -ExecutionPolicy Bypass -File infra\android\creer-cle-android.ps1

La clé (RSA 4096, alias linguacap-upload, valable 10 000 jours) est enregistrée dans
.travail\android\linguacap-upload.jks, dossier ignoré par git. Le mot de passe est demandé à l'écran : il
n'est ni affiché ni écrit sur le disque. Le script affiche l'empreinte SHA-256 du certificat, puis envoie
ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS et ANDROID_KEY_PASSWORD au dépôt GitHub
par l'entrée standard de GitHub CLI (jamais en argument visible). Une clé existante n'est jamais écrasée.

.PARAMETER SecretsSeulement
Renvoie les quatre secrets GitHub à partir de la clé déjà créée (envoi interrompu, secrets effacés…).
#>
[CmdletBinding()]
param(
    [switch]$SecretsSeulement
)

$ErrorActionPreference = 'Stop'
$repository = 'MichelEloka/LinguaKarl'
$keyAlias = 'linguacap-upload'
$passwordVariable = 'LINGUACAP_CLE_ANDROID_MDP'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$keyDirectory = Join-Path $root '.travail\android'
$keyFile = Join-Path $keyDirectory 'linguacap-upload.jks'

function Find-Keytool {
    $jabba = Join-Path $env:USERPROFILE '.jabba\jdk\system@21.0.9\bin\keytool.exe'
    if (Test-Path -LiteralPath $jabba -PathType Leaf) { return $jabba }
    $command = Get-Command keytool -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Source }
    throw 'keytool introuvable : installez un JDK 17 ou plus récent (ou ajoutez son dossier bin au PATH), puis relancez.'
}

function ConvertTo-PlainPassword([Security.SecureString]$Secure) {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Get-CertificateFingerprint([string]$Keytool) {
    $pem = (& $Keytool -exportcert -rfc -keystore $keyFile -alias $keyAlias '-storepass:env' $passwordVariable) -join "`n"
    if ($LASTEXITCODE -ne 0 -or -not ($pem -match '(?s)-----BEGIN CERTIFICATE-----(.+?)-----END CERTIFICATE-----')) {
        throw 'Impossible de lire le certificat : mot de passe incorrect ou fichier de clé endommagé.'
    }
    $certificate = [Convert]::FromBase64String(($Matches[1] -replace '\s', ''))
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try { $hash = $sha256.ComputeHash($certificate) } finally { $sha256.Dispose() }
    return (($hash | ForEach-Object { $_.ToString('X2') }) -join ':')
}

function Send-GitHubSecret([string]$GitHub, [string]$Name, [string]$Value) {
    # La valeur passe par l'entrée standard, sans saut de ligne final : elle n'apparaît ni dans la ligne de
    # commande ni dans l'historique. Valeurs ASCII uniquement (mot de passe contrôlé, base64, alias).
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $GitHub
    $start.Arguments = "secret set $Name --repo $repository"
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = $true
    $process = [System.Diagnostics.Process]::Start($start)
    try {
        $process.StandardInput.Write($Value)
        $process.StandardInput.Close()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { throw "Envoi du secret $Name refusé par GitHub." }
    } finally {
        $process.Dispose()
    }
}

# Prérequis vérifiés avant toute saisie.
$keytool = Find-Keytool
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
if (-not (Test-Path -LiteralPath $gh -PathType Leaf)) {
    throw "GitHub CLI introuvable ($gh) : installez-la depuis https://cli.github.com, lancez « gh auth login », puis relancez."
}
& $gh auth status --hostname github.com
if ($LASTEXITCODE -ne 0) { throw 'GitHub CLI n''est pas connectée : lancez « gh auth login », puis relancez ce script.' }

$keyExists = Test-Path -LiteralPath $keyFile
if ($SecretsSeulement -and -not $keyExists) {
    throw "Aucune clé à renvoyer : $keyFile n'existe pas. Lancez le script sans -SecretsSeulement pour la créer."
}
if (-not $SecretsSeulement -and $keyExists) {
    throw "Une clé d'envoi existe déjà : $keyFile. Elle n'est jamais écrasée. Pour renvoyer ses secrets à GitHub : -SecretsSeulement."
}

Write-Host ''
Write-Host "Clé d'envoi Android LinguaKarl : $keyFile"
Write-Host "Outil de clé : $keytool"
Write-Host ''

$password = $null
try {
    if ($SecretsSeulement) {
        $password = ConvertTo-PlainPassword (Read-Host -AsSecureString 'Mot de passe de la clé existante')
        Set-Item -Path "Env:$passwordVariable" -Value $password
        & $keytool -list -keystore $keyFile -alias $keyAlias '-storepass:env' $passwordVariable | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'La clé ne s''ouvre pas avec ce mot de passe.' }
    } else {
        Write-Host 'Choisissez un mot de passe d''au moins 12 caractères sans accent, sans espace au début ni à la fin.'
        Write-Host 'Rangez-le aussitôt dans un gestionnaire de mots de passe : il n''est affiché nulle part.'
        $password = ConvertTo-PlainPassword (Read-Host -AsSecureString 'Mot de passe de la nouvelle clé')
        $confirmation = ConvertTo-PlainPassword (Read-Host -AsSecureString 'Confirmez le mot de passe')
        $same = $password -ceq $confirmation
        $confirmation = $null
        if (-not $same) { throw 'Les deux saisies diffèrent : aucune clé créée.' }
        if ($password.Length -lt 12) { throw 'Mot de passe trop court (12 caractères au moins) : aucune clé créée.' }
        if ($password -ne $password.Trim()) { throw 'Mot de passe avec un espace au début ou à la fin : aucune clé créée.' }
        # Le format PKCS12 du JDK n'accepte que des mots de passe ASCII (« Password is not ASCII »).
        if ($password -cmatch '[^\x20-\x7E]') {
            throw 'Mot de passe avec des lettres accentuées ou d''autres caractères non ASCII : utilisez lettres sans accent, chiffres et ponctuation courante. Aucune clé créée.'
        }

        New-Item -ItemType Directory -Force -Path $keyDirectory | Out-Null
        Set-Item -Path "Env:$passwordVariable" -Value $password
        # PKCS12 : la clé privée est protégée par le mot de passe du fichier (ANDROID_KEY_PASSWORD = ANDROID_KEYSTORE_PASSWORD).
        & $keytool -genkeypair -v -storetype PKCS12 -keystore $keyFile -alias $keyAlias `
            -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=LinguaKarl, O=LinguaKarl' '-storepass:env' $passwordVariable
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $keyFile -PathType Leaf)) {
            throw 'keytool n''a pas pu créer la clé.'
        }
        Write-Host ''
        Write-Host "Clé créée : $keyFile" -ForegroundColor Green
    }

    $fingerprint = Get-CertificateFingerprint $keytool
    Write-Host ''
    Write-Host 'Empreinte SHA-256 du certificat de la clé d''envoi (publique, à transmettre pour assetlinks.json) :'
    Write-Host $fingerprint -ForegroundColor Cyan
    Write-Host ''

    Write-Host "Envoi des secrets au dépôt $repository…"
    Send-GitHubSecret $gh 'ANDROID_KEYSTORE_BASE64' ([Convert]::ToBase64String([IO.File]::ReadAllBytes($keyFile)))
    Send-GitHubSecret $gh 'ANDROID_KEYSTORE_PASSWORD' $password
    Send-GitHubSecret $gh 'ANDROID_KEY_ALIAS' $keyAlias
    Send-GitHubSecret $gh 'ANDROID_KEY_PASSWORD' $password
} finally {
    Remove-Item -Path "Env:$passwordVariable" -ErrorAction SilentlyContinue
    $password = $null
}

Write-Host ''
Write-Host 'Terminé. Secrets GitHub enregistrés : ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.' -ForegroundColor Green
Write-Host "1. Sauvegardez maintenant $keyFile et son mot de passe hors de ce PC (coffre de mots de passe)."
Write-Host '   Sans eux, il faut demander à Google de réinitialiser la clé d''envoi (Play Console › Intégrité de l''application).'
Write-Host '2. Lancez le workflow « Application Android » (GitHub › Actions) pour obtenir l''AAB signé.'
Write-Host '3. Transmettez l''empreinte ci-dessus, avec celle de la clé de signature de l''application lue dans la Play Console.'
