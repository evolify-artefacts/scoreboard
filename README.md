# Scoreboard

<img src="images/couverture-carree.png" width="420" alt="Scoreboard">

Le carnet de scores de vos soirées jeux : 44 jeux prêts à l'emploi, joueurs, équipes, historique, statistiques et records.

## L'ouvrir

**https://evolify-artefacts.github.io/scoreboard/**

Gratuit. Pas de compte, pas d'abonnement, et **pas besoin de Claude** ni d'une autre IA : un navigateur suffit.

## L'installer comme une app

L'icône carrée arrive sur l'écran d'accueil et l'appli s'ouvre en plein écran. C'est gratuit, sans magasin d'applis et sans Claude.

- **iPhone** : ouvre le lien dans Safari, puis **Partager > Sur l'écran d'accueil**.
- **Android** : ouvre le lien dans Chrome, puis **menu ⋮ > Installer l'application**.
- **Ordinateur** : dans Chrome ou Edge, icône d'installation à droite de la barre d'adresse.

## Le widget

<img src="images/widget-carre.png" width="150" alt="Widget carré"> <img src="images/widget-moyen.png" width="316" alt="Widget moyen">

**Sur un site**, le carré cliquable :

```html
<iframe src="https://evolify-artefacts.github.io/scoreboard/widget/" title="Scoreboard" style="width:170px;height:170px;border:0"></iframe>
```

ou l'appli entière :

```html
<iframe src="https://evolify-artefacts.github.io/scoreboard/" title="Scoreboard" style="width:100%;height:760px;border:0;border-radius:24px" allow="clipboard-write; web-share; screen-wake-lock"></iframe>
```

**En option, sur iPhone** : si tu as déjà l'appli Claude (iOS 26.4 ou plus récent), elle peut afficher un vrai widget. Télécharge `widget/widget.js` et `widget/widget.json`, joins-les à une conversation dans l'appli Claude sur l'iPhone et écris « Crée ce widget avec ces fichiers, sans rien changer ». Le petit format carré ressemble à une icône d'app et ouvre l'appli d'un appui. Sans Claude, l'icône installée plus haut ouvre l'appli de la même façon.

## En faire ta version

Pour jouer, aucun compte GitHub. Pour ta version, soit **Code > Download ZIP** (sans compte), à déposer chez l'hébergeur de ton choix, soit, avec un compte GitHub gratuit, le bouton **Use this template** en haut du dépôt, puis **Settings > Pages > Deploy from a branch > main > Save**. Ton appli est en ligne une minute plus tard. Tu peux modifier le code à la main ou avec l'IA de ton choix. Pour que le widget ouvre ta version, remplace l'adresse au début de `widget/widget.js`.

## Les images

<img src="images/ecran-1.png" width="180" alt="Les scores en direct"> <img src="images/ecran-2.png" width="180" alt="Les courbes de la partie"> <img src="images/ecran-3.png" width="180" alt="44 jeux prêts à l’emploi"> <img src="images/ecran-4.png" width="180" alt="La partie en cours">

Dans `images/` : la couverture carrée (1080 × 1080), les captures d'écran et les trois tailles du widget. `thumb.png` est l'aperçu du lien (1200 × 630).

## Où sont les données

Les parties sont enregistrées dans le navigateur de chaque appareil. Personne d'autre ne les voit, mais elles ne se synchronisent pas entre deux téléphones. L'export et l'import de l'appli servent de sauvegarde.

## Fichiers

- `index.html`, `css/`, `js/` : l'appli (`js/store.js` gère l'enregistrement)
- `vendor/` : React et htm
- `fonts/` : polices

## Licence

[MIT](LICENSE), © 2026 Evolify : tu peux utiliser, modifier et partager cette appli, même pour un usage commercial, en gardant la mention de licence.

React, htm, les icônes Lucide et les polices Geist et Sofia Sans gardent leur propre licence libre (fichiers `LICENSE-…` dans `vendor/` et `fonts/`).

Les noms des jeux de société appartiennent à leurs éditeurs. Scoreboard compte les points et n'a aucun lien avec eux.
