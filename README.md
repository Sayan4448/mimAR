# Mime

Capture de mouvement sans marqueurs, avec une simple caméra, sur PC (Windows) et Android. Tout le calcul se fait sur l'appareil. Une vidéo est effacée dès que sa capture est finie, sauf si on demande dans les réglages de la garder sur l'appareil.

## Lancer et construire

- `npm install` puis `npm run dev` : version navigateur ; `npm run pc` : application PC.
- `npm run pc:win` : installateur Windows dans `release/`, à lancer sous Windows.
- `npm run android` : APK. Augmenter `versionCode` et `versionName` dans `android/app/build.gradle` à chaque version. Il faut Node 24, le SDK Android 37, et la clé de signature : `MIME_KEYSTORE` (chemin) et `MIME_KEYPASS` (mot de passe).

## Publier

1. Pousser l'APK signé, seul, sur la branche `apk`.
2. Changer `version` dans `package.json` et pousser sur `main` : GitHub fabrique la version Windows et publie les deux dans une release.

Les versions installées cherchent la dernière release au démarrage. Sur PC, la mise à jour se télécharge puis s'installe d'un clic. Sur Android, Mime ouvre le téléchargement et le téléphone demande confirmation. Le dépôt doit être public pour que cela marche.

## Tester

- `npm test` : calculs (lissage, déplacement, association de prises, squelette).
- `test/browser.cjs`, `test/flow.cjs`, `test/electron.cjs` : vraies vidéos et parcours complet, via Playwright.
- `test/phone.cjs` : côté téléphone (scan du QR, film, envoi au PC, projet .mime, vidéo du personnage).
- `test/measure.cjs` : stabilité et vitesse du suivi, pour comparer deux versions. `test/hands.cjs`, `test/tongue.cjs` : doigts et langue. `test/look.cjs` : captures de chaque écran.
- `test/blender.py` : ouvre un export dans Blender (`pip install bpy`).

## Où est quoi

| Fichier | Rôle |
|---|---|
| `src/analyze.ts` | Vidéo vers points et expressions (MediaPipe), modes, bascule auto |
| `src/process.ts` | Trous, lissage, déplacement dans la pièce, sauts |
| `src/compose.ts` | Montage : prises par piste, fondus, retouches |
| `src/retarget.ts` | Points vers squelette, quel que soit le personnage |
| `src/avatars.ts`, `src/stage.ts` | Personnages et scène 3D |
| `src/mouth.ts` | Langue, lue dans les couleurs de la bouche (expérimental) |
| `src/facetext.ts` | Retouches du visage en texte, à donner à une IA |
| `src/store.ts`, `src/settings.ts`, `src/updates.ts` | Projets, réglages, mises à jour |
| `src/export.ts`, `electron/blender.cjs` | GLB, points, CSV, et `.blend` avec le Blender installé |
| `src/link.ts`, `electron/server.cjs` | Liaison téléphone vers PC par QR code |

## Ce qui est réutilisé

- MediaPipe Tasks Vision et ses modèles (Google, Apache 2.0), three.js, three-vrm, jsQR (Apache 2.0), node-qrcode, Capacitor, Electron (MIT), Mediabunny (MPL 2.0), police Bricolage Grotesque (OFL).
- Personnages : mannequin et robot de Quaternius / Tomás Laulhé (CC0), humaine du projet TalkingHead faite avec MPFB (CC0), manga de pixiv Inc. (VRM Public License 1.0, redistribution et modification autorisées).
- FreeMoCap a servi d'inspiration seulement : aucun code repris (sa licence AGPL imposerait la même licence à Mime).
