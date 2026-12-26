# Mouvements de foule

Une page statique qui simule des foules vues du dessus. On dessine un lieu, on y place des murs et des
obstacles, on indique d'où partent et où vont une ou plusieurs foules, et on regarde ce qui se passe.

Aucune installation : ouvrez `index.html` dans un navigateur, ou déposez le dossier sur n'importe quel
hébergement statique (GitHub Pages par exemple).

## Exemples fournis

| Exemple | À observer |
| --- | --- |
| Évacuation d'un stade | 1 065 personnes, locaux et visiteurs séparés, sept portes |
| Quai de métro | descente puis montée ; mettre l'attente à 0 s pour voir le blocage aux portes |
| Rue piétonne | deux flux opposés et les files qui se forment |
| Arrêt de bus | montée à l'avant, descente au milieu et à l'arrière, passants sur le trottoir |
| Portillons | passages réservés à l'entrée ou à la sortie |
| Grand passage piéton | quatre foules qui se croisent en diagonale |
| Une porte, un poteau | la même salle avec et sans obstacle devant la porte |
| Sortie de concert | trois sorties inégales, des secours à contre-courant |
| Plan vide | pour partir de zéro |

## Utilisation

- **Outils** : mur (`M`), bloc (`B`), poteau (`P`), départ (`D`), arrivée (`A`), ajouter des gens (`G`),
  effacer (`E`), déplacer la vue (`H`), sélection (`V`). Tout se modifie pendant que la simulation tourne.
- **Lecture** : `Espace` pour lancer ou mettre en pause, `R` pour recommencer, `Ctrl+Z` et `Ctrl+Y`.
- **Obstacle sélectif** : sélectionnez un obstacle et cochez les foules qu'il laisse passer.
- **Affichages** : personnes, densité, traces, directions.
- **Comparer** : la courbe garde l'essai précédent en gris. Un même plan donne toujours le même résultat,
  l'écart vient donc bien de ce que vous avez changé.
- Les plans modifiés restent dans le navigateur. « Copier ou charger un plan » permet de les échanger en JSON.

## Le modèle

Code dans `js/simulation.js`, sans dépendance.

1. **Itinéraire** : carte des temps de trajet vers les arrivées (*fast marching*), recalculée en continu
   avec un surcoût dans les zones denses.
2. **Évitement** : force fondée sur le temps avant collision (Karamouzas, Skinner et Guy, 2014) et distance
   gardée avec la personne devant (Tordeux et al., 2016).
3. **Contacts** : les corps ne se traversent pas, ni les murs. De face et coincé, on pivote les épaules.

Le débit d'une porte tombe entre 1 et 2,5 personnes par mètre et par seconde selon l'empressement, l'ordre de
grandeur des mesures en laboratoire. Le modèle ignore les chutes, les groupes, les escaliers et la
communication entre les gens : il sert à comprendre et à comparer, pas à dimensionner une évacuation réelle.

## Organisation

```
index.html            page
css/style.css         styles, thèmes clair et sombre
js/simulation.js      moteur (navigateur et Node)
js/scenarios.js       exemples
js/rendu.js           dessin sur canvas
js/app.js             interface
tests/                node --test
fonts/                Overpass (licence SIL OFL)
```
