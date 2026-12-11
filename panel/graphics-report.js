// Why the 3D office could not start, in the browser's own words: shown in the panel when graphics
// fail, so a bug report carries the reason (a blocked GPU, a missing adapter, a refused context).

// Tries to create a context of one type on a fresh canvas and keeps the browser's explanation.
function tryContext(type) {
  const canvas = document.createElement('canvas')
  let reason = ''
  canvas.addEventListener('webglcontextcreationerror', (event) => (reason = event.statusMessage || 'no reason given'))
  let gl
  try {
    gl = canvas.getContext(type)
    if (!gl) return `${type}: none${reason ? ` (${reason})` : ''}`
    const debug = gl.getExtension?.('WEBGL_debug_renderer_info')
    const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    return `${type}: ok (${renderer})`
  } catch (error) {
    return `${type}: threw ${error?.message ?? error}`
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

export async function graphicsReport(signal) {
  const lines = [`browser: ${navigator.userAgent.match(/(Chrome|Electron)\/[\d.]+/g)?.join(' ') ?? navigator.userAgent}`]
  lines.push(`secure context: ${window.isSecureContext}; origin: ${location.origin}`)
  if (!navigator.gpu) {
    lines.push('webgpu: navigator.gpu is missing')
  } else {
    try {
      const adapter = await navigator.gpu.requestAdapter()
      signal.throwIfAborted()
      if (!adapter) lines.push('webgpu: no adapter')
      else {
        const info = adapter.info ?? (await adapter.requestAdapterInfo?.()) ?? {}
        lines.push(`webgpu: adapter ${[info.vendor, info.architecture, info.description].filter(Boolean).join(' / ') || 'ok'}`)
      }
      signal.throwIfAborted()
      lines.push(`webgpu canvas context: ${document.createElement('canvas').getContext('webgpu') ? 'ok' : 'none'}`)
    } catch (error) {
      lines.push(`webgpu: threw ${error?.message ?? error}`)
    }
  }
  signal.throwIfAborted()
  for (const type of ['webgl2', 'webgl', 'experimental-webgl']) lines.push(tryContext(type))
  return lines.join('\n')
}
