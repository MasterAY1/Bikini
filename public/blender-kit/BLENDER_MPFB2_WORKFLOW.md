# BIKINI — Photorealistic Digital Human Production Workflow (Blender 4.x + MPFB2)

This guide explains how to author, texture, and export **photorealistic 3D female digital humans** (realistic faces, hands, fingers, feet, toes, 2K–4K pore-level skin maps, cornea catchlights, and alpha-card hair) into BIKINI's WebGL 2 / Three.js rendering & physics engine.

---

## 1. Install Blender 4.x & MPFB2 (Free, Open-Source, Commercial-Safe)

1. Download **Blender 4.2 LTS+** from `blender.org`.
2. In Blender, go to **Edit → Preferences → Get Extensions** (or download the MPFB2 extension from `static.makehumancommunity.org/mpfb.html`) and install **MPFB2 (MakeHuman Plugin For Blender 2)**.
3. Install the official MPFB2 **Asset Packs** (`makehuman_system_assets`, skin packs, hair card packs, and eye packs) from MPFB2's *Apply Assets* panel.

---

## 2. Build a Photorealistic Female Persona

1. Open the **MPFB** sidebar (`N` key) → **New Human → From Scratch**.
2. Set **Gender = Female**, **Age = 24–28**, natural athletic/curvy proportions, and realistic ethnicity/facial features (eyes, nose bridge, lips, jawline, ears).
3. **Hands & Feet Check**: MPFB2's base topology includes full articulated 5-finger hands with fingernails and 5-toe feet with natural arches. Keep `Subdivision` at **Level 1** for Desktop (~28k tris) or clean unsubdivided (~14k tris) for Mobile.
4. **Rigging**: Under **Rig → Add Rig**, choose **Game Engine** (or **Mixamo**) so skeletal breathing/idle/walk clips stay lightweight (~55 bones).

---

## 3. Configure Photorealistic Skin, Eyes & Hair Cards

BIKINI's runtime `enhanceImportedDigitalHumanMaterials()` automatically upgrades imported GLB materials when named cleanly:

| Mesh / Material Name Pattern | Automatic BIKINI Studio Upgrade |
| :--- | :--- |
| `Skin_Body`, `Body`, `MPFB_Skin` | Dual-lobe specular + pre-integrated wrap-diffuse hemoglobin SSS (preserves your 2K–4K Albedo, Pore Normal, Roughness & AO maps!) |
| `Eye_Cornea`, `Cornea` | Glossy tear-film IOR `1.38` + `clearcoat: 1.0` for crisp Studio HDRI softbox catchlights |
| `Eye_Iris`, `Eyes` | Natural sclera/iris glossy refraction |
| `Hair_Cards`, `Hair` | Automatic `alphaHash: true` + `DoubleSide` + anisotropic hair sheen (eliminates rectangular card sorting glitches!) |
| `Eyelashes`, `Eyebrows` | Alpha-hashed matte dark melanin strands |
| `Underwear_Signature`, `Bra`, `Panty`, `Bikini` | Detected as **Native GLB Garment** — shown under `Signature` with live Fabric/Color swapping, and automatically hidden when the user switches to any of BIKINI's 8 conformed 3D wardrobe outfits! |

### Recommended Texture Budgets
- **Desktop LOD (`*-high.glb`)**: 2K–4K Skin Albedo + Pore Normal + Roughness + AO (optionally KTX2 BasisU UASTC via `gltf-transform uastc`).
- **Mobile LOD (`*-mobile.glb`)**: 1K WebP or KTX2 BasisU ETC1S textures, 10k–16k triangles.

---

## 4. Optional: Author the 6 BIKINI Body Size Shape Keys (S → 2XL)

For seamless studio S–2XL and Bust/Hip proportion morphing, add these exact Shape Key names on the primary body mesh (using MPFB2's *Phenotype / Breast / Hip / Waist* sliders baked as shape keys):

- `Size_Slim`
- `Size_Plus`
- `Bust_Fullness`
- `Hip_Fullness`
- `Glute_Fullness`
- `Waist_Contour`

*(If omitted, BIKINI still supports full 3D rendering, XPBD soft-body physics, touch deformation, and 3D garment conforming automatically.)*

---

## 5. Run the Turnkey Export Script

1. Open `public/blender-kit/bikini_mpfb2_export.py` inside Blender's **Scripting** workspace.
2. Set `PERSONA_NAME` to one of: `maya`, `zara`, `chloe`, `amara`, `sienna`, `nadia`.
3. Click **Run Script**. The script automatically:
   - Scales & grounds the character to `1.70 m` (`y = 0`, facing `+Z` in glTF),
   - Paints `COLOR_0` soft-body vertex weights (`R = Bust`, `G = Glutes`, `B = Lateral Hips`) for XPBD physics,
   - Exports both `<persona>-high.glb` (Desktop LOD) and `<persona>-mobile.glb` (Mobile LOD) with Draco compression.

---

## 6. Load Into BIKINI (Instant Preview or Permanent Persona Swap)

- **Instant Live Preview (No Code Needed)**:
  - Open BIKINI → **Physics & Studio** tab → click **Load .GLB** (or drag-and-drop your `.glb` file directly onto the 3D stage!).
  - Switch between `Signature` (native GLB underwear if present) and all 8 BIKINI outfits (`Plunge Lace`, `Balconette`, `Bralette`, `T-Shirt Bra`, `Sport`, `Bandeau`, `Beach Bikini`, `One-Piece`) — BIKINI's radial 3D Garment Conformer wraps every outfit onto your character automatically!
- **Permanent Per-Persona Integration**:
  1. Copy `<persona>-high.glb` and `<persona>-mobile.glb` into `public/models/`.
  2. Open `src/data/digitalHumanManifest.ts` and set `enabled: true` on that persona.
  3. BIKINI will automatically serve Desktop vs. Mobile LODs per device with zero 404s.
