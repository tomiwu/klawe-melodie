# 0016. Make the tracked hand skins look real without new assets

Keep the WebXR hand meshes and their skin weights. Do all look changes at load time in `src/hands3d/skin.ts`, after the skin is oriented and before the finger chains read their pads.

- Use one `MeshPhysicalMaterial` with vertex colors, a low sheen, a thin clearcoat and a small warm emissive term. This gives soft, warm skin without textures, transmission or post-processing.
- Bake vertex colors from the mesh: a lighter palm, warmer fingertips and knuckles, a darker wrist edge and a cheap crease occlusion from the local concavity of each vertex.
- Push the dorsal vertices near the four knuckle joints out along the normal. The tip regions do not move, so the pads stay where the contact logic expects them.
- Add a small nail shell to each distal bone. The nail is a child of the bone, not part of the skin, so it cannot change the pad.
- Soften the sun shadow with a shadow radius. `PCFSoftShadowMap` is removed in three r187.

The pad that the rig returns is the lowest skinned vertex at the tip, so it is the rendered tip. A unit test checks that this vertex is on the rendered surface and within 0.02 of the held contact for each finger of both hands.
