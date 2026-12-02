// Instanced quads carry the same class shapes as the WebGL2 point shader.
const code = `
struct Marker {
  @location(0) center: vec2f,
  @location(1) radius: vec2f,
  @location(2) color: vec4f,
  @location(3) shape: f32,
}
struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) color: vec4f,
  @location(2) @interpolate(flat) shape: u32,
}
@vertex fn vertex(marker: Marker, @builtin(vertex_index) i: u32) -> Fragment {
  let corners = array<vec2f, 4>(vec2f(-1,-1), vec2f(1,-1), vec2f(-1,1), vec2f(1,1));
  let p = corners[i];
  return Fragment(vec4f(marker.center + p * marker.radius, 0, 1), vec2f(p.x, -p.y),
    marker.color, u32(marker.shape));
}
@fragment fn fragment(point: Fragment) -> @location(0) vec4f {
  let p = point.corner;
  let a = abs(p);
  let r = length(p);
  var show = false;
  switch point.shape {
    case 0u: { show = r < .9; }
    case 1u: { show = max(a.x, a.y) < .79; }
    case 2u: { show = a.x + a.y < 1.; }
    case 3u: { show = p.y < .82 && a.x < (p.y + .94) * .55; }
    case 4u: { show = min(a.x, a.y) < .23; }
    case 5u: { show = abs(a.x - a.y) < .29; }
    case 6u: { show = r < .96 && r > .53; }
    default: {}
  }
  if !show { discard; }
  return vec4f(point.color.rgb * point.color.a, point.color.a);
}`;

export async function webgpu(canvas) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'low-power' });
  if (!adapter) throw new Error('No WebGPU adapter is available.');
  const device = await adapter.requestDevice();
  try {
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('The canvas cannot open a WebGPU context.');
    const format = navigator.gpu.getPreferredCanvasFormat();
    const shader = device.createShaderModule({ code });
    const compiled = await shader.getCompilationInfo();
    const issue = compiled.messages.find(message => message.type === 'error');
    if (issue) throw new Error(issue.message);
    const blend = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: shader, entryPoint: 'vertex', buffers: [{
        arrayStride: 36, stepMode: 'instance',
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x2' },
          { shaderLocation: 1, offset: 8, format: 'float32x2' },
          { shaderLocation: 2, offset: 16, format: 'float32x4' },
          { shaderLocation: 3, offset: 32, format: 'float32' },
        ],
      }] },
      fragment: { module: shader, entryPoint: 'fragment', targets: [{ format, blend: { color: blend, alpha: blend } }] },
      primitive: { topology: 'triangle-strip' },
    });
    context.configure({ device, format, alphaMode: 'premultiplied' });
    let storage;
    return {
      lost: device.lost,
      close: () => device.destroy(),
      draw(points, ratio) {
        const instances = new Float32Array(points.length * 9);
        for (const [index, point] of points.entries()) {
          const size = point.size * ratio;
          instances.set([2 * point.x / canvas.width - 1, 1 - 2 * point.y / canvas.height,
            size / canvas.width, size / canvas.height, ...point.rgb, point.alpha, point.shape], index * 9);
        }
        if (!storage || instances.byteLength > storage.size) {
          storage?.destroy();
          storage = device.createBuffer({ size: Math.max(36, instances.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
        }
        if (instances.length) device.queue.writeBuffer(storage, 0, instances);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({ colorAttachments: [{
          view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 },
        }] });
        pass.setPipeline(pipeline);
        pass.setVertexBuffer(0, storage);
        pass.draw(4, points.length);
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
