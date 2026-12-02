const vertex = `#version 300 es
layout(location=0) in vec2 position;
layout(location=1) in vec4 rgba;
layout(location=2) in float size;
layout(location=3) in float shape;
out vec4 color;
flat out int marker;
void main(){
  gl_Position=vec4(position,0,1);
  gl_PointSize=size;
  color=rgba;
  marker=int(shape);
}`;

const fragment = `#version 300 es
precision mediump float;
in vec4 color;
flat in int marker;
out vec4 outColor;
void main(){
  vec2 p=gl_PointCoord*2.-1.;
  vec2 a=abs(p);
  float r=length(p);
  bool show=false;
  if(marker==0) show=r<.9;
  if(marker==1) show=max(a.x,a.y)<.79;
  if(marker==2) show=a.x+a.y<1.;
  if(marker==3) show=p.y<.82 && a.x<(p.y+.94)*.55;
  if(marker==4) show=min(a.x,a.y)<.23;
  if(marker==5) show=abs(a.x-a.y)<.29;
  if(marker==6) show=r<.96 && r>.53;
  if(!show) discard;
  outColor=color;
}`;

export function webgl(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  function shader(type, source) {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, source);
    gl.compileShader(handle);
    if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(handle));
    return handle;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [index, size, offset] of [[0, 2, 0], [1, 4, 8], [2, 1, 24], [3, 1, 28]]) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, 32, offset);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return (points, ratio) => {
    const values = new Float32Array(points.length * 8);
    let i = 0;
    for (const p of points) {
      values.set([2 * p.x / canvas.width - 1, 1 - 2 * p.y / canvas.height, ...p.rgb, p.alpha, p.size * ratio, p.shape], i);
      i += 8;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.POINTS, 0, points.length);
  };
}
