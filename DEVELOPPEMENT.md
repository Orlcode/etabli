# Établi 3D — Journal de développement

> **À lire en premier par Claude (ou tout développeur) avant de modifier l'appli.**
> Ce fichier résume ce qui existe, pourquoi c'est fait ainsi, et comment travailler sans rien casser.

## L'appli en bref

- **PWA** (application web installable, hors ligne) pour **Android**, utilisée par le propriétaire du dépôt et un proche.
  Lien : https://orlcode.github.io/etabli/ — hébergée par **GitHub Pages** (branche `main`, racine).
- Sert à **créer des pièces simples** à imprimer en 3D et à **modifier des fichiers STL / 3MF** (redimensionner, percer, boucher, remplir, graver…).
- **Usage privé** : pas de store, pas de compte, pas de serveur. Les projets restent dans le téléphone (IndexedDB).
  Le site demande aux moteurs de recherche de ne pas le référencer (`robots.txt` + balise `noindex`).
- **Aucune bibliothèque extérieure** : tout est écrit à la main (vue 3D WebGL, opérations booléennes, lecture/écriture STL/3MF, texte 3D…).

## Règles de travail (à respecter)

1. **Langue et style** : interface et commentaires **en français**, simples, pour un débutant. Tutoyer l'utilisateur.
   Expliquer avec des mots clairs, traduire tout terme technique entre parenthèses.
2. **Structure à plat** : tous les fichiers de l'appli à la racine (pas de sous-dossier), sauf `tests/`.
3. **Pas de dépendance** : ne pas ajouter de bibliothèque ni de CDN. L'appli doit marcher hors ligne.
4. **Chaque version** :
   - changer `VERSION` dans `app.js` **et** dans `sw.js` (sinon les téléphones ne se mettent pas à jour) ;
   - ajouter tout nouveau fichier à la liste `FILES` de `sw.js` ;
   - lancer **tous les tests** (voir plus bas) ;
   - noter la version dans l'historique ci-dessous.
5. **Données personnelles** : le dépôt est **public** : n'y mettre aucun nom, prénom ni information personnelle
   (même comme valeur par défaut ou dans un test).
6. **Anciens projets** : ne jamais casser l'ouverture des projets déjà enregistrés dans les téléphones.
   Les formes anciennes sont complétées à l'ouverture par `normalizeObjects()` (app.js) ; les migrations
   `migrateV1` / `migrateV2` convertissent les très anciens formats.

## Règles de calcul importantes

- **Position d'une forme = son CENTRE** (X, Y, Z), plus précisément le centre de sa boîte englobante après rotation.
  « Poser sur le plateau » calcule le Z qui met le dessous à 0.
  Attention : pour une forme non symétrique tournée (ex. un cône incliné), ce centre n'est pas le milieu de l'axe
  (voir le calcul de décalage dans `plugHole()`).
- Une forme qui **ajoute** garde son **dessous fixe** quand on change sa taille ou sa rotation (logique dans `change()`).
- Les formes sont calculées **dans l'ordre de la liste** : une forme « creuse » retire la matière des formes
  « ajoute » placées **au-dessus** d'elle ; une forme « ajoute » placée en dessous peut reboucher.
  Les formes « creuse » s'appliquent à **toutes les couleurs** (parties).
- **Jeu de la pièce** (0,2 mm par défaut) : ajouté au diamètre / à la largeur des formes qui creusent
  (`effectiveParams` dans shapes.js), + `SUB_EPS` pour éviter les peaux infiniment fines.
- **Couleurs** : `part` = numéro de la palette (`PALETTE` dans templates.js, les 6 premières ne doivent pas changer de place)
  ou code libre `#RRGGBB`. Export 3MF = une pièce par couleur ; export STL = tout fusionné.
- **Formules** : une case qui commence par `=` est une formule (`expr.js`, **jamais d'eval**), rangée dans `obj.ex`,
  recalculée à chaque modification à partir des **cotes nommées** (`project.vars`).

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | Écrans et apparence |
| `app.js` | Chef d'orchestre : état, interface, onglets, annuler/rétablir, mesure, remplissage, export |
| `viewer.js` | Vue 3D WebGL, gestes (tourner, zoomer, glisser une forme), sélection au doigt, fantôme |
| `shapes.js` | La mallette : fabrication des formes (pavé, cylindre/tube, cône, sphère, texte, plaque, fichier, trous de vis, prisme, filetage…), bords chanfrein/arrondi |
| `csg.js` | Opérations booléennes maison : union, soustraction, intersection (découpe locale + test « dedans/dehors » par lancer de rayon) |
| `csg-eval.js` / `csg-worker.js` | Enchaîne les formes ; calcul en arrière-plan (Web Worker) |
| `polygon.js` | Formes plates : triangulation (oreilles + ponts de trous), extrusion |
| `text.js` | Texte → volume (canvas + marching squares) ; polices du téléphone + polices importées |
| `hull.js` | Enveloppe convexe (sert au « Remplissage » rogné à la surface) |
| `measure.js` | Outil Mesurer : reconnaît trous droits et fraisés (cylindre + cône), axe, diamètre |
| `templates.js` | Modèles (plaque prénom, support à outils, boîte avec couvercle) + palette de couleurs |
| `expr.js` | Formules sûres pour les cotes nommées |
| `geometry.js` | Petits calculs : boîte englobante, volume, rayon |
| `ui.js` | Petits outils d'interface (v0.16) : blocs repliables (`foldSections`), aides sur une ligne, défilement par onglet, appui long, vibration, icônes SVG (`ICONS`, `paintIcons`) |
| `orient.js` | Rotations libres : matrice ↔ angles X/Y/Z, repère d'une face, « tourner plusieurs formes ensemble » (poser à plat, coller sur une face) |
| `stl.js`, `threemf.js`, `zip.js` | Lire / écrire STL, 3MF (avec couleurs et pièces multiples), ZIP |
| `storage.js` | IndexedDB (projets, fichiers importés, polices) + réglages (localStorage) |
| `sw.js` | Service worker : hors ligne + mises à jour (cache versionné, téléchargement forcé `cache: 'reload'`) |

## Filetages (v0.6)

- Type `thread` dans `shapes.js` (`makeThread`) : une seule surface en hélice (grille de points dont les lignes suivent l'hélice), coupée net aux deux bouts. Pas de calcul booléen pour fabriquer le filet.
- « Filetage » = mode ajoute (vis) ; « Taraudage » = même forme en mode creuse (le jeu s'ajoute au Ø, le Ø intérieur est ignoré). Pour une vis imprimée qui entre dans un taraudage imprimé : mêmes Ø, pas et profil, jeu 0,3–0,4 mm (le test `thread.mjs` vérifie qu'à 0,2 mm une vis M10 ne chevauche pas son écrou).
- Cotes : Ø extérieur `D`, pas `P`, longueur `H`, tours `T` (0 = toute la longueur, filet en haut), Ø intérieur `Di`. Réglages : profil, nombre d'entrées (1–4), sens, chanfrein.
- `setParam()` refuse une cote qui rend le filet impossible (message de `makeThread`).
- Le filet à gauche est le miroir du filet à droite.
- Non testé sur un vrai Android ni imprimé : les tests tournent dans Chrome (taille téléphone, rendu logiciel).

## v0.8 : points à connaître

- **Découpe** (`cut.js`) : coupe chaque couleur par un plan (intersection avec deux grands pavés), pose les plots sur la moitié basse (côté − de l'axe) et perce la moitié haute (Ø plot + 2 × jeu). Un plot n'est posé que si 9 points du cylindre (à 3 hauteurs) sont dans la matière (lancer de rayon). Mise à plat = rotation (jamais un miroir) pour que la face de coupe soit sur le plateau.
- **Esquisse** : `f.pts` = contour fermé ; extrusion `p.H`, révolution `p.A` (profil X ≥ 0 autour de l'axe vertical). `checkSketch()` refuse un contour qui se croise ou sans surface. Le jeu de la pièce n'est PAS appliqué à une esquisse.
- **Arêtes choisies** : `o.edges = {k:[clés], s, kind}` ; chaque arête est enlevée par soustraction d'un prisme (`edgeCutter`). Réservé au pavé sans arrondi ni bords dessus/dessous.
- **Coque creuse** : `o.shell = {t, open}` ; la forme moins la même forme rétrécie de `t`. Pavé, cylindre plein, cône, sphère, prisme.
- **Modèles** : `charniere`, `clip`, `boitier`, `supporttel` dans `templates.js` (les formes « creuse » doivent venir AVANT l'axe de la charnière pour ne pas le percer).
- Non testé sur un vrai Android ; aucune de ces pièces n'a été imprimée (jeux de la charnière à valider sur une vraie imprimante).

## Coller / outils (v0.10–0.11) : points à connaître

- `o.up` = normale (vers l'extérieur) de la face où la forme est collée. Absent = forme « droite » (dessous vers le bas). Modifier une rotation à la main dans Cotes efface `o.up`.
- Tourner plusieurs formes ensemble : `turnObjects(objs, q, c)` (app.js) tourne chaque forme de la matrice `q` autour du point `c` et renvoie ses nouveaux angles et sa position (centre de la boîte tournée). Ne marche pas avec une répétition ou une symétrie (`canTurn` refuse).
- `o.wrap` (épouser) : la position / rotation restent celles de la forme « à plat » ; `flatPoly()` sert pour garder le dessous ou le côté collé en place. La projection est dans l'axe de la face (pas un enroulement : sur un cylindre étroit, les lettres du bord s'étirent).
- Un outil = des formes normales + `o.tool`. Les retouches à la main d'une forme d'outil sont perdues si on change un réglage de l'outil (prévenu dans l'aide du bloc).

## Tests


Les tests sont dans `tests/`. Ils demandent Node.js, Python 3 + Playwright et Google Chrome.

```bash
# 1) Servir l'appli (depuis la racine du dépôt), dans un terminal à part
python3 -m http.server 8767

# 2) Tests du moteur (Node) — depuis le dossier tests/
cd tests
for f in *.mjs; do node "$f"; done      # aucune ligne ne doit contenir OUVERT / FAIL / ✗

# 3) Tests de l'appli dans Chrome (taille téléphone)
for f in *.py; do python3 "$f"; done   # chaque test doit finir par « ERR [] » ou « ERREURS: [] »
# Variables possibles : ETABLI_URL (défaut http://localhost:8767/), ETABLI_OUT (défaut /tmp/etabli-tests)
```

`thread.mjs` (moteur) et `test_v6.py` (appli) couvrent les filetages ; `test_v7.py` l'alignement ; `test_v71.py` les groupes ; `test_v72.py` la fusion ; `cut.mjs`, `templates_v8.mjs` et `test_v8_*.py` la v0.8 (variantes, découpe, esquisse, arêtes, modèles, jeu, coque). `test_v42.py` importe une police de test : adapter le chemin `FONT` à une police .ttf présente sur la machine.

## Historique des versions

| Version | Contenu |
|---|---|
| 0.1 | Ouvrir / voir / mesurer / redimensionner / orienter / exporter un STL ou 3MF ; installable, hors ligne |
| 0.2 | Mallette (pavé, cylindre, trou, cône, sphère, fichier), ajouter / creuser, tableau des cotes, jeu, annuler, calcul en arrière-plan |
| 0.2.1 | Outil Mesurer + « Boucher ce trou » |
| 0.2.2 | Position = centre ; correctif des mises à jour (vieux fichiers en cache) |
| 0.3 | Texte 3D, modèles Plaque prénom et Support à outils, couleurs, export 3MF multicolore |
| 0.4 | Bords chanfrein/arrondi, répétition grille/cercle, cotes nommées + formules, déplacer au doigt, « Placer ici », modèle Boîte avec couvercle ; 11 corrections après relecture |
| 0.4.1 | Mesure et bouchage des trous **fraisés** et inclinés |
| 0.4.2 | « Remplir cette zone » (forme rognée à la surface), polices importées, palette 18 couleurs + couleur libre, panneau réglable, mise en page grand écran |
| 0.5 | Corbeille rapide sur la forme touchée, réseaux 3D (grille X/Y/Z, arc), symétrie (miroir), trous de vis M2–M8, prisme, mode « ∩ Commun » |
| 0.5.1 | Texte par défaut de la plaque : « Prénom » (pas de donnée personnelle dans le dépôt) ; tests ajoutés au dépôt ; ce journal |
| 0.6 | **Filetages** : forme « Filetage » (vis) et « Taraudage » (écrou), pas, longueur, nombre de tours, 1 à 4 filets, sens droite/gauche, profil métrique 60° ou trapèze 30°, chanfrein d'entrée, boutons M3 à M30 |
| 0.6.1 | Correctif : les boutons de tailles M3–M30 étaient des carrés blancs illisibles (bouton sans style de base) |
| 0.7.0 | **Alignement** : dans Cotes, caler la forme choisie sur une autre forme (ou sur toute la pièce) : début / centre / fin, ou « juste avant / après » (posée contre) sur X, Y, Z |
| 0.7.1 | **Groupes** : donner le même nom de groupe à plusieurs formes (champ `group`) pour les déplacer, tourner de ±90° (autour de Z, centre du groupe), dupliquer ou supprimer ensemble |
| 0.7.2 | **Fusionner** : bouton qui remplace plusieurs formes « ajoute » cochées par un seul bloc (forme Fichier, même matière). Le mode « Commun » n'est plus proposé (les anciens projets qui l'utilisent s'ouvrent toujours, `mode: 'int'` reste calculé) |
| 0.8.0 | **Variantes** de cotes nommées (jeux de valeurs « petit / grand ») ; **Découpe en deux** avec plots d'assemblage (`cut.js`, onglet Exporter) ; **Esquisse 2D** extrudée ou tournée (type `sketch`) ; **chanfreins / congés sur arêtes choisies** (pavé, `o.edges`) ; **bibliothèque de pièces** (charnière, clip à câble, boîtier à vis, support téléphone) ; **jeu par défaut** réglable + boutons de jeu usuels ; **coque creuse** (`o.shell`) |
| 0.8.1 | **Aide intégrée** : petit « ? » à côté de chaque forme de la mallette et de chaque réglage / bloc de l'onglet Cotes (`help.js` : titre, explication simple, exemple). Les textes se modifient dans `help.js` (clés `forme:xxx`, `type.cle`, `section:xxx`). Un nouveau réglage ou une nouvelle forme = ajouter son texte (le test `test_v81_aide.py` vérifie que chaque cote a son « ? »). |
| 0.8.2 | **Pièces étanches pour les slicers** : `repair.js` recoupe les triangles là où un sommet voisin tombe sur leur arête (jonctions en T de la CSG) et soude les miettes de moins de 0,002 mm aux arêtes encore ouvertes ; appliqué à tout résultat (`evaluate`). Sans cela le STL d'une charnière avait 1858 arêtes « non-manifold ». Modèle plaque : le fond entre de 0,02 mm sous le cadre (deux formes qui se touchent seulement laissaient des faces cachées). Texte : points de contour à moins de 0,02 mm fusionnés. Test : `tests/manifold.mjs` (nœud) et `tests/test_v82_etanche.py` (navigateur, modèles avec texte). |
| 0.9.0 | **Plaque à incruster** (modèle `incruste` : plaque + creux de texte + lettres à coller à côté ; le texte creusé accepte `p.G` = élargissement des lettres de chaque côté, fait par un contour blanc dans `text.js`) ; option **Italique** (`f.italic`, `font: italic …` du canvas : vraie italique si la police en a une, sinon lettres penchées par le navigateur) ; `repair.js` : recoupe + soudure des miettes + doublons repliés. **Limite connue** : sur plaque ovale avec noms longs (surtout police machine) il peut rester quelques arêtes ouvertes (voir `tests/test_v90_incruste.py`, le calcul exact du creux sans CSG serait le correctif). |
| 0.9.1 | **Rapidité** : l'aperçu ne répare plus rien (0,1 s sur un gros STL importé au lieu de 40 s) ; la réparation d'étanchéité (`repair.js`, `healReport`) se fait **seulement à l'export** (STL, 3MF, découpe), dans le worker, avec avancement, limitée en passes/temps (15 à 20 s pour 60 000 triangles, avertissement s'il reste des arêtes). **ZIP64** : `zip.js` lit les archives ZIP64 (3MF de MakerWorld / Bambu Studio). Test : `tests/zip64.mjs`, `tests/test_v91_zip64.py`. **Limite** : plaque prénom ovale à cadre, STL en un bloc : ~50 micro-arêtes (les pièces par couleur du 3MF sont étanches). |
| 0.10.0 | **Vue en transparence** (bouton 👁 de la vue 3D : pièce à 30 % d'opacité + formes qui creusent en rouge pâle, `viewer.setXray` / `setHiddenShapes`) ; **Poser à plat** (bouton ⤓ : on touche une face, elle va sur le plateau ; toute la pièce ou seulement la forme / le groupe touché ; la face est ensuite remise droite, son plus long bord le long de X ou Y). Calculs de rotation dans `orient.js` (matrices 3×3 ↔ angles X/Y/Z). Test : `tests/test_v10_plat.py`. |
| 0.11.0 | **Coller sur une face** (onglet Cotes, bloc « Coller sur une face ») : on touche la face d'une autre forme (même un STL importé), la forme ou tout son groupe s'y pose à plat dans le bon sens (repère de la face : `frameForNormal`, un texte reste lisible) ; une forme qui creuse s'y enfonce (dessus qui affleure). La direction de la face est gardée dans `o.up` : glisser au doigt fait suivre la surface (`slideOnSurface`), ⟲ ⟳ tournent sur la face, « Décoller » remet droit ; si la taille change, le côté collé reste sur la face (`contactOf` dans `change()`). **Outils tout faits** (Mallette) : chaque modèle (`TEMPLATES`) s'ajoute à la pièce en cours comme un groupe ; ses formes gardent `o.tool = {id, kind, key, v}` et ses réglages se changent dans Cotes (`rebuildTool` refait les formes au même endroit, même collées de biais) ; une forme de modèle `apart: true` (lettres à coller de la plaque à incruster) reste à part sur le plateau. Tests : `tests/test_v101_coller.py`, `tests/test_v11_outils.py`. |
| 0.11.1 | La **plaque à incruster** devient une **option** du modèle Plaque prénom (réglage `style` = `incruste` : profondeur, jeu, épaisseur et écart des lettres à coller ; réglages propres à une option via `when` dans `templates.js`). Ancien modèle `incruste` gardé en alias caché pour les projets enregistrés. |
| 0.12.0 | **Épouser la surface** (case dans Cotes, `o.wrap`) : un texte, une esquisse ou une forme plate (pavé, cylindre, prisme, plaque) est projeté sur les formes qui ajoutent, dans la direction `o.up` (ou vers le bas). Relief : `(colonne ∩ pièce décalée de H) − pièce enfoncée de 0,05` ; gravure : `(colonne − pièce enfoncée de H) ∩ pièce` (`buildWrapped`, calcul CSG avec cache comme le Remplissage). Sans surface sous la forme, elle reste plate. Pendant un glisser au doigt, la forme est montrée à plat (projection refaite au lâcher). Test : `tests/test_v12_epouser.py`. |
| 0.13.0 | **Vues rapides** (bouton 🧭 : 3D, dessus, face, droite, gauche, arrière, dessous ; `viewer.setView`) ; **vue en coupe** (bouton ✂ : plan X/Y/Z + curseur, côté tourné vers soi enlevé au départ, ⇅ pour l'autre côté ; la puce graphique efface ce qui est d'un côté du plan (`uClip`), l'intérieur de la matière (faces vues de dos) est en rouge sombre ; la pièce n'est pas modifiée) ; **Centrer sur la face** (bloc « Coller sur une face » : la forme va au milieu de la face où elle est posée, `centerOnFace`). Test : `tests/test_v13_vues.py`. |
| 0.14.0 | **Mes outils** (Mallette, « Mes outils ») : bouton « Enregistrer comme outil » dans le bloc Groupe ; le groupe est gardé dans `state.settings.myTools` (localStorage), les formes STL copiées dans IndexedDB (`tool-…`) ; on l'ajoute ensuite à n'importe quelle pièce (`insertMyTool`), 🗑 pour l'effacer. **Aimantation** en glissant au doigt (`magnet`) : les bords et le milieu de la forme s'accrochent à ceux des autres formes (seuil selon le zoom), traits jaunes de repère (`viewer.setGuides`), distance affichée (« touche « X » » ou « écart avec « X » : ↔ … ↕ … mm ») ; case « Aimantation » dans Réglages (`settings.snap`). Test : `tests/test_v14_outils_perso.py`. |
| 0.15.0 | **Enrouler autour d'un cylindre** (Cotes, liste « Suivre la surface de la pièce » : À plat / Épouser / Enrouler ; `o.roll = {a, c, R}` mesuré par `cylinderUnder` sur la forme touchée, refusé sans cylindre) : la forme est courbée directement (`rollWarp`), sa largeur devient un arc de même longueur, l'épaisseur reste la même tout autour (relief enfoncé de 0,25 + 0,5 % de R, gravure qui dépasse d'autant). Le dessus et le dessous se correspondent par un agrandissement depuis l'axe : les parois restent planes, sinon la fusion laisse des fentes. Réparation à l'export : les petites fentes fermées (< 1 mm) qui restent sont bouchées (`patchSmallHoles` dans `repair.js`). Il peut rester quelques arêtes de quelques millièmes de mm là où deux lettres se touchent sur la surface (signalées à l'export). Test : `tests/test_v15_enrouler.py`. |
| 0.16.0 | **Interface plus légère** : onglet Cotes en **blocs repliables** (Dimensions, Position, Réglages ouverts ; les autres repliés, choix retenu dans localStorage `etabli-folds`, point orange = réglage en service ; `foldDims` dans app.js) ; **aides sur une ligne** (`.hint.small`, toucher pour lire) ; **Mallette** en 3 familles avec icônes SVG, aide par **appui long** (plus de pastilles « ? ») ; vue 3D : 4 boutons ronds (recentrer, vues, mesurer, ⋯) et **menu ⋯** (transparence, poser à plat, coupe ; point orange si l'un est en marche) ; **contour** de la forme choisie (arêtes vives, `sharpEdges` dans viewer.js, nettes devant, pâles derrière) ; **barre de la forme choisie** en bas de la vue (nom → Cotes, + / −, dupliquer, supprimer ; remplace la corbeille flottante, `placeQuickDel`) ; défilement gardé par onglet ; « Calcul… » devient une fine barre ; transitions et petite vibration ; accueil : « Mes projets » en haut s'il y en a, modèles en carrousel ; Exporter : découpe repliée (ouverte d'elle-même si la pièce dépasse du plateau). **Tests** : les tests ouvrent tous les blocs avec `localStorage['etabli-folds-all']='1'` (ligne `add_init_script` après `new_context`) ; ils ouvrent le menu ⋯ (`#more-btn`) avant `#xray-btn`, `#flat-btn`, `#section-btn`. Test : `tests/test_v16_interface.py` (sans ce réglage, comme sur le téléphone). |
| 0.16.1 | **Plaque prénom : fond, contour et lettres restent des corps séparés** (même avec la même couleur). Chaque forme ajoutée d'un modèle plaque porte un `body` ; `evaluateParts` groupe par couleur + corps ; la 3MF a un objet par corps. En style « incrusté », un contour optionnel (`fw`) est disponible. |
| 0.16.2 | **Glisser une forme d'un modèle** (ex. le cadre de la plaque prénom) : au premier vrai glisser (pas un simple appui), l'appli propose de **détacher le modèle** ; oui = les formes deviennent libres, la même forme reste choisie et se glisse ensuite (`dragStart` → `state.drag.ask`, `detachTemplate(keepId, question)`) ; ↶ remet le modèle. Test : `tests/test_v162_glisser_modele.py`. |
| 0.16.3 | **Esquisse sur une nouvelle pièce** : ajouter une esquisse ou une révolution quand la pièce ne contient que le pavé de départ jamais modifié (`isStarterBox`) le **remplace** (avant, l'esquisse par défaut 40 × 20 × 10 était exactement cachée dans ce pavé) ; ↶ le remet. Dans Cotes, le **dessin passe en premier** (sous le nom) et la liste défile jusqu'à lui. Trou, cylindre… gardent le pavé. Test : `tests/test_v163_esquisse_depart.py`. |
| 0.16.4 | **Plaque prénom : réglages à part** — « Épaisseur du contour » (`ch`, 0 = auto : hauteur des lettres en relief ou du fond en creux) et « Taille de la police » (`fs`, 0 = auto : la plus grande qui tient). |
| 0.16.5 | **Pavé de départ remplacé** aussi par un **outil tout fait** (plaque prénom, boîte…), un de **Mes outils** ou un **fichier importé** dans la Mallette, quand la pièce ne contient que ce pavé jamais modifié (`onlyStarter`) et que l'outil ajoute de la matière ; ↶ le remet. Pavé modifié, trou, cylindre… : le pavé reste. Test : `tests/test_v165_depart_remplace.py`. |
| 0.16.6 | **Plaque prénom en creux : option « Lettres emboîtées dans leur creux (aperçu) »** (`nest`) : les lettres se posent au fond du creux pour voir l'assemblage (contour épais, fond fin) ; décochée, elles restent à côté pour l'impression. Pièces toujours séparées. |
| 0.16.7 | **3MF : les lettres à coller emboîtées sont reposées à plat (z = 0)** à l'export, sinon le trancheur signale une couche initiale vide. |

## Idées en attente (proposées, pas encore faites)

- **« Remplir cette zone » automatique** : mesurer la taille du creux et y ajuster le remplissage (aujourd'hui : pavé de 10 mm à agrandir à la main).
- **Bouton « Vérifier les mises à jour »** dans les Réglages (`registration.update()` du service worker).
- **« Partager le projet »** : un fichier `.etabli` (formes, cotes nommées, modèle) qu'un autre téléphone peut ouvrir et modifier.
- Masquer ou adapter certaines options selon le contexte (déjà fait : bords cachés pour un tube).
- Une forme invalide bloque toute la pièce (`compute()` s'arrête à la première erreur) : on pourrait l'ignorer et la signaler.
- Limiter les cotes saisies à la taille du plateau (au-delà de ~2000 mm, les calculs perdent en précision).

## Publication

- **Règle d'Aurel (déc. 2026) : plus de pull requests.** Après avoir lancé tous les tests, Claude pousse directement sur `main`.
- GitHub Pages met le site à jour en 1–2 minutes ; les téléphones récupèrent la version à la prochaine ouverture
  avec réseau, et elle s'active au retour à la liste des projets.
