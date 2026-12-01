/* global SherpaOnnx */

const partSize = 4 * 1024 * 1024;
const batchSize = 4 * partSize;

function openWeights(key) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("bookser-dictation-" + key, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(new Error("Cache unavailable"));
  });
}

function getPart(db, key) {
  return new Promise((resolve,reject) => {
    const req = db.transaction("files").objectStore("files").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function putPart(db, key, value) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction("files","readwrite");
    tx.objectStore("files").put(value,key);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function cacheBatch(db, name, bytes, offset) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction("files","readwrite");
    const store = tx.objectStore("files");
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
    for (let i = offset; i < Math.min(offset + batchSize, bytes.length); i += partSize) {
      store.put(bytes.slice(i,i + partSize),[name,i]);
    }
  });
}

async function modelFile(base, name, db) {
  if (db) {
    try {
      const size = await getPart(db,name);
      if (Number.isSafeInteger(size) && size > 0) {
        const bytes = new Uint8Array(size);
        for (let start = 0; start < size; start += batchSize) {
          const batch = [];
          for (let i = start; i < Math.min(start + batchSize,size); i += partSize) batch.push(getPart(db,[name,i]));
          const parts = await Promise.all(batch);
          for (const [index, part] of parts.entries()) {
            const offset = start + index * partSize;
            if (part?.byteLength !== Math.min(partSize,size - offset)) throw new Error("Incomplete model");
            bytes.set(part,offset);
          }
        }
        return bytes;
      }
    } catch { /* Storage may have been evicted. Recover from the same-origin file. */ }
  }
  const response = await fetch(base + name, {cache:"force-cache"});
  if (!response.ok) throw new Error("Model download failed");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (db) {
    try {
      // Small records also work in WebKit private sessions. Commit the size only after all parts.
      for (let i = 0; i < bytes.length; i += batchSize) await cacheBatch(db,name,bytes,i);
      await putPart(db,name,bytes.length);
    } catch { /* In a full or ephemeral store the open book can still reuse this worker. */ }
  }
  return bytes;
}

export async function openSpeechModel(base, runtime, names) {
  importScripts(runtime + "sherpa-onnx-wasm-web.js", runtime + "sherpa-onnx-asr.js");
  const module = await SherpaOnnx({ locateFile: name => runtime + name, print() {}, printErr() {} });
  let db;
  try { db = await openWeights(new URL(base).pathname.split("/").at(-2)); } catch { /* Optional disk cache. */ }
  try {
    for (const name of names) {
      module.FS.createDataFile("/", name, await modelFile(base,name,db), true, false, true);
    }
    return module;
  } finally { db?.close(); }
}
