/* global console */
// Writes website/icons/kubai/<name>.svg: the Kubai Icons (MIT,
// https://icons.kubai.design) the website uses, as static SVGs, so the site
// shows the same two-tone icons as the app.
//
// The site draws icons as CSS masks (.px-icon in airpaste.css), which take a
// single colour. The two-tone back layer is written at 32% opacity, so through
// the mask it shows as the icon colour at 32%: the same tint the app uses
// (renderer/src/design/icons.css).
//
// Add an icon: put it in ICONS (Two-tone slug first, Line otherwise), run
//   node scripts/gen-website-icons.mjs
// and use it as <i class="px-icon" style="--icon: url(icons/kubai/NAME.svg)">.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "website", "icons", "kubai");

// file name -> [style, Kubai slug]. D = Two-tone, L = Line (line-duo).
const ICONS = {
  heart: ["D", "heart"],
  lock: ["D", "lock"],
  shield: ["D", "shield"],
  eye: ["D", "eye"],
  "app-window": ["D", "app-window"],
  link: ["D", "link"],
  layout: ["D", "layout-dashboard"],
  infinity: ["L", "infinity"],
  globe: ["D", "globe"],
  folder: ["D", "folder"],
  download: ["D", "download"],
  palette: ["L", "palette"],
  clipboard: ["D", "clipboard"],
  "arrow-right": ["L", "arrow-right"],
  zap: ["D", "zap"],
  save: ["D", "save"],
  home: ["D", "home"],
  flag: ["D", "flag"],
  "file-text": ["D", "file-text"],
  feather: ["L", "feather"],
  copy: ["D", "copy"],
  code: ["D", "code"],
  apple: ["D", "apple"],
  x: ["L", "x"],
  users: ["D", "users"],
  store: ["D", "store"],
  gauge: ["D", "gauge"],
  sparkles: ["D", "sparkles"],
  sliders: ["D", "sliders"],
  phone: ["D", "phone"],
  notepad: ["D", "notepad"],
  mouse: ["D", "mouse"],
  map: ["D", "map"],
  mail: ["D", "mail"],
  lightbulb: ["D", "lightbulb"],
  image: ["D", "image"],
  hourglass: ["D", "hourglass"],
  "layout-grid": ["D", "layout-grid"],
  gift: ["D", "gift"],
  file: ["D", "file"],
  "external-link": ["D", "external-link"],
  cursor: ["D", "cursor"],
  clock: ["D", "clock"],
  "circle-check": ["D", "circle-check"],
  camera: ["D", "camera"],
  paintbrush: ["D", "paintbrush"],
  "book-open": ["D", "book-open"],
  paperclip: ["L", "paperclip"],
  monitor: ["D", "monitor"],
  video: ["D", "video"],
  "text-cursor": ["D", "text-cursor"],
  "move-horizontal": ["L", "move-horizontal"],
  squircle: ["L", "squircle"],
  shapes: ["D", "shapes"],
  // The Discord link (no brand marks in Kubai).
  chat: ["D", "messages-square"],
};

// Kubai has no brand marks.
const BRANDS = {
  // Octicons mark-github (MIT).
  github: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#000" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>',
  // Four panes, drawn like the two-tone set: tinted back, solid front pane.
  windows: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><g fill="#000"><rect x="1.5" y="1.5" width="6" height="6" rx="1.2"/><rect x="8.5" y="1.5" width="6" height="6" rx="1.2" fill-opacity=".32"/><rect x="1.5" y="8.5" width="6" height="6" rx="1.2" fill-opacity=".32"/><rect x="8.5" y="8.5" width="6" height="6" rx="1.2" fill-opacity=".32"/></g></svg>',
};

function toStatic(markup) {
  return markup
    .replace(/ (width|height|overflow|aria-hidden|class|pathLength)="[^"]*"/g, "")
    .replace(/ data-(l|vc)="[^"]*"/g, "")
    .replace(/(fill|stroke)="var\(--kl-light[^"]*"/g, '$1="#000" $1-opacity=".32"')
    .replace(/(fill|stroke)="var\(--kl-fill[^"]*"/g, '$1="#000" $1-opacity=".16"')
    .replace(/fill="#000" style="fill:var\(--kd-b[^"]*"/g, 'fill="#000" fill-opacity=".32"')
    .replace(/style="(fill|stroke):var\(--kd-b[^"]*"/g, '$1-opacity=".32"')
    .replace(/currentColor/g, "#000");
}

fs.mkdirSync(outDir, { recursive: true });
for (const file of fs.readdirSync(outDir)) {
  fs.rmSync(path.join(outDir, file));
}

for (const [name, [style, slug]] of Object.entries(ICONS)) {
  const set = style === "D" ? "duotone" : "line";
  const { default: Icon } = await import(`kubai-icons-react/${set}/icons/${slug}`);
  const markup = renderToStaticMarkup(createElement(Icon, { trigger: "none", variant: "line-duo" }));
  fs.writeFileSync(path.join(outDir, `${name}.svg`), `${toStatic(markup)}\n`);
}
for (const [name, svg] of Object.entries(BRANDS)) {
  fs.writeFileSync(path.join(outDir, `${name}.svg`), `${svg}\n`);
}

fs.writeFileSync(path.join(outDir, "LICENSE"), "Kubai Icons, MIT License, https://icons.kubai.design\nGitHub mark: Octicons, MIT License, https://github.com/primer/octicons\n");
console.log(`Wrote ${Object.keys(ICONS).length + Object.keys(BRANDS).length} icons to ${path.relative(root, outDir)}`);
