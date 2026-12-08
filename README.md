# Établi 3D

Application Android (PWA) pour **ouvrir, mesurer, redimensionner, orienter et exporter** des fichiers STL et 3MF directement sur téléphone, **même hors ligne**.

> PWA = « Progressive Web App » : une page web qui s'installe comme une vraie appli, avec son icône, sans passer par le Play Store.

## Fonctions (v0.1.0)

- Ouvrir un **STL** (binaire ou texte) ou un **3MF** (y compris ceux d'ElegooSlicer / OrcaSlicer / Bambu Studio, avec unités converties en mm)
- Vue 3D : 1 doigt pour tourner, 2 doigts pour zoomer et déplacer, double appui pour recentrer
- **Tableau des cotes** : taper une cote en mm ou en %, avec cadenas des proportions
- Rotation par quarts de tour, pièce toujours posée à plat et centrée
- Alerte si la pièce dépasse du plateau (taille réglable)
- Export **STL** ou **3MF**
- Projets enregistrés dans le téléphone (rien n'est envoyé sur internet)

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html` | La structure des écrans |
| `style.css` | L'apparence |
| `js/app.js` | Le chef d'orchestre : relie les boutons aux calculs |
| `js/viewer.js` | La vue 3D (WebGL) |
| `js/geometry.js` | Calculs : taille, rotation, échelle, volume |
| `js/stl.js` | Lire / écrire le STL |
| `js/threemf.js` | Lire / écrire le 3MF |
| `js/zip.js` | Dézipper / zipper (un 3MF est un zip) |
| `js/storage.js` | Enregistrer les projets dans le téléphone (IndexedDB) |
| `sw.js` | Service worker : fonctionnement hors ligne |
| `manifest.webmanifest` | Nom, icône, couleurs pour l'installation |

Aucune bibliothèque extérieure : tout le code est ici, lisible et commenté.

## Publier sur GitHub Pages

1. Sur github.com : **New repository** → nom `etabli` → **Public** → *Create repository*.
2. Clique sur **uploading an existing file**, puis glisse **le contenu** du dossier `etabli` (pas le dossier lui-même : `index.html` doit être à la racine). → *Commit changes*.
3. **Settings** → **Pages** → *Source* : `Deploy from a branch` → *Branch* : `main` et `/ (root)` → *Save*.
4. Après 1 à 2 minutes, l'appli est en ligne sur : `https://orlcode.github.io/etabli/`

## Installer sur le téléphone

1. Ouvre le lien dans **Chrome**.
2. Bouton **« Installer l'appli sur ce téléphone »** dans l'appli, ou menu ⋮ → **Installer l'application**.
3. L'icône apparaît sur l'écran d'accueil. Elle marche ensuite sans réseau.

## Publier une mise à jour

Remplacer les fichiers modifiés sur GitHub **et** changer le numéro `VERSION` en haut de `sw.js` (ex. `etabli-v0.1.1`). Les téléphones récupèrent la nouvelle version à la prochaine ouverture avec réseau (parfois il faut fermer et rouvrir l'appli deux fois).

## Feuille de route

- **v0.2** : modèles personnalisables (plaque prénom, support d'outils)
- **v0.3** : mallette libre (cube, cylindre, trou, addition / soustraction)
- **v0.4** : retouche de fichiers importés (percer, combler, couper)
