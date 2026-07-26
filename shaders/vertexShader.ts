/**
 * passthrough.vert.glsl.ts
 *
 * Minimal vertex shader for a full-screen quad.
 * Three.js PlaneGeometry covers [-1,1] in NDC when the camera looks down -Z
 * at the correct distance — but we use a raw shader approach:
 * a single PlaneGeometry(2,2) fills exactly clip space when combined with
 * an OrthographicCamera.  The vertex shader just passes positions through.
 */

const vertexShader = /* glsl */`
void main() {
    // 'position' is the Three.js built-in attribute (vec3)
    // We use a 2x2 plane in NDC — just output directly to clip space
    gl_Position = vec4(position, 1.0);
}
`;

export default vertexShader;
