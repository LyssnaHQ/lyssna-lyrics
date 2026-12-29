// WebGL enum values are fixed across contexts. Named exports let the
// bundler inline them while keeping GL calls readable.
export const ARRAY_BUFFER = 0x8892;
export const STATIC_DRAW = 0x88E4;
export const TRIANGLE_STRIP = 0x0005;
export const UNSIGNED_BYTE = 0x1401;

export const VERTEX_SHADER = 0x8B31;
export const FRAGMENT_SHADER = 0x8B30;
export const LINK_STATUS = 0x8B82;

export const TEXTURE0 = 0x84C0;
export const TEXTURE1 = 0x84C1;
export const TEXTURE2 = 0x84C2;
export const TEXTURE_2D = 0x0DE1;
export const TEXTURE_WRAP_S = 0x2802;
export const TEXTURE_WRAP_T = 0x2803;
export const CLAMP_TO_EDGE = 0x812F;
export const TEXTURE_MIN_FILTER = 0x2801;
export const TEXTURE_MAG_FILTER = 0x2800;
export const NEAREST = 0x2600;
export const LINEAR = 0x2601;
export const UNPACK_FLIP_Y_WEBGL = 0x9240;

export const FRAMEBUFFER = 0x8D40;
export const FRAMEBUFFER_COMPLETE = 0x8CD5;
export const COLOR_ATTACHMENT0 = 0x8CE0;
export const RGBA = 0x1908;
export const RGBA8 = 0x8058;
export const RGBA16F = 0x881A;
export const RGBA32F = 0x8814;
export const FLOAT = 0x1406;
export const HALF_FLOAT = 0x140B;
