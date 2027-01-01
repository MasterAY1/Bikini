/**
 * Photorealistic Digital Human PBR Material Classifier & Shader Upgrade Pipeline
 *
 * Automatically classifies sub-meshes & materials inside imported studio GLB/GLTF human
 * characters (MPFB2 / MakeHuman / Blender / DAZ / MetaHuman exports) and upgrades them to
 * production digital-human shading:
 *   - Skin: Dual-lobe specular/sheen + pre-integrated wrap-diffuse hemoglobin SSS across
 *     the light terminator (preserving artist 2K/4K pore normal, roughness, and AO maps)
 *   - Cornea / Eyes: Glossy tear-film IOR (1.38) + crisp clearcoat (1.0 / 0.03) for natural
 *     HDRI studio softbox catchlights
 *   - Hair Cards & Eyelashes: Automatic alphaHash transparency + DoubleSide + anisotropic
 *     hair sheen so hair cards never render as solid rectangular blocks or depth-sort glitches
 *   - Native GLB Garments: Detects authored underwear/swimwear meshes so users can toggle
 *     between native GLB garments (with live PBR fabric/color updates) and conformed BIKINI outfits
 */

import * as THREE from 'three';

export type DigitalHumanPartRole =
  | 'skin'
  | 'cornea'
  | 'eye'
  | 'eyelash'
  | 'hair'
  | 'teeth'
  | 'nails'
  | 'nativeGarment'
  | 'other';

export interface DigitalHumanMaterialSummary {
  skinMeshes: number;
  hairCardMeshes: number;
  eyeMeshes: number;
  nativeGarmentMeshes: number;
  maxTextureResolution: number;
  nativeGarmentObjects: THREE.Mesh[];
  skinKeyLightUniforms: Array<{ value: THREE.Vector3 }>;
}

/**
 * Pure heuristic classifier identifying digital human anatomical material roles
 * from mesh name, material name, and alpha-channel hints.
 * Supports naming conventions from Blender MPFB2, MakeHuman, DAZ Studio, Character Creator,
 * ReadyPlayerMe, and custom studio rigs.
 */
export function classifyDigitalHumanPart(
  meshName: string,
  materialName: string,
  hasAlphaHint = false,
): DigitalHumanPartRole {
  const combined = `${meshName} ${materialName}`.toLowerCase().replace(/[_\-.]+/g, ' ');

  // 1. Native underwear / lingerie / swimwear / clothing meshes
  if (
    /\b(bra|panty|panties|brief|briefs|bikini|swim|swimsuit|lingerie|underwear|underwire|bralette|boyshort|thong|hipster|bodysuit|garment|cloth|outfit|top wear|bottom wear|waistband)\b/.test(
      combined,
    )
  ) {
    return 'nativeGarment';
  }

  // 2. Eyelashes & eyebrows (must be checked before eye/hair)
  if (/\b(lash|eyelash|eyelashes|brow|eyebrow|eyebrows)\b/.test(combined)) {
    return 'eyelash';
  }

  // 3. Cornea / tear meniscus / moisture layer
  if (/\b(cornea|tear|eye wet|eyemoisture|lacrimal|lens|sclera gloss)\b/.test(combined)) {
    return 'cornea';
  }

  // 4. Iris / eyeball / sclera
  if (/\b(eye|eyes|iris|pupil|sclera|eyeball|high poly eye|low poly eye)\b/.test(combined)) {
    return 'eye';
  }

  // 5. Hair cards / scalp / strands / ponytail / bun
  if (/\b(hair|scalp|strand|ponytail|braid|bangs|fringe|bun|chignon|locks|tress)\b/.test(combined)) {
    return 'hair';
  }

  // 6. Teeth / tongue / oral cavity
  if (/\b(teeth|tooth|tongue|gum|gums|mouth interior)\b/.test(combined)) {
    return 'teeth';
  }

  // 7. Finger/toe nails
  if (/\b(nail|nails|manicure|pedicure)\b/.test(combined)) {
    return 'nails';
  }

  // 8. Skin / human body / face / torso / head / limbs
  if (
    /\b(skin|body|torso|face|head|arm|leg|hand|foot|feet|human|female|basemesh|mpfb|makehuman|genesis|cc base body|dermis|epidermis|nipple|areola|lip|lips)\b/.test(
      combined,
    )
  ) {
    return 'skin';
  }

  // Hair-card fallback: unnamed alpha-textured card meshes with strand/card hint
  if (hasAlphaHint && /(card|cap|fur|fuzz)/.test(combined)) {
    return 'hair';
  }

  return 'other';
}

/**
 * Shared Pre-Tonemapped Dual-Lobe Specular + Dermal Wrap-Diffuse Subsurface Scattering Shader.
 * Injects cleanly into any Three.js MeshStandardMaterial or MeshPhysicalMaterial inside
 * `#include <lights_fragment_end>` (before ACES Filmic tone mapping) so skin never glows neon
 * or looks plastic under Studio HDRI lighting.
 */
export function applyDualLobeSkinSssShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  keyLightDirUniform: { value: THREE.Vector3 },
  sssColorUniform: { value: THREE.Color },
  cacheKeySuffix = 'bikini-dual-lobe-sss-v1',
): void {
  const prevCompile = material.onBeforeCompile;
  material.customProgramCacheKey = () => cacheKeySuffix;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile(shader, renderer);
    }
    shader.uniforms.uSssColor = sssColorUniform;
    shader.uniforms.uKeyLightDir = keyLightDirUniform;

    if (!shader.vertexShader.includes('vWorldNormalSss')) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWorldNormalSss;`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          vWorldNormalSss = normalize(mat3(modelMatrix) * objectNormal);`,
        );
    }

    if (!shader.fragmentShader.includes('uSssColor')) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uSssColor;
          uniform vec3 uKeyLightDir;
          varying vec3 vWorldNormalSss;`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `
          #include <lights_fragment_end>
          vec3 nWorldSss = normalize(vWorldNormalSss);
          vec3 lKeySss = normalize(uKeyLightDir);
          float ndotlSss = dot(nWorldSss, lKeySss);
          // Pre-integrated hemoglobin dermal wrap-scatter peak across the shadow terminator
          float terminatorBand = smoothstep(-0.36, 0.22, ndotlSss) * (1.0 - smoothstep(0.10, 0.66, ndotlSss));
          vec3 vDirSss = normalize(vViewPosition);
          vec3 nViewSss = normalize(vNormal);
          float ndotvSss = clamp(dot(nViewSss, vDirSss), 0.0, 1.0);
          // Grazing silhouette translucency (ears, shoulders, waist contour) on lit side
          float litRim = pow(1.0 - ndotvSss, 3.1) * smoothstep(-0.22, 0.48, ndotlSss) * 0.11;
          reflectedLight.directDiffuse += uSssColor * (terminatorBand * 0.145 + litRim) * diffuseColor.rgb;
          // Secondary broad micro-sebum dual-lobe specular response (soft, never harsh plastic)
          vec3 halfKeyView = normalize(lKeySss + vDirSss);
          float broadLobe = pow(clamp(dot(nViewSss, halfKeyView), 0.0, 1.0), 14.0);
          reflectedLight.directSpecular += vec3(0.032, 0.029, 0.027) * broadLobe * smoothstep(0.0, 0.45, ndotlSss);
          `,
        );
    }
  };
  material.needsUpdate = true;
}

function getTextureMaxDimension(mat: THREE.Material): number {
  const std = mat as THREE.MeshStandardMaterial;
  let maxDim = 0;
  for (const tex of [std.map, std.normalMap, std.roughnessMap, std.aoMap, std.alphaMap]) {
    const img = tex?.image as { width?: number; height?: number } | undefined;
    if (img) {
      maxDim = Math.max(maxDim, img.width ?? 0, img.height ?? 0);
    }
  }
  return maxDim;
}

function upgradeToPhysicalPreservingMaps(
  src: THREE.MeshStandardMaterial,
): THREE.MeshPhysicalMaterial {
  if ((src as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
    return src as THREE.MeshPhysicalMaterial;
  }
  const phys = new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color.clone(),
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale.clone(),
    roughnessMap: src.roughnessMap,
    roughness: src.roughness,
    metalnessMap: src.metalnessMap,
    metalness: src.metalness,
    aoMap: src.aoMap,
    aoMapIntensity: src.aoMapIntensity,
    bumpMap: src.bumpMap,
    bumpScale: src.bumpScale,
    emissive: src.emissive.clone(),
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    alphaMap: src.alphaMap,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
    side: src.side,
    vertexColors: src.vertexColors,
    envMapIntensity: src.envMapIntensity,
  });
  return phys;
}

/**
 * Traverses an imported GLB/GLTF scene graph and automatically upgrades all anatomical
 * materials (skin dual-lobe SSS, cornea clearcoat catchlights, alpha-hashed hair cards,
 * lashes, teeth, nails) while tagging native GLB underwear meshes for wardrobe control.
 */
export function enhanceImportedDigitalHumanMaterials(
  root: THREE.Object3D,
  keyLightDir: THREE.Vector3,
  maxAnisotropy = 8,
): DigitalHumanMaterialSummary {
  const summary: DigitalHumanMaterialSummary = {
    skinMeshes: 0,
    hairCardMeshes: 0,
    eyeMeshes: 0,
    nativeGarmentMeshes: 0,
    maxTextureResolution: 0,
    nativeGarmentObjects: [],
    skinKeyLightUniforms: [],
  };

  const processedMaterials = new Map<THREE.Material, THREE.Material>();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextMats: THREE.Material[] = [];
    let meshIsNativeGarment = false;
    let meshCountedSkin = false;
    let meshCountedHair = false;
    let meshCountedEye = false;

    for (const mat of origMats) {
      if (!mat) continue;

      const stdMat = mat as THREE.MeshStandardMaterial;
      const hasAlphaHint = Boolean(stdMat.alphaMap || stdMat.transparent || stdMat.alphaTest > 0);
      const role = classifyDigitalHumanPart(mesh.name || '', mat.name || '', hasAlphaHint);

      summary.maxTextureResolution = Math.max(
        summary.maxTextureResolution,
        getTextureMaxDimension(mat),
      );

      // Enhance texture anisotropy across every imported 2K/4K map
      for (const tex of [stdMat.map, stdMat.normalMap, stdMat.roughnessMap, stdMat.aoMap]) {
        if (tex) {
          tex.anisotropy = Math.max(tex.anisotropy || 1, maxAnisotropy);
        }
      }

      if (role === 'nativeGarment') {
        meshIsNativeGarment = true;
      } else if (role === 'skin' && !meshCountedSkin) {
        meshCountedSkin = true;
        summary.skinMeshes++;
      } else if ((role === 'hair' || role === 'eyelash') && !meshCountedHair) {
        meshCountedHair = true;
        summary.hairCardMeshes++;
      } else if ((role === 'eye' || role === 'cornea') && !meshCountedEye) {
        meshCountedEye = true;
        summary.eyeMeshes++;
      }

      if (processedMaterials.has(mat)) {
        nextMats.push(processedMaterials.get(mat)!);
        continue;
      }

      let upgraded: THREE.Material = mat;

      if (stdMat.isMeshStandardMaterial) {
        if (role === 'skin') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.metalness = 0.0;
          phys.ior = 1.38;
          phys.specularIntensity = 0.36;
          phys.specularColor.set('#FFF2EA');
          phys.clearcoat = 0.0;
          phys.sheen = 0.24;
          phys.sheenRoughness = 0.80;
          phys.sheenColor.set('#F2D9CC');
          if (!phys.roughnessMap) {
            phys.roughness = Math.max(0.46, Math.min(0.68, phys.roughness || 0.56));
          }
          phys.envMapIntensity = 0.62;

          const lum = phys.color.r * 0.3 + phys.color.g * 0.59 + phys.color.b * 0.11;
          const sssUniform = {
            value: new THREE.Color(lum < 0.35 ? '#8D3324' : '#B84D3B'),
          };
          const keyUniform = { value: keyLightDir.clone().normalize() };
          summary.skinKeyLightUniforms.push(keyUniform);
          applyDualLobeSkinSssShader(phys, keyUniform, sssUniform);
          upgraded = phys;
        } else if (role === 'cornea') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.transparent = true;
          phys.opacity = Math.min(phys.opacity || 0.18, 0.22);
          phys.roughness = 0.02;
          phys.metalness = 0.0;
          phys.ior = 1.38;
          phys.clearcoat = 1.0;
          phys.clearcoatRoughness = 0.02;
          phys.depthWrite = false;
          phys.envMapIntensity = 1.35;
          upgraded = phys;
        } else if (role === 'eye') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.roughness = 0.10;
          phys.metalness = 0.0;
          phys.ior = 1.38;
          phys.clearcoat = 0.95;
          phys.clearcoatRoughness = 0.04;
          phys.envMapIntensity = 1.25;
          upgraded = phys;
        } else if (role === 'hair') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.metalness = 0.0;
          phys.roughness = Math.max(0.32, Math.min(0.62, phys.roughness || 0.44));
          phys.sheen = 0.62;
          phys.sheenRoughness = 0.38;
          phys.sheenColor.copy(phys.color).lerp(new THREE.Color('#E6D5C6'), 0.45);
          phys.side = THREE.DoubleSide;
          if (phys.alphaMap || phys.transparent || phys.map) {
            // Enable alpha-hashed hair cards when alpha channel is active (eliminates card sorting artifacts!)
            if (phys.alphaMap || phys.transparent || phys.alphaTest > 0) {
              phys.alphaHash = true;
              phys.transparent = false;
              phys.depthWrite = true;
            }
          }
          phys.envMapIntensity = 0.78;
          upgraded = phys;
        } else if (role === 'eyelash') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.metalness = 0.0;
          phys.roughness = 0.58;
          phys.side = THREE.DoubleSide;
          if (phys.alphaMap || phys.transparent || phys.alphaTest > 0) {
            phys.alphaHash = true;
            phys.transparent = false;
            phys.depthWrite = true;
          }
          upgraded = phys;
        } else if (role === 'teeth') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.metalness = 0.0;
          phys.roughness = 0.18;
          phys.clearcoat = 0.65;
          phys.clearcoatRoughness = 0.12;
          upgraded = phys;
        } else if (role === 'nails') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.metalness = 0.0;
          phys.roughness = 0.24;
          phys.clearcoat = 0.72;
          phys.clearcoatRoughness = 0.14;
          upgraded = phys;
        } else if (role === 'nativeGarment') {
          const phys = upgradeToPhysicalPreservingMaps(stdMat);
          phys.side = THREE.DoubleSide;
          phys.userData.originalColorHex = `#${phys.color.getHexString()}`;
          upgraded = phys;
        }
      }

      processedMaterials.set(mat, upgraded);
      nextMats.push(upgraded);
    }

    if (nextMats.length > 0) {
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    }

    if (meshIsNativeGarment) {
      mesh.userData.isNativeGarment = true;
      summary.nativeGarmentMeshes++;
      summary.nativeGarmentObjects.push(mesh);
    }
  });

  return summary;
}
