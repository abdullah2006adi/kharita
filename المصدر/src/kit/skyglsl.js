// دالّة لون السماء في أي اتجاه (مشتركة بين قبّة السماء وانعكاسها على الماء)
export const SKY_GLSL = `
uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uLit; uniform vec3 uShade; uniform sampler2D uPano; uniform sampler2D uCloud;
uniform float uRot; uniform float uPhoto; uniform float uReady; uniform float uCop; uniform float uVeil;
vec3 kSky(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.18, h)); c = mix(c, uTop, smoothstep(0.18, 0.7, h));
  if (uReady > 0.5) {
    vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + uRot, asin(h) * 0.63661977);
    vec3 p = texture2D(uPano, uv).rgb;
    if (uPhoto > 0.5) c = p;
    else {
      float a = texture2D(uCloud, uv).r, lum = dot(p, vec3(0.299, 0.587, 0.114));
      float t = smoothstep(0.42, 0.95, (lum - (1.0 - a) * 0.36) / max(a, 0.12));   // لمعان الغيمة نفسها (بعد طرح نصيب السماء عند الأطراف الرقيقة)
      a = clamp(a * uCop + uVeil * smoothstep(0.0, 0.2, h) * (1.0 - a), 0.0, 1.0);
      c = mix(c, mix(uShade, uLit, t), a);
    }
  }
  return c;
}`;
