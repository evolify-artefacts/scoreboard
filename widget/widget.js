// Scoreboard : l'icône de l'appli, en grand. Un appui ouvre l'appli. Rien n'est chargé par le réseau.
const APP = "https://evolify-artefacts.github.io/scoreboard/";
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const GROUND = { light: "#1A1523", dark: "#120E1A" }, INK = "#FFFFFF", GRAY = "#FFFFFFB3", DEEP = "#1A1523", SUN = "#FFC62B";

// Le podium de l'icône, dessiné dans un cadre de 344 sur 356 (les mesures de l'icône d'origine).
const X = x => (x - 84) / 344, Y = y => (y - 60) / 356;
const M = (x, y) => ["M", X(x), Y(y)], L = (x, y) => ["L", X(x), Y(y)], Q = (a, b, x, y) => ["Q", X(a), Y(b), X(x), Y(y)], Z = ["Z"];
const CORAL = [M(178, 240), L(106, 240), Q(84, 240, 84, 262), L(84, 394), Q(84, 416, 106, 416), L(178, 416), Z];
const GREEN = [M(334, 298), L(406, 298), Q(428, 298, 428, 320), L(428, 394), Q(428, 416, 406, 416), L(334, 416), Z];
const BLUE = [M(178, 416), L(178, 192), Q(178, 170, 200, 170), L(312, 170), Q(334, 170, 334, 192), L(334, 416), Z];
const ONE = [M(228, 236), L(256, 208), L(256, 360)];
const STAR = [M(256, 60), L(273.5, 94.5), L(312, 100.5), L(284, 127.5), L(290.5, 166), L(256, 148), L(221.5, 166), L(228, 127.5), L(200, 100.5), L(238.5, 94.5), Z];
const podium = h => {
  const box = { width: Math.round(h * 344 / 356), height: h };
  return ZStack({ ...box, label: "Icône de Scoreboard, un podium" },
    Path({ d: CORAL, fill: "#F97360", ...box }), Path({ d: GREEN, fill: "#10B981", ...box }), Path({ d: BLUE, fill: "#3B82F6", ...box }),
    Path({ d: ONE, stroke: INK, lineWidth: h * 34 / 356, lineCap: "round", ...box }), Path({ d: STAR, fill: SUN, accentable: true, ...box }));
};

const name = (font, o = {}) => Text("Scoreboard", { font, weight: "bold", color: INK, lineLimit: 1, ...o });
const line = font => Text("Le carnet de scores", { font, color: GRAY, lineLimit: 1, padding: { top: 2 } });
const title = (font, sub) => VStack({ align: "leading", spacing: 0 }, name(font), line(sub));

// Les raccourcis ouvrent le bon écran de l'appli (la fin de l'adresse est le nom de l'écran).
const play = h => Link(APP + "#new", HStack({ spacing: 8, height: h, maxWidth: "infinity", background: SUN, cornerRadius: 14 },
  Icon("play", { font: 17, style: "fill", color: DEEP }), Text("Nouvelle partie", { font: 17, weight: "semibold", color: DEEP, lineLimit: 1 })));
const TILES = [["Jeux", "cards", "#5B97F9", "#jeux"], ["Joueurs", "users", "#F97360", "#joueurs"], ["Historique", "clock-counter-clockwise", "#14B886", "#historique"], ["Stats", "chart-bar", "#22BFDB", "#stats"]];
const tile = ([label, icon, fill, page], h) => Link(APP + page, VStack({ align: "leading", spacing: 0, height: h, maxWidth: "infinity", padding: { horizontal: 14, vertical: 11 }, background: fill, cornerRadius: 14 },
  Icon(icon, { font: 28, weight: "bold", color: DEEP }), Spacer({ minLength: 0 }), Text(label, { font: 17, weight: "semibold", color: DEEP, lineLimit: 1, maxWidth: "infinity", frameAlign: "leading" })));
const tiles = h => VStack({ spacing: 8 }, HStack({ spacing: 8 }, tile(TILES[0], h), tile(TILES[1], h)), HStack({ spacing: 8 }, tile(TILES[2], h), tile(TILES[3], h)));

const view = ctx => {
  const f = ctx.family, W = ctx.width - 32, H = ctx.height - 32;
  if (f === "small") return Link(APP, VStack({ spacing: 8, ...FULL }, podium(92), name(17)));
  if (f === "medium") return HStack({ spacing: 18, ...FULL, padding: { leading: 4 } }, Link(APP, podium(112)),
    VStack({ align: "leading", spacing: 0, ...FULL, padding: { top: 6 } }, Link(APP, title(28, 15)), Spacer({ minLength: 0 }), play(44)));
  if (f === "large") { const h = Math.floor((H - 100 - 12 - 44 - 16) / 2);
    return VStack({ spacing: 0, ...FULL }, Link(APP, HStack({ spacing: 18, height: 100, maxWidth: "infinity", frameAlign: "topLeading", align: "center", padding: { leading: 4, top: 4 } }, podium(92), title(28, 15))), Spacer({ minLength: 0 }), play(44), Spacer({ minLength: 0 }), tiles(h)); }
  if (f === "extraWide") { const w = (W - 32) / 2;
    return HStack({ spacing: 32, ...FULL }, Link(APP, VStack({ spacing: 0, width: w, maxHeight: "infinity" }, podium(214), Spacer({ minLength: 0 }), name(48), line(20))), VStack({ spacing: 8, width: w }, play(56), tiles(Math.floor((H - 56 - 16) / 2)))); }
  return VStack({ spacing: 0, ...FULL }, Link(APP, VStack({ spacing: 0, maxWidth: "infinity", padding: { top: 6 } }, podium(170), name(34, { padding: { top: 14 } }), line(15))), Spacer({ minLength: 12 }), play(52), Spacer({ minLength: 8, height: 8 }), tiles(94));
};

widget = {
  layout: 2,
  initialState: {},
  extraWide: ctx => widget.render(ctx),
  render: ctx => VStack({ containerBackground: { linear: [GROUND, GROUND] }, tint: SUN, color: INK, padding: 0, ...FULL }, view(ctx)),
};
