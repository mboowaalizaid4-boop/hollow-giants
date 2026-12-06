import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Procedural sky dome: Rayleigh-ish gradient, Mie sun glow, disc, FBM clouds.
export function buildSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
      uHaze: { value: 0.55 },
      uCover: { value: 0.12 },
      uDay: { value: 1 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main(){ vDir=normalize(position); vec4 mv=modelViewMatrix*vec4(position,1.0);
        gl_Position=projectionMatrix*mv; gl_Position.z=gl_Position.w; }`,
    fragmentShader: `
      uniform float uTime,uHaze,uCover,uDay; uniform vec3 uSunDir;
      varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=.55;} return s; }
      void main(){
        vec3 d=normalize(vDir);
        float h=max(d.y,0.0);
        float sunAmt=max(dot(d,uSunDir),0.0);
        // Rayleigh-style vertical gradient with warm horizon near the sun
        vec3 zenith=vec3(0.16,0.32,0.62);
        vec3 horizon=vec3(0.74,0.82,0.86);
        vec3 col=mix(horizon,zenith,pow(h,0.62));
        col=mix(col,vec3(0.98,0.82,0.58),pow(1.0-h,3.0)*pow(sunAmt,2.0)*0.55);
        col=mix(col,vec3(0.86,0.88,0.84),pow(1.0-h,7.0)*uHaze);
        col=mix(col,vec3(dot(col,vec3(0.3333)))*vec3(0.9,0.98,1.06),uCover*0.55);
        // Mie forward scattering glow + sun disc
        col+=vec3(1.0,0.85,0.6)*pow(sunAmt,24.0)*0.35;
        col+=vec3(1.0,0.92,0.75)*pow(sunAmt,350.0)*2.4;
        col+=vec3(1.0,0.97,0.9)*smoothstep(0.9993,0.9997,sunAmt)*6.0;
        // Procedural clouds projected on a plane above the observer
        if(d.y>0.015){
          vec2 cp=d.xz/(d.y+0.12)*1.35+vec2(uTime*0.006,uTime*0.0022);
          float dens=fbm(cp*1.15);
          float cover=smoothstep(0.52-uCover*0.30,0.78-uCover*0.22,dens + (fbm(cp*3.1)-0.5)*0.22);
          float horizonFade=smoothstep(0.015,0.14,d.y);
          float shade=0.72+0.5*pow(sunAmt,3.0)+0.35*(dens-0.5);
          vec3 cloudCol=vec3(0.98,0.99,1.0)*shade;
          cloudCol=mix(cloudCol,vec3(0.72,0.76,0.82),(1.0-dens)*0.5);
          float a=cover*horizonFade*0.88;
          col=mix(col,cloudCol,a);
          // silver lining toward the sun
          col+=vec3(1.0,0.9,0.7)*pow(sunAmt,8.0)*cover*horizonFade*0.18;
        }
        // below horizon: misty valley tone (mostly hidden by terrain/fog)
        col=mix(vec3(0.55,0.62,0.58),col,smoothstep(-0.08,0.02,d.y));
        col*=mix(0.10,1.0,uDay);
        gl_FragColor=vec4(col,1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 18), mat);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, mat };
}

// Volumetric-looking light shafts: crossed additive sheets aligned to the sun.
export function createLightShafts(centers) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uStrength: { value: 0.15 } },
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz;
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `
      uniform float uTime,uStrength; varying vec2 vUv; varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      void main(){
        float edge=sin(vUv.x*3.14159);
        float len=smoothstep(0.0,0.25,vUv.y)*(1.0-smoothstep(0.65,1.0,vUv.y));
        float streak=0.55+0.45*noise(vec2(vUv.x*7.0, vUv.y*2.0-uTime*0.05));
        float a=edge*len*streak*uStrength;
        gl_FragColor=vec4(vec3(1.0,0.93,0.74)*a, a);
      }`,
  });
  const group = new THREE.Group();
  group.name = 'light-shafts';
  for (const c of centers) {
    const p1 = new THREE.PlaneGeometry(c.w, c.len, 1, 1);
    p1.translate(0, -c.len / 2, 0);
    const p2 = p1.clone(); p2.rotateY(Math.PI / 2);
    const geo = mergeGeometries([p1, p2]);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(c.pos);
    m.renderOrder = 5;
    m.frustumCulled = false;
    group.add(m);
  }
  return { group, mat };
}

const DOWN = new THREE.Vector3(0, -1, 0);
export function alignShafts(group, sunDirToSun) {
  const rays = sunDirToSun.clone().multiplyScalar(-1).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(DOWN, rays);
  for (const m of group.children) m.quaternion.copy(q);
}
