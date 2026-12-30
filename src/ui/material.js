// SPDX-License-Identifier: GPL-2.0-or-later
// The optical glass as numbers and GLSL. No Shell imports, so it runs under plain gjs.

// What is shown behind text is never brighter (dark) or darker (light) than this grey, whatever the wallpaper does.
// tokens.js picks inks and accents against it and the shader enforces it per pixel: that is the contrast guarantee.
export const LIMIT = {dark: [78, 80, 84], light: [196, 198, 202]};

export const DEFAULTS = {optical: true, intensity: 1, refraction: 1, highlights: 1, frost: 14};

// Shell.BlurEffect works at half size or less only from 13 px up; below that three moving surfaces held 800 MB of GPU
// memory on an Iris Plus G7, above it 260. So less blur than that is none at all, or this much.
export const blurRadius = frost => frost > 0 ? Math.max(frost, 13) : 0;

// How much glass each kind of surface is: px of rim that bends, px it bends by, and how strongly the light catches
export const LEVELS = {
    thin: {bevel: 10, bend: 8, gloss: 0.7},
    regular: {bevel: 24, bend: 24, gloss: 1},
    thick: {bevel: 48, bend: 42, gloss: 1.15},
};

// px around a surface that the backdrop paints too: the rim samples from there and the shadow falls there
export const MARGIN = 60;
export const REACH = 1.12 * 1.3; // red bends furthest, and under the pointer everything a little more

const linear = v => (v / 255) ** 2.2;
export const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

// What the end of the shader does to a colour (0-255), for the tests. Brightness past a knee is pressed into what is left
// up to the limit, not cut off there, so a white grid stays a grid. It is done by mixing with base in linear light.
export function held(colour, base, dark) {
    const y = luminance(colour), limit = luminance(dark ? LIMIT.dark : LIMIT.light);
    const knee = dark ? limit * 0.75 : limit + (1 - limit) * 0.5;
    if (dark ? y <= knee : y >= knee)
        return colour;
    const to = dark ? knee + (limit - knee) * (y - knee) / (1 - knee) : limit + (knee - limit) * y / knee;
    const k = (y - to) / (y - luminance(base));
    return colour.map((v, i) => 255 * (((v / 255) ** 2.2 * (1 - k) + (base[i] / 255) ** 2.2 * k) ** (1 / 2.2)));
}

export const DECLARATIONS = `
uniform vec2 size;      // the surface, px
uniform vec2 origin;    // where it is on the screen
uniform vec2 screen;
uniform float margin;
uniform float radius;
uniform float px;         // the screen's scale factor
uniform vec4 optics;    // bevel px, bend px, gloss, hover or focus 0..1
uniform vec3 base;      // tint colour of the appearance
uniform vec3 limits;    // tint share, limit of linear luminance, 1 dark / -1 light

float spRect(vec2 c, vec2 h, float r) {
    vec2 q = abs(c) - (h - r);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// a point of the surface (px from its corner) to the blurred picture, which is margin larger and 3 px of Clutter's
vec3 spBehind(vec2 p) {
    p = clamp(p, -origin, screen - origin - 1.0); // nothing is beyond the screen but grey
    return texture2D(cogl_sampler0, (p + margin + 2.0) / (size + 2.0 * margin + 3.0)).rgb;
}
float spY(vec3 c) {
    return dot(pow(max(c, 0.0), vec3(2.2)), vec3(0.2126, 0.7152, 0.0722));
}`;

export const CODE = `
vec2 p = cogl_tex_coord_in[0].xy * (size + 2.0 * margin + 3.0) - 2.0 - margin;
vec2 h = size * 0.5;
vec2 c = p - h;
float d = spRect(c, h, radius);
float inside = clamp(0.5 - d, 0.0, 1.0);
float lift = optics.w;

// the outline's outward direction, with corners at least as round as the bevel is wide, so it turns smoothly
float r = max(radius, min(optics.x, min(h.x, h.y)));
vec2 q = abs(c) - (h - r);
vec2 m = max(q, 0.0);
vec2 n = (dot(m, m) > 0.0001 ? normalize(m) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0))) * sign(c);

// a rounded slab: flat in the middle, falling away towards the rim
float bevel = max(min(optics.x, min(h.x, h.y) * 0.8), 1.0);
float t = clamp(1.0 + d / bevel, 0.0, 1.0);
float slope = mix(t * t, 1.0 - sqrt(max(1.0 - t * t, 0.0)), 0.5);
vec2 off = n * slope * optics.y * (1.0 + 0.3 * lift); // the rim shows what is just outside, pressed together

// red bends a little more than blue
vec3 colour = vec3(spBehind(p + off * 1.12).r, spBehind(p + off).g, spBehind(p + off * 0.88).b);
float grey = dot(colour, vec3(0.2126, 0.7152, 0.0722));
colour = clamp(mix(vec3(grey), colour, limits.z > 0.0 ? 1.3 : 1.15), 0.0, 1.0);

// tinted by the appearance and by what it lies on
vec3 tint = mix(base, colour, 0.22);
colour = mix(colour, tint, limits.x * (1.0 - 0.6 * slope));
colour += max(limits.z, 0.0) * 0.05 * (1.0 - grey); // dark glass over black still reads as glass

// one light, from above and to the left
vec2 light = vec2(-0.45, -0.89);
float facing = dot(n, light);
colour += (lift * 0.035 + (1.0 - smoothstep(0.0, 1.0, length((p - vec2(h.x * 0.35, 0.0)) / vec2(h.x * 1.2, size.y * 0.8)))) * 0.045
        + slope * slope * max(facing, 0.0) * (limits.z > 0.0 ? 0.3 : 0.12)) * optics.z;
colour *= 1.0 - slope * max(-facing, 0.0) * 0.16 * optics.z;
colour = clamp(colour, 0.0, 1.0);

// adaptive: only as much of the base as this pixel needs to keep text readable. Nothing that changes the body of the
// glass may come after this.
float y = spY(colour), yb = spY(base), limit = limits.y;
float to = y;
if (limits.z > 0.0) {
    float knee = limit * 0.75;
    if (y > knee) to = knee + (limit - knee) * (y - knee) / (1.0 - knee);
} else {
    float knee = limit + (1.0 - limit) * 0.5;
    if (y < knee) to = limit + (knee - limit) * y / knee;
}
if (to != y && abs(y - yb) > 0.001) {
    float k = clamp((y - to) / (y - yb), 0.0, 1.0);
    colour = pow(mix(pow(colour, vec3(2.2)), pow(base, vec3(2.2)), k), vec3(1.0 / 2.2));
}

// the lip itself, narrower than any text's distance to the edge: bright towards the light, fainter where it leaves
float lip = clamp(1.0 + d / (2.4 * px), 0.0, 1.0);
colour += lip * ((limits.z > 0.0 ? 0.14 : 0.04) + 0.75 * pow(max(facing, 0.0), 2.0) + 0.4 * pow(max(-facing, 0.0), 3.0)) * optics.z * (1.0 + 0.6 * lift);
// light glass has no edge on white without a shaded one
colour *= 1.0 - max(-limits.z, 0.0) * 0.16 * clamp(1.0 + d / (3.5 * px), 0.0, 1.0) * (1.0 - lip) * max(0.3 - facing, 0.0);
// awake: a glow just inside the rim, where no text is, so the limit above cannot swallow it
colour += lift * 0.16 * pow(clamp(1.0 + d / (9.0 * px), 0.0, 1.0), 2.0) * optics.z;
colour = clamp(colour, 0.0, 1.0);

// the shadow it throws, outside only; thicker glass throws more
float ds = spRect(c - vec2(0.0, 12.0 * px), h, radius);
float shade = (0.14 + 0.002 * optics.x / px) * (1.0 - smoothstep(0.0, margin - 14.0 * px, ds)) * (1.0 - inside);

cogl_color_out = vec4(colour * inside, inside + shade) * cogl_color_in;`;
