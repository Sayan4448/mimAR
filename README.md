# Mime

Capture de mouvement sans marqueurs, avec une simple caméra, sur PC (Windows) et Android. Tout le calcul se fait sur l'appareil. Les vidéos restent en mémoire vive et ne sont jamais enregistrées.

## Lancer et construire

- `npm install` puis `npm run dev` : version navigateur ; `npm run pc` : application PC.
- `npm run pc:win` : application Windows dans `release/` (`Mime-1.0.0.exe` sans installation, et `.zip`).
- `npm run android` : APK. Il faut Node 24, le SDK Android 37, et la clé de signature : `MIME_KEYSTORE` (chemin) et `MIME_KEYPASS` (mot de passe).

## Tester

- `npm test` : calculs (lissage, déplacement, association de prises, squelette).
- `test/browser.cjs`, `test/flow.cjs`, `test/electron.cjs` : vraies vidéos et parcours complet, via Playwright.
- `test/phone.cjs` : côté téléphone (scan du QR, film, envoi au PC, projet .mime, vidéo du personnage).
- `test/blender.py` : ouvre un export dans Blender (`pip install bpy`).

## Où est quoi

| Fichier | Rôle |
|---|---|
| `src/analyze.ts` | Vidéo vers points et expressions (MediaPipe), modes, bascule auto |
| `src/process.ts` | Trous, lissage, déplacement dans la pièce, sauts |
| `src/compose.ts` | Montage : prises par piste, fondus, retouches |
| `src/retarget.ts` | Points vers squelette, quel que soit le personnage |
| `src/avatars.ts`, `src/stage.ts` | Personnages et scène 3D |
| `src/export.ts` | GLB pour Blender, points, CSV |
| `src/link.ts`, `electron/server.cjs` | Liaison téléphone vers PC par QR code |

## Ce qui est réutilisé

- MediaPipe Tasks Vision et ses modèles (Google, Apache 2.0), three.js, three-vrm, jsQR (Apache 2.0), node-qrcode, Capacitor, Electron (MIT), Mediabunny (MPL 2.0), police Bricolage Grotesque (OFL).
- Personnages : mannequin et robot de Quaternius / Tomás Laulhé (CC0), humaine du projet TalkingHead faite avec MPFB (CC0), manga de pixiv Inc. (VRM Public License 1.0, redistribution et modification autorisées).
- FreeMoCap a servi d'inspiration seulement : aucun code repris (sa licence AGPL imposerait la même licence à Mime).
