import { useEffect, useRef } from 'react'

const vertex = `attribute vec2 a_position;
void main(){gl_Position=vec4(a_position,0.0,1.0);}`

// Fixed Silk preset. Inactive cursor, warp, blur and post-processing controls
// are omitted; the five-light field, OKLab palette and grain match the supplied shader.
const fragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 u_colors[8];
uniform vec4 u_scene;
uniform vec4 u_shape;
uniform vec4 u_finish;
uniform vec4 u_transform;
#define u_resolution u_scene.xy
#define u_time u_scene.z
#define u_intensity u_shape.y
#define u_seed u_transform.x
#define u_grain u_finish.w

float grainHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 linToOklab(vec3 c) {
  float l=0.4122214708*c.r+0.5363325363*c.g+0.0514459929*c.b;
  float m=0.2119034982*c.r+0.6806995451*c.g+0.1073969566*c.b;
  float s=0.0883024619*c.r+0.2817188376*c.g+0.6299787005*c.b;
  l=pow(max(l,0.0),1.0/3.0);m=pow(max(m,0.0),1.0/3.0);s=pow(max(s,0.0),1.0/3.0);
  return vec3(0.2104542553*l+0.7936177850*m-0.0040720468*s,1.9779984951*l-2.4285922050*m+0.4505937099*s,0.0259040371*l+0.7827717662*m-0.8086757660*s);
}
vec3 oklabToLin(vec3 c) {
  float l=c.x+0.3963377774*c.y+0.2158037573*c.z;
  float m=c.x-0.1055613458*c.y-0.0638541728*c.z;
  float s=c.x-0.0894841775*c.y-1.2914855480*c.z;
  l=l*l*l;m=m*m*m;s=s*s*s;
  return vec3(4.0767416621*l-3.3077115913*m+0.2309699292*s,-1.2684380046*l+2.6097574011*m-0.3413193965*s,-0.0041960863*l-0.7034186147*m+1.7076147010*s);
}
vec3 mixColour(vec3 a,vec3 b,float t) {
  vec3 la=linToOklab(srgbToLinear(a));
  vec3 lb=linToOklab(srgbToLinear(b));
  return clamp(linearToSrgb(oklabToLin(mix(la,lb,t))),0.0,1.0);
}
vec3 palette(float x) {
  float f=clamp(x,0.0,1.0)*4.0;
  vec3 col=u_colors[0];
  for(int i=0;i<4;i++) {
    col=mixColour(col,u_colors[i+1],smoothstep(0.0,1.0,clamp(f-float(i),0.0,1.0)));
  }
  return col;
}
void main() {
  float m=min(u_resolution.x,u_resolution.y);
  vec2 s=(gl_FragCoord.xy-0.5*u_resolution.xy)/m;
  vec3 acc=vec3(0.0);float wsum=0.0;
  for(int k=0;k<5;k++) {
    float i=float(k);
    vec2 c=vec2(0.6*sin(u_time*(0.2+0.04*i)+i*1.9+u_seed),0.35*cos(u_time*(0.16+0.03*i)+i*2.6));
    float d=length(s-c)+0.08;
    float w=pow(0.08/d,2.0+2.0*u_intensity);
    acc+=palette(i/4.0)*w;wsum+=w;
  }
  vec3 col=acc/wsum;
  float shadow=1.0-smoothstep(0.2,1.3,length(s*vec2(0.8,1.1)));
  col*=0.25+0.75*shadow;
  col+=(grainHash(gl_FragCoord.xy+vec2(u_seed*17.0,u_seed*31.0))-0.5)*u_grain;
  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}`

export default function DashboardBackground() {
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current
    if(!canvas)return
    const gl=canvas.getContext('webgl')
    if(!gl)return
    const compile=(type:number,source:string)=>{
      const shader=gl.createShader(type)
      if(!shader)return null
      gl.shaderSource(shader,source);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(shader));gl.deleteShader(shader);return null}
      return shader
    }
    const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment)
    if(!vs||!fs)return
    const program=gl.createProgram()
    if(!program)return
    gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){console.error(gl.getProgramInfoLog(program));return}
    gl.useProgram(program)
    const buffer=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const position=gl.getAttribLocation(program,'a_position')
    gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0)
    gl.uniform3fv(gl.getUniformLocation(program,'u_colors[0]'),new Float32Array([.043,.043,.169,.357,.129,.714,.859,.153,.467,.961,.620,.043,.055,.647,.914,0,0,0,0,0,0,0,0,0]))
    gl.uniform4f(gl.getUniformLocation(program,'u_shape'),1.5,.4,.5,0)
    gl.uniform4f(gl.getUniformLocation(program,'u_finish'),0,0,0,.06)
    gl.uniform4f(gl.getUniformLocation(program,'u_transform'),1,0,0,1)
    const scene=gl.getUniformLocation(program,'u_scene')
    const resize=()=>{
      const dpr=Math.min(window.devicePixelRatio||1,window.matchMedia('(pointer: coarse)').matches?1:1.5)
      const w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr))
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      gl.viewport(0,0,w,h)
    }
    const observer=new ResizeObserver(()=>{resize();sync()});observer.observe(canvas);resize()
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame=0,elapsed=0,last=0
    const draw=(now:number)=>{
      frame=0
      if(last)elapsed+=now-last
      last=now
      if(gl.isContextLost())return
      gl.uniform4f(scene,canvas.width,canvas.height,elapsed*.001*1.52,5)
      gl.drawArrays(gl.TRIANGLES,0,3)
      canvas.classList.add('is-ready')
      if(!reduced.matches&&!document.hidden)frame=requestAnimationFrame(draw)
    }
    const sync=()=>{
      cancelAnimationFrame(frame);frame=0;last=0
      if(!document.hidden)draw(performance.now())
    }
    const lost=(event:Event)=>{event.preventDefault();cancelAnimationFrame(frame);canvas.classList.remove('is-ready')}
    canvas.addEventListener('webglcontextlost',lost)
    document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync);sync()
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect()
      canvas.removeEventListener('webglcontextlost',lost)
      document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync)
      gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs)
    }
  },[])
  return <div aria-hidden="true" className="dashboard-shader"><canvas ref={ref} className="dashboard-shader-canvas" /></div>
}
