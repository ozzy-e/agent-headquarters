// Rewrites each .glb given on the command line as a .gltf next to it, with the binary chunk
// embedded as a base64 data URI, and deletes nothing. The plugin directory refuses binary files,
// so the panel ships these text files; GLTFLoader reads them the same way, and EXT_meshopt_compression
// and WebP textures inside the chunk are untouched.
//
//   node tools/glb-to-gltf.mjs a.glb b.glb
import { readFileSync, writeFileSync } from 'node:fs'
for (const path of process.argv.slice(2)) {
  const d = readFileSync(path)
  if (d.readUInt32LE(0) !== 0x46546c67) throw new Error(path + ': not a GLB')
  let offset = 12, json = null, bin = null
  while (offset < d.length) {
    const length = d.readUInt32LE(offset), type = d.readUInt32LE(offset + 4)
    const chunk = d.subarray(offset + 8, offset + 8 + length)
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'))
    else if (type === 0x004e4942 && !bin) bin = chunk
    offset += 8 + length
  }
  if (bin) {
    // The GLB's own buffer is the one without a uri; its byteLength excludes the chunk padding.
    const buffer = json.buffers.find((b) => b.uri === undefined)
    buffer.uri = 'data:application/octet-stream;base64,' + bin.subarray(0, buffer.byteLength).toString('base64')
  }
  writeFileSync(path.replace(/\.glb$/, '.gltf'), JSON.stringify(json))
  console.log(path.replace(/\.glb$/, '.gltf'), bin ? 'embedded' : 'no binary chunk')
}
