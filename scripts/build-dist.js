// CloudBase / 静态托管构建：把可部署的站点文件收集到 dist/，并给 js/css 加版本号。
// 跨平台、零依赖，仅用 Node 内置模块；本地 index.html 仍可直接双击运行。
"use strict";

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist");

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const name of fs.readdirSync(root)) {
  const full = path.join(root, name);
  if (!fs.statSync(full).isFile()) continue;
  if (name === "index.html" || name === "styles.css" || name.endsWith(".js")) {
    fs.copyFileSync(full, path.join(out, name));
  }
}

const assets = path.join(root, "assets");
if (fs.existsSync(assets)) {
  fs.cpSync(assets, path.join(out, "assets"), { recursive: true });
}

let version = "";
try {
  version = execSync("git rev-parse --short HEAD", { cwd: root }).toString().trim();
} catch (e) {
  version = "";
}
if (!version) version = String(Date.now());

const indexPath = path.join(out, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
html = html.replace(/\.js"/g, '.js?v=' + version + '"').replace(/\.css"/g, '.css?v=' + version + '"');
fs.writeFileSync(indexPath, html);

console.log("Built dist/  version=" + version);
