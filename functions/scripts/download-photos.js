// Firebase Storage の写真をスポットごとのフォルダに一括ダウンロードする（読み取り専用・削除はしない）
// 使い方:
//   cd functions
//   GOOGLE_APPLICATION_CREDENTIALS=~/keys/<サービスアカウント鍵>.json node scripts/download-photos.js \
//     [--project hop-line-app] [--bucket <バケット名>] [--out ./photos-backup/...] [--spot <spotId>]
// 出力: <out>/<スポット名>_<spotId>/YYYY-MM-DD_HHmmss_<userId>.jpg（日時は JST）
const fs = require("fs");
const path = require("path");
const { initializeApp } = require("firebase-admin/app");
const { getStorage } = require("firebase-admin/storage");
const { getFirestore } = require("firebase-admin/firestore");

function parseArgs() {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) args[argv[i].slice(2)] = argv[++i];
  }
  return args;
}

const args = parseArgs();
const projectId = args.project || "hop-line-app";
const bucketName = args.bucket || `${projectId}.firebasestorage.app`;
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
const outDir = args.out || path.join("photos-backup", projectId, today);
const prefix = args.spot ? `spots/${args.spot}/` : "spots/";

const EXT = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/gif": ".gif",
};

const sanitize = (s) => s.replace(/[\/\\:*?"<>|]/g, "_").trim();

// "{timestamp}_{userId}" → "YYYY-MM-DD_HHmmss_{userId}"（JST）
function toDatedName(baseName) {
  const m = baseName.match(/^(\d{13})_(.+)$/);
  if (!m) return baseName;
  const jst = new Date(Number(m[1]) + 9 * 60 * 60 * 1000).toISOString();
  return `${jst.slice(0, 10)}_${jst.slice(11, 19).replace(/:/g, "")}_${m[2]}`;
}

async function main() {
  initializeApp({ projectId, storageBucket: bucketName });
  const bucket = getStorage().bucket();

  const spotsSnap = await getFirestore().collection("spots").get();
  const spotNames = Object.fromEntries(spotsSnap.docs.map((d) => [d.id, d.data().name]));

  const [files] = await bucket.getFiles({ prefix });
  const targets = files.filter((f) => !f.name.endsWith("/"));
  console.log(`📦 ${bucketName}/${prefix} から ${targets.length} 枚をダウンロード → ${outDir}`);

  let done = 0;
  let skipped = 0;
  for (const file of targets) {
    // spots/{spotId}/{timestamp}_{userId}
    const [, spotId, baseName] = file.name.split("/");
    const spotName = spotNames[spotId] ?? "削除済みスポット";
    const dir = path.join(outDir, sanitize(`${spotName}_${spotId}`));
    const ext = EXT[file.metadata.contentType] ?? "";
    const dest = path.join(dir, sanitize(toDatedName(baseName)) + ext);

    if (fs.existsSync(dest)) {
      skipped++;
      continue;
    }
    fs.mkdirSync(dir, { recursive: true });
    await file.download({ destination: dest });
    done++;
  }

  console.log(`✨ 完了: ${done} 枚ダウンロード、${skipped} 枚は既存のためスキップ`);
}

main().catch((err) => {
  console.error("❌ エラー:", err.message);
  process.exit(1);
});
