# Accordia - Tuner & Tempéraments

Application mobile et web pour musiciens combinant accordeur de précision, tempéraments historiques, dictionnaire d'accords interactif, lecteur de tablatures/paroles avec transposition, import PDF/Image par OCR et synchronisation avec votre compte Google Drive personnel.

## Télécharger l'application Android (`.apk`) depuis GitHub Releases

1. Ouvrez la page **Releases** à droite de votre dépôt GitHub (section **Releases**).
2. Cliquez sur la dernière version publiée et téléchargez directement **`Accordeur-Virtuose.apk`**.
3. Ouvrez le fichier `.apk` sur votre téléphone ou tablette Android pour l'installer.

> Chaque push sur `main` (ou exécution manuelle dans l'onglet **Actions**) génère et publie automatiquement un nouvel `.apk` ainsi que le paquet de mise à jour OTA dans **Releases**.

---

## Mises à jour automatiques sans re-télécharger l'APK

Une fois l'application installée sur mobile ou tablette :
- Ouvrez **Paramètres → Mises à jour GitHub en direct**.
- L'application vérifie la dernière Release sur votre dépôt GitHub et installe les nouvelles fonctionnalités en direct (Over-The-Air via `web-update-bundle.zip`), sans devoir re-télécharger ni réinstaller l'APK.

---

## Sauvegarde sur Compte Google (Google Drive)

- Ouvrez **Paramètres → Compte Google & Drive Personnel** et connectez-vous avec **Google**.
- Vos tablatures, paroles, accordages personnalisés, sessions d'accordage et réglages sont stockés directement dans l'espace privé de **votre Google Drive** (aucune base de données Firebase partagée).

---

## Compilation locale

```bash
npm install
npm run lint
npm run build
npx cap sync android
```

Puis dans Android Studio (`npm run cap:open`) ou via Gradle :

```bash
cd android
./gradlew assembleDebug
```
