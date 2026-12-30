import * as T from 'three';

/** Bounded rounded-square grid mat on the studio floor directly beneath the model. */
export function floorGrid() {
  const grid = new T.Mesh(
    new T.PlaneGeometry(2.6, 2.6),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `varying vec3 w;
        float sdBox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
        float lines(vec2 p){vec2 d=fwidth(p),a=abs(fract(p-.5)-.5)/d;return 1.-min(min(a.x,a.y),1.);}
        void main(){
          float d=sdBox(w.xz,vec2(1.2),0.06);
          if(d>0.004)discard;
          float fw=max(fwidth(w.x),fwidth(w.z));
          float border=1.-smoothstep(0.0,fw*1.6,abs(d));
          float inner=lines(w.xz/0.3)*0.18*(1.-smoothstep(-0.01,0.0,d));
          float a=max(inner,border*0.42);
          if(a<0.004)discard;
          gl_FragColor=vec4(.23,.2,.17,a);
        }`,
    })
  );
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = 0.001;
  grid.renderOrder = -1;
  return grid;
}
