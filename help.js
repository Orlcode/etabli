// =====================================================================
//  help.js — Textes d'aide (petit « ? » à côté des formes et des réglages)
// ---------------------------------------------------------------------
//  Chaque aide : [titre, explication en mots simples, exemple].
//  Clés : « forme:box » (la forme dans la mallette), « box.L » (un réglage
//  d'une forme), « *.H » (le même réglage pour toutes les formes qui
//  n'ont pas leur propre texte), « section:position » (un bloc de l'écran).
// =====================================================================

export const HELP = {
  // ---------------- Les formes de la mallette ----------------
  'forme:box': ['Pavé', 'Un bloc rectangulaire (une boîte pleine). On règle sa longueur, sa largeur et sa hauteur. Les coins peuvent être arrondis.', 'Exemple : une base de 60 × 40 × 5 mm pour poser ta pièce.'],
  'forme:cyl': ['Cylindre', 'Un rond plein, comme une boîte de conserve. Avec « Ø intérieur » il devient un tube.', 'Exemple : un pied de 20 mm de diamètre et 30 mm de haut.'],
  'forme:hole': ['Trou', 'Un cylindre qui enlève de la matière au lieu d\'en ajouter. Il traverse toute la pièce par défaut.', 'Exemple : un trou de 5 mm pour passer une vis ou un câble.'],
  'forme:cone': ['Cône', 'Une forme qui rétrécit, du Ø du bas vers le Ø du haut. Avec « 0 » en haut, c\'est une pointe.', 'Exemple : un entonnoir ou un bout de crayon.'],
  'forme:sphere': ['Sphère', 'Une boule. On règle son diamètre.', 'Exemple : une bille de 20 mm, ou une bosse arrondie sur une pièce.'],
  'forme:text': ['Texte', 'Des lettres en 3D. En relief elles dépassent de la pièce ; en « creuse » elles sont gravées dedans.', 'Exemple : ton prénom en relief de 2 mm sur une plaque.'],
  'forme:prism': ['Prisme', 'Un bloc dont le dessus a 3 à 12 côtés : triangle, carré, hexagone… Pratique pour les écrous et les têtes de vis.', 'Exemple : un hexagone de 10 mm sur plats pour loger un écrou M6.'],
  'forme:screw': ['Trou de vis', 'Un trou déjà aux bonnes dimensions pour une vis M2 à M8 : simple passage, tête fraisée, tête noyée, écrou, insert ou vis dans le plastique.', 'Exemple : un trou M3 fraisé pour fixer une plaque avec une vis à tête plate.'],
  'forme:thread': ['Filetage', 'Une vis : un cylindre avec un filet en spirale. Tu choisis le diamètre, le pas (distance entre deux filets) et la longueur.', 'Exemple : une vis M10 de 20 mm pour fermer un pot.'],
  'forme:tap': ['Taraudage', 'Le contraire de la vis : un trou fileté dans lequel une vis du même diamètre et du même pas se visse.', 'Exemple : le trou M10 d\'un couvercle de pot.'],
  'forme:sketch': ['Esquisse', 'Tu dessines un contour à plat au doigt (touche pour ajouter un point, glisse pour le déplacer), puis il prend de l\'épaisseur : c\'est l\'extrusion.', 'Exemple : dessine un L ou une étoile, mets 5 mm d\'épaisseur, et tu as une pièce de cette forme.'],
  'forme:revolve': ['Révolution', 'Tu dessines la moitié d\'un contour (le profil, vu de côté), et il tourne autour d\'un axe vertical pour faire une pièce ronde complète. C\'est la façon de fabriquer un tour.', 'Exemples : un vase (profil ventru), une bobine, un bouton, une poignée, un pion d\'échecs.'],
  'forme:mesh': ['Fichier', 'Une pièce importée depuis un fichier STL ou 3MF. Elle devient une forme que tu peux déplacer, tourner, redimensionner, percer.', 'Exemple : importe une pièce téléchargée et perce-la avec un trou.'],

  // ---------------- Réglages des formes ----------------
  'box.L': ['Longueur (X)', 'Taille du pavé de gauche à droite.', 'Exemple : 60 = un pavé de 6 cm de long.'],
  'box.l': ['Largeur (Y)', 'Taille du pavé d\'avant en arrière.', 'Exemple : 40.'],
  'box.H': ['Hauteur (Z)', 'Taille du pavé de bas en haut.', 'Exemple : 10 = 1 cm de haut.'],
  'box.r': ['Arrondi des angles', 'Arrondit les 4 coins verticaux, vus de dessus. 0 = coins vifs.', 'Exemple : 5 pour un rectangle aux coins bien arrondis.'],
  'box.c': ['Bord du dessus', 'Casse l\'arête du haut avec un biseau (chanfrein) ou un arrondi (congé). 0 = arête vive.', 'Exemple : 1 mm pour une arête douce au toucher.'],
  'box.cb': ['Bord du dessous', 'Pareil que le bord du dessus, mais pour le bas. Utile contre « l\'embase élargie » des premières couches.', 'Exemple : 0,4 mm en bas évite le bourrelet sur le plateau.'],
  'cyl.D': ['Diamètre', 'Largeur du rond, d\'un bord à l\'autre en passant par le centre.', 'Exemple : 20 = un rond de 2 cm.'],
  'cyl.H': ['Hauteur', 'Hauteur du cylindre.', 'Exemple : 30.'],
  'cyl.Di': ['Ø intérieur', 'Perce un trou au milieu pour en faire un tube. 0 = plein.', 'Exemple : Ø 20 et Ø intérieur 16 = un tube à paroi de 2 mm.'],
  'cyl.c': ['Bord du dessus', 'Casse l\'arête du haut (biseau ou arrondi). 0 = arête vive.', 'Exemple : 1 mm.'],
  'cyl.cb': ['Bord du dessous', 'Casse l\'arête du bas. 0 = arête vive.', 'Exemple : 0,4 mm.'],
  'cone.D1': ['Ø du bas', 'Largeur du cône à sa base.', 'Exemple : 30.'],
  'cone.D2': ['Ø du haut', 'Largeur au sommet. 0 = pointe.', 'Exemple : 10 = un cône coupé (tronc de cône).'],
  'cone.H': ['Hauteur', 'Hauteur du cône.', 'Exemple : 25.'],
  'sphere.D': ['Diamètre', 'Largeur de la boule.', 'Exemple : 20 = une bille de 2 cm.'],
  'text.S': ['Hauteur des lettres', 'Taille des lettres en mm (un grand « H » mesure cette hauteur).', 'Exemple : 10 = lettres de 1 cm.'],
  'text.H': ['Épaisseur (relief)', 'De combien les lettres dépassent, ou s\'enfoncent si la forme creuse.', 'Exemple : 1 mm de gravure.'],
  'text.G': ['Élargissement des lettres', 'Fait grossir les lettres de ce nombre de mm tout autour. Sert à creuser une empreinte un peu plus grande qu\'une lettre collée dedans. 0 = taille normale.', 'Exemple : 0,2 pour que des lettres imprimées à part rentrent dans leur creux.'],
  'text.txt': ['Texte', 'Les lettres à écrire. Tu peux mettre plusieurs lignes.', 'Exemple : « Léa ».'],
  'text.font': ['Police', 'Le style des lettres. Tu peux importer tes propres polices dans les Réglages.', 'Exemple : « ronde » pour un aspect joyeux.'],
  'text.italic': ['Italique', 'Penche les lettres vers la droite. Si la police a une vraie version italique, elle est utilisée ; sinon les lettres sont simplement inclinées.', 'Exemple : coché pour un style élégant, comme une écriture penchée.'],
  'text.bold': ['Gras', 'Épaissit les lettres : plus solides à l\'impression.', 'Exemple : coché pour des lettres fines.'],
  'prism.S': ['Cote', 'Taille du prisme, mesurée sur plats (comme une clé) ou sur angles selon le réglage plus bas.', 'Exemple : 10 sur plats pour un écrou de 10 mm.'],
  'prism.H': ['Hauteur', 'Hauteur du prisme.', 'Exemple : 5.'],
  'prism.Di': ['Ø trou central', 'Perce un trou rond au centre. 0 = plein.', 'Exemple : 6 pour passer une vis.'],
  'prism.n': ['Nombre de côtés', '3 = triangle, 4 = carré, 6 = hexagone, 8 = octogone…', 'Exemple : 6 pour un écrou.'],
  'prism.meas': ['La cote est mesurée', 'Sur plats = distance entre deux côtés opposés (comme la clé qui serre un écrou). Sur angles = pointe à pointe.', 'Exemple : écrou M6 de 10 mm : choisis « sur plats ».'],
  'screw.H': ['Profondeur du trou', 'Longueur du trou, du dessus vers le bas. Il traverse la pièce par défaut.', 'Exemple : 10 pour une plaque de 8 mm.'],
  'screw.Hh': ['Profondeur du logement', 'Profondeur du logement de la tête ou de l\'écrou (lamage). 0 = automatique.', 'Exemple : laisse 0 pour une profondeur adaptée à la vis.'],
  'screw.size': ['Vis', 'La taille de la vis : M3 = vis de 3 mm de diamètre. Les diamètres de trou viennent d\'un tableau adapté à l\'impression 3D.', 'Exemple : M3 pour les petites vis courantes.'],
  'screw.kind': ['Type de trou', 'Passage : la vis traverse. Fraisé : la tête plate s\'enfonce. Lamé : tête cylindrique noyée. Écrou : logement hexagonal. Insert : pour insert en laiton chauffé. Taraudé : la vis mord dans le plastique.', 'Exemple : « fraisé » pour une tête qui ne dépasse pas.'],
  'thread.D': ['Ø extérieur du filet', 'Diamètre de la vis, mesuré au sommet des filets.', 'Exemple : 10 pour une vis M10.'],
  'thread.P': ['Pas', 'Distance entre deux filets voisins (avance d\'un tour). Gros pas = visse vite ; petit pas = plus fin. Les boutons M3 à M30 donnent le pas normal.', 'Exemple : M10 → pas 1,5.'],
  'thread.H': ['Longueur', 'Longueur de la partie vissée.', 'Exemple : 15.'],
  'thread.T': ['Tours de filet', 'Nombre de tours de filet depuis le haut. 0 = tout le long.', 'Exemple : 3 tours pour un bouchon qui se visse vite.'],
  'thread.Di': ['Ø intérieur', 'Perce la vis en tube. 0 = pleine.', 'Exemple : 4 pour laisser passer un câble dans la vis.'],
  'thread.prof': ['Profil du filet', 'Métrique 60° : les vis et écrous du commerce. Trapèze : filet carré, solide, bon pour les gros pas (étaux, bocaux).', 'Exemple : métrique pour une vis M8.'],
  'thread.starts': ['Nombre de filets', '1 = normal. 2 ou 3 filets = le couvercle se visse en moins de tours (pots, bouteilles).', 'Exemple : 2 filets pour un bocal.'],
  'thread.hand': ['Sens', 'Droite = on visse dans le sens des aiguilles d\'une montre (normal). Gauche = sens inverse.', 'Exemple : gauche pour une pièce qui ne doit pas se dévisser en tournant.'],
  'thread.cham': ['Chanfrein d\'entrée', 'Biseau au bout du filet pour que la vis s\'engage facilement.', 'Exemple : coché presque toujours.'],
  'sketch.H': ['Épaisseur', 'Hauteur dont le dessin est extrudé (monté en volume).', 'Exemple : 5 mm pour une plaque.'],
  'sketch.A': ['Angle', 'De combien le profil tourne autour de l\'axe. 360 = tour complet (pièce ronde). 180 = une moitié, 90 = un quart.', 'Exemple : 360 pour un vase ; 90 pour voir l\'intérieur d\'un profil.'],
  'sketch.op': ['Opération', 'Extrusion : le dessin à plat prend de l\'épaisseur. Révolution : le profil tourne autour de l\'axe vertical.', 'Exemple : extrusion pour une étoile ; révolution pour un vase.'],
  'plate.L': ['Longueur (X)', 'Taille de la plaque de gauche à droite.', 'Exemple : 120.'],
  'plate.l': ['Largeur (Y)', 'Taille de la plaque d\'avant en arrière.', 'Exemple : 40.'],
  'plate.H': ['Épaisseur', 'Épaisseur de la plaque.', 'Exemple : 2.'],
  'plate.r': ['Arrondi des angles', 'Arrondit les coins de la plaque.', 'Exemple : 6.'],
  'plate.fw': ['Largeur du cadre', 'Fait un cadre creux de cette largeur. 0 = plaque pleine.', 'Exemple : 3 mm pour un cadre photo.'],
  'plate.wave': ['Taille des vagues', 'Bord en vagues (festons). 0 = bord lisse.', 'Exemple : 6 pour un bord de plaque décorative.'],
  'plate.shape': ['Forme', 'Rectangle arrondi ou ovale.', 'Exemple : ovale pour un porte-clés.'],
  'mesh.L': ['Longueur (X)', 'Taille du fichier de gauche à droite. Change-la pour agrandir ou réduire.', 'Exemple : 50.'],
  'mesh.l': ['Largeur (Y)', 'Taille d\'avant en arrière.', 'Exemple : 30.'],
  'mesh.H': ['Hauteur (Z)', 'Taille de bas en haut.', 'Exemple : 20.'],
  '*.edge': ['Type de bord', 'Chanfrein = biseau droit. Arrondi (congé) = bord courbe.', 'Exemple : arrondi pour une poignée agréable.'],

  // ---------------- Blocs de l'écran « Cotes » ----------------
  'section:mode': ['Ajouter / Creuser', 'Ajouter : la forme colle de la matière. Creuser : elle en enlève (trous, encoches). Les formes sont calculées dans l\'ordre de la liste : une forme qui creuse n\'enlève que ce qui est placé avant elle.', 'Exemple : un pavé qui ajoute, puis un cylindre qui creuse = un bloc percé.'],
  'section:couleur': ['Couleur', 'Couleur d\'impression de cette forme. Le 3MF garde une pièce par couleur pour l\'imprimante multicolore.', 'Exemple : lettres en blanc sur un fond bleu.'],
  'section:remplissage': ['Remplissage', 'Pour boucher un creux de forme quelconque : pose cette forme un peu plus grande par-dessus ; elle est coupée là où elle dépasse.', 'Exemple : boucher une encoche dans un bord.'],
  'section:dimensions': ['Dimensions', 'La taille de la forme. Tape un nombre, ou une formule qui commence par = (avec tes cotes nommées).', 'Exemple : =epaisseur*2.'],
  'section:jeu': ['Ajouter le jeu', 'Le jeu est un petit espace ajouté aux formes qui creusent pour que les pièces s\'emboîtent malgré l\'imprécision de l\'impression.', 'Exemple : trou de 5 + jeu 0,2 = trou réel de 5,2 mm.'],
  'section:position': ['Position', 'Où se trouve le CENTRE de la forme, en mm : X gauche/droite, Y avant/arrière, Z hauteur. Z = hauteur du centre, pas du dessous.', 'Exemple : « Poser sur le plateau » met le dessous à Z = 0.'],
  'section:rotation': ['Rotation', 'Tourne la forme en degrés autour de X, Y ou Z.', 'Exemple : 90° autour de Y couche un cylindre sur le côté.'],
  'section:repetition': ['Recopier la forme', 'Fait plusieurs copies : en grille (lignes et colonnes) ou en cercle.', 'Exemple : 6 trous en cercle pour une bride.'],
  'section:symetrie': ['Symétrie (miroir)', 'Ajoute une copie retournée de l\'autre côté d\'un plan. Utile pour une pièce symétrique : tu ne dessines qu\'une moitié.', 'Exemple : un trou à gauche, et son jumeau à droite.'],
  'section:aligner': ['Aligner sur une autre forme', 'Cale cette forme sur une autre : début, centre ou fin, ou « juste » contre elle, axe par axe.', 'Exemple : Z « juste dessus » pose la forme sur l\'autre.'],
  'section:groupe': ['Groupe', 'Donne le même nom à plusieurs formes pour les déplacer, tourner, copier ou supprimer ensemble.', 'Exemple : « Pied » pour trois formes qui forment un pied.'],
  'section:fusionner': ['Fusionner', 'Colle plusieurs formes en un seul bloc (même matière, rien n\'est enlevé). ↶ annule.', 'Exemple : fusionner un socle et un mât.'],
  'section:aretes': ['Arêtes choisies', 'Casse seulement certaines arêtes du pavé, en chanfrein (biseau) ou congé (arrondi).', 'Exemple : arrondir juste les 4 arêtes du dessus.'],
  'section:coque': ['Coque creuse', 'Vide la forme à l\'intérieur en gardant une paroi de l\'épaisseur choisie. Moins de matière et d\'impression.', 'Exemple : un pot de 2 mm de paroi, ouvert dessus.'],
  'section:cotes': ['Cotes nommées', 'Donne un nom à une valeur (epaisseur = 3), puis tape =epaisseur*2 dans n\'importe quelle case. Changer la cote change tout ce qui l\'utilise.', 'Exemple : une seule case pour régler l\'épaisseur de toute la boîte.'],
  'section:variantes': ['Variantes', 'Enregistre plusieurs jeux de valeurs de tes cotes nommées et passe de l\'un à l\'autre.', 'Exemple : « petit » et « grand » pour la même pièce.'],
  'section:jeupiece': ['Jeu de la pièce', 'L\'espace laissé pour que les pièces s\'emboîtent. Serré 0,1 ; normal 0,2 ; large 0,3 ; très large 0,4. Dépend de ton imprimante.', 'Exemple : fais un petit test avec un trou et une cheville.'],
  'section:decoupe': ['Couper en deux', 'Coupe la pièce par un plan pour imprimer une pièce plus grande que ton plateau, avec des plots pour recoller les moitiés.', 'Exemple : couper en hauteur à mi-pièce, 2 plots Ø 5.'],
  'section:epouser': ['Suivre la surface', '« Épouser » : la forme (souvent un texte) est projetée sur la pièce ; son dessous suit exactement la surface, même courbe (boule, STL…), et le relief reste le même partout. « Enrouler » : sur un cylindre, le texte est plié autour comme une étiquette, sans étirer les lettres. Colle d\'abord la forme sur la face (bouton 🧲).', 'Exemple : un prénom en relief de 1 mm enroulé autour d\'une tasse.'],
  'section:coller': ['Coller sur une face', 'Pour assembler : touche le bouton, puis la face d\'une autre forme (pavé, cylindre, fichier STL importé…). La forme se pose à plat sur cette face, dans le bon sens, et s\'y colle. Ensuite, fais-la glisser au doigt : elle suit la surface. Les boutons ⟲ ⟳ la tournent sur la face.', 'Exemple : coller un cylindre sur le côté d\'une boîte pour faire une poignée.'],
  'section:esquisse': ['Dessin', 'Touche pour ajouter un point, touche un trait pour y insérer un point, glisse un point pour le déplacer. Les nombres X / Y servent aux valeurs précises.', 'Exemple : un rectangle de 40 × 20 : bouge deux points, ou tape leurs valeurs.'],
};

// Titres de blocs et libellés génériques de l'écran « Cotes » → clé d'aide
export const SECTION_HELP = {
  'Dimensions': 'section:dimensions', 'Position': 'section:position', 'Rotation': 'section:rotation',
  'Aligner sur une autre forme': 'section:aligner', 'Groupe': 'section:groupe',
  'Fusionner avec d\'autres formes': 'section:fusionner', 'Coque creuse': 'section:coque',
  'Arêtes choisies (chanfrein / congé)': 'section:aretes',
  'Coller sur une face': 'section:coller',
  'Dessin du contour': 'section:esquisse', 'Profil à faire tourner': 'section:esquisse',
};
export const LABEL_HELP = {
  'Couleur': 'section:couleur',
  'Remplissage : rogner à la surface de la pièce': 'section:remplissage',
  'Suivre la surface de la pièce': 'section:epouser',
  'Recopier la forme': 'section:repetition',
};

export function helpFor(key, type) {
  if (type && HELP[`${type}.${key}`]) return HELP[`${type}.${key}`];
  return HELP[key] || HELP[`*.${key}`] || null;
}
