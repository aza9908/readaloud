const { createHash } = require("node:crypto");
const { createReadStream, createWriteStream } = require("node:fs");
const { stat, mkdir, mkdtemp, rename, rm } = require("node:fs/promises");
const path = require("node:path");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { baseUrl, files, modelDir } = require("./model");

async function verified(file, [size, checksum]) {
  try {
    if ((await stat(file)).size !== size) return false;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex") === checksum;
}

async function install(modelDir, baseUrl, files) {
  await mkdir(modelDir, { recursive: true });
  const staging = await mkdtemp(path.join(modelDir, ".install-"));
  try {
    for (const [name, fingerprint] of Object.entries(files)) {
      const target = path.join(modelDir, name);
      if (await verified(target, fingerprint)) continue;
      const temp = path.join(staging, name);
      const response = await fetch(baseUrl + "/" + name);
      if (!response.ok) throw new Error("Download failed for " + name + " (HTTP " + response.status + ")");
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temp, { flags: "wx" }));
      if (!(await verified(temp, fingerprint))) throw new Error("Wrong model checksum for " + name);
      await rename(temp, target);
    }
    console.log("Verified", Object.keys(files).length, "speech model files.");
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

module.exports = { install, verified };
if (require.main === module) {
  const phones = require("./phones");
  install(modelDir, baseUrl, files).then(() => install(phones.directory, phones.url, phones.files)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
