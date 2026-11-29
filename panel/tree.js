// A Christmas tree for the office: stacked boughs, a trunk in a pot, a star, baubles and fairy
// lights that twinkle, and presents underneath. Built from a handful of meshes (the baubles,
// lights and presents are instanced), lit like the furniture, and the lights glow through bloom.
//
// createTree() returns { group, tick(now), dispose() }; place and show `group` like any object.

import * as THREE from 'three/webgpu'

const TIERS = [
  // radius, height, base y
  [0.62, 0.7, 0.32],
  [0.5, 0.62, 0.72],
  [0.38, 0.55, 1.08],
  [0.24, 0.48, 1.4],
]
const TOP = 1.86
const SCALE = 1.25 // the whole tree, presents included
const BAUBLE_COLORS = [0xc8202a, 0xe0b040, 0xf2f2f2, 0x2a5fc8]
const LIGHT_COLOR = 0xffd27a
const PRESENTS = [
  // x, z, width, height, depth, yaw, colour
  [0.5, 0.35, 0.3, 0.22, 0.26, 0.4, 0xb8282f],
  [-0.42, 0.45, 0.26, 0.3, 0.26, -0.3, 0x2c6db3],
  [0.15, -0.55, 0.36, 0.18, 0.3, 0.9, 0xd9a02b],
  [-0.5, -0.25, 0.22, 0.2, 0.22, 0.2, 0x3d8a4f],
]

export function createTree() {
  const group = new THREE.Group()
  group.name = 'Christmas tree'
  group.scale.setScalar(SCALE)
  const geometries = []
  const materials = []
  const own = (geometry, material) => (geometries.push(geometry), materials.push(material), new THREE.Mesh(geometry, material))
  const shade = (mesh) => ((mesh.castShadow = mesh.receiveShadow = true), mesh)

  const pot = shade(own(new THREE.CylinderGeometry(0.2, 0.16, 0.26, 20), new THREE.MeshStandardMaterial({ color: 0x8a3b2c, roughness: 0.7 })))
  pot.position.y = 0.13
  const trunk = shade(own(new THREE.CylinderGeometry(0.06, 0.07, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0x5b3b26, roughness: 0.9 })))
  trunk.position.y = 0.36
  group.add(pot, trunk)

  const bough = new THREE.MeshStandardMaterial({ color: 0x1f5a35, roughness: 0.85 })
  materials.push(bough)
  for (const [radius, height, y] of TIERS) {
    const geometry = new THREE.ConeGeometry(radius, height, 18, 1)
    geometries.push(geometry)
    const tier = shade(new THREE.Mesh(geometry, bough))
    tier.position.y = y + height / 2
    group.add(tier)
  }

  const star = own(new THREE.OctahedronGeometry(0.09), new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffc94a, emissiveIntensity: 2.2 }))
  star.position.y = TOP + 0.06
  star.scale.set(1, 1.25, 0.45)
  group.add(star)

  // Points spiralling down the boughs' surface: baubles on one spiral, fairy lights on another.
  const onTree = (i, count, turns, phase, inset) => {
    const t = (i + 0.5) / count
    const y = 0.42 + t * (TOP - 0.55)
    const tier = TIERS.findLast(([, , base]) => y >= base) ?? TIERS[0]
    const [radius, height, base] = tier
    const r = Math.max(0.04, radius * (1 - (y - base) / height)) + inset
    const a = phase + t * turns * Math.PI * 2
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
  }
  const matrix = new THREE.Matrix4()
  const color = new THREE.Color()
  const scatter = (geometry, material, count, turns, phase, inset, colorOf) => {
    geometries.push(geometry)
    materials.push(material)
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, matrix.makeTranslation(onTree(i, count, turns, phase, inset)))
      mesh.setColorAt(i, color.setHex(colorOf(i)))
    }
    group.add(mesh)
    return mesh
  }
  scatter(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.4 }), 22, 3.2, 0, 0.01, (i) => BAUBLE_COLORS[i % BAUBLE_COLORS.length])
  const bulbs = new THREE.MeshStandardMaterial({ color: 0x332a14, emissive: LIGHT_COLOR, emissiveIntensity: 1.5 })
  scatter(new THREE.SphereGeometry(0.018, 6, 4), bulbs, 46, 5.5, 1.3, 0.015, () => 0xffffff)

  const box = new THREE.BoxGeometry(1, 1, 1)
  geometries.push(box)
  const wrap = new THREE.MeshStandardMaterial({ roughness: 0.6 })
  materials.push(wrap)
  const presents = new THREE.InstancedMesh(box, wrap, PRESENTS.length)
  presents.castShadow = presents.receiveShadow = true
  PRESENTS.forEach(([x, z, w, h, d, yaw, hex], i) => {
    matrix.compose(new THREE.Vector3(x, h / 2, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw), new THREE.Vector3(w, h, d))
    presents.setMatrixAt(i, matrix)
    presents.setColorAt(i, color.setHex(hex))
  })
  group.add(presents)

  return {
    group,
    // Fairy lights breathe slowly; the star holds steady.
    tick(now) {
      bulbs.emissiveIntensity = 1.1 + 0.6 * Math.sin(now / 650)
    },
    dispose() {
      group.removeFromParent()
      for (const object of group.children) if (object.isInstancedMesh) object.dispose()
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials) material.dispose()
    },
  }
}
