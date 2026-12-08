# Établi 3D

Application Android (PWA) pour **créer des pièces simples** et **modifier des fichiers STL / 3MF** directement sur téléphone, **même hors ligne**.

Lien : https://orlcode.github.io/etabli/

> PWA = « Progressive Web App » : une page web qui s'installe comme une vraie appli, avec son icône, sans passer par le Play Store.

## Fonctions (v0.9.2)

- **Plaque prénom, option « en creux »** (réglage « Lettres » du modèle) : plaque lisse avec le prénom en creux léger (jeu réglable autour des lettres) + lettres à coller générées à côté, en une autre couleur (3MF : deux pièces).
- **Italique** pour tous les textes (forme Texte, plaque prénom, plaque à incruster).
- **Aide intégrée** : touche le petit « ? » à côté d'une forme ou d'un réglage pour lire une explication simple avec un exemple.

**Modèles prêts à remplir** (onglet « Modèle ») : Plaque prénom, Support à outils, Boîte avec couvercle, **Charnière**, **Clip à câble**, **Boîtier à vis**, **Support téléphone**.

- **Plaque prénom** : texte en relief (polices du téléphone), forme festonnée / rectangle / ovale, cadre, trous de fixation, 3 couleurs (cadre, fond, lettres).
- **Support à outils** : rangée de trous à diamètre croissant, diamètres gravés.
- « Détacher le modèle » rend chaque forme modifiable à la main.

**Couleurs** : chaque forme qui ajoute a une couleur. Export 3MF = une pièce par couleur (multicolore dans ElegooSlicer / OrcaSlicer) ; export STL = un seul bloc.


**La mallette** : Pavé (avec arrondi des angles), Cylindre / Tube, Trou, Cône, Sphère, Texte (relief ou gravure), **Prisme** (3 à 12 côtés, cote sur plats ou sur angles, trou central), **Trou de vis**, et Fichier (un STL/3MF comme forme).
- Chaque forme **ajoute** de la matière, la **creuse**, (l'ancien mode « Commun » n'est plus proposé mais les vieux projets qui l'utilisent fonctionnent toujours). Les formes sont calculées dans l'ordre de la liste.
- **Trou de vis** M2 à M8 : passage, fraisé (90°), lamé, logement d'écrou hexagonal, insert laiton à chaud, taraudé. Les diamètres viennent d'un tableau (`SCREWS` dans `shapes.js`), le jeu de la pièce s'y ajoute. Bouton pour mettre la tête en haut ou en bas.
- **Filetage** (vis) et **Taraudage** (écrou) : Ø extérieur, pas, longueur, nombre de tours, 1 à 4 filets, sens droite ou gauche, profil métrique 60° ou trapèze 30°, chanfrein d'entrée ; boutons M3 à M30. Pour une vis et un écrou imprimés : mêmes Ø, pas et profil, et un jeu de 0,3 à 0,4 mm.
- **Alignement** : dans l'onglet Cotes, « Aligner sur une autre forme » cale la forme choisie sur une autre (ou sur toute la pièce) : début, centre, fin, ou juste contre elle (ex. posée dessus), axe par axe.
- **Groupes** : donne le même nom de groupe à plusieurs formes (onglet Cotes) pour les déplacer, les tourner de 90°, les dupliquer ou les supprimer ensemble.
- **Fusionner** : dans Cotes, coche d'autres formes qui ajoutent et fusionne-les en un seul bloc (même matière, ↶ annule). Le mode « Commun » n'est plus proposé.
- **Esquisse 2D** : dessine un contour au doigt (touche pour ajouter un point, glisse pour le déplacer, X/Y précis), puis **extrusion** (épaisseur) ou **révolution** (un profil qui tourne : vase, bobine, bouton…). Formes et profils prêts.
- **Chanfrein / congé sur arêtes choisies** (pavé) : touche les arêtes à traiter, choisis la taille.
- **Coque creuse** : vide un pavé, cylindre, cône, sphère ou prisme avec une épaisseur de paroi, fermé ou ouvert dessus / dessous.
- **Variantes** : enregistre plusieurs jeux de cotes nommées (« petit », « grand ») et passe de l'un à l'autre.
- **Couper en deux** (onglet Exporter) : coupe la pièce par un plan, avec plots d'assemblage, moitiés posées à plat, export STL ou 3MF.
- **Jeu d'impression** : jeu par défaut des nouvelles pièces (Réglages) et boutons Serré / Normal / Large.
- **Répétition** : en grille (X, Y et Z, une seule ligne = réseau linéaire) ou en cercle (nombre, rayon, angle total : tour complet ou arc).
- **Symétrie (miroir)** par le plan X, Y et/ou Z, à la position choisie ; la copie retournée suit l'original.
- **Corbeille rapide** : quand une forme est choisie dans la vue 3D, un bouton 🗑 apparaît à côté d'elle pour la supprimer (↶ pour annuler).
- **Tableau des cotes** de la forme choisie : dimensions, position du centre de la forme (X, Y, Z), rotation en degrés, boutons − / +.
- **Jeu de la pièce** : ajouté automatiquement au diamètre / à la largeur des formes qui creusent.
- Toucher une forme dans la vue 3D la sélectionne (elle apparaît en transparence : bleu = ajoute, rouge = creuse).
- Annuler / Rétablir, dupliquer, monter / descendre dans la liste.
- Alerte si la pièce dépasse du plateau ou passe sous le plateau.
- **📏 Mesurer** : touche un trou ou un cylindre → Ø, centre, profondeur, axe ; bouton « Boucher ce trou » ; distance entre deux points touchés.
- Export **STL** ou **3MF**. Projets enregistrés dans le téléphone.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | Les écrans et leur apparence |
| `app.js` | Le chef d'orchestre : relie les boutons aux calculs |
| `shapes.js` | La mallette : fabrication des formes |
| `csg.js` | Additionner / soustraire des formes (découpe + test « dedans / dehors » par rayon) |
| `csg-eval.js` | Enchaîne les formes dans l'ordre |
| `csg-worker.js` | Fait le calcul en arrière-plan (l'écran reste fluide) |
| `viewer.js` | La vue 3D (WebGL) et la sélection au doigt |
| `geometry.js` | Petits calculs : taille, volume, rayon |
| `text.js` | Transforme un texte en volume (contours de la police) |
| `polygon.js` | Formes plates : trous, triangulation, extrusion |
| `templates.js` | Les modèles (plaque prénom, support à outils) |
| `measure.js` | Outil Mesurer : reconnaît un trou, son axe et son diamètre |
| `stl.js`, `threemf.js`, `zip.js` | Lire / écrire les fichiers |
| `storage.js` | Enregistrer les projets dans le téléphone (IndexedDB) |
| `sw.js` | Service worker : fonctionnement hors ligne et mises à jour |

Aucune bibliothèque extérieure : tout le code est ici, lisible et commenté.

## Publier une mise à jour

1. Sur GitHub, dans le dépôt : **Add file → Upload files**, sélectionner tous les fichiers, **Commit changes** (les fichiers existants sont remplacés).
2. Le numéro `VERSION` en haut de `sw.js` doit avoir changé (c'est ce qui déclenche la mise à jour sur les téléphones).
3. Les téléphones récupèrent la nouvelle version à la prochaine ouverture avec réseau ; elle s'active au retour à la liste des projets.

## Feuille de route

- **v0.4** : chanfreins / congés, réseau de trous, cotes nommées réutilisables, autres modèles
- **v0.5** : réseaux linéaire / circulaire, symétrie, trous de vis normalisés, prisme, mode « commun », corbeille rapide
- **v0.6** : filetages (pas, nombre de tours, longueur)
