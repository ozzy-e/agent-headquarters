# Asset credits

The people and their motion come from [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
under the MIT license (`people/LICENSE.md`, Copyright (c) 2020 Microsoft): avatars
`Female_Adult_02`, `_05`, `_09`, `_14` and `Male_Adult_02`, `_04`, `_08`, `_14` in `people/`, and
motion capture clips in `motion/` (`m_` and `f_` rigs). They were converted with
`tools/export_rocketbox.py` and compressed with gltf-transform.

The office itself (`office/room.glb`, `office/surround.glb`, `office/props.glb` and their lightmaps) is built and lit in
Blender by `tools/build_office.py` from the public-domain (CC0 1.0) sources below. No attribution
is required; it is given anyway.

| Used for | Source | Author |
|---|---|---|
| Task chairs (`models/task_chair.glb`) | [Innerscene: Office task chair with mesh back and armrests](https://www.innerscene.com/tools/library/3d-parts/office-task-chair-with-mesh-back-and-armrests-73dc5abe) (CC0) | Innerscene |
| Coffee table | [Poly Haven: Modern Coffee Table 01](https://polyhaven.com/a/modern_coffee_table_01) | Amin |
| Library armchairs | [Poly Haven: Modern Arm Chair 01](https://polyhaven.com/a/modern_arm_chair_01) | Vibrant Nordic |
| Money trees | [Poly Haven: Pachira Aquatica 01](https://polyhaven.com/a/pachira_aquatica_01) | Rico Cilliers, Rob Tuytel |
| Desk plants | [Poly Haven: Potted Plant 04](https://polyhaven.com/a/potted_plant_04) | James Ray Cock |
| Floor | [Poly Haven: Brushed Concrete](https://polyhaven.com/a/brushed_concrete) | Dario Barresi, Dimitrios Savva |
| Walls | [Poly Haven: Whitewashed Brick](https://polyhaven.com/a/whitewashed_brick) | Charlotte Baglioni |
| Building facade | [Poly Haven: Brick Wall 001](https://polyhaven.com/a/brick_wall_001) | Dimitrios Savva, Rob Tuytel |
| Shelves, tables, cabinets | [Poly Haven: White Oak Veneer](https://polyhaven.com/a/white_oak_veneer) | Jenelle van Heerden |
| Sofa, beanbags, rugs, acoustic booths | [Poly Haven: Rough Linen](https://polyhaven.com/a/rough_linen) | Rico Cilliers, colormass |
| Worktop | [Poly Haven: Marble 01](https://polyhaven.com/a/marble_01) | Rob Tuytel |

The twelve skylines in `cities/` are original illustrations drawn for Agent Headquarters and are
covered by the project's [MIT License](../../LICENSE). New York's (`cities/new-york.svg`) is both
the hub picker tile and the view out of the loft windows.

Vendored code in `panel/vendor/three/` is [three.js](https://threejs.org) (MIT, Copyright three.js
authors, `panel/vendor/three/LICENSE`), including meshoptimizer's decoder (MIT, Copyright Arseny
Kapoulkine).

Models were converted from Poly Haven's 1k glTF (and Innerscene's GLB) with
`gltf-transform optimize --compress quantize --texture-compress webp --texture-size 1024`.
They load without any decoder.

Those vendored files are the upstream npm release builds, unmodified. The meshoptimizer decoder
embeds WebAssembly (clang / wasi-sdk, meshoptimizer 1.1); its sources and build are at
[meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT). The motion clips in `motion/` use
EXT_meshopt_compression, so the decoder is required.
