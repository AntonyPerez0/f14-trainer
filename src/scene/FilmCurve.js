import * as THREE from 'three'

/**
 * The film: how a range of light goes onto a screen.
 *
 * three.js ships ACES, which is a fine curve for an interior and the wrong one
 * for a day like this. It pulls every bright colour toward white on the way up,
 * so a sky comes out slate and the sea comes out milk, and it buries the shaded
 * side of an aeroplane. This one leaves the middle of the range alone — a
 * mid-grey is a mid-grey — with a short toe that gives the blacks some weight
 * without closing them up, and a long shoulder, so that a cloud with the sun on
 * it still has shape in it at four times the brightness of white paint.
 *
 * It is installed as three's own "custom" tone mapping, which means the phone
 * path, where each material tone maps itself, and the post path, where the
 * whole picture is done at the end, are the same picture.
 */
const CURVE = /* glsl */ `
  float filmChannel(float x) {
    // Straight from toe to shoulder; then two asymptotes, one that keeps its
    // contrast and one that never quite runs out.
    const float TOE = 0.10, KNEE = 0.50, TOP = 1.0;
    float toe = TOE * pow(max(x, 0.0) / TOE, 1.22);
    float z = max(x - KNEE, 0.0) / (TOP - KNEE);
    float shoulder = KNEE + (TOP - KNEE) * mix(1.0 - exp(-z), z / (1.0 + z), 0.55);
    float y = x < KNEE ? x : shoulder;
    return mix(toe, y, smoothstep(0.0, TOE, x));
  }
  vec3 CustomToneMapping(vec3 color) {
    color *= toneMappingExposure;
    float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
    // A little more colour than the numbers say, which is what every film stock
    // sold to photograph skies did. Highlights are left to go white by themselves.
    color = max(mix(vec3(l), color, 1.0 + 0.16 / (1.0 + l * l)), 0.0);
    return saturate(vec3(filmChannel(color.r), filmChannel(color.g), filmChannel(color.b)));
  }
`

export const FILM = THREE.CustomToneMapping

/** Must run before the first material is compiled. */
export function installFilm() {
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    /vec3 CustomToneMapping\(\s*vec3 color\s*\)\s*\{\s*return color;\s*\}/,
    CURVE,
  )
}
